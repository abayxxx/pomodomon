// Does the extension actually hold together?
//
// None of this is logic — it's the wiring that only fails once the browser
// loads the thing: a manifest naming a file that isn't there, an import path
// that drifted during a refactor, a getElementById for markup nobody added.
// Cheap to check here, tedious to find by reloading chrome://extensions.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(ROOT, 'manifest.json'), 'utf8'));

const read = (path) => readFileSync(join(ROOT, path), 'utf8');

function walk(dir, out = []) {
  for (const entry of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${entry}`;
    if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, out);
    else out.push(rel);
  }
  return out;
}

const scripts = walk('src').filter((path) => path.endsWith('.js'));

test('every file the manifest names exists', () => {
  const named = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    manifest.options_ui.page,
    ...Object.values(manifest.icons),
    ...manifest.content_scripts.flatMap((entry) => entry.js),
    // Globs are checked separately; only literal paths here.
    ...manifest.web_accessible_resources
      .flatMap((entry) => entry.resources)
      .filter((path) => !path.includes('*')),
  ];
  for (const path of named) {
    assert.ok(existsSync(join(ROOT, path)), `manifest names a missing file: ${path}`);
  }
});

test('the toolbar keeps the Study Slime logo when the pet changes', () => {
  for (const size of [16, 32, 48]) {
    const icon = manifest.action.default_icon[size];
    assert.equal(icon, manifest.icons[size]);
    assert.deepEqual(readFileSync(join(ROOT, icon)), readFileSync(join(ROOT, `brand/png/symbol-${size}.png`)));
  }
  assert.doesNotMatch(read(manifest.background.service_worker), /action\.setIcon/);
});

test('every web-accessible glob matches something', () => {
  const globs = manifest.web_accessible_resources
    .flatMap((entry) => entry.resources)
    .filter((path) => path.includes('*'));
  for (const glob of globs) {
    const dir = glob.slice(0, glob.lastIndexOf('/'));
    assert.ok(existsSync(join(ROOT, dir)), `no such directory: ${dir}`);
    assert.ok(readdirSync(join(ROOT, dir)).length > 0, `${glob} matches nothing`);
  }
});

test('every relative import resolves to a real file', () => {
  for (const path of scripts) {
    const source = read(path);
    // Static imports and the dynamic ones the content scripts use.
    const specifiers = [
      ...source.matchAll(/(?:^|\s)(?:import|export)[^'"]*?from\s+['"](\.[^'"]+)['"]/g),
      ...source.matchAll(/import\(\s*['"](\.[^'"]+)['"]\s*\)/g),
    ].map((match) => match[1]);

    for (const specifier of specifiers) {
      const target = resolve(join(ROOT, dirname(path)), specifier);
      assert.ok(existsSync(target), `${path} imports ${specifier}, which does not exist`);
    }
  }
});

test('content scripts only reach shared code through web_accessible_resources', () => {
  // A content script runs in the page's world: it can only import an extension
  // file the manifest has published. A missing entry fails at runtime, on every
  // page, silently.
  const exposed = new Set(
    manifest.web_accessible_resources.flatMap((entry) => entry.resources),
  );
  for (const path of manifest.content_scripts.flatMap((entry) => entry.js)) {
    const source = read(path);
    const imported = [...source.matchAll(/url\(\s*"(src\/[^"]+)"\s*\)/g)].map((m) => m[1]);
    assert.ok(imported.length > 0, `${path} imports nothing — has the pattern changed?`);
    for (const target of imported) {
      assert.ok(exposed.has(target), `${path} imports ${target}, which is not web-accessible`);
    }
  }
});

test('shared modules imported by content scripts are themselves reachable', () => {
  // species.js is pulled in by sprite.js, not by the content script directly —
  // the page still has to be allowed to fetch it.
  const exposed = new Set(
    manifest.web_accessible_resources.flatMap((entry) => entry.resources),
  );
  for (const path of [...exposed].filter((p) => p.startsWith('src/common/'))) {
    const source = read(path);
    for (const match of source.matchAll(/from\s+['"]\.\/([^'"]+)['"]/g)) {
      const target = `src/common/${match[1]}`;
      assert.ok(exposed.has(target), `${path} imports ${target}, which is not web-accessible`);
    }
  }
});

test('every element a page script looks up exists in its markup', () => {
  const pages = [
    ['src/popup/popup.js', 'src/popup/popup.html'],
    ['src/options/options.js', 'src/options/options.html'],
    ['src/block/block.js', 'src/block/block.html'],
  ];
  for (const [script, page] of pages) {
    const markup = read(page);
    const ids = new Set([...markup.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
    for (const match of read(script).matchAll(/getElementById\(\s*'([^']+)'\s*\)/g)) {
      assert.ok(ids.has(match[1]), `${script} looks up #${match[1]}, missing from ${page}`);
    }
  }
});

test('the answer box stays a leaf — nothing core depends on it', () => {
  // If the service behind it is slow, broken, or gone in two years, the timer,
  // the blocking and the pet must be completely unaffected.
  const core = [
    'src/background/blocking.js',
    'src/content/pet.js',
    'src/popup/popup.js',
    'src/common/session.js',
    'src/common/progress.js',
  ];
  for (const path of core) {
    // Module paths only — plenty of these files say "ask" in prose.
    assert.doesNotMatch(read(path), /ask(-relay)?\.js/, `${path} must not depend on the ask feature`);
  }
});

test('the service worker touches the relay and nothing else of the feature', () => {
  // The relay has to live in the worker — an MV3 content script's fetch carries
  // the page's origin and obeys its CSP. That is the whole coupling, and it is
  // one side-effect import the worker never calls into.
  const worker = read('src/background/service-worker.js');
  const references = [...worker.matchAll(/[\w./-]*ask[\w./-]*\.js/g)].map((m) => m[0]);
  const unexpected = references.filter((ref) => !ref.includes('ask-relay'));
  assert.deepEqual(unexpected, [], 'the worker should only ever reach the relay');
});

test('the relay cannot reach the timer, so it cannot break it', () => {
  const relay = read('src/background/ask-relay.js');
  for (const forbidden of ['session.js', 'progress.js', 'blocking.js', 'settings.js', 'sprite.js']) {
    assert.ok(!relay.includes(forbidden), `ask-relay.js must not import ${forbidden}`);
  }
  // The browser shim is the one dependency it is allowed.
  assert.match(relay, /from '\.\.\/common\/api\.js'/);
});

test('the reading menu no longer depends on a separate Ask toggle', () => {
  assert.doesNotMatch(read('src/options/options.html'), /ask-toggle/);
  assert.doesNotMatch(read('src/content/ask.js'), /askEnabled/);
  assert.match(read('src/options/options.html'), /translate-toggle/);
});

test('no page script uses innerHTML — Trusted Types sites would throw', () => {
  for (const path of scripts) {
    const source = read(path).replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(source, /\.innerHTML\s*=/, `${path} assigns innerHTML`);
  }
});

test('every asset the landing page references exists in docs/', () => {
  // docs/ is served as the GitHub Pages site root and cannot reach assets/, so
  // it keeps its own copy of the art. That duplication is exactly the kind of
  // thing that rots quietly after a rename.
  const page = read('docs/index.html');
  const refs = new Set([
    ...[...page.matchAll(/url\(\s*"([^"]+)"\s*\)/g)].map((m) => m[1]),
    ...[...page.matchAll(/(?:href|src|content)="([^"]+\.(?:png|woff2))"/g)].map((m) => m[1]),
  ]);
  for (const ref of refs) {
    if (ref.startsWith('http')) continue;
    assert.ok(existsSync(join(ROOT, 'docs', ref)), `docs/index.html references missing docs/${ref}`);
  }
});

test('the landing page shows every creature', () => {
  // The line-up is the headline feature; a creature added to the extension and
  // forgotten on the site is a silent omission nobody would notice.
  const page = read('docs/index.html');
  const registry = read('src/common/species.js');
  const ids = [...registry.matchAll(/id: '([a-z]+)'/g)].map((m) => m[1]);
  for (const id of ids) {
    assert.ok(page.includes(`pets/${id}-sheet.png`), `docs/index.html never shows ${id}`);
  }
});

test('every sprite row the landing page hardcodes is a real row', () => {
  // The page reads the live sheets by arithmetic, exactly as the extension
  // does. An offset that drifts shows the wrong creature doing the wrong thing,
  // and nothing else would catch it.
  const page = read('docs/index.html');
  const FRAME = 64;
  const FRAMES_ACROSS = 8;
  const ROWS = 17;
  const STAGES = 3;
  // The page draws the sheet at several sizes — the hero at 2x, the moods at
  // 1.5x, the answer-box portrait at 1x. Rather than hardcode that list, derive
  // the scales in use from the background-size rules themselves.
  const scales = [...page.matchAll(/background-size:\s*(\d+)px\s+(\d+)px/g)]
    .map((m) => Number(m[1]) / (FRAME * FRAMES_ACROSS))
    .filter((scale) => scale > 0);
  assert.ok(scales.includes(1) && scales.includes(2), 'expected at least 1x and 2x sheets');

  const offsets = [...page.matchAll(/background-position-y:\s*-(\d+)px/g)].map((m) => Number(m[1]));
  assert.ok(offsets.length >= 6, 'expected the stage, mood and answer-box portraits');

  for (const offset of offsets) {
    const rows = scales.map((scale) => offset / (FRAME * scale));
    const whole = rows.some((n) => Number.isInteger(n) && n >= 0 && n < ROWS * STAGES);
    assert.ok(whole, `${offset}px is not a whole row at any scale the page uses`);
  }
});

test('the manifest fits the limits the Chrome Web Store enforces', () => {
  // Learned the hard way: the store rejects the whole upload for these, after
  // you have already built and dragged the zip in.
  assert.ok(manifest.description.length <= 132, `description is ${manifest.description.length}/132 chars`);
  assert.ok(manifest.name.length <= 75, `name is ${manifest.name.length}/75 chars`);
  assert.match(manifest.version, /^\d+(\.\d+){0,3}$/, 'version must be one to four dot-separated integers');
});

test('the listed short description matches the manifest exactly', () => {
  // Two places, one sentence. They drift the moment one is edited alone.
  const store = read('STORE.md');
  assert.ok(
    store.includes(manifest.description),
    'STORE.md short description no longer matches manifest.json',
  );
});

test('the store zip would not carry the test harness', () => {
  const packager = read('tools/package.py');
  const include = packager.match(/INCLUDE = \[([^\]]+)\]/)[1];
  assert.doesNotMatch(include, /tests/);
  assert.doesNotMatch(include, /package\.json/);
});
