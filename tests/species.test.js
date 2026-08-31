// The registry exists twice — once in Python for the art pipeline, once in JS
// for the UI — because nothing links the two languages. These tests are what
// keeps them honest, and what catches a creature that was added to one side and
// forgotten on the other.

import './stub-api.js';

import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import test from 'node:test';

import {
  DEFAULT_SPECIES,
  SPECIES,
  SPECIES_IDS,
  sanitiseSpecies,
  speciesFor,
  speciesLabel,
} from '../src/common/species.js';
import { SHEET_H, SHEET_W, iconPaths, sheetUrl } from '../src/common/sprite.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The ids and labels tools/species.py declares, in the order it declares them. */
function pythonRegistry() {
  const source = readFileSync(join(ROOT, 'tools/species.py'), 'utf8');
  // Matches the `SPECIES = [SPROUT, EMBER, ...]` line, then resolves each
  // constant back to the id string in its own Species(...) call.
  const list = source.match(/^SPECIES = \[([^\]]+)\]/m);
  assert.ok(list, 'tools/species.py must declare a SPECIES list');

  return list[1].split(',').map((name) => {
    const constant = name.trim();
    const decl = source.match(
      new RegExp(`^${constant} = Species\\(\\s*\\n?\\s*"([^"]+)", "([^"]+)",\\s*\\n\\s*"([^"]+)"`, 'm'),
    );
    assert.ok(decl, `tools/species.py: could not read the id/label for ${constant}`);
    return { id: decl[1], label: decl[2], blurb: decl[3] };
  });
}

test('the JS and Python registries agree, in the same order', () => {
  assert.deepEqual(SPECIES.map((s) => ({ id: s.id, label: s.label, blurb: s.blurb })), pythonRegistry());
});

test('sprout stays first, because every old profile falls back to it', () => {
  assert.equal(SPECIES_IDS[0], 'sprout');
  assert.equal(DEFAULT_SPECIES, 'sprout');
});

test('there are five creatures and no duplicate ids', () => {
  assert.equal(SPECIES.length, 5);
  assert.equal(new Set(SPECIES_IDS).size, SPECIES.length);
});

test('every creature has a label and a blurb worth showing', () => {
  for (const species of SPECIES) {
    assert.match(species.id, /^[a-z]+$/, `${species.id}: ids are stored, keep them plain`);
    assert.ok(species.label.length > 0);
    assert.ok(species.blurb.length > 10, `${species.id}: the picker shows this`);
  }
});

test('an unknown species falls back rather than pointing at art that is not there', () => {
  for (const junk of ['nope', '', null, undefined, 42, {}, 'SPROUT']) {
    assert.equal(sanitiseSpecies(junk), DEFAULT_SPECIES);
  }
  assert.equal(sanitiseSpecies('wisp'), 'wisp');
});

test('lookups never return undefined, however bad the input', () => {
  assert.equal(speciesFor('bolt').label, 'Bolt');
  assert.equal(speciesFor('nope').id, DEFAULT_SPECIES);
  assert.equal(speciesLabel('nope'), 'Sprout');
});

test('every creature has a sheet and a full icon set on disk', () => {
  for (const id of SPECIES_IDS) {
    for (const file of [`${id}-sheet.png`, `${id}-16.png`, `${id}-32.png`, `${id}-48.png`, `${id}-128.png`]) {
      assert.ok(existsSync(join(ROOT, 'assets/pets', file)), `missing assets/pets/${file}`);
    }
  }
});

test('every sheet has exactly the geometry sprite.js assumes', () => {
  for (const id of SPECIES_IDS) {
    const png = readFileSync(join(ROOT, 'assets/pets', `${id}-sheet.png`));
    // IHDR width and height are the two big-endian uint32s at byte 16.
    assert.equal(png.readUInt32BE(16), SHEET_W, `${id}: sheet width`);
    assert.equal(png.readUInt32BE(20), SHEET_H, `${id}: sheet height`);
  }
});

test('sheet and icon urls point at the per-species files', () => {
  assert.match(sheetUrl('volt'), /assets\/pets\/volt-sheet\.png$/);
  assert.match(sheetUrl('nope'), /assets\/pets\/sprout-sheet\.png$/);
  assert.deepEqual(Object.keys(iconPaths('bolt')), ['16', '32', '48', '128']);
  assert.match(iconPaths('bolt')[128], /assets\/pets\/bolt-128\.png$/);
});

test('the manifest exposes the art and the registry to content scripts', () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, 'manifest.json'), 'utf8'));
  const resources = manifest.web_accessible_resources.flatMap((entry) => entry.resources);
  // pet.js imports species.js transitively through sprite.js, and paints the
  // sheet into a page. Both have to be reachable from the page's origin.
  assert.ok(resources.includes('src/common/species.js'));
  assert.ok(resources.includes('assets/pets/*.png'));
  assert.ok(resources.includes('assets/fonts/pixel.woff2'));
});
