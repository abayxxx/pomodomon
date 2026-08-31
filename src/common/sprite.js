// Where a pet's frames live on its sheet.
//
// The layout is produced by tools/make_sprites.py and consumed by three
// surfaces (the corner overlay, the popup, the block page). Nothing links
// Python to JS, so this is the single place the geometry is written down — if
// a sheet's shape changes, it changes here and nowhere else.
//
// Every species shares this geometry exactly; only the file differs. That is
// what lets the popup, the overlay and the block page swap creature without
// knowing anything about creatures.

import { api } from './api.js';
import { sanitiseSpecies } from './species.js';

export const FRAME_PX = 64;
export const FRAMES = 8;
export const STAGE_COUNT = 3;

/** Row order within a stage; mirrors ANIMATION_NAMES in make_sprites.py. */
export const ROW = {
  idle: 0,
  study: 1,
  celebrate: 2,
  sad: 3,
  sleep: 4,
  // Hover reactions
  wave: 5,
  doodle: 6,
  sip: 7,
  stretch: 8,
  peek: 9,
  bounce: 10,
  think: 11,
  wobble: 12,
  shake: 13,
  nap: 14,
  cheer: 15,
  spin: 16,
};
export const ROWS_PER_STAGE = Object.keys(ROW).length;

export const SHEET_W = FRAME_PX * FRAMES;
export const SHEET_H = FRAME_PX * ROWS_PER_STAGE * STAGE_COUNT;

/** How fast each state plays. Sulking is slow; celebrating is not. */
export const SPEED = {
  idle: '1.6s',
  study: '1s',
  celebrate: '0.6s',
  sad: '2.4s',
  sleep: '2.8s',
  wave: '0.7s',
  doodle: '1.2s',
  sip: '1.4s',
  stretch: '1.6s',
  peek: '1.5s',
  bounce: '0.75s',
  think: '1.8s',
  wobble: '0.9s',
  shake: '0.5s',
  nap: '3s',
  cheer: '1s',
  spin: '0.9s',
};

/** Rows are stage-major, so growing up is an offset of one animation set. */
export function rowFor(stage, state) {
  const safeStage = Math.min(Math.max(stage ?? 0, 0), STAGE_COUNT - 1);
  return safeStage * ROWS_PER_STAGE + (ROW[state] ?? ROW.idle);
}

/**
 * One sheet per creature rather than one shared one: five stacked would be
 * 512x16320, and every page would download four creatures nobody asked for.
 */
export function sheetUrl(species) {
  return api.runtime.getURL(`assets/pets/${sanitiseSpecies(species)}-sheet.png`);
}

/** The runtime toolbar icon set for a creature, for chrome.action.setIcon. */
export function iconPaths(species) {
  const id = sanitiseSpecies(species);
  return Object.fromEntries(
    [16, 32, 48, 128].map((size) => [size, api.runtime.getURL(`assets/pets/${id}-${size}.png`)]),
  );
}

/**
 * Point an element at one frame of the sheet. Used as-is by the popup and block
 * page for a still portrait; the overlay adds a CSS animation on top to walk
 * the frames.
 *
 * `scale` renders the pet larger — the whole sheet scales with it, so the frame
 * offset has to scale too or the element shows the wrong part of the sheet.
 *
 * `species` picks the sheet; anything unrecognised falls back to the default,
 * so a profile from a future version can never point at a file that isn't there.
 */
export function paintSprite(element, stage, state, scale = 1, species) {
  element.style.backgroundImage = `url("${sheetUrl(species)}")`;
  element.style.backgroundSize = `${SHEET_W * scale}px ${SHEET_H * scale}px`;
  element.style.backgroundPositionY = `-${rowFor(stage, state) * FRAME_PX * scale}px`;
}

/**
 * The animation walks the sheet by its own width, so a page showing the pet at
 * 1.5x needs a different rule from one showing it at 2x. The name carries the
 * scale, or a second size on the same page would silently redefine the first.
 * (Dots aren't valid in a CSS identifier.)
 */
export function keyframesName(scale = 1) {
  return `pomodomon-play-${String(scale).replace('.', '_')}`;
}

/**
 * The rule that walks a row's frames. `steps()` is what makes it snap frame to
 * frame — without it the sheet glides and you see two frames at once.
 *
 * Returned as text rather than written to a stylesheet because the overlay
 * needs it inside its shadow root, where a document-level rule can't reach.
 */
export function spriteKeyframes(scale = 1) {
  return `@keyframes ${keyframesName(scale)} {
    from { background-position-x: 0; }
    to { background-position-x: -${SHEET_W * scale}px; }
  }`;
}

/** Add the keyframes to a document once per scale. */
export function installKeyframes(doc, scale = 1) {
  const id = keyframesName(scale);
  if (doc.getElementById(id)) return;
  const style = doc.createElement('style');
  style.id = id;
  style.textContent = spriteKeyframes(scale);
  doc.head.append(style);
}

/** Like paintSprite, but the row plays instead of holding one frame. */
export function animateSprite(element, stage, state, scale = 1, species) {
  paintSprite(element, stage, state, scale, species);
  const speed = SPEED[state] ?? '1s';
  element.style.animation = `${keyframesName(scale)} ${speed} steps(${FRAMES}) infinite`;
}
