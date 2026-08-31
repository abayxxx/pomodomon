// User preferences for the on-page pet — kept apart from the profile, which is
// the pet's earned history and should never be touched by a UI toggle.

import { api } from './api.js';
import { toBool, toNumber } from './sanitise.js';
import { FRAME_PX } from './sprite.js';

export const SETTINGS_KEY = 'settings';

/**
 * Overlay sizes. The art is a 32px drawing, so only whole multiples of it stay
 * crisp — at 80px some source pixels would land 2 wide and others 3, which is
 * plainly visible on pixel art. Each of these is an exact multiple.
 */
export const PET_SIZES = [
  { id: 'small', label: 'Small', px: FRAME_PX },
  { id: 'medium', label: 'Medium', px: FRAME_PX * 1.5 },
  { id: 'large', label: 'Large', px: FRAME_PX * 2 },
];

export const DEFAULT_PET_SIZE = 'small';

/** The multiplier to draw the sheet at for a given size id. */
export function petScale(id) {
  const size = PET_SIZES.find((entry) => entry.id === id) ?? PET_SIZES[0];
  return size.px / FRAME_PX;
}

export const DEFAULT_SETTINGS = Object.freeze({
  /** Set by the pet's own hide button; the popup offers the way back. */
  petHidden: false,
  /**
   * Where the pet was dragged to, as a distance from the bottom-right corner in
   * px. Null means the default corner. Stored as an offset from that corner so
   * the pet keeps its relationship to it when the window is resized.
   */
  petPosition: null,
  /** One of PET_SIZES; how large the on-page pet is drawn. */
  petSize: DEFAULT_PET_SIZE,
  /**
   * Whether selecting text offers to ask your buddy about it.
   *
   * Off until asked for, and it must stay that way. Every other feature is
   * inert until you start a session; this one reacts to ordinary reading, so
   * turning it on by default would change how every page behaves for someone
   * who only ever wanted a timer.
   */
  askEnabled: false,
});

export function sanitiseSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const position = source.petPosition;
  const sizes = PET_SIZES.map((entry) => entry.id);
  return {
    petHidden: toBool(source.petHidden),
    // Absent on every profile written before the feature existed, and toBool
    // defaults to false — so an upgrade never silently switches it on.
    askEnabled: toBool(source.askEnabled),
    petSize: sizes.includes(source.petSize) ? source.petSize : DEFAULT_PET_SIZE,
    // A position that isn't two numbers is no position; clampPosition then
    // falls back to the default corner.
    petPosition:
      position && typeof position === 'object'
        ? { right: toNumber(position.right, { min: 0 }), bottom: toNumber(position.bottom, { min: 0 }) }
        : null,
  };
}

export async function getSettings() {
  const stored = await api.storage.local.get(SETTINGS_KEY);
  return sanitiseSettings(stored[SETTINGS_KEY]);
}

export async function setSettings(settings) {
  await api.storage.local.set({ [SETTINGS_KEY]: settings });
  return settings;
}

export async function updateSettings(patch) {
  return setSettings({ ...(await getSettings()), ...patch });
}

/**
 * Keep a dragged position on screen. A window can shrink between visits, and a
 * pet parked off the edge would be unreachable — including its hide button.
 */
export function clampPosition(position, viewport, size) {
  if (!position) return null;
  const maxRight = Math.max(0, viewport.width - size);
  const maxBottom = Math.max(0, viewport.height - size);
  return {
    right: Math.min(Math.max(position.right, 0), maxRight),
    bottom: Math.min(Math.max(position.bottom, 0), maxBottom),
  };
}
