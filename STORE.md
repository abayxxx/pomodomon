# Publishing to the Chrome Web Store

Everything needed for the listing, in the order the dashboard asks for it.

Build the upload with `python3 tools/package.py` — it zips only the runtime
files (manifest, `src/`, `assets/`) and names the zip after the manifest
version, so the two can't disagree.

---

## Before you start

- **A one-off $5 registration fee** for a Chrome Web Store developer account.
- **A privacy policy URL.** Required for any extension that requests
  permissions, even one that collects nothing. The section at the bottom of
  this file is written to be pasted onto a page — a GitHub Pages page, a Gist,
  or a `PRIVACY.md` in this repo all count.
- **Screenshots**, 1280×800 or 640×400, between one and five. Take them
  yourself: the popup mid-session, the stats page with a filled heatmap, and
  the block page are the three that sell it.

---

## Listing

**Name:** Pomodomon

**Summary** (132 max, currently 121)

> Focus to raise your Pomodomon — pick from five pixel creatures that study beside you, block distractions, and grow with every hour.

**Category:** Productivity · **Language:** English

**Description**

> Most Pomodoro timers are a countdown and a guilt trip. Pomodomon gives you a
> study companion instead.
>
> Start a focus session and your creature appears in the corner of
> your page and gets to work alongside you. Distracting sites are gated while
> the timer runs — they land on your pet's own "not now" page instead. Every
> minute you actually focus is banked, and your buddy grows on it, through three
> stages you earn over weeks.
>
> Pick from five: a soft green slime, a small dragon, a big-eared sparker, a
> drifting ghost, or a little machine. They're different creatures rather than
> five colours of one, and switching keeps every hour you've banked.
>
> • Five creatures to choose from, each with three growth stages
> • Pomodoro timer with work and break sessions, and a countdown on the toolbar
> • Site blocking during focus only — breaks are always yours
> • A pet that reacts: it studies when you study, celebrates when you finish,
>   and dozes off if you skip a day
> • Daily streaks, and a year-long heatmap of every day you studied
> • Name your pet, drag it anywhere, resize it, or hide it entirely
>
> Only real focus counts. Sessions you abandon bank nothing, and time you spend
> away from the keyboard is subtracted — so the growth means something.
>
> Everything stays on your computer. No account, no sign-in, no sync, no
> analytics. The only thing that ever leaves your computer is a sentence you
> deliberately ask about, and only if you switch that feature on.

---

## Permission justifications

The dashboard asks for these one by one. Be specific — vague answers are the
usual cause of a slow review.

**`declarativeNetRequest`**
> Blocks the user's chosen distracting sites for the duration of a focus
> session, and only then. Rules are added when a session starts and removed
> when it ends, is stopped, or is interrupted.

**Host permissions (`<all_urls>`)**
> Two uses. First, blocked sites are redirected to a page bundled inside the
> extension that shows the timer remaining, which requires host access to the
> sites on the user's block list. Second, a small companion sprite is drawn in
> the corner of pages so the user can see their session state without opening
> the popup. The user's block list is theirs to edit, and page content is never
> read, collected, or transmitted.

**`storage`**
> Saves the timer state, the user's focus history and streaks, their pet's name,
> and their preferences. Local only.

**`alarms`**
> Runs the session timer. An alarm is what lets a session survive the popup
> closing and the service worker being unloaded.

**`idle`**
> Detects when the user steps away mid-session so that time can be subtracted
> from what the session banks. This is what keeps the pet's growth honest. It
> reports idle/active state only — never what the user is doing.

**`notifications`**
> Tells the user a focus session or break has finished, since the popup is
> usually closed while they work.

**Single purpose**
> A Pomodoro focus timer with a virtual pet that grows as the user accumulates
> focus time.

**Are you using remote code?** No.

---

## Data safety

**This changed in 1.3.0 and must not be submitted as it was before.** The
answer box sends text off the device, so "does not collect" is no longer true
for every category and declaring otherwise is a policy violation, not a
rounding error.

Tick **Website content** — *"Text, images, sounds, videos, or hyperlinks from
web pages"* — and declare it as:

- collected: yes
- used for: **app functionality only**
- sold to third parties: no
- used for creditworthiness or lending: no
- transferred off-device: yes, to the developer's own service and from there to
  an AI provider, in order to produce the requested explanation

Then tick the three certification boxes as usual. Everything below is still
true and worth stating in the justification field:

- No account, no sign-in, no email, no analytics, no telemetry
- The timer, focus history, streaks, pet and block list never leave the device
- Nothing is sent unless the user turns the feature on and selects a sentence
- Blocking never reads page content; it works on URLs the user chose
- Uninstalling removes everything stored locally

**While the preview runs on a free AI endpoint**, the provider may retain what
is sent. Say so in the listing and the policy. Moving to a paid endpoint with
retention refused (`PROVIDER_DATA_POLICY = "deny"`) removes that sentence — see
`server/README.md`.

---

## Privacy policy

Paste this somewhere public and give the store the URL.

> **Pomodomon privacy policy**
>
> **What never leaves your computer.** Your focus history, streaks, your pet's
> name and species, your block list and your preferences are stored on your own
> computer using the browser's extension storage. None of it is ever sent
> anywhere. There is no account, no sign-in, no sync, no analytics and no
> telemetry. Site blocking never reads the content of a page; it works only on
> the addresses you chose.
>
> **What leaves, and only if you ask it to.** "Ask your buddy" is off until you
> turn it on. When it is on and you select a sentence and ask about it, that
> sentence — along with the page's title and address — is sent to our server and
> passed to an AI provider so it can be explained. Nothing else about the page,
> and nothing else about your browsing, is sent. We do not store your questions
> or the answers; we keep only a count of how many questions each copy of the
> extension has asked, so a daily limit can be applied. No account or email is
> involved — your copy of the extension is given a random identifier used for
> nothing else.
>
> **While this feature is in preview** it runs on a free AI endpoint, and those
> providers may retain what is sent to them. If you would rather not make that
> trade, leave the feature switched off; everything else works exactly as
> described above.
>
> Removing the extension removes everything it stored on your computer.
>
> Questions: https://github.com/abayxxx/pomodomon/issues

---

## What to expect

Review usually takes a few days, but **broad host permissions get more
scrutiny** and can push it to a couple of weeks. If it's rejected, the notice
names the specific policy — it's normally a permission justification that was
too vague rather than anything in the code.

After the first publish, updates need a version bump in `manifest.json` before
`package.py` will produce a zip the store accepts.
