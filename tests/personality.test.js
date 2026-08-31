// What the pet says and does when you say hello. The rule worth protecting is
// that it stays in character mid-session: it's working too.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FOCUS_LINES,
  HOVER_ANIMATIONS,
  LINES,
  NEGLECTED_LINES,
  pickHoverAnimation,
  pickLine,
  pickReaction,
} from '../src/common/personality.js';
import { ROW } from '../src/common/sprite.js';

// A generator that walks 0..1 deterministically, so "random" picks are testable.
const cycle = (...values) => {
  let i = 0;
  return () => values[i++ % values.length];
};

test('every hover animation exists as a row on the sheet', () => {
  for (const name of HOVER_ANIMATIONS) {
    assert.ok(name in ROW, `${name} has no row in sprite.js`);
  }
});

test('every hover animation has lines to say', () => {
  for (const name of HOVER_ANIMATIONS) {
    assert.ok(LINES[name]?.length > 0, `${name} has no dialogue`);
  }
});

test('a reaction is never the one just played', () => {
  for (const previous of HOVER_ANIMATIONS) {
    for (const r of [0, 0.25, 0.5, 0.75, 0.999]) {
      assert.notEqual(pickHoverAnimation(previous, () => r), previous);
    }
  }
});

test('an unknown previous animation still yields a valid one', () => {
  assert.ok(HOVER_ANIMATIONS.includes(pickHoverAnimation('nonsense', () => 0.5)));
  assert.ok(HOVER_ANIMATIONS.includes(pickHoverAnimation(null, () => 0)));
});

test('mid-session the pet does not look up from its book', () => {
  // Breaking off to wave or drink tea while the timer runs undercuts the whole
  // premise of studying *with* you.
  assert.equal(pickReaction({ focusing: true }, null, () => 0.5), null);
  assert.notEqual(pickReaction({ focusing: false }, null, () => 0.5), null);
});

test('mood beats animation when choosing a line', () => {
  const focusLine = pickLine('wave', { focusing: true }, () => 0);
  assert.ok(FOCUS_LINES.includes(focusLine));

  const missedYou = pickLine('wave', { neglected: true }, () => 0);
  assert.ok(NEGLECTED_LINES.includes(missedYou));

  // Focusing outranks neglect: it is talking about the work in front of it.
  assert.ok(FOCUS_LINES.includes(pickLine('wave', { focusing: true, neglected: true }, () => 0)));
});

test('a line for a null animation still comes back', () => {
  // pickReaction returns null mid-session, and pickLine is called with it.
  assert.ok(typeof pickLine(null, {}, () => 0) === 'string');
  assert.ok(LINES.wave.includes(pickLine('made-up', {}, () => 0)));
});

test('picking walks the whole list rather than favouring one end', () => {
  const random = cycle(0, 0.999);
  const first = pickLine('wave', {}, random);
  const last = pickLine('wave', {}, random);
  assert.equal(first, LINES.wave[0]);
  assert.equal(last, LINES.wave[LINES.wave.length - 1]);
});
