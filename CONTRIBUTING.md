# Contributing

Issues and pull requests are welcome. This is a small project — no CLA, no
template to fill in, no process beyond what's below.

## Running it

No build step and no dependencies. You need a Chromium browser, and `python3`
only if you touch the art.

1. Clone the repo
2. `chrome://extensions` → **Developer mode** → **Load unpacked** → pick the folder
3. Edit a file and hit **↻** on the extension card

**One thing that catches everyone:** changing a content script — `pet.js` or
`ask.js` — needs a reload *and* a refresh of any open page. Content scripts
don't hot-reload, and a tab keeps running the old copy until you refresh it.
Everything else — the popup, the block page, the stats page — reloads on its
own.

## Don't edit `assets/` by hand

The art is generated. Everything under `assets/pets/` and the top-level icons
are build output, and your changes will be overwritten the next time anyone runs
the generator.

The split worth knowing: **`tools/render.py` knows how to draw *a* creature;
`tools/species.py` says what each of the five is.** A species is a palette, a
silhouette function, where its face sits, and lists of parts drawn behind, on,
and in front of its body. To change how one **moves**, edit the pose builders in
`tools/make_sprites.py` — those are shared, so a change there moves all five.

```bash
cd tools
python3 make_sprites.py           # every animation sheet
python3 make_sprites.py ember     # or just one, while you iterate
python3 make_icons.py             # Study Slime toolbar icon and per-species notifications
python3 make_showcase.py          # README and landing page images
```

**Adding a creature** means adding a `Species(...)` to `tools/species.py`, a
matching entry to `src/common/species.js`, and running the generators. The pose
vocabulary is shared, so you write a palette and a silhouette — not 408 frames.
A test compares the two registries and fails if you update one and forget the
other.

Everything uses only the Python standard library. If you'd rather draw a pet by
hand, that's welcome too — drop in a sheet matching the layout described in
[ARCHITECTURE.md](ARCHITECTURE.md) and no code needs to change.

## Style

Match the code around you. A few conventions worth knowing:

- **Comments explain why, not what.** The code says what it does; a comment
  earns its place by recording a decision, a constraint, or a trap.
- **Keep logic pure where you can.** State shape, growth, streaks and
  personality all live in `src/common/` as functions that take values and
  return values, so they can be reasoned about without a browser.
- **The service worker owns the truth.** Every other surface reads storage and
  sends messages; nothing else runs a timer or mutates session state.
- **Sanitise on read.** Storage belongs to the user and can contain anything —
  see `src/common/sanitise.js`.

## Testing

```bash
npm test     # node --test, no install step, no dependencies
```

The suite covers two different things:

- **Logic** — growth and stage thresholds, streak decay, the timer's idle
  accounting, domain normalising, sentence detection, the species registries
  agreeing across Python and JS.
- **Wiring** — the things that only fail once a browser loads the extension: a
  manifest naming a file that isn't there, an import path that drifted during a
  refactor, a `getElementById` for markup nobody added, a content script
  importing a module that was never made web-accessible.

Anything in `src/common/` should be reachable from a test: keep it pure, take
values, return values, and inject the clock or the randomness rather than
reaching for `Date.now()` or `Math.random()` directly.

Some things still can't be tested here — the browser APIs, the rendered art, the
overlay's behaviour on a real page. Please say in your PR what you exercised by
hand. Anything touching blocking or the timer is worth stating explicitly, since
those fail quietly.

## Ideas

The README's [open work](README.md#open-work) list is the honest backlog:
Firefox support, per-day charts, streak milestones, and the service behind the
answer box.
[DESIGN.md](DESIGN.md) has the longer-term thinking, including what was
deliberately left out and why.

If you're planning something large, open an issue first — not for permission,
just so you don't duplicate work.
