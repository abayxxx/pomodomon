// Sheet geometry. Every surface reads a frame out of a sheet by arithmetic, so
// an off-by-one here shows the wrong creature doing the wrong thing.

import './stub-api.js';

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import test from 'node:test';

import {
  FRAMES,
  FRAME_PX,
  ROW,
  ROWS_PER_STAGE,
  SHEET_H,
  SHEET_W,
  SPEED,
  STAGE_COUNT,
  keyframesName,
  rowFor,
  spriteKeyframes,
} from '../src/common/sprite.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('the row order matches ANIMATION_NAMES in make_sprites.py', () => {
  const source = readFileSync(join(ROOT, 'tools/make_sprites.py'), 'utf8');
  const block = source.match(/ANIMATION_NAMES = \[([\s\S]*?)\]/);
  assert.ok(block, 'make_sprites.py must declare ANIMATION_NAMES');
  const names = [...block[1].matchAll(/"([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(names, Object.keys(ROW), 'row order is load-bearing on both sides');
});

test('the declared sheet size is the product of its parts', () => {
  assert.equal(SHEET_W, FRAME_PX * FRAMES);
  assert.equal(SHEET_H, FRAME_PX * ROWS_PER_STAGE * STAGE_COUNT);
});

test('rows are stage-major, so growing up is one animation set along', () => {
  assert.equal(rowFor(0, 'idle'), 0);
  assert.equal(rowFor(1, 'idle'), ROWS_PER_STAGE);
  assert.equal(rowFor(2, 'study'), 2 * ROWS_PER_STAGE + ROW.study);
});

test('a stage or state off the sheet still lands on a real row', () => {
  // A profile can hold anything; the sheet cannot grow to match it.
  assert.equal(rowFor(99, 'idle'), (STAGE_COUNT - 1) * ROWS_PER_STAGE);
  assert.equal(rowFor(-1, 'idle'), 0);
  assert.equal(rowFor(0, 'moonwalk'), ROW.idle);
  assert.equal(rowFor(undefined, 'idle'), 0);
});

test('every animation has a speed, and every speed an animation', () => {
  assert.deepEqual(Object.keys(SPEED).sort(), Object.keys(ROW).sort());
});

test('a scaled keyframe name is a usable css identifier', () => {
  assert.equal(keyframesName(1.5), 'pomodomon-play-1_5');
  assert.doesNotMatch(keyframesName(1.5), /\./, 'dots are not valid in an identifier');
  assert.notEqual(keyframesName(1), keyframesName(2), 'two sizes must not collide');
});

test('the keyframes walk exactly one sheet width at the given scale', () => {
  assert.match(spriteKeyframes(2), new RegExp(`-${SHEET_W * 2}px`));
});
