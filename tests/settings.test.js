// Display preferences, kept apart from the profile so a UI toggle can never
// touch earned history.

import './stub-api.js';

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_PET_SIZE,
  DEFAULT_SETTINGS,
  PET_SIZES,
  clampPosition,
  petScale,
  sanitiseSettings,
} from '../src/common/settings.js';
import { FRAME_PX } from '../src/common/sprite.js';

test('every offered size is a whole multiple of the source art', () => {
  // The art is a 32px drawing doubled onto the sheet. At a fractional multiple
  // some source pixels land 2 wide and others 3, which is plainly visible.
  for (const size of PET_SIZES) {
    const scale = size.px / FRAME_PX;
    assert.equal((scale * 2) % 1, 0, `${size.id} (${size.px}px) is not a clean multiple`);
  }
});

test('an unknown size falls back rather than rendering at zero', () => {
  assert.equal(petScale('enormous'), petScale(DEFAULT_PET_SIZE));
  assert.equal(petScale(undefined), petScale(DEFAULT_PET_SIZE));
});

test('storage garbage becomes usable settings', () => {
  const settings = sanitiseSettings({ petHidden: 'yes', petSize: 'huge', petPosition: 'over there' });
  assert.equal(settings.petHidden, false);
  assert.equal(settings.petSize, DEFAULT_PET_SIZE);
  assert.equal(settings.petPosition, null);
  assert.equal(sanitiseSettings(null).petSize, DEFAULT_PET_SIZE);
});

test('old Ask preferences cannot hide the reading menu', () => {
  assert.equal('askEnabled' in DEFAULT_SETTINGS, false);
  for (const askEnabled of [false, true]) {
    const settings = sanitiseSettings({ askEnabled, petSize: 'large' });
    assert.equal('askEnabled' in settings, false);
    assert.equal(settings.petSize, 'large');
  }
});

test('a position off the edge is pulled back into view', () => {
  // A pet parked off screen is unreachable — including its hide button.
  const viewport = { width: 800, height: 600 };
  const clamped = clampPosition({ right: 5000, bottom: 5000 }, viewport, 64);
  assert.deepEqual(clamped, { right: 736, bottom: 536 });
});

test('a window smaller than the pet still yields a reachable position', () => {
  assert.deepEqual(clampPosition({ right: 40, bottom: 40 }, { width: 30, height: 30 }, 64), {
    right: 0,
    bottom: 0,
  });
});

test('no stored position means the default corner', () => {
  assert.equal(clampPosition(null, { width: 800, height: 600 }, 64), null);
});
