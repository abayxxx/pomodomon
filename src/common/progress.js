// Everything the pet remembers: banked focus time, growth stage, and the daily
// history the stats page will draw (DESIGN.md sec.4).
//
// Growth is tied to real cumulative focus minutes so it stays earned. The
// counting rules that keep it un-cheeseable live in the service worker — only
// completed focus sessions are banked, minus any time the machine sat idle.

import { api } from "./api.js";
import { toArray, toCount, toText, toTimestamp } from "./sanitise.js";
import { DEFAULT_SPECIES, sanitiseSpecies } from "./species.js";

export const PROFILE_KEY = "profile";

/**
 * A life arc, not RPG tiers — the same creature getting cosier (DESIGN.md
 * sec.4). Thresholds are cumulative focus minutes: roughly a week of daily
 * Pomodoros to the middle stage, a couple of months to grown.
 */
export const STAGES = [
  { id: 0, name: "baby", label: "Sleepy baby", minMinutes: 0 },
  { id: 1, name: "student", label: "Lil' student", minMinutes: 300 },
  { id: 2, name: "scholar", label: "Cosy scholar", minMinutes: 1200 },
];

export const DEFAULT_PROFILE = Object.freeze({
  /** What you called it. Null until named — the UI says "your buddy" instead. */
  petName: null,
  /**
   * Which creature it is. Lives here rather than in settings because it's the
   * pet's identity, next to its name — not a display preference. Switching is
   * free and keeps every earned minute: growth is what's earned, the body it
   * grew into is a choice, and locking a cosmetic behind a one-time decision
   * only makes people resent it.
   */
  species: DEFAULT_SPECIES,
  totalFocusMinutes: 0,
  sessionsCompleted: 0,
  stage: 0,
  /** { 'YYYY-MM-DD': minutes } — what the heatmap reads. */
  history: {},
  /** The pet's story: [{ stage, at }], oldest first. */
  journey: [],
  /** Consecutive days studied, and the local day the run last advanced. */
  streak: 0,
  bestStreak: 0,
  lastStudyDate: null,
});

export function stageFor(totalMinutes) {
  return STAGES.reduce(
    (best, stage) => (totalMinutes >= stage.minMinutes ? stage : best),
    STAGES[0],
  );
}

export function stageLabel(id) {
  return (STAGES[id] ?? STAGES[0]).label;
}

/** Local calendar day, not UTC — a user's "today" is their own midnight. */
export function dayKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Names are shown as plain text everywhere, but keep them sane in storage. */
export const MAX_NAME_LENGTH = 20;

export function normaliseName(input) {
  const trimmed = (input ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NAME_LENGTH);
  return trimmed || null;
}

/**
 * What to call the pet in copy. Reads naturally at the start of a sentence
 * either way: "Mochi is proud of you" / "Your buddy is proud of you".
 */
export function displayName(profile) {
  return profile?.petName || "Your buddy";
}

/**
 * Hour marks worth remarking on — "we've studied 50 hours together!"
 * (DESIGN.md sec.7). Sparse on purpose; a milestone every hour is noise.
 */
export const MILESTONE_HOURS = [1, 5, 10, 25, 50, 100, 250, 500, 1000];

/** The milestone crossed by going from `beforeMinutes` to `afterMinutes`, if any. */
export function milestoneCrossed(beforeMinutes, afterMinutes) {
  return (
    MILESTONE_HOURS.find(
      (hours) => beforeMinutes < hours * 60 && afterMinutes >= hours * 60,
    ) ?? null
  );
}

/** A 'YYYY-MM-DD' key back to a local Date at midnight. */
export function parseDay(key) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

/** Whole days from one day key to another. Rounded, so DST shifts can't skew it. */
export function daysBetween(fromKey, toKey) {
  const ms = parseDay(toKey) - parseDay(fromKey);
  return Math.round(ms / 86_400_000);
}

/**
 * The streak as it stands *today*, which is not always the stored number: a run
 * survives while you studied today or yesterday (there's still time), and is
 * over the moment a whole day goes by untouched. Storing the decay would mean
 * needing a daily alarm just to zero a counter; deriving it needs nothing.
 */
export function currentStreak(profile, now = Date.now()) {
  if (!profile.lastStudyDate) return 0;
  const gap = daysBetween(profile.lastStudyDate, dayKey(new Date(now)));
  return gap <= 1 ? profile.streak : 0;
}

/** True once a day has passed without studying — the pet starts to mope. */
export function isNeglected(profile, now = Date.now()) {
  if (!profile.lastStudyDate) return false; // never studied; nothing to miss yet
  return daysBetween(profile.lastStudyDate, dayKey(new Date(now))) >= 1;
}

/** "2h 15m" / "45m" — how totals read in the UI. */
export function formatDuration(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (!hours) return `${minutes}m`;
  return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
}

/**
 * Bank a finished focus session. Pure — the caller persists the result.
 * Returns the new profile plus the stage it just grew into, if any, so the UI
 * can make a moment of it.
 */
export function applyFocus(profile, minutes, at = Date.now()) {
  if (!Number.isFinite(minutes) || minutes <= 0) {
    return { profile, grewTo: null, milestoneHours: null };
  }

  const totalFocusMinutes = profile.totalFocusMinutes + minutes;
  const day = dayKey(new Date(at));
  const history = {
    ...profile.history,
    [day]: (profile.history[day] ?? 0) + minutes,
  };

  const stage = stageFor(totalFocusMinutes).id;
  const grew = stage > profile.stage;

  const journey = [...profile.journey];
  // The first banked session is the pet's "hatched on" date.
  if (journey.length === 0) journey.push({ stage: profile.stage, at });
  if (grew) journey.push({ stage, at });

  // A run continues if yesterday counted, restarts otherwise. Extra sessions on
  // a day you've already studied keep the streak where it is — the habit is
  // showing up daily, not grinding (DESIGN.md sec.5).
  const last = profile.lastStudyDate;
  let streak;
  if (last === day) streak = profile.streak;
  else if (last && daysBetween(last, day) === 1) streak = profile.streak + 1;
  else streak = 1;

  return {
    milestoneHours: milestoneCrossed(
      profile.totalFocusMinutes,
      totalFocusMinutes,
    ),
    profile: {
      ...profile,
      totalFocusMinutes,
      sessionsCompleted: profile.sessionsCompleted + 1,
      stage,
      history,
      journey,
      streak,
      bestStreak: Math.max(profile.bestStreak, streak),
      lastStudyDate: day,
    },
    grewTo: grew ? stage : null,
  };
}

/** 'YYYY-MM-DD'. Anything else in `history` is dropped rather than plotted. */
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Make a stored profile safe to render. Storage is the user's to edit, so this
 * assumes nothing about what comes back — see sanitise.js.
 */
export function sanitiseProfile(raw) {
  const source = raw && typeof raw === "object" ? raw : {};

  const history = {};
  const storedHistory = source.history;
  if (storedHistory && typeof storedHistory === "object") {
    for (const [day, minutes] of Object.entries(storedHistory)) {
      const value = toCount(minutes, { fallback: 0 });
      // A day with no minutes would draw as an empty cell anyway.
      if (DAY_KEY.test(day) && value > 0) history[day] = value;
    }
  }

  const journey = toArray(source.journey)
    .map((entry) => ({
      stage: toCount(entry?.stage, { max: STAGES.length - 1 }),
      at: toTimestamp(entry?.at),
    }))
    .filter((entry) => entry.at !== null)
    .sort((a, b) => a.at - b.at);

  const totalFocusMinutes = toCount(source.totalFocusMinutes);
  const streak = toCount(source.streak);
  const lastStudyDate = toText(source.lastStudyDate, { maxLength: 10 });

  return {
    petName: toText(source.petName, { maxLength: MAX_NAME_LENGTH }),
    // Absent on every profile written before this feature existed, and on any
    // profile a future version might point at art this build doesn't have.
    species: sanitiseSpecies(source.species),
    totalFocusMinutes,
    sessionsCompleted: toCount(source.sessionsCompleted),
    // Clamped to a stage that actually has sprites on the sheet.
    stage: toCount(source.stage, { max: STAGES.length - 1 }),
    history,
    journey,
    streak,
    // Best can never be less than the run currently in progress.
    bestStreak: Math.max(toCount(source.bestStreak), streak),
    lastStudyDate: DAY_KEY.test(lastStudyDate ?? "") ? lastStudyDate : null,
  };
}

export async function getProfile() {
  const stored = await api.storage.local.get(PROFILE_KEY);
  return sanitiseProfile(stored[PROFILE_KEY]);
}

export async function setProfile(profile) {
  await api.storage.local.set({ [PROFILE_KEY]: profile });
  return profile;
}
