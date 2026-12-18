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
src/common/species.js              the five creatures, mirroring tools/species.py
src/common/ask.js                  the answer box's rules — modes, caps, sentences
src/common/pixel-font.js           registers Silkscreen against a page's document
src/common/personality.js          hover reactions + what the pet says
src/common/settings.js             pet visibility and dragged position
src/common/blocklist.js            blocked domains + defaults
src/common/sanitise.js             coercion for anything read from storage
src/common/api.js                  chrome/browser namespace shim
src/popup/                         start a session, watch the clock
src/block/                         the "not now" page blocked sites land on
src/options/                       stats page — heatmap, totals, journey
src/content/pet.js                 the corner pet injected into every page
src/content/ask.js                 the reading menu and answer box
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

The toolbar always uses the Study Slime mark in `assets/pet-*.png`.
Notifications use the selected creature from `assets/pets/`.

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

### Five creatures, one renderer

`render.py` knows how to draw *a* creature; `species.py` says what each one is —
a palette, a silhouette function, where the face sits, and lists of parts drawn
behind, on, and in front of the body. To change how one **moves**, edit the pose
builders in `make_sprites.py`; those are shared, so a change there moves all
five.

That split is the whole reason five creatures were affordable. The expensive
part of a new pet was never the frames, it was deciding what it looks like: a
pose is a *vocabulary* — `squash`, `lean`, `dy`, `narrow`, `gaze` — and any body
can interpret it, so the animation curves came for free.

They differ in shape rather than colour, deliberately. Five recolours of the
same dome would be worthless; the point of choosing is that the choice shows.
Two of them exist partly to prove the abstraction is real: **wisp** never
touches the ground (no contact shadow, and its hem is a wave rather than a flat
cut), and **bolt** scales the shared squash curve down to 0.28 and replaces the
eyes with a lit visor. If those two render, anything will.

`assets/pets/<id>-sheet.png` is 512×3264 (~50 KB each): eight 64px frames
across, rows in **stage-major** order — all seventeen of the baby's animations,
then the mid stage's, then the grown one's. The order is `ROW` in `sprite.js`,
mirrored by `ANIMATION_NAMES` in `make_sprites.py`.

One sheet per creature rather than one shared one: five stacked would be
512×16320, and every page would download four creatures nobody asked for. The
chosen species lives on the profile, next to the pet's name — it is identity,
not a display preference — and switching keeps every banked minute.

Legibility, not cost, is what limits new animations. At 64px an animation needs
either a silhouette change or a prop: `spin` collapses the body's width to
nothing, `nap` flattens it, `think` adds a "?" — a head tilt alone would read as
nothing at all. Growing up is a row offset of one whole animation set.
Drop in hand-drawn art with that same layout and no code changes.

`assert_eyes_fit()` runs at build time: the eyes are deliberately large for the
kawaii proportions DESIGN.md §3 asks for, and at the baby's scale they once grew
until the two discs merged into a single bar.

## Asking your buddy about a sentence

The reading menu lives in its own content script, `ask.js`, with its own
shadow root beside `pet.js`. Selection and Alt-click open the menu locally.
Define, Explain and Simplify send a request through the Ask relay. Translate
uses Chrome on-device models prepared in Options and stays outside the relay.

**It is deliberately a leaf.** Nothing in the timer, the blocking rules, the
service worker or the pet imports from it, and a test enforces that. If the
service behind it is slow, broken, or gone in two years, everything the
extension does today is completely unaffected. That is the only reason it was
safe to add a network-shaped feature to a product whose defining claim is that
it works entirely on your machine.

`src/common/ask.js` holds the rules and no DOM: three fixed intents rather than
free-form chat (a chat box in the corner of every page is exactly the
distraction this extension exists to block), per-mode input caps, mode
inference, the wording of every outcome, and `sentenceBounds()`. Tests inject a transport to exercise the interaction without the service.

Two decisions worth recording:

- **Per-mode caps, not one global one.** Define is capped at 80 characters
  because a definition request longer than that isn't one; explain and simplify
  get 500. A single tight cap looks like prudent cost control and isn't — input
  is the cheaper half of a tiny cost, while a 500-character sentence out of real
  documentation is ordinary, and truncating it hands someone an explanation of a
  fragment.
- **Alt-click selects a sentence.** A plain click can't be used — it would break
  every link and form on the page — but "click the sentence you don't
  understand" is the gesture people actually reach for. The text is flattened
  from the whole block element rather than one text node, because technical
  documentation is full of inline `<code>` and a sentence split across three
  nodes is still one sentence.

The answer renders as **plain text into a closed shadow root**, never as HTML.
The reply will eventually come from a model reading arbitrary web pages, some of
which contain text aimed at models; plain text means injected markup cannot
execute even if the model is talked into emitting it. For the same class of
reason the box builds its DOM node by node — an `innerHTML` assignment throws
outright on a site that enables Trusted Types.

Unlike the pet's speech bubble, which is `aria-hidden` decoration, the box is
content the user explicitly asked for: `role="dialog"`, `aria-modal="false"` so
it never traps focus on someone else's page, and the answer in an
`aria-live="polite"` region.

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

`npm test` runs Node's built-in test runner against a root `package.json` with
`"type": "module"`. No dependencies, no install step, and `tools/package.py`
never puts any of it in the store zip.

The suite covers two different kinds of failure.

**Logic.** The pure helpers have no browser dependencies: clock formatting and
break length (`session.js`), the idle discount in `activeMs()`, banking, growth
thresholds, streak continuation and decay, name normalisation and hour
milestones (`progress.js`), domain normalising (`blocklist.js`), reaction and
line picking with an injected random (`personality.js`), and sentence detection
(`ask.js`).

**Seams where Python and JS must agree with nothing linking them.** Every
sheet's real PNG dimensions against the geometry constants in `sprite.js`; the
animation order against `ANIMATION_NAMES`; the species registry in
`species.js` against the one in `tools/species.py`, id for id and in order — add
a creature to one side and forget the other and the suite says so.

**Wiring that only fails once a browser loads the extension.** A manifest naming
a file that isn't there; an import path that drifted during a refactor; a
`getElementById` for markup nobody added; a content script importing a module
that was never made web-accessible; an `innerHTML` assignment that would throw
on a site using Trusted Types; and the leaf rule below.

What still can't be checked here: the browser APIs, the rendered art, and the
overlay's behaviour on a real page.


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

The face is **Silkscreen** (OFL), self-hosted in `assets/fonts/` and
`docs/fonts/` — two copies, because Pages serves `docs/` as the site root and
can't reach `assets/`. Self-hosted rather than fetched from a font service,
since a third-party request would contradict the privacy policy served on the
landing page. It's the 3.5 KB Latin subset, and it renders lowercase as small
capitals, so copy set in it reads as caps whatever case it's written in.

`--display` falls back to the system monospace if the file is ever missing.

The same treatment is applied across the extension's own surfaces (popup, block
page, stats page) from the same tokens: `--edge`, `--shadow`, `--grid`. They're
duplicated per stylesheet rather than shared, because each page loads its own
CSS and there's no build step to hoist them. Body text stays in the system
font: the extension's own UI isn't pixel-styled, and a landing page should look
like the product it's advertising. That also avoids a webfont request, which
would contradict the "no third-party services" claim in the privacy section on
the same page.
