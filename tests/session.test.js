// The timer's rules. The one that matters most is that walking away cannot
// earn growth — everything else here protects the UI from a half-written record.

import './stub-api.js';

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  IDLE_SESSION,
  MINUTE_MS,
  PHASE,
  ROUNDS_PER_LONG_BREAK,
  activeMs,
  breakMinutesFor,
  formatClock,
  isRunning,
  remainingMs,
  sanitiseSession,
} from '../src/common/session.js';

const running = (over = {}) => ({
  ...IDLE_SESSION,
  phase: PHASE.FOCUS,
  durationMs: 25 * MINUTE_MS,
  endsAt: 1_000_000,
  ...over,
});

test('idle time is subtracted from what a session banks', () => {
  const session = running({ idleMs: 5 * MINUTE_MS });
  assert.equal(activeMs(session) / MINUTE_MS, 20);
});

test('an idle stretch still open right now counts too', () => {
  const now = 500_000;
  const session = running({ idleMs: 0, idleSince: now - 3 * MINUTE_MS });
  assert.equal(activeMs(session, now) / MINUTE_MS, 22);
});

test('a session spent entirely away banks nothing, never a negative', () => {
  const session = running({ idleMs: 90 * MINUTE_MS });
  assert.equal(activeMs(session), 0);
});

test('every fourth break is a long one', () => {
  assert.equal(breakMinutesFor(0), 5, 'round 0 has finished nothing yet');
  assert.equal(breakMinutesFor(1), 5);
  assert.equal(breakMinutesFor(ROUNDS_PER_LONG_BREAK), 15);
  assert.equal(breakMinutesFor(ROUNDS_PER_LONG_BREAK * 2), 15);
});

test('a running phase with no end time is treated as idle', () => {
  // Otherwise the popup shows a clock that can never move.
  const broken = sanitiseSession({ phase: 'focus', endsAt: null, durationMs: 1 });
  assert.equal(broken.phase, PHASE.IDLE);
  assert.equal(broken.endsAt, null);
  assert.equal(isRunning(broken), false);
});

test('an unknown phase falls back to idle', () => {
  assert.equal(sanitiseSession({ phase: 'partying', endsAt: 5 }).phase, PHASE.IDLE);
});

test('an outcome without a finish time is dropped', () => {
  assert.equal(sanitiseSession({ lastOutcome: { phase: 'focus' } }).lastOutcome, null);
  const kept = sanitiseSession({ lastOutcome: { phase: 'focus', finishedAt: 123, bankedMinutes: 25 } });
  assert.equal(kept.lastOutcome.bankedMinutes, 25);
});

test('remaining time never goes negative once the alarm is late', () => {
  assert.equal(remainingMs(running({ endsAt: 100 }), 500), 0);
  assert.equal(remainingMs(IDLE_SESSION), 0);
});

test('the clock rounds up, so a fresh session reads 25:00', () => {
  assert.equal(formatClock(25 * MINUTE_MS), '25:00');
  assert.equal(formatClock(25 * MINUTE_MS - 1), '25:00');
  assert.equal(formatClock(59_001), '01:00');
  assert.equal(formatClock(0), '00:00');
});
