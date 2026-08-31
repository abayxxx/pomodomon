// Growth, streaks and the sanitiser. These are the numbers a user watches for
// months, so the rules that move them are the ones worth pinning down.

import './stub-api.js';

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_PROFILE,
  MILESTONE_HOURS,
  applyFocus,
  currentStreak,
  dayKey,
  daysBetween,
  displayName,
  formatDuration,
  isNeglected,
  milestoneCrossed,
  normaliseName,
  sanitiseProfile,
  stageFor,
} from '../src/common/progress.js';

const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();
const fresh = () => ({ ...DEFAULT_PROFILE, history: {}, journey: [] });

// --- the species field -------------------------------------------------------

test('a profile written before species existed gets the default', () => {
  const old = { petName: 'Mochi', totalFocusMinutes: 90, stage: 0 };
  assert.equal(sanitiseProfile(old).species, 'sprout');
});

test('a chosen species survives a round trip, a bogus one does not', () => {
  assert.equal(sanitiseProfile({ species: 'wisp' }).species, 'wisp');
  assert.equal(sanitiseProfile({ species: 'dragonzord' }).species, 'sprout');
});

test('switching species keeps every earned number', () => {
  let profile = fresh();
  profile = applyFocus(profile, 40, at(2026, 3, 1)).profile;
  const switched = sanitiseProfile({ ...profile, species: 'bolt' });
  assert.equal(switched.species, 'bolt');
  assert.equal(switched.totalFocusMinutes, 40);
  assert.equal(switched.sessionsCompleted, 1);
  assert.equal(switched.streak, 1);
});

// --- sanitising --------------------------------------------------------------

test('storage garbage renders as defaults rather than NaN', () => {
  const profile = sanitiseProfile({
    petName: 42,
    totalFocusMinutes: 'lots',
    sessionsCompleted: -3,
    stage: 99,
    history: { 'not-a-day': 10, '2026-03-01': 25, '2026-03-02': 0 },
    journey: 'nope',
    streak: null,
  });
  assert.equal(profile.petName, null);
  assert.equal(profile.totalFocusMinutes, 0);
  assert.equal(profile.sessionsCompleted, 0);
  // Clamped to a stage that actually has sprites on the sheet.
  assert.equal(profile.stage, 2);
  assert.deepEqual(profile.history, { '2026-03-01': 25 });
  assert.deepEqual(profile.journey, []);
});

test('best streak is never below the run in progress', () => {
  assert.equal(sanitiseProfile({ streak: 9, bestStreak: 2 }).bestStreak, 9);
});

// --- growth ------------------------------------------------------------------

test('stages are earned at their thresholds, not before', () => {
  assert.equal(stageFor(0).id, 0);
  assert.equal(stageFor(299).id, 0);
  assert.equal(stageFor(300).id, 1);
  assert.equal(stageFor(1199).id, 1);
  assert.equal(stageFor(1200).id, 2);
});

test('a session that banks nothing changes nothing', () => {
  const profile = fresh();
  for (const minutes of [0, -5, NaN, undefined]) {
    const result = applyFocus(profile, minutes);
    assert.equal(result.profile, profile);
    assert.equal(result.grewTo, null);
  }
});

test('growing up is reported once, on the session that crosses the line', () => {
  let profile = fresh();
  profile = applyFocus(profile, 299, at(2026, 3, 1)).profile;
  const crossing = applyFocus(profile, 1, at(2026, 3, 2));
  assert.equal(crossing.grewTo, 1);
  assert.equal(applyFocus(crossing.profile, 10, at(2026, 3, 3)).grewTo, null);
});

test('the journey records the hatch date and every stage after it', () => {
  let profile = fresh();
  profile = applyFocus(profile, 10, at(2026, 3, 1)).profile;
  assert.equal(profile.journey.length, 1, 'first session is the hatch');
  profile = applyFocus(profile, 300, at(2026, 3, 2)).profile;
  assert.equal(profile.journey.length, 2);
  assert.equal(profile.journey[1].stage, 1);
});

// --- streaks -----------------------------------------------------------------

test('a run continues across consecutive days and restarts after a gap', () => {
  let profile = fresh();
  profile = applyFocus(profile, 25, at(2026, 3, 1)).profile;
  assert.equal(profile.streak, 1);
  profile = applyFocus(profile, 25, at(2026, 3, 2)).profile;
  assert.equal(profile.streak, 2);
  // Two sessions in one day is still one day of the habit.
  profile = applyFocus(profile, 25, at(2026, 3, 2, 20)).profile;
  assert.equal(profile.streak, 2);
  profile = applyFocus(profile, 25, at(2026, 3, 5)).profile;
  assert.equal(profile.streak, 1);
  assert.equal(profile.bestStreak, 2);
});

test('a run survives today and yesterday, and is over the day after', () => {
  const profile = applyFocus(fresh(), 25, at(2026, 3, 10)).profile;
  assert.equal(currentStreak(profile, at(2026, 3, 10, 23)), 1);
  assert.equal(currentStreak(profile, at(2026, 3, 11, 9)), 1);
  assert.equal(currentStreak(profile, at(2026, 3, 12, 9)), 0);
});

test('a pet with no history is never neglected', () => {
  assert.equal(isNeglected(fresh()), false);
  const profile = applyFocus(fresh(), 25, at(2026, 3, 10)).profile;
  assert.equal(isNeglected(profile, at(2026, 3, 10, 22)), false);
  assert.equal(isNeglected(profile, at(2026, 3, 11, 9)), true);
});

test('day keys and gaps are local, so DST cannot skew a streak', () => {
  assert.equal(dayKey(new Date(2026, 2, 5)), '2026-03-05');
  assert.equal(daysBetween('2026-03-05', '2026-03-06'), 1);
  assert.equal(daysBetween('2026-02-28', '2026-03-01'), 1, '2026 is not a leap year');
});

// --- milestones and copy -----------------------------------------------------

test('a milestone fires on the crossing session only', () => {
  assert.equal(milestoneCrossed(59, 60), 1);
  assert.equal(milestoneCrossed(60, 70), null);
  assert.equal(milestoneCrossed(0, 100_000), MILESTONE_HOURS[0], 'the first one crossed wins');
});

test('names are trimmed and capped, and an empty one clears', () => {
  assert.equal(normaliseName('  Mo   chi  '), 'Mo chi');
  assert.equal(normaliseName('   '), null);
  assert.equal(normaliseName('x'.repeat(50)).length, 20);
  assert.equal(displayName({ petName: null }), 'Your buddy');
  assert.equal(displayName({ petName: 'Mochi' }), 'Mochi');
});

test('durations read the way a person would say them', () => {
  assert.equal(formatDuration(45), '45m');
  assert.equal(formatDuration(60), '1h');
  assert.equal(formatDuration(135), '2h 15m');
});
