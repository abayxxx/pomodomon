# 🌱 Pomodomon

**A Pomodoro timer with a pet that studies beside you.**

Start a focus session and a little creature appears in the corner and gets to
work alongside you. Distracting sites are gated while the timer runs. Every
minute you actually focus is banked — and your buddy grows on it.

<p align="center">
  <img src="docs/species.png" width="696" alt="The five creatures: Sprout, a green dome in a mortarboard; Ember, a horned dragon with spines and wings; Volt, an upright creature with tall ears; Wisp, a floating translucent ghost; and Bolt, a boxy machine with a lit visor">
</p>

<p align="center"><em>Pick whichever one you like. Switching is free and keeps every hour you've banked.</em></p>

<p align="center">
  <img src="docs/stages.png" width="416" alt="The pet at its three growth stages: a baby in a propeller beanie, a student in a baseball cap, and a grown scholar in a mortarboard and scarf">
</p>

<p align="center"><em>Propeller beanie → baseball cap → mortarboard and scarf.<br>Roughly 5 and 20 hours of real focus apart.</em></p>

---

## Why another Pomodoro timer

Most of them are a countdown and a guilt trip. This one is a **companion**.

The timer isn't the point — the relationship is. Your pet works when you work,
celebrates when you finish, gets a little sad when you wander off, and dozes in
the corner if you skip a day. Months in, you have a grown creature and a
heatmap full of studied days: visible proof that *you* grew too.

<p align="center">
  <img src="docs/moods.png" width="636" alt="The pet studying, celebrating, sad, asleep, drinking tea, and thinking">
</p>

---

## What it does

- **⏱ Pomodoro timer** — 15 / 25 / 50 minute sessions, work and break, with
  a countdown on the toolbar badge. Runs in the background; closing the popup
  changes nothing.
- **🚫 Site blocking** — distracting sites are gated during focus and land on
  your pet's own "not now" page. Breaks are never blocked. The list is yours to
  edit.
- **🐣 Five creatures, three stages each** — a slime, a dragon, a big-eared
  sparker, a drifting ghost and a small machine. Each grows through three
  visibly different stages, earned only with real focus time.
- **💬 Ask your buddy** (preview) — highlight text or Alt-click a sentence
  to see the menu. Choose Define, Explain or Simplify to ask your buddy.
- **Translate selections** — in Options, choose a language pair and switch
  Translate on. Keep Options open until the pack is ready. Select text on a
  supported HTTPS page and choose **▼ → Translate**. Translation runs on
  the device and uses none of your Ask quota. Prepare other pairs in Options.
- **🔥 Daily streaks** — study each day to keep it going. Skip one and your pet
  gets a bit lonely.
- **📊 A year of your focus** — contributions-style heatmap, totals, and a
  timeline of your pet's life so far.
- **✨ Personality** — name it, and it'll greet you by the hour, react when you
  hover, celebrate the hours you've spent together, and potter about on its own.

**Your timer and your pet stay on your machine.** No account, no sync, no
analytics. Highlighting text keeps it on your device. Choosing Define, Explain
or Simplify sends the selection, page title and host to the Pomodomon service
for an AI response. See the
[privacy](https://abayxxx.github.io/pomodomon/#privacy).

---

## Install

**[Add to Chrome — free](https://chromewebstore.google.com/detail/fnhfkipinamlefgajmbhblnemlkdpcoe)**

Then pin Pomodomon so you can see the badge countdown.

<details>
<summary>Or run it from source</summary>

1. Download or clone this repo
2. Open `chrome://extensions`
3. Turn on **Developer mode** (top right)
4. Click **Load unpacked** and pick the project folder
5. Pin Pomodomon so you can see the badge countdown

</details>

Then press **Cmd/Ctrl + Shift + S**, or click the icon and hit start.

Works in **Chrome, Edge, Brave, Opera** and other Chromium browsers.
Firefox needs a small manifest change and isn't wired up yet — see
[open work](#open-work).

---

## Using it

**Start a session** from the popup or with `Cmd/Ctrl + Shift + S`. Your pet
appears in the corner and starts studying.

**Finishing banks your minutes.** Only completed focus sessions count, and only
the time you were actually at the machine — walk away and the idle time is
subtracted. It's meant to be un-cheeseable by accident, not to police you.

**Your pet lives on the page.** Drag it wherever you like, hover it for a
reaction, resize it, or dismiss it entirely with the × on its shoulder. It'll
stay at its book while you're focusing, though — it's working too.

**Check in on the stats page** (*View stats* in the popup) for the heatmap,
your streak, the blocklist, and your pet's journey.

---

## Development

No build step, no dependencies. Edit a file, reload the extension at
`chrome://extensions`, and refresh any open page if you touched the content
script.

```
src/background/   timer, state machine, blocking rules
src/common/       shared state, growth, personality, sprite geometry, species
src/popup/        start a session, watch the clock
src/block/        the "not now" page blocked sites land on
src/options/      stats page — heatmap, totals, journey, blocklist, species picker
src/content/      the pet, and the answer box, injected into every page
tools/            the art generator (Python, stdlib only)
tests/            the test suite (Node's built-in runner, no dependencies)
```

### Tests

```bash
npm test          # node --test, no install step, no dependencies
```

Covers the pure logic — growth, streaks, the timer's idle accounting, sentence
detection — plus the wiring that only fails once a browser loads the thing: a
manifest naming a missing file, an import path that drifted, a `getElementById`
for markup nobody added.

### The art is generated

The pet isn't drawn pixel by pixel — it's rendered from a description. Its body
is a signed distance field, shaded by sampling that field a second time, in an
OKLCH colour ramp. Animations are easing curves over pose parameters, which is
what makes 8 frames × 17 animations × 3 growth stages affordable.

```bash
cd tools
python3 make_icons.py      # toolbar icons
python3 make_sprites.py    # the animation sheet
python3 make_showcase.py   # the images in this README
```

`tools/render.py` knows how to draw *a* creature; `tools/species.py` says what
each of the five is — a palette, a silhouette, where the face sits, and the
parts drawn behind and in front of the body. The pose vocabulary is shared, so
one set of animation curves in `make_sprites.py` drives all five: **a sixth
creature costs a palette and a silhouette, not 408 new frames.**

Prefer hand-drawn art? Drop in a sheet matching the layout in
[ARCHITECTURE.md](ARCHITECTURE.md) and no code changes are needed.

---

## Landing page

`docs/` is a GitHub Pages site — enable it under **Settings → Pages → Deploy
from a branch → `main` / `/docs`**. The hero pet animates from the live sprite
sheet rather than a static mockup, and the `#privacy` section doubles as the
privacy policy URL the Chrome Web Store requires.

---

## Publishing

`python3 tools/package.py` builds the Chrome Web Store zip from the manifest
version, including only runtime files. [STORE.md](STORE.md) has the listing
copy, the permission justifications, and a privacy policy ready to paste.

---

## Open work

- **Firefox** — MV3 there wants `background.scripts` instead of
  `background.service_worker`, plus a `gecko` id
- **Per-day / per-week charts** on the stats page
- **Streak milestone rewards** at 7 / 30 / 100 days

Beyond that, [DESIGN.md](DESIGN.md) §14 sketches a cosmetics shop and outfits.

---

## Contributing

Issues and pull requests welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). The
short version: no build step, no dependencies, and don't hand-edit `assets/`
because the art is generated.

---

## Licence

[MIT](LICENSE) — use it, fork it, ship your own version.

---

## Docs

| | |
| --- | --- |
| [DESIGN.md](DESIGN.md) | the product thinking — what it should feel like, and what was deliberately left out |
| [ARCHITECTURE.md](ARCHITECTURE.md) | how it's built and why: the timer, blocking, growth, the art pipeline |
| [STORE.md](STORE.md) | everything needed to publish to the Chrome Web Store |
| [CONTRIBUTING.md](CONTRIBUTING.md) | running it locally, the art pipeline, and conventions |
