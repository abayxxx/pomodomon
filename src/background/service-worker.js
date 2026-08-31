// Timer + state machine. The single source of truth for whether a session is
// running, per DESIGN.md sec.10 — the popup is a view, nothing more.
//
//   [ idle ] --start--> [ focus | break ] --stop--> [ idle ]
//                              |
//                          alarm fires
//                              v
//                        [ idle + lastOutcome ]   (waits for a click)

import { api } from '../common/api.js';
import { disableBlocking, enableBlocking } from './blocking.js';
import {
  ALARM_BADGE_TICK,
  ALARM_SESSION_END,
  DEFAULT_FOCUS_MINUTES,
  IDLE_SESSION,
  MINUTE_MS,
  PHASE,
  activeMs,
  breakMinutesFor,
  getSession,
  isRunning,
  remainingMs,
  setSession,
} from '../common/session.js';
import {
  PROFILE_KEY,
  applyFocus,
  displayName,
  getProfile,
  setProfile,
  stageLabel,
} from '../common/progress.js';
import { iconPaths } from '../common/sprite.js';
// Imported for its side effect: it registers one message listener and nothing
// else. Nothing in this file calls into it, and it imports nothing from the
// timer — so however badly the ask service behaves, the session state machine
// below cannot notice. See src/background/ask-relay.js for why it lives here at
// all rather than in the content script.
import './ask-relay.js';

const BADGE_COLORS = {
  [PHASE.FOCUS]: '#3f9e7c',
  [PHASE.BREAK]: '#5b8dd6',
};

// ---------------------------------------------------------------- transitions

async function startSession({ phase, minutes }) {
  const previous = await getSession();
  const durationMs = minutes * MINUTE_MS;

  const session = {
    ...previous,
    phase,
    durationMs,
    endsAt: Date.now() + durationMs,
    lastOutcome: null, // starting anything clears the celebration card
    idleMs: 0,
    idleSince: null,
  };

  await setSession(session);
  await api.alarms.clear(ALARM_SESSION_END);
  await api.alarms.create(ALARM_SESSION_END, { when: session.endsAt });
  // The end alarm drives correctness; this one only repaints the badge.
  await api.alarms.create(ALARM_BADGE_TICK, { periodInMinutes: 1 });
  await syncBadge(session);
  // Sites are gated while focusing only — breaks are yours.
  await (phase === PHASE.FOCUS ? enableBlocking() : disableBlocking());
  return session;
}

async function stopSession() {
  const session = { ...(await getSession()), phase: PHASE.IDLE, endsAt: null, durationMs: null, lastOutcome: null };
  await setSession(session);
  await clearAlarms();
  await syncBadge(session);
  await disableBlocking();
  return session;
}

async function completeSession() {
  const previous = await getSession();
  if (!isRunning(previous)) return previous; // stale alarm, nothing to finish

  const finishedPhase = previous.phase;
  const completedFocus = finishedPhase === PHASE.FOCUS;
  const finishedAt = Date.now();

  // Only completed focus counts, and only the part you were actually here for.
  // Whole minutes only, so a session can never bank a fraction it didn't earn.
  const bankedMinutes = completedFocus
    ? Math.floor(activeMs(previous, finishedAt) / MINUTE_MS)
    : 0;

  let grewTo = null;
  let milestoneHours = null;
  if (bankedMinutes > 0) {
    const result = applyFocus(await getProfile(), bankedMinutes, finishedAt);
    await setProfile(result.profile);
    grewTo = result.grewTo;
    milestoneHours = result.milestoneHours;
  }

  const session = {
    ...previous,
    phase: PHASE.IDLE,
    endsAt: null,
    durationMs: null,
    round: completedFocus ? previous.round + 1 : previous.round,
    idleMs: 0,
    idleSince: null,
    lastOutcome: {
      phase: finishedPhase,
      durationMs: previous.durationMs,
      finishedAt,
      bankedMinutes,
      grewTo,
      milestoneHours,
    },
  };

  await setSession(session);
  await clearAlarms();
  await syncBadge(session);
  await disableBlocking();
  await notifyComplete(session);
  return session;
}

async function clearAlarms() {
  await api.alarms.clear(ALARM_SESSION_END);
  await api.alarms.clear(ALARM_BADGE_TICK);
}

/** Drop the celebration card without starting anything ("Skip" in the popup). */
async function dismissOutcome() {
  const session = { ...(await getSession()), lastOutcome: null };
  await setSession(session);
  return session;
}

// ------------------------------------------------------------------- feedback

/**
 * The toolbar icon follows the creature. manifest.json can only name static
 * paths, so it ships the default; this is the only way the icon can ever show
 * what the user actually chose.
 */
async function syncIcon(species) {
  try {
    await api.action.setIcon({ path: iconPaths(species) });
  } catch {
    // Not worth failing a session transition over a picture.
  }
}

async function syncBadge(session) {
  if (!isRunning(session)) {
    await api.action.setBadgeText({ text: '' });
    return;
  }
  // Minutes left, rounded up, so the badge shows "1" through the final minute.
  const minutesLeft = Math.ceil(remainingMs(session) / MINUTE_MS);
  await api.action.setBadgeText({ text: String(minutesLeft) });
  await api.action.setBadgeBackgroundColor({ color: BADGE_COLORS[session.phase] });
}

/**
 * One notification per session, so the biggest news wins: growing up beats an
 * hours milestone, which beats the ordinary well-done.
 */
async function notifyComplete(session) {
  const outcome = session.lastOutcome;
  const finishedFocus = outcome?.phase === PHASE.FOCUS;
  const breakMinutes = breakMinutesFor(session.round);
  const profile = await getProfile();
  const name = displayName(profile);

  let title;
  let message;

  if (outcome?.grewTo != null) {
    title = `${name} grew up!`;
    message = `All that focus paid off — say hello to your ${stageLabel(outcome.grewTo).toLowerCase()}.`;
  } else if (outcome?.milestoneHours != null) {
    const hours = outcome.milestoneHours;
    title = `${hours} ${hours === 1 ? 'hour' : 'hours'} together!`;
    message = `That's how long you and ${name} have studied side by side.`;
  } else if (finishedFocus) {
    title = 'Nice work!';
    message = `Focus session done. Ready for a ${breakMinutes} min break?`;
  } else {
    title = 'Break over';
    message = `${name} is ready when you are.`;
  }

  await api.notifications.create({
    type: 'basic',
    iconUrl: iconPaths(profile.species)[128],
    title,
    message,
  });
}

// ------------------------------------------------------------------- wiring up

/**
 * A reload, update, or browser restart kills any in-flight alarm, so we never
 * come back mid-session. Dynamic blocking rules, however, *do* survive all
 * three — without this they'd stay up forever after an interrupted session,
 * locking the user out of their sites with no timer running to release them.
 */
async function recoverFromRestart() {
  const stored = await getSession();
  if (isRunning(stored)) {
    await setSession({ ...IDLE_SESSION, round: stored.round });
  }
  await clearAlarms();
  await syncBadge(IDLE_SESSION);
  await disableBlocking();
  await syncIcon((await getProfile()).species);
}

// Picking a new creature has to reach the toolbar too — the options page only
// writes the profile, and this is what turns that into a new icon.
api.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !changes[PROFILE_KEY]) return;
  const { oldValue, newValue } = changes[PROFILE_KEY];
  if (newValue?.species && newValue.species !== oldValue?.species) {
    await syncIcon(newValue.species);
  }
});

api.runtime.onInstalled.addListener(recoverFromRestart);
api.runtime.onStartup.addListener(recoverFromRestart);

// Idle detection: a timer left running while you're away must not earn growth
// (DESIGN.md sec.4). We only record the away stretches here; activeMs() in
// session.js subtracts them when the session is banked.
const IDLE_THRESHOLD_SECONDS = 60;

api.idle.setDetectionInterval(IDLE_THRESHOLD_SECONDS);

api.idle.onStateChanged.addListener(async (state) => {
  const session = await getSession();
  // Breaks are meant to be spent away from the machine, so only focus counts.
  if (session.phase !== PHASE.FOCUS) return;

  const now = Date.now();
  if (state === 'active') {
    if (session.idleSince) {
      await setSession({
        ...session,
        idleMs: session.idleMs + (now - session.idleSince),
        idleSince: null,
      });
    }
  } else if (!session.idleSince) {
    // 'idle' or 'locked' — either way, nobody's studying.
    await setSession({ ...session, idleSince: now });
  }
});

api.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_SESSION_END) {
    await completeSession();
  } else if (alarm.name === ALARM_BADGE_TICK) {
    await syncBadge(await getSession());
  }
});

api.commands.onCommand.addListener(async (command) => {
  if (command !== 'start-focus') return;
  const session = await getSession();
  // The shortcut starts focus; it deliberately can't cancel one by accident.
  if (!isRunning(session)) {
    await startSession({ phase: PHASE.FOCUS, minutes: DEFAULT_FOCUS_MINUTES });
  }
});

api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const handlers = {
    GET_STATE: () => getSession(),
    START: () => startSession({ phase: message.phase, minutes: message.minutes }),
    STOP: () => stopSession(),
    DISMISS_OUTCOME: () => dismissOutcome(),
  };

  const handler = handlers[message?.type];
  if (!handler) return false;

  handler().then(sendResponse);
  return true; // keep the channel open for the async reply
});
