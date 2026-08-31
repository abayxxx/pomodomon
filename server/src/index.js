// Pomodomon's metering service.
//
// Three endpoints and one job: hold the model key the extension must never
// contain, count how much each install has asked for, and pass short answers
// back. What it deliberately does not do is remember anything anyone asked —
// the passage is held for the length of one request and never written down.
//
// Payments are designed but not built. The licence tables exist and planFor()
// already reads them, so turning the paywall on is adding endpoints rather than
// restructuring a live database.

import { bearer, clientIp, json, preflight, readJson } from './http.js';
import { CAPS, MODES, systemPrompt, trimAnswer, userPrompt } from './prompt.js';
import { checkQuota, capFor, planFor, recordUsage } from './quota.js';
import { issueToken, networkHash, newInstallId, verifyToken } from './tokens.js';
import { providerFor } from './providers/index.js';
import { verifyTurnstile } from './turnstile.js';

/** Nobody clicks faster than this. Scripted loops do. */
const BURST_PER_MIN = 6;
/** How long each attempt at the model gets before the pet gives up on it. */
const MODEL_TIMEOUT_MS = 11_000;
/** Transient upstream failures get one more go. See completeWithRetry(). */
const RETRY_DELAY_MS = 700;

const secrets = (env) => [env.TOKEN_SECRET, env.TOKEN_SECRET_PREVIOUS].filter(Boolean);

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return preflight();

    try {
      if (url.pathname === '/v1/register' && request.method === 'POST') {
        return await register(request, env);
      }
      if (url.pathname === '/v1/explain' && request.method === 'POST') {
        return await explain(request, env, ctx);
      }
      if (url.pathname === '/v1/status' && request.method === 'GET') {
        return await status(request, env);
      }
      if (url.pathname === '/v1/health') {
        return json({ ok: true });
      }
      return json({ error: 'not_found' }, 404);
    } catch (error) {
      // Whatever went wrong, the caller learns nothing from it.
      console.error('unhandled', error?.stack || error);
      return json({ error: 'server_error' }, 500);
    }
  },

  /** Usage rows are operations data with a short shelf life. */
  async scheduled(_event, env) {
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    await env.DB.prepare('DELETE FROM usage WHERE at < ?1').bind(cutoff).run();
  },
};

// --- registration ------------------------------------------------------------

/**
 * One call per install, and the only place an identity is created.
 *
 * Client-generated ids would let an attacker mint a million of them without
 * ever talking to us; this way each one costs a request that can be seen,
 * counted and challenged.
 */
async function register(request, env) {
  const body = (await readJson(request)) ?? {};
  const ip = clientIp(request);

  const check = await verifyTurnstile(env, body.turnstileToken, ip);
  if (!check.ok) return json({ error: 'challenge_failed' }, 403);

  const installId = newInstallId();
  const now = Date.now();
  const netHash = await networkHash(env.TOKEN_SECRET, ip);

  await env.DB.prepare(
    `INSERT INTO installs (install_id, instance_id, registered_at, last_seen_at, ext_version, net_hash)
     VALUES (?1, ?2, ?3, ?3, ?4, ?5)`,
  )
    .bind(
      installId,
      typeof body.instanceId === 'string' ? body.instanceId.slice(0, 128) : null,
      now,
      typeof body.version === 'string' ? body.version.slice(0, 16) : null,
      netHash,
    )
    .run();

  return json({
    token: await issueToken(env.TOKEN_SECRET, installId, now),
    plan: 'free',
    cap: capFor(env, 'free'),
  });
}

// --- the question ------------------------------------------------------------

async function authenticate(request, env) {
  const claims = await verifyToken(secrets(env), bearer(request));
  if (!claims) return null;
  const row = await env.DB.prepare('SELECT blocked FROM installs WHERE install_id = ?1')
    .bind(claims.installId)
    .first();
  // A token signed by us for an install we have no record of is a token from
  // before a database reset — treat it as unregistered rather than as an error.
  if (!row || row.blocked) return null;
  return claims;
}

/** Cheap scripted-loop guard, counted over the same usage rows as the quota. */
async function burstOk(env, installId, now) {
  const { results } = await env.DB.prepare(
    'SELECT at FROM usage WHERE install_id = ?1 AND at > ?2',
  )
    .bind(installId, now - 60_000)
    .all();
  return results.length < BURST_PER_MIN;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * One retry on a transient upstream failure.
 *
 * Shared free endpoints spend a lot of their time rate-limited, and a 429 there
 * means "busy right now", not "no". Measured on the live service, a single
 * pinned free model failed on the first request and the free router failed
 * roughly half the time — most of it 429s that a second attempt a moment later
 * would have cleared.
 *
 * Only for 429 and 5xx. A 401 is a bad key and a 404 is a model that does not
 * exist; retrying those wastes the user's time to arrive at the same answer.
 * A refusal is a decision, not a failure, so it is not retried either.
 */
async function completeWithRetry(provider, args) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await provider.complete({ ...args, signal: AbortSignal.timeout(MODEL_TIMEOUT_MS) });
    } catch (error) {
      const transient = error?.status === 429 || (error?.status >= 500 && error?.status < 600);
      if (attempt === 1 || !transient || error?.declined) throw error;
      console.warn(`provider ${error.status}, retrying once`);
      await sleep(RETRY_DELAY_MS);
    }
  }
  throw new Error('unreachable');
}

async function explain(request, env, ctx) {
  const claims = await authenticate(request, env);
  if (!claims) return json({ error: 'unregistered' }, 401);

  const body = (await readJson(request)) ?? {};
  const mode = MODES.includes(body.mode) ? body.mode : 'explain';
  const text = typeof body.text === 'string' ? body.text.trim() : '';

  // The client validates too. This is the copy that counts.
  if (text.length < 3) return json({ status: 'error' }, 400);
  if (text.length > CAPS[mode]) {
    return json({ status: 'too-long', cap: CAPS[mode], length: text.length });
  }

  const now = Date.now();
  const { installId } = claims;
  const { plan, expiresAt } = await planFor(env.DB, installId, now);
  const cap = capFor(env, plan);

  if (!(await burstOk(env, installId, now))) {
    return json({ status: 'capped', remaining: 0, resetInMs: 60_000, plan }, 429);
  }

  const quota = await checkQuota(env.DB, installId, cap, now);
  if (!quota.allowed) {
    return json({ status: 'capped', remaining: 0, resetInMs: quota.resetInMs, plan });
  }

  const started = Date.now();
  let result = null;
  let outcome = 'error';

  try {
    result = await completeWithRetry(providerFor(env), {
      system: systemPrompt(mode),
      user: userPrompt({ text, title: str(body.title, 120), host: str(body.host, 80) }),
    });
    outcome = 'ok';
  } catch (error) {
    outcome = error?.declined ? 'declined' : 'error';
    console.error('provider', error?.stack || error);
  }

  // Recorded either way — a failure is not charged against the quota, but it is
  // still the only signal that something is wrong out there.
  const usage = {
    installId,
    at: now,
    mode,
    tokensIn: result?.tokensIn ?? 0,
    tokensOut: result?.tokensOut ?? 0,
    latencyMs: Date.now() - started,
    model: result?.model ?? null,
    status: outcome,
  };
  // The answer is already on its way back; the bookkeeping can finish after.
  ctx.waitUntil(
    Promise.all([
      recordUsage(env.DB, usage),
      env.DB.prepare('UPDATE installs SET last_seen_at = ?2 WHERE install_id = ?1')
        .bind(installId, now)
        .run(),
    ]).catch((error) => console.error('bookkeeping', error?.stack || error)),
  );

  if (outcome !== 'ok') {
    return json({ status: outcome, remaining: quota.remaining, plan });
  }

  return json({
    status: 'ok',
    answer: trimAnswer(result.text),
    // Already decremented for this call, which is what the footer should show.
    remaining: Math.max(0, quota.remaining - 1),
    resetInMs: quota.resetInMs,
    plan,
    expiresAt,
  });
}

// --- how much is left --------------------------------------------------------

async function status(request, env) {
  const claims = await authenticate(request, env);
  if (!claims) return json({ error: 'unregistered' }, 401);

  const now = Date.now();
  const { plan, expiresAt } = await planFor(env.DB, claims.installId, now);
  const cap = capFor(env, plan);
  const quota = await checkQuota(env.DB, claims.installId, cap, now);

  return json({ plan, cap, remaining: quota.remaining, resetInMs: quota.resetInMs, expiresAt });
}

const str = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
