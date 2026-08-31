# Pomodomon — metering service

The extension cannot contain a model key: anyone can unzip a `.crx` and read
every string in it. This is the small service that holds the key instead,
counts how much each install has asked for, and passes short answers back.

**It never stores what anyone asked about.** The passage lives in memory for the
length of one request. There is no column for it, and there never will be.

Payments are designed but not built. The `licenses`, `license_devices` and
`orders` tables exist and `planFor()` already reads them, so turning the paywall
on later is adding endpoints rather than restructuring a live database.

---

## Which model answers is configuration

`MODEL_PROVIDER` picks an adapter. They all present one interface —
`complete({ system, user }) -> { text, tokensIn, tokensOut }` — so switching
provider is a config change and a key, not a rewrite.

| `MODEL_PROVIDER` | For | `MODEL_NAME` example |
| --- | --- | --- |
| `openrouter` *(default)* | One key, every model, easy switching | `google/gemini-2.5-flash-lite` |
| `openai-compatible` | Groq, Together, DeepInfra, vLLM, llama.cpp — set `MODEL_BASE_URL` | whatever that host calls it |
| `gemini` | Google direct. Cheaper per token, one more account | `gemini-2.5-flash-lite` |

Two things worth knowing before you pick:

- **OpenRouter is a broker.** Your users' text reaches OpenRouter *and* whichever
  provider it routes to. OpenRouter also adds a fee on credits.
- **If you use `gemini` directly, the key must be a paid one.** Google's free API
  tier reserves the right to use submitted content to improve their models.

### Free models are unreliable, and `openrouter/free` is the workaround

Verified against the live service: pinning a single free model id
(`google/gemma-4-26b-a4b-it:free`) returned **429 on the very first request**,
with no users at all —

    provider 429: "... is temporarily rate-limited upstream. Please retry shortly"

Free endpoints are shared across everyone on OpenRouter using them, so a single
pinned id is only as available as that one upstream happens to be right now.

`openrouter/free` is a router that picks whichever free model is available at
that moment, which is why it is what this deployment uses. It works — but
measured over 14 consecutive live requests it still failed roughly a third of
the time. Each failure is handled correctly (the pet says it cannot think, and
the request is not charged against the quota) so nothing breaks, but a third of
questions going unanswered is a poor first impression.

**Moving to a paid model is one line and a redeploy**, and it is the fix for
this. `google/gemini-2.5-flash-lite` at a fraction of a cent per question is the
obvious candidate; $5 of credit covers thousands.

### `PROVIDER_DATA_POLICY`, and the free models

| Value | Effect |
| --- | --- |
| `deny` *(default)* | Routes only to backends that retain nothing. Free endpoints are unreachable. |
| `allow` | Retention permitted. Required to use any `:free` model. |

The two are the same decision seen from either side: **OpenRouter's free
endpoints are free in exchange for keeping the prompt.** There is no
configuration where you get both.

Anything other than exactly `allow` is treated as `deny` — a typo in a config
variable fails closed.

If you set it to `allow`, three things need to change with it, and none of them
happen automatically:

1. The Chrome Web Store listing declares that the extension collects nothing.
   That stops being true.
2. The privacy policy has to say where the text goes and that it may be
   retained.
3. `README.md` and the landing page both still say the extension contains no
   networking code at all, which the relay already makes false.

Switching back is a variable and a `wrangler deploy`, not a code change. That is
the point of it being config.

---

## Deploying

```bash
npm install -g wrangler        # once
wrangler login

cd server
wrangler d1 create pomodomon   # copy the printed database_id into wrangler.toml
wrangler d1 execute pomodomon --remote --file=schema.sql

wrangler secret put MODEL_API_KEY      # your OpenRouter or Gemini key
wrangler secret put TOKEN_SECRET       # any long random string; see below
wrangler secret put TURNSTILE_SECRET   # optional — see "Turnstile" below

wrangler deploy
```

`wrangler deploy` prints your Worker's URL. Put it in `ASK_ENDPOINT` at the top
of `src/background/ask-relay.js`, reload the extension, and turn the feature on
in the stats page.

A `TOKEN_SECRET` worth using:

```bash
openssl rand -base64 48
```

Rotating it later: set `TOKEN_SECRET_PREVIOUS` to the old value first, deploy,
and tokens already in the wild keep verifying until they age out. Rotate without
that and every install silently re-registers.

---

## Endpoints

| | | |
| --- | --- | --- |
| `POST` | `/v1/register` | Once per install. Returns a signed token. |
| `POST` | `/v1/explain` | The question. Bearer token required. |
| `GET` | `/v1/status` | Plan, remaining, when the window frees up. |
| `GET` | `/v1/health` | Is it up. |

**Identity is server-issued on purpose.** If the client invented its own id, an
attacker could mint a million of them without ever talking to you. This way
creating an identity costs a request you can see, count, throttle and refuse.

**The quota is a rolling 24 hours, not a calendar day.** A "resets at midnight"
bucket needs a timezone, and the only source of one is the client — so anyone
who changes their reported offset farms extra resets. Counting the last 24 hours
needs no clock we don't own.

**`FREE_DAILY_CAP` is a variable, not a constant.** Tune it on real usage with
`wrangler deploy`; changing it does not need an extension update or a Chrome Web
Store review.

---

## Turnstile

Set `TURNSTILE_SECRET` and `/v1/register` requires a challenge token. Leave it
unset and the check is skipped — which is what local development wants.

**It is not wired up in the extension yet, and you should know why.** Turnstile
needs a DOM to render its widget, and an extension page's CSP (`script-src
'self'`) forbids loading Cloudflare's script. The way in is a sandboxed page
declared in the manifest, which gets a relaxed CSP and can `postMessage` the
token back — a contained piece of work, but not free.

Until then registration is unchallenged. At launch, with the free cap and the
per-minute burst limit in place, the worst a script achieves is a slow trickle
of sub-cent requests. It is worth doing before the paywall lands, or the first
time the `installs` table shows a cluster of registrations sharing a `net_hash`.

---

## What it costs

Inference is the small half. A question is roughly 300 tokens in and 100 out —
a fraction of a cent on a Flash-tier model, so a free user at the full cap every
day costs on the order of a couple of cents a month. Workers plus D1 runs around
$5/month and the free tier likely covers you for a long time.

*Verify current model pricing before planning around it; it moves.*

**There is deliberately no global spend ceiling.** A daily budget cap with a
circuit breaker would bound the worst case regardless of what gets past the
other controls. It was considered and left out by decision, so the worst case
here is bounded by the per-install and burst limits alone. Recorded so it reads
as a choice rather than an oversight, and so it is easy to revisit.
