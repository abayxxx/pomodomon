// The bot check on registration.
//
// The highest-leverage control in the whole service, and the reason identity is
// server-issued at all. The asymmetry is total: a real person registers once
// per install and never sees it, while a script rotating identities meets the
// challenge on every single attempt.
//
// Optional by configuration — leaving TURNSTILE_SECRET unset skips it, which is
// what local development wants and what production must never do.

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export async function verifyTurnstile(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return { ok: true, skipped: true };
  if (!token) return { ok: false, reason: 'missing' };

  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET);
  form.append('response', token);
  if (ip) form.append('remoteip', ip);

  try {
    const response = await fetch(VERIFY_URL, { method: 'POST', body: form });
    const payload = await response.json();
    return payload.success ? { ok: true } : { ok: false, reason: 'rejected' };
  } catch {
    // Cloudflare being unreachable must not stop people installing the
    // extension. The per-install and burst limits still apply downstream.
    return { ok: true, degraded: true };
  }
}
