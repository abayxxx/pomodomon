# Pomodomon — Design Doc

A cross-browser extension for the Pomodoro technique, built around a **cute
pixel-art pet that studies with you**. You start a focus session, the pet
appears and studies alongside you, distracting sites are blocked while the timer
runs, and the pet **visibly grows as your total focus time adds up** — so you
feel like you're growing *with* your buddy.

> Status: **shipped and past the MVP.** Everything in §11's "In ✅" list works;
> nothing from "Out ❌" has crept in. This doc is now a record of the intent
> *and* of where the build went further — see §7, §13 and §14, all three of
> which grew past the original plan.
>
> 1.3.0 delivered §14's v4 (five creatures) far more cheaply than that table
> predicted, and added an opt-in answer box whose service is designed but not
> built. Still open: per-day/week charts (§6), streak milestone rewards (§5),
> and Firefox (§10).
>
> See `ARCHITECTURE.md` for how it's actually put together, and `README.md`
> to install it.

---

## 1. Vision

Think **Tamagotchi meets a study companion**. Not a productivity nag — a little
creature you get attached to, who works when you work, celebrates when you
finish, and grows up over weeks of study sessions. The emotional hook is the
relationship: *"I don't want to let my buddy down, and I love watching us both
grow."*

**North-star feeling:**
> You and a little pixel creature, starting small, building a study habit
> together — it grows as you rack up focus hours, its world fills with things
> you earned, your focus history lights up day by day, and months later you've
> got a grown companion and visible proof that *you* grew too.

---

## 2. Core loop

```
press shortcut (Cmd+Shift+S) / click icon → pick 25 min → pet perks up, studies
   │
   ├─ you focus          → pet does cozy study animations, timer counts down
   ├─ you open YouTube    → site blocked; pet block-page: "not now, X min left"
   ├─ you drift to a tab  → pet looks up, worried/sad (soft guilt, never a cage)
   │
session ends → pet celebrates + focus minutes banked + streak +1
   │
enough total minutes → pet grows to next stage (little celebration event)
```

---

## 3. The character

Cuteness is the whole product, so the pet must be adorable and feel **alive**
even at stage one.

### Design principles
- **Kawaii proportions** — big round head, tiny body, huge expressive eyes, soft
  / squishy shapes, warm pastel palette, a little bounce.
- **Expression is ~80% of cuteness** — the eyes + tiny mouth reacting (sleepy,
  focused-tongue-out, proud, worried) carry the personality.
- **Squash & stretch** — even 4 frames of gentle breathing/jiggle make it feel
  huggable.
- **Idle personality** — doodles, dozes off then jolts awake, sips a tiny drink,
  high-fives you at session end.

### Candidate creatures
- 🫧 **Study slime** — round blob, endlessly expressive, **easiest to animate**
  (personality lives in the eyes + squish). Great placeholder/MVP pick.
- 🐱 **Mochi cat** — squishy cat with a scarf + tiny book. Safest "aww".
- 🦎 **Axolotl** — pink, smiley, floppy gills. Very on-trend adorable, standout.
- 🦫 **Capybara** — calm zen study energy.
- 👻 **Tiny ghost scholar** — marshmallow ghost in round glasses; great for
  late-night study.

**Leaning:** start with the **slime** (cheapest + most expressive) for the MVP,
keep others as future collectible pets.

### Growth = growing up, NOT RPG tiers
Avoid "Elder form / prestige / tier 5" language. It's a **warm life-arc of one
creature getting cozier and more capable**:

```
day 1     teeny sleepy baby — can barely stay awake, naps on the book
   │
a bit in  wobbly toddler — actually opens the book, determined face,
          maybe little round glasses
   │
cozier    confident lil' student — its own tiny desk, a lamp, a growing
          stack of books it "read" with you
   │
grown     cozy scholar with a snug study nook you built together
```

Growth shows through the pet **getting cozier and more expressive**, plus its
environment filling in — not just "a bigger sprite."

---

## 4. Progression — grow with the pet

- **Evolution is tied to REAL cumulative focus minutes** (completed sessions with
  blocking active), not clicks. This keeps growth *earned* and meaningful.
- **3 growth stages for the MVP** (baby → mid → grown), each a new sprite sheet
  with its own idle animations.
- **Built:** stages are told apart by **hats**, not size — a propeller beanie,
  then a baseball cap, then a mortarboard and scarf. At 64px you only ever see
  one stage at a time, so size alone reads as nothing.
- Hitting a stage is a **little event** — screen celebration, the pet transforms.
  The "my buddy leveled up because I studied" moment is the hook.
- **Protect the magic — keep it un-cheeseable:** count only real focus, and use
  **idle-detection** so leaving the timer running while away doesn't count.

---

## 5. Streaks — the habit engine

- **Daily streak** — study each day, streak grows; pet gets happier/more
  energetic with routine.
- **Ghosting has feelings** — skip days and the pet looks lonely/sleepy. Gentle
  guilt, *never* punishing enough to feel bad (Tamagotchi, not a nag).
- **Streak milestones** (7 / 30 / 100 days) unlock exclusive items (later phase).

---

## 6. Stats page — where growth becomes visible

The place users *see* themselves grow:

- **Focus heatmap** — GitHub-contributions-style grid; every studied day lights
  up. Watching months fill in is hugely motivating.
- **Totals** — lifetime focus hours, sessions completed, current & best streak.
- **The pet's journey** — a timeline of its evolutions with dates
  ("hatched Jan 3, became grown Feb 20"). Their history + the pet's, intertwined.
- **Per-day / per-week charts** of focused time.

---

## 7. Emotional glue

- **Name your pet** — cheap to build, huge attachment payoff.
- **It remembers you** — greets you back after time away, reacts to milestones
  ("we've studied 50 hours together!").
- **Small idle personality** — doodling, waving when you return, celebrating
  with you.

### Built: it lives on the page

This went further than the bullets above. The pet is **not just a session
overlay** — it stays on screen whether or not a timer is running, which turns it
from a status indicator into something you keep company with:

- **Always present**, idling between sessions. It dozes instead once a day
  passes without studying (§5's "ghosting has feelings").
- **Three sizes** — 64 / 96 / 128px, chosen on the stats page. Only whole
  multiples of the 32px source drawing, so upscaling stays crisp.
- **Draggable** — put it wherever it doesn't get in your way. Position persists
  across pages and is clamped to the viewport, so it can never end up stranded
  off-screen.
- **Hover reactions** — twelve of them: waving, doodling, sipping, stretching,
  peeking, bouncing, thinking, wobbling, shaking, napping, cheering, spinning.
  Random, never the same one twice in a row, each with its own pool of lines
  (82 in total).
- **Unprompted idling** — every 24–55 seconds it does one of those on its own,
  silently. §3 asked for "doodles, dozes off, sips a tiny drink"; this is that,
  and it's affordable because animations are generated (§13).
- **Mid-session it doesn't look up.** Hovering during focus gets you a word
  ("eyes on the book") while it keeps reading. Breaking off to drink tea while
  the timer runs would undercut the whole premise of studying *with* you.
- **It can always be dismissed** — a hide button on the pet itself, and the
  popup offers the way back. An always-present overlay with no off switch is how
  an extension gets uninstalled.

**Naming is offered after the first completed session**, not on install. Asking
someone to name a creature they haven't met yet is friction; asking right after
you've finished something together is the moment there's anything to be attached
to.

---

## 8. Reward economy — DEFERRED (v2+)

The most **art-heavy** part, so it's cut from the MVP. Note: the *engineering*
(coins, storage, unlock logic) is tiny — the cost is **content (art)**.

> **This reasoning has weakened.** The art is now generated (§13), so "every
> item must be drawn" is no longer true. Room decor is static shapes, and
> palette-swap recolours are a hue rotation in an OKLCH ramp — both are exactly
> what the renderer is good at. The strategy below still holds in its
> *ordering*, but the cost that justified deferring v2 is much lower than this
> section assumed. Worth re-deciding rather than inheriting.

- Finish a session → earn coins/XP (scaled to session length, so a real 25-min
  Pomodoro pays more than a 5-min one).
- Spend on cosmetics: **room decor** (desk, lamp, plants, posters) and later
  **worn outfits** (hats, scarves), plus additional **collectible pets**.
- Cosmetics are **earned through focus** → the pet's cozy decorated room becomes
  a visible trophy case of effort.

### Art-cost strategy (when we build it)
1. **Room decor before worn outfits** — room items are *static* sprites (cheap);
   worn items must track every animation frame (expensive: per-frame anchors).
2. **Palette swaps = free variety** — same sprite recolored = a "new" item.
3. **Tiny canvas** — 32×32 or 48×48; less to draw, enforces the chunky cute look.
4. **Calm idle animation** — if the body barely moves, a hat can sit at a single
   position and still look right (dodges the anchor problem). Design the base
   animation cosmetic-friendly from the start.
5. **Extra pets last** — each new creature is a full sprite set (all stages +
   animations), the most expensive content.

---

## 9. Hard constraints & honest limits

**These shaped the design — don't relitigate them later.**

- ❌ **Cannot hard-block tab switches / tab closes / Cmd+Tab.** Browsers forbid
  extensions from trapping users (it's malware behavior). So enforcement is
  **soft**: block distracting *sites* (content) + make the pet react emotionally
  when you drift. You gate *content*, never the *user's actions*.
- 🌐 **Browser-only.** The pet lives on web pages inside the browser (a
  content-script overlay), not roaming the whole desktop. For a study companion
  that's fine — you study *in* the browser. A full-desktop pet would need a
  separate native/Electron app.
- 🎨 **Art is the cost center, not code.** Engineering scales cheaply; every
  sprite must be drawn. Keep art scope tiny for the MVP.

---

## 10. Technical architecture (Manifest V3 / WebExtensions)

Targets Chrome / Edge / Firefox / Brave / Opera with minor per-browser tweaks.

| Concern | Mechanism |
| --- | --- |
| Timer (survives popup closing) | `chrome.alarms` in the service worker — single source of truth |
| Start shortcut | `chrome.commands` (`Cmd+Shift+S`) |
| Popup UI (start/stop, time left) | extension popup (HTML/JS) |
| Pet overlay on pages | content script injecting a sprite element pinned to a corner |
| Pixel animation | sprite sheet + CSS `steps()`, `image-rendering: pixelated` (or `<canvas>`) |
| Site blocking | `chrome.declarativeNetRequest` — enable rules on start, disable on end |
| Block page | bundled HTML showing the pet + remaining time |
| Persistence (streaks, totals, growth, name) | `chrome.storage.local` |
| Stats page | extension options page reading storage, drawing the heatmap |
| Distraction detection | `chrome.tabs.onActivated` / window `blur` |

### Component sketch
```
manifest.json
service-worker.js      → timer (alarms), state machine, blocking rules on/off
popup/                 → start session, show time left
content-script/        → inject + animate the corner pet, react to state
block-page/            → the "not now" pet page shown for blocked sites
options/ (stats page)  → heatmap, totals, pet journey timeline
assets/                → sprite sheets (1 pet, 3 stages, ~5 animations)
storage schema         → { petName, stage, totalFocusMinutes, streak,
                           bestStreak, lastStudyDate, history[], blocklist[] }
```

### Built: what changed

Every mechanism above survived contact. Three notes on where reality differs:

- **Distraction detection** uses the content script's own `visibilitychange`
  rather than `chrome.tabs.onActivated` — same result, no tabs permission, no
  polling.
- **Firefox isn't wired up.** MV3 there wants `background.scripts` instead of
  `background.service_worker`. Chrome / Edge / Brave / Opera all work.
- **Storage grew** past the sketch. It's four top-level keys, not one blob:

```
session   → the running timer + the just-finished outcome (idle time included,
             so banking can subtract it)
profile   → petName, stage, totalFocusMinutes, sessionsCompleted, history{},
             journey[], streak, bestStreak, lastStudyDate
settings  → petHidden, petPosition        (the live-in pet, §7)
blocklist → domains gated during focus
```

Splitting them matters: a UI toggle writes `settings` and can never touch
`profile`, which is the pet's earned history.

---

## 11. MVP scope

**Goal:** *Start a focus session, a cute pixel pet studies with you in the
corner, distracting sites are blocked while it runs, and the pet visibly grows
as your total focus time adds up.*

### In ✅
- One pet, **3 growth stages** (baby → mid → grown)
- Pomodoro timer — start via `Cmd+Shift+S` + popup; work + break
- Corner pet overlay with state animations
- Site blocking during focus + pet block-page
- Daily streak (basic)
- Stats page — total hours, sessions, current/best streak, simple heatmap
- Name your pet
- Progress saved locally

### Out ❌ (later phases)
- Shop / coins / cosmetics / outfits / room decor
- Multiple collectible pets
- Break mini-games, sounds, cloud sync, accounts

### Art checklist (intentionally tiny)
One pet, on a 32–48px canvas, these animations only:
1. **Idle** (breathing/blink) — 2–4 frames
2. **Studying** (writing/reading) — 2–4 frames
3. **Celebrate** (session done) — 2–4 frames
4. **Sad/worried** (you drifted) — 1–2 frames
5. **Sleepy** (no session / neglected) — 1–2 frames

× 3 growth stages = the entire MVP art scope.

### The make-or-break
The pet must feel **alive and cute at stage 1** — that first impression decides
whether people bond before any shop exists. Spend the most care on the **baby
stage idle + study animations**.

---

## 12. Build order (milestones)

1. **Skeleton** — manifest, service worker, popup with a working timer (no pet)
2. **Blocking** — `declarativeNetRequest` on/off with the timer + block page
3. **Pet overlay** — inject the sprite, wire animations to timer state
4. **Progression** — bank focus minutes, growth stages, the "level up" moment
5. **Streaks + stats page** — daily streak, totals, heatmap
6. **Polish** — name-your-pet, personality touches

**Ship after 5; 6 is polish.**

> All six were built in order. A seventh pass followed that isn't in this list:
> the live-in companion behaviour in §7 (always-on, draggable, hover reactions)
> and the procedural art pipeline in §13.

---

## 13. Art plan (who makes the pet)

The original plan was a hand-authored placeholder sprite, swapped later for
asset-pack, hand-drawn, or commissioned art. **What we built instead: the art is
generated.**

### Built: a procedural renderer

`tools/render.py` draws the pet from a description rather than pixel by pixel.
The body is a **signed distance field** — an ellipse intersected with the ground
line — and everything else is arithmetic over it: glow-from-the-centre shading,
an OKLCH colour ramp that warms toward the core and cools toward the rim, and
squash that preserves volume. Animations are **easing curves over pose
parameters**, so the in-betweens are computed.

Why this beat the original plan:

- **Frames are nearly free.** 8 frames × 8 animations × 3 growth stages = 192
  frames, none of them drawn by hand. The plan assumed 2–4 frames each because
  every one had to be.
- **Resolution independence.** A field isn't a bitmap, so the 16px icon is
  composed *for* 16px instead of being a mushy downscale.
- **Growth is a parameter.** A stage is the same creature at a different scale
  with proportionally larger eyes — not a new sprite set.

**Where the design came from:** an AI-generated character reference, with the
renderer then tuned to match it. That division works far better than asking a
model for 192 consistent frames — a person (or a model) art-directs one image,
and the code produces animation that always loops.

**The swap path still holds.** Everything loads one sheet: 512×1536, eight 64px
frames across, 24 rows in stage-major order. Drop in hand-drawn art with that
layout and no code changes — the original plan's options (asset packs, Aseprite,
a commission) all remain open.

**Honest limit:** this is good *generated* art, not character work. The three
stages are one creature at three sizes plus a scarf. An artist would give the
baby different proportions entirely, not just a smaller body.

---

## 14. Roadmap beyond MVP

| Phase | Art cost | What |
| --- | --- | --- |
| **MVP** | 1 pet | Pet + growth + timer + blocking + streaks + stats. No shop. |
| **v2** | low | Room-decor shop (static items) + palette-swap recolors |
| **v3** | medium | Worn outfits/accessories (the per-frame anchor work) |
| **v4** | high | Additional collectible pets — **done in 1.3.0**, five to choose from |

Later drips of content (new items monthly) double as retention.

> The **art cost** column assumed every item was hand-drawn. With the generated
> pipeline (§13), v2's static decor and palette-swap recolours are close to
> free, and v3's per-frame anchor problem is tractable because poses are
> parameters — a hat can track a computed head position instead of needing an
> anchor painted into all 192 frames.
>
> v4 turned out cheaper than this table assumed, and for a reason worth
> recording: the expensive part of a new creature was never the frames, it was
> deciding what it looks like. Once the renderer took a *species* — a palette, a
> silhouette, a face position, and parts to draw — the animation curves came for
> free, because a pose is a vocabulary every body can interpret. Five creatures
> cost one refactor and four silhouettes rather than 1,632 drawings.
>
> The constraint that mattered was making them *differ in shape*, not colour.
> Five recolours of the same dome would have been worthless — the point of
> choosing is that the choice shows. Wisp (which never touches the ground) and
> Bolt (which barely squashes) are the two that proved the abstraction was real
> rather than cosmetic.
