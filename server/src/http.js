// Request and response plumbing.
//
// The one rule worth stating: the client is never told anything it did not
// already know. No provider names, no status codes, no stack traces — the pet
// says it cannot think, and the detail goes to the log.

export const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...cors(), ...extra },
  });

/**
 * The extension calls this from its service worker, whose origin is
 * `chrome-extension://<id>`. That origin is not a secret and cannot be trusted
 * as authentication — the install token does that job — so this is permissive
 * on purpose and the header is not load-bearing.
 */
export function cors() {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type, authorization, x-pomodomon-version',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-max-age': '86400',
  };
}

export const preflight = () => new Response(null, { status: 204, headers: cors() });

export async function readJson(request, limitBytes = 4096) {
  const body = await request.text();
  // A body far larger than any legitimate request is not worth parsing.
  if (body.length > limitBytes) return null;
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

export const bearer = (request) =>
  (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim() || null;

export const clientIp = (request) =>
  request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || null;
