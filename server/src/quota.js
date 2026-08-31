// How much asking is left.
//
// A rolling 24-hour window rather than a calendar day. A "resets at midnight"
// bucket needs a timezone, and the only source of one is the client — which
// means anyone who changes their reported offset farms extra resets. Counting
// the last 24 hours needs no clock we don't own, and it reads well in the pet's
// voice: "ask me again in about three hours."

export const WINDOW_MS = 24 * 60 * 60 * 1000;

/** The cap for a plan. Config, not a constant, so it moves without a release. */
export function capFor(env, plan = 'free') {
  if (plan !== 'free') return Number(env.PAID_DAILY_CAP || 300);
  return Number(env.FREE_DAILY_CAP || 10);
}

/**
 * What the caller has left, and when the oldest request ages out.
 *
 * Only successful requests count. A session the model failed to answer must not
 * cost someone a question — they got nothing for it.
 */
export async function checkQuota(db, installId, cap, now = Date.now()) {
  const since = now - WINDOW_MS;
  const { results } = await db
    .prepare(
      `SELECT at FROM usage
        WHERE install_id = ?1 AND at > ?2 AND status = 'ok'
        ORDER BY at ASC`,
    )
    .bind(installId, since)
    .all();

  const used = results.length;
  const remaining = Math.max(0, cap - used);
  // When the window is full, the oldest call falling out is when the next one
  // becomes possible.
  const resetInMs = used >= cap && results.length ? results[0].at + WINDOW_MS - now : 0;

  return { used, remaining, allowed: remaining > 0, resetInMs: Math.max(0, resetInMs) };
}

export async function recordUsage(db, row) {
  await db
    .prepare(
      `INSERT INTO usage (install_id, at, mode, tokens_in, tokens_out, latency_ms, model, status)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
    )
    .bind(
      row.installId,
      row.at,
      row.mode,
      row.tokensIn ?? 0,
      row.tokensOut ?? 0,
      row.latencyMs ?? 0,
      row.model ?? null,
      row.status,
    )
    .run();
}

/**
 * The plan an install is on today.
 *
 * Everyone is on `free` until payments land — but the lookup exists now, and
 * reads the licence tables that already exist, so switching the paywall on is
 * adding endpoints rather than rewriting this path.
 */
export async function planFor(db, installId, now = Date.now()) {
  const row = await db
    .prepare(
      `SELECT l.plan, l.expires_at FROM licenses l
         JOIN license_devices d ON d.license_id = l.license_id
        WHERE d.install_id = ?1 AND l.status = 'active'
        ORDER BY l.expires_at DESC LIMIT 1`,
    )
    .bind(installId)
    .first();

  // Three days of grace, so a slow renewal never cuts someone off mid-session.
  const GRACE_MS = 3 * 24 * 60 * 60 * 1000;
  if (row && row.expires_at + GRACE_MS > now) {
    return { plan: row.plan, expiresAt: row.expires_at };
  }
  return { plan: 'free', expiresAt: null };
}
