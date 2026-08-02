// Session state shared by the service worker and the popup.
//
// The service worker owns every transition; the popup only reads state and
// sends messages. State lives in storage rather than in a worker variable
// because an MV3 service worker is torn down whenever it goes idle — the
// alarm plus this record are what survive.

import { api } from "./api.js";
import { toCount, toEnum, toNumber, toTimestamp } from "./sanitise.js";

export const PHASE = {
  IDLE: "idle",
  FOCUS: "focus",
  BREAK: "break",
};

export const MINUTE_MS = 60_000;

export const FOCUS_CHOICES_MINUTES = [15, 25, 50];
export const DEFAULT_FOCUS_MINUTES = 25;
export const SHORT_BREAK_MINUTES = 5;
export const LONG_BREAK_MINUTES = 15;
export const ROUNDS_PER_LONG_BREAK = 4;

export const SESSION_KEY = "session";

export const ALARM_SESSION_END = "session-end";
export const ALARM_BADGE_TICK = "badge-tick";

/**
 * `round` counts completed focus sessions, so every 4th break is a long one.
 * `lastOutcome` is the just-finished session the popup celebrates; it stays set
 * until the user starts something else or dismisses it (sessions never
 * auto-chain — finishing always waits for a click).
 */
export const IDLE_SESSION = Object.freeze({
  phase: PHASE.IDLE,
  endsAt: null,
  durationMs: null,
  round: 0,
  lastOutcome: null,
  /**
   * Time the machine sat idle during this session, subtracted from what gets
   * banked — walking away with the timer running must not count as focus
   * (DESIGN.md sec.4). `idleSince` is the open interval, if we're away now.
   */
  idleMs: 0,
  idleSince: null,
});

export function isRunning(session) {
  return session.phase !== PHASE.IDLE;
}

export function remainingMs(session, now = Date.now()) {
  if (!isRunning(session) || session.endsAt == null) return 0;
  return Math.max(0, session.endsAt - now);
}

/** mm:ss, rounding up so a fresh 25 min session reads 25:00 rather than 24:59. */
export function formatClock(ms) {
  const totalSeconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/**
 * How much of a session was actually spent at the machine: its length minus
 * every idle stretch, including one still open right now. This is what gets
 * banked — never the wall-clock duration.
 */
export function activeMs(session, now = Date.now()) {
  const openIdle = session.idleSince ? now - session.idleSince : 0;
  const idle = (session.idleMs ?? 0) + openIdle;
  return Math.max(0, (session.durationMs ?? 0) - idle);
}

/** Length of the break earned by finishing focus session number `round`. */
export function breakMinutesFor(round) {
  const isLongBreak = round > 0 && round % ROUNDS_PER_LONG_BREAK === 0;
  return isLongBreak ? LONG_BREAK_MINUTES : SHORT_BREAK_MINUTES;
}

/**
 * Make a stored session safe to act on. A half-written or hand-edited record
 * must never leave the timer in a state the UI can't render.
 */
export function sanitiseSession(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const phase = toEnum(
    source.phase,
    [PHASE.IDLE, PHASE.FOCUS, PHASE.BREAK],
    PHASE.IDLE,
  );
  const endsAt = toTimestamp(source.endsAt);

  // A running phase with no end time has no way to finish; treat it as idle
  // rather than showing a clock that never moves.
  const running = phase !== PHASE.IDLE && endsAt !== null;

  const outcome = source.lastOutcome;
  const lastOutcome =
    outcome && typeof outcome === "object" && toTimestamp(outcome.finishedAt)
      ? {
          phase: toEnum(outcome.phase, [PHASE.FOCUS, PHASE.BREAK], PHASE.FOCUS),
          durationMs: toCount(outcome.durationMs),
          finishedAt: toTimestamp(outcome.finishedAt),
          bankedMinutes: toCount(outcome.bankedMinutes),
          grewTo: outcome.grewTo == null ? null : toCount(outcome.grewTo),
          milestoneHours:
            outcome.milestoneHours == null
              ? null
              : toCount(outcome.milestoneHours),
        }
      : null;

  return {
    phase: running ? phase : PHASE.IDLE,
    endsAt: running ? endsAt : null,
    durationMs: running ? toCount(source.durationMs) : null,
    round: toCount(source.round),
    lastOutcome,
    idleMs: toNumber(source.idleMs, { min: 0 }),
    idleSince: toTimestamp(source.idleSince),
  };
}

export async function getSession() {
  const stored = await api.storage.local.get(SESSION_KEY);
  return sanitiseSession(stored[SESSION_KEY]);
}

export async function setSession(session) {
  await api.storage.local.set({ [SESSION_KEY]: session });
  return session;
}
