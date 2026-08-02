# Architecture

How Pomodomon is put together, and why. See [README.md](README.md) to install
it and [DESIGN.md](DESIGN.md) for the product thinking behind it.

This file is the engineering record: the decisions that aren't obvious from
reading the code, and the traps that are easy to fall back into.

## Layout

```
manifest.json
src/background/service-worker.js   timer, state machine, badge, notifications
src/background/blocking.js         declarativeNetRequest rules on/off
src/common/session.js              shared state shape + pure helpers
src/common/progress.js             banked minutes, growth stages, history
src/common/sprite.js               sheet geometry, shared by all three surfaces
src/common/personality.js          hover reactions + what the pet says
src/common/settings.js             pet visibility and dragged position
src/common/blocklist.js            blocked domains + defaults
src/common/sanitise.js             coercion for anything read from storage
src/common/api.js                  chrome/browser namespace shim
src/popup/                         start a session, watch the clock
src/block/                         the "not now" page blocked sites land on
src/options/                       stats page — heatmap, totals, journey
src/content/pet.js                 the corner pet injected into every page
assets/                            generated icons + animation sheet
tools/render.py                    SDF renderer — silhouette, shading, palette
tools/make_sprites.py              animations as easing curves; builds the sheet
tools/make_icons.py                icons, rendered natively per size
tools/pixels.py                    PNG output
```

## How the timer works

The service worker owns all state; the popup is only a view. A session is one
`chrome.alarms` alarm set for `endsAt` plus a record in `chrome.storage.local`,
so it survives the popup closing and the MV3 worker being torn down. The popup
re-derives the countdown from `endsAt` rather than running its own timer.

```
[ idle ] --start--> [ focus | break ] --stop--> [ idle ]
                           |
                       alarm fires
                           v
                  [ idle + lastOutcome ]   celebrate, wait for a click
```

Sessions never auto-chain — finishing focus offers a break, it doesn't start
one. There's no pause: a session either completes or it doesn't, which keeps
milestone 4's focus-minute banking honest (DESIGN.md §4).

Every 4th completed focus session earns a 15 min break instead of 5.

## How blocking works

Starting a *focus* session installs one dynamic `declarativeNetRequest` redirect
rule per blocked domain; ending it — completed, stopped, or interrupted — takes
them all down. Breaks are never blocked.

Rules match `||domain^` on `main_frame` only, so a blocked domain embedded in
another page (a YouTube iframe, an image) doesn't break that page — you gate
*content*, never the user's actions (DESIGN.md §9).

Because each rule knows its own domain, it redirects to
`block.html?site=youtube.com` and the page can name the site without any URL
rewriting. That page is web-accessible, so it only trusts `?site=` after
confirming the value is genuinely on the blocklist — otherwise any site could
open it with arbitrary text or a `javascript:` link.

Dynamic rules outlive browser restarts and extension reloads, but alarms don't.
`recoverFromRestart()` in the service worker therefore clears both on install
and on startup — without it an interrupted session would leave your sites
blocked with no timer running to release them.

Defaults live in `src/common/blocklist.js`; the list is editable on the stats
page — add a domain, remove one, or reset to the defaults. It's read from
storage when a session starts, so edits apply from the next session rather than
mid-flight.

`normaliseDomain()` accepts whatever you paste: `https://www.youtube.com/watch?v=x`
and `YouTube.com` both become `youtube.com`. A leading `www.` is stripped
because rules match `||domain^`, which already covers every subdomain — keeping
it would show up as a second entry that behaves identically.

## How the pet works

`src/content/pet.js` runs on every http(s) page and pins a 64px sprite to a
corner. It lives in a **closed shadow root**, so no page CSS can reach it, and
everything except the sprite itself is `pointer-events: none` — see
[Living on the page](#living-on-the-page). Only the top document gets a pet, or
every iframe would grow one.

Animation is one sprite sheet plus CSS `steps()` — `background-position-y`
picks the row (the state), the keyframes walk `background-position-x` across
the eight frames. Changing state is two style writes, no JS animation loop.
`prefers-reduced-motion` holds a single frame.

Every surface — the overlay, the block page, the stats page, and the popup —
paints from the same sheet via `src/common/sprite.js`, so they always show the
pet at its real growth stage. The first three animate (`animateSprite`); the
popup holds a still frame, since it's open a moment at a time and a loop there
competes with the clock you opened it to read.

There is one `@keyframes` definition, returned as text by `spriteKeyframes()` —
the overlay needs it inside its shadow root, where a document-level rule can't
reach, so it can't simply live in a stylesheet. **The rule name carries its
scale** (`pomodomon-play-1_5`), because the animation walks the sheet by its own
width: the stats hero at 1.5x and the block page at 2x need different rules, and
a shared name would have let one silently redefine the other.

The static `pet-*.png` icons remain for the toolbar and notifications, which
can't take a sheet offset.

| Session state | Pet |
| --- | --- |
| Focusing | `study` — head down over its book |
| Focusing, but you just came back from another tab | `sad` for 4s, then back to studying |
| On a break | `idle` — relaxed breathing |
| Just finished (first 6s) | `celebrate` — hopping with sparkles |
| Nothing running, but you skipped a day | `sleep` — dozing where you'll see it |
| Nothing running | `idle` — hanging around |
| Hidden by its own × button | not on the page at all |

The pet reads state from `storage.onChanged`, the same as every other surface.
Drift detection is local `visibilitychange` — no tab permissions, no polling.

The celebration is time-boxed against `lastOutcome.finishedAt` rather than just
its presence: the outcome sits in storage until dismissed, and a pet that
party-hops onto every page you open an hour later would be a bug.

A pet that has been left alone for a day dozes rather than idling — but only if
it has been studied with before, so it can't greet a new user with guilt
(DESIGN.md §5: Tamagotchi, not a nag).

## Living on the page

The pet stays on screen whether or not a session is running, so it needs to earn
its keep rather than just take up a corner.

**It can always be dismissed.** The × on its shoulder hides it on every page,
and the popup grows a **Show pet on pages** link — shown only while it's hidden,
which is exactly when you need it. An always-present overlay with no off switch
is how an extension gets uninstalled.

**It comes in three sizes.** Small (64px), Medium (96px) and Large (128px),
picked on the stats page and applied live to every open tab. Those are the only
options because the art is a 32px drawing — each size is a whole multiple of it
(2x / 3x / 4x), and something like 80px would render some source pixels 2 wide
and others 3, which is glaring on pixel art. The overlay carries its geometry in
CSS custom properties (`--size`, `--sheet-w`, `--sheet-h`) set on the shadow
host, so changing size restyles everything without rebuilding the stylesheet.

**It can be dragged anywhere.** Position is stored as an offset from the
bottom-right corner and clamped to the viewport on load and on resize, so a pet
parked in a corner of a large window can't end up unreachable — along with its
hide button — in a small one. The position is written to storage once on
release, not on every pointer move, and a movement under 4px stays a click
rather than becoming a drag.

The speech bubble is a comic-style one: centred over the pet with a tapered
tail pointing down at it. When the pet sits near a screen edge the bubble tucks
in so it stays on screen, but the tail keeps pointing at the pet — it's offset
by half the frame width in that case, since the pet is still centred under its
own frame.

The hide button sits on the pet's lower-right shoulder, out of the bubble's way.
Both are positioned against the pet's **drawn silhouette**, not its frame box. The sprite is a dome resting on a ground line,
so it only fills about x 12–86%, y 28–83% of its 64px frame — anchoring the ×
to the frame corner left it floating well clear of the pet. Both offsets are
fractions of `--size`, so they hold at every size.

**Only the sprite takes pointer events.** The host element stays
`pointer-events: none`; just the 64px pet and its × are interactive, so
everything around it still belongs to the page.

**Hovering gets a reaction.** When idle or on a break, one of twelve reactions —
`wave`, `doodle`, `sip`, `stretch`, `peek`, `bounce`, `think`, `wobble`,
`shake`, `nap`, `cheer`, `spin` — plays with a speech bubble for ~3 seconds. The reaction is random but never the same one twice in a
row: true randomness repeats often enough to read as broken rather than
spontaneous.

**It also acts on its own.** Every 24–55 seconds of genuine idling, the pet
plays one of those reactions unprompted — silently. An unexpected speech bubble
on a page you're reading is an interruption; a small movement in the corner is
company. It never fires mid-session, while dozing, mid-celebration, or over a
hover you started.

**Mid-session the pet does not look up.** `pickReaction()` returns null while a
focus session runs, so the pet keeps studying and only the speech bubble answers
("eyes on the book", "nearly there"). Breaking off to wave or drink tea while
the timer runs undercuts the premise that it is working *alongside* you — and it
also read as a bug, since `doodle` looks much like `study` and the words ignored
what the body was doing.

Both pickers live in `src/common/personality.js`, pure and injectable, so the
rules are tested without a browser.

## Streaks and stats

The streak advances once per day: study today and it continues from yesterday,
restarts at 1 after a gap, and a second session the same day doesn't
double-count it. What's stored is the run and the day it last advanced; the
*current* streak is derived at read time by `currentStreak()`, which returns 0
once a full day has been missed. Deriving the decay means no daily alarm is
needed just to zero a counter.

The stats page (`src/options/`, opened from **View stats** in the popup) shows:

- **Totals** — focused time, sessions, current and best streak. Single values,
  so they're stat tiles rather than charts.
- **A year heatmap** — 53 weeks × 7 days, the classic contributions grid, on a
  sequential one-hue ramp (light → dark, monotone in OKLCH lightness) so more
  focus reads as more ink. Level 0 is a separate warm neutral: an empty day must
  never look like a small one. Cells carry a per-day tooltip.
- **A table view** — the same data as text. The light ramp steps sit below 3:1
  against the surface, so a non-colour reading of the data is required, not
  optional.
- **The pet's journey** — each growth stage with the date it happened.

`buildCalendar()` in `options.js` is pure and DOM-free, so the date grid (week
alignment, future cells, month labels, DST) is tested without a browser.

## Naming and personality

The pet is unnamed by default and every surface says "your buddy" — `displayName()`
handles the fallback, so no copy has to special-case it.

**Naming is offered after the first completed session**, not on install. Asking
someone to name a creature they haven't met is friction; asking right after
they've finished something together is the moment there's anything to be
attached to (DESIGN.md §7). It can be changed or cleared any time from the stats
page. Names are stored normalised (trimmed, whitespace collapsed, capped at 20
chars) and always rendered with `textContent`, never `innerHTML`.

**Hour milestones** — 1, 5, 10, 25, 50, 100, 250, 500, 1000 — fire once when
crossed, announcing "you and Mochi have studied 50 hours together". Only one
notification goes out per session, so the biggest news wins: growing up beats a
milestone beats the ordinary well-done.

**The idle greeting** notices the hour and notices absence: a late-night line
after 21:00, a morning one before 11:00, and "Mochi missed you" after a day
away. Small touches, but they're what make the pet feel like it remembers you.

## How growth works

Finishing a focus session banks its minutes; crossing a threshold grows the pet
and fires a moment — a notification, a popup card, and the sprite changing
immediately on every open tab.

| Stage | At | Looks like |
| --- | --- | --- |
| Sleepy baby | 0 min | small, round |
| Lil' student | 300 min (5h) | filled out |
| Cosy scholar | 1200 min (20h) | broader, wearing a scarf |

**Only real focus counts** (DESIGN.md §4). Three rules keep it un-cheeseable:

- Only *completed* focus sessions bank. Stopping early banks nothing, and
  breaks never count.
- Idle time is subtracted. `chrome.idle` (60s threshold) records every stretch
  you're away or locked, and `activeMs()` deducts it — including a stretch
  still open when the timer runs out. Walk away for a whole session and you
  bank zero.
- Whole minutes only, so a session can't earn a fraction it didn't sit through.

Progression lives in `src/common/progress.js`. `applyFocus()` is pure — it takes
a profile and returns the new one plus the stage it grew into — so all of the
banking and threshold logic is testable without a browser.

The profile also records `history` (`{ 'YYYY-MM-DD': minutes }`, keyed on
**local** days so "today" means the user's midnight) and `journey` (`[{ stage,
at }]`, seeded on the first banked session as the pet's hatch date). Neither is
read by the heatmap and the journey timeline on the stats page.

## The art is generated

The pet isn't drawn pixel by pixel — it's rendered from a description. No
dependencies; a stock Python install regenerates everything:

```
cd tools && python3 make_icons.py && python3 make_sprites.py
```

The design came from an AI-generated character reference; the renderer was then
tuned to match it. That division works better than asking a model for 192
consistent frames: a person (or a model) art-directs one image, and the code
produces animation that always loops.

`tools/render.py` is the renderer. The body is a **signed distance field** — an
ellipse smoothly intersected with the ground line, giving a dome that sits flat.
Being a field rather than a bitmap makes it resolution independent, so the 16px
icon is composed for 16px rather than downscaled. From there everything is
arithmetic:

- **Shading** is a glow from the middle outward, not a side light: the field is
  sampled a second time from a displaced centre, so the middle of the body lands
  in the brightest band and the rim in the deepest — the way light scatters
  through something translucent. The centre is nudged up and left so the form
  still reads as lit.
- **Colour** is an OKLCH ramp whose hue rotates 118°→158° as it darkens, from a
  pale yellow-green core to a deep green rim. Perceptual steps, so the bands
  read as evenly spaced.
- **Squash preserves volume**: the body widens as it flattens, which is what
  makes it read as something soft.
- **Face** is proportional to the body — eye radius is a fraction of body width,
  so every stage keeps the same proportions. Several catchlights per eye, not
  one: that starry glint is most of the character's charm.

`tools/make_sprites.py` holds the animations as **easing curves over pose
parameters**, not drawings — which is what makes 8 frames per animation
affordable, since the in-betweens are computed. `tools/pixels.py` is just PNG
output.

To change how the pet looks, edit `RAMP` (colour), `Body` (silhouette), or
`STAGES` (growth proportions) in `render.py`. To change how it moves, edit the
pose builders in `make_sprites.py`.

`assets/pet-sheet.png` is 512×3264 (48 KB): eight 64px frames across, rows in
**stage-major** order — all seventeen of the baby's animations, then the mid
stage's, then the grown one's. The order is `ROW` in `sprite.js`, mirrored by
`ANIMATION_NAMES` in `make_sprites.py`.

Legibility, not cost, is what limits new animations. At 64px an animation needs
either a silhouette change or a prop: `spin` collapses the body's width to
nothing, `nap` flattens it, `think` adds a "?" — a head tilt alone would read as
nothing at all. Growing up is a row offset of one whole animation set.
Drop in hand-drawn art with that same layout and no code changes.

`assert_eyes_fit()` runs at build time: the eyes are deliberately large for the
kawaii proportions DESIGN.md §3 asks for, and at the baby's scale they once grew
until the two discs merged into a single bar.

## Storage is the user's

Everything lives in `chrome.storage.local`, which means anyone can open the
service worker console and set `totalFocusMinutes` to a million. There is no
defending against that — any check would run on their machine, in code they can
read — and nothing here is worth defending: the pet is a companion, not a score.
Editing your own numbers only removes the thing you installed it for.

What DESIGN.md §4 does protect against is *passive* cheating, and that works:
idle time is subtracted, and only completed focus sessions bank.

What the sanitisers in `src/common/sanitise.js` protect against is neither —
it's **malformed data**. Every read (`getProfile`, `getSession`, `getSettings`,
`getBlocklist`) coerces what it finds instead of trusting it, so a hand-edited
`totalFocusMinutes: "lots"` renders as `0` rather than `NaN`, a `stage: 99`
clamps to a row that exists on the sheet, and a session claiming to run with no
`endsAt` becomes idle instead of a clock that never moves.

The blocklist one matters most: a single malformed rule makes
`declarativeNetRequest` reject the whole batch, which would silently disable
blocking altogether.

## Tests

The pure helpers have no browser dependencies, so they're checked with plain
`node:assert` scripts: clock formatting and break length (`session.js`), the
idle discount in `activeMs()`, banking, growth thresholds, streak continuation
and decay, name normalisation and hour milestones (`progress.js`), the heatmap's
date grid via `buildCalendar()` (`options.js`), and `buildRules()`
(`blocking.js`).

One further check guards the seam where Python and JS must agree with nothing
linking them: the sprite sheet's real PNG dimensions against the geometry
constants in `pet.js`, the animation order against `make_sprites.py`, and the
stage count against both `pixels.py` and `progress.js` — a growth stage with no
sprite row would index off the end of the sheet.

There is no committed harness yet — it lands with milestone 4's progression
logic, most likely as a root `package.json` with `"type": "module"` plus
`node --test`.


## The landing page

`docs/` is a GitHub Pages site, deployed by `.github/workflows/static.yml`. It
uploads only `docs/`, not the repo root — otherwise the page would sit at
`/pomodomon/docs/` and the site root would 404.

The pets on it are **live sprites**, not screenshots: the same sheet, the same
`steps()` walk, so the page can't drift from the art. `make_showcase.py` copies
the sheet into `docs/` because Pages serves that folder as the site root and
can't reach `assets/`.

Styling is pixel-flavoured chrome over readable type — square corners, 3px
borders, offset shadows with **no blur**, a faint 8px grid, and buttons that
move onto their own shadow when pressed. Blur is the single thing that stops
something reading as pixel art.

Sections on the landing page are boxed panels, the same as the stats page's,
and the page is **light only**. It had a dark mode, which meant that on a dark
system the landing page and the extension looked like two different products —
and the extension has no dark mode to match. A landing page should look like
the thing it advertises.

**Everything is set in the pixel face**, prose included. That's a deliberate
trade: Silkscreen renders lowercase as small capitals, so paragraphs read as
caps and lose the word shapes the eye uses to scan. In exchange the identity is
unmistakable and nothing on screen looks borrowed from a different design.

It only works with a retune, not a font swap: prose runs at 11–13px with
line-height near 1.9, where a sans would sit at 15–16px and 1.5. Every glyph is
a capital, so lines run long and sit tight without the extra leading.

**One family, two font files.** `Pixel` is Pixelify Sans for letters and
Silkscreen for digits and the colon, split by `unicode-range`. Neither face can
do the whole job: Pixelify's `5` reads as an `S` and its `2` is ambiguous, which
is unacceptable on a timer, while Silkscreen has no lowercase at all and turns
prose into shouting. Splitting them means `"25 min"` gets clean digits and
readable letters with no markup.

**Declaration order is load-bearing.** When two `@font-face` rules share a
family and their ranges overlap, the last declared wins — so the digits face is
declared *second*, or Pixelify's unrestricted range silently takes the digits
back. That failure is invisible: the text still renders, just in the wrong face.

Both are OFL, self-hosted in `assets/fonts/` and `docs/fonts/` (two copies —
Pages serves `docs/` as the site root and can't reach `assets/`), with a licence
file each. Self-hosted rather than fetched from a font service, since a
third-party request would contradict the privacy policy served on the landing
page. `--display` falls back to the system monospace if a file goes missing.

The same treatment is applied across the extension's own surfaces (popup, block
page, stats page) from the same tokens: `--edge`, `--shadow`, `--grid`. They're
duplicated per stylesheet rather than shared, because each page loads its own
CSS and there's no build step to hoist them. Body text stays in the system
font: the extension's own UI isn't pixel-styled, and a landing page should look
like the product it's advertising. That also avoids a webfont request, which
would contradict the "no third-party services" claim in the privacy section on
the same page.
