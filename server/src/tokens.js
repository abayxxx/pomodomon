// Install tokens.
//
// The client does not invent its own identity. It asks for one, and gets back
// a short signed string it presents on every later request. That is the whole
// point: minting an identity becomes a request we can see, count, throttle and
// refuse, rather than something that happens invisibly in someone's browser.
//
// A signed token rather than a random opaque one so the common path — every
// /v1/explain call — verifies with a hash instead of a database read.

const encoder = new TextEncoder();

const b64url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

async function key(secret) {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
}

async function sign(secret, message) {
  return b64url(await crypto.subtle.sign('HMAC', await key(secret), encoder.encode(message)));
}

export function newInstallId() {
  return crypto.randomUUID();
}

/** `<install id>.<issued at>.<signature>` — short enough to sit in a header. */
export async function issueToken(secret, installId, issuedAt = Date.now()) {
  const body = `${installId}.${issuedAt}`;
  return `${body}.${await sign(secret, body)}`;
}

/**
 * Verify and unpack, or null. Never throws and never says *why* it failed:
 * a caller cannot tell a bad signature from a malformed token, which is one
 * fewer thing to probe at.
 *
 * Supports two secrets so the signing key can be rotated without logging every
 * install out — new tokens use the first, old ones keep verifying against the
 * second until they age out.
 */
export async function verifyToken(secrets, token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [installId, issuedAt, signature] = parts;
  if (!/^[0-9a-f-]{36}$/.test(installId)) return null;
  if (!/^\d{10,16}$/.test(issuedAt)) return null;

  const body = `${installId}.${issuedAt}`;
  for (const secret of [].concat(secrets).filter(Boolean)) {
    const expected = await sign(secret, body);
    if (timingSafeEqual(expected, signature)) {
      return { installId, issuedAt: Number(issuedAt) };
    }
  }
  return null;
}

/** Constant time for equal-length strings, so a signature can't be guessed. */
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * A coarse, non-reversible stand-in for the caller's network.
 *
 * Enough to notice fifty registrations from one place in a minute; useless for
 * working out who anyone is. Truncated hard, and salted with the server secret
 * so the table is not a rainbow-table target either.
 */
export async function networkHash(secret, ip) {
  if (!ip) return null;
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(`${secret}:${ip}`));
  return b64url(digest).slice(0, 16);
}
