# Contributing

Issues and pull requests are welcome. This is a small project — no CLA, no
template to fill in, no process beyond what's below.

## Running it

No build step and no dependencies. You need a Chromium browser, and `python3`
only if you touch the art.

1. Clone the repo
2. `chrome://extensions` → **Developer mode** → **Load unpacked** → pick the folder
3. Edit a file and hit **↻** on the extension card

**One thing that catches everyone:** changing `src/content/pet.js` needs a
reload *and* a refresh of any open page. Content scripts don't hot-reload, and
a tab keeps running the old copy until you refresh it. Everything else — the
popup, the block page, the stats page — reloads on its own.

## Don't edit `assets/` by hand

The art is generated. `assets/pet-sheet.png` and the icons are build output, and
your changes will be overwritten the next time anyone runs the generator.

To change how the pet **looks**, edit `tools/render.py` — `RAMP` for colour,
`Body` for the silhouette, `STAGES` for growth. To change how it **moves**, edit
the pose builders in `tools/make_sprites.py`. Then:

```bash
cd tools
python3 make_sprites.py    # the animation sheet
python3 make_icons.py      # toolbar icons
python3 make_showcase.py   # README and landing page images
```

Everything uses only the Python standard library. If you'd rather draw the pet
by hand, that's welcome too — drop in a sheet matching the layout described in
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

There's no committed harness yet, which is the most useful thing anyone could
add. The pure helpers in `src/common/` are written to be testable without a
browser; wiring up `node --test` with a root `package.json` would be a genuinely
welcome first contribution.

Until then, please say in your PR what you exercised by hand. Anything touching
blocking or the timer is worth stating explicitly, since those fail quietly.

## Ideas

The README's [open work](README.md#open-work) list is the honest backlog:
Firefox support, per-day charts, streak milestones, and a test harness.
[DESIGN.md](DESIGN.md) has the longer-term thinking, including what was
deliberately left out and why.

If you're planning something large, open an issue first — not for permission,
just so you don't duplicate work.
