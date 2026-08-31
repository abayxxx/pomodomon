// The five creatures, as the extension knows them.
//
// Mirrors the registry in tools/species.py — same ids, same order. Nothing
// links Python to JS, so the two lists are kept in step by hand and guarded by
// a test that reads both files.
//
// What lives here is only what the UI needs: an id to store, a name to show,
// and a line to describe it by. Everything about how a creature *looks* is
// baked into its sheet at build time.

import { toEnum } from './sanitise.js';

/**
 * Order matters twice over: it's the order the picker shows them in, and
 * `sprout` must stay first because it's the default every profile without a
 * species falls back to — including every profile that existed before this
 * feature did.
 */
export const SPECIES = Object.freeze([
  {
    id: 'sprout',
    label: 'Sprout',
    blurb: 'A soft green thing that likes books and quiet afternoons.',
  },
  {
    id: 'ember',
    label: 'Ember',
    blurb: 'A small dragon. Hoards bookmarks instead of gold.',
  },
  {
    id: 'volt',
    label: 'Volt',
    blurb: 'All ears and enthusiasm. Sparks when it gets excited.',
  },
  {
    id: 'wisp',
    label: 'Wisp',
    blurb: 'Drifts a little above everything. Very calm, slightly translucent.',
  },
  {
    id: 'bolt',
    label: 'Bolt',
    blurb: 'A small study machine. Runs a clean, quiet loop.',
  },
]);

export const SPECIES_IDS = Object.freeze(SPECIES.map((species) => species.id));

export const DEFAULT_SPECIES = SPECIES_IDS[0];

/** An id that has art on disk, or the default. */
export function sanitiseSpecies(value) {
  return toEnum(value, SPECIES_IDS, DEFAULT_SPECIES);
}

export function speciesFor(id) {
  return SPECIES.find((species) => species.id === id) ?? SPECIES[0];
}

/** What to call it in copy when the pet has no name of its own yet. */
export function speciesLabel(id) {
  return speciesFor(id).label;
}
