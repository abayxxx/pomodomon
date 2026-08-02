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

> Focus to raise your Pomodomon — a pixel creature that studies beside you, blocks distractions, and grows with every hour.

**Category:** Productivity · **Language:** English

**Description**

> Most Pomodoro timers are a countdown and a guilt trip. Pomodomon gives you a
> study companion instead.
>
> Start a focus session and a little pixel creature appears in the corner of
> your page and gets to work alongside you. Distracting sites are gated while
> the timer runs — they land on your pet's own "not now" page instead. Every
> minute you actually focus is banked, and your buddy grows on it, through three
> stages you earn over weeks.
>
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
> analytics. The extension contains no networking code at all.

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

Tick **does not collect** for every category. All of these are true:

- No data leaves the device — the extension makes no network requests
- No analytics, no telemetry, no third-party services
- No account, no sign-in
- Page content is never read; blocking works on URLs the user chose
- Uninstalling removes everything

---

## Privacy policy

Paste this somewhere public and give the store the URL.

> **Pomodomon privacy policy**
>
> Pomodomon does not collect, transmit, or share any data.
>
> Everything the extension records — your focus history, streaks, your pet's
> name, your block list and preferences — is stored locally on your own computer
> using the browser's extension storage. It never leaves your device. The
> extension contains no networking code, no analytics, and no third-party
> services, and it does not read the content of the pages you visit.
>
> Removing the extension removes everything it stored.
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
