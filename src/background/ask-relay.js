// The extension's side of the metering service.
//
// This lives in the service worker for one specific reason: under MV3 a
// cross-origin `fetch` from a content script is made with the *page's* origin
// and is subject to that page's CSP. A site with a strict `connect-src` would
// silently break the feature, and plenty of documentation sites have one. The
// service worker has no such constraint, so the content script asks it instead.
//
// It is deliberately self-contained. It imports the browser shim and nothing
// else from the extension — no session, no profile, no blocking — so a failure
// here cannot reach the timer. `service-worker.js` imports this module once and
// never calls into it; the message listener below is the only entry point.

import { api } from '../common/api.js';

/**
 * Where the service lives. Deployment-specific: change this to your own Worker
 * (`wrangler deploy` prints the URL) or a custom domain in front of it.
 */
export const ASK_ENDPOINT = 'https://pomodomon.taufik9018.workers.dev';

/** The install token and the last quota reading, kept apart from settings. */
export const ASK_KEY = 'ask';

const REQUEST_TIMEOUT_MS = 15_000;

async function readState() {
  const stored = await api.storage.local.get(ASK_KEY);
  const state = stored[ASK_KEY];
  return state && typeof state === 'object' ? state : {};
}

async function writeState(patch) {
  const next = { ...(await readState()), ...patch };
  await api.storage.local.set({ [ASK_KEY]: next });
  return next;
}

async function post(path, { token, body } = {}) {
  const response = await fetch(`${ASK_ENDPOINT}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      'x-pomodomon-version': api.runtime.getManifest().version,
    },
    body: JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  return { ok: response.ok, status: response.status, data: await response.json().catch(() => null) };
}

/**
 * One registration per install, ever.
 *
 * `chrome.instanceID` rides along because it survives clearing extension
 * storage — a wipe then produces a *recognisable* re-registration rather than a
 * clean new identity. It is not tamper-proof and is not treated as if it were.
 */
async function ensureToken() {
  const state = await readState();
  if (state.token) return state.token;

  // `chrome.instanceID` needs the "gcm" permission, which this extension
  // deliberately does not request — adding one to a store listing for an
  // anti-abuse nicety is a bad trade. So this is almost always undefined today,
  // and the server treats it as optional. Left in place because the day that
  // permission is worth asking for, this is the only line that changes.
  let instanceId = null;
  try {
    instanceId = await api.instanceID?.getID?.();
  } catch {
    // Unavailable. Nothing depends on it.
  }

  const result = await post('/v1/register', {
    body: { instanceId, version: api.runtime.getManifest().version },
  });
  if (!result.ok || !result.data?.token) throw new Error(`register failed (${result.status})`);

  await writeState({ token: result.data.token, plan: result.data.plan, cap: result.data.cap });
  return result.data.token;
}

/**
 * A 401 means the server has no record of this install — a database reset, or a
 * rotated secret with no previous value configured. Registering again and
 * retrying once is the difference between "it fixed itself" and a feature that
 * is permanently broken for that user.
 */
async function askOnce(payload, { retry = true } = {}) {
  const token = await ensureToken();
  const result = await post('/v1/explain', { token, body: payload });

  if (result.status === 401 && retry) {
    await writeState({ token: null });
    return askOnce(payload, { retry: false });
  }
  if (!result.data) throw new Error(`explain failed (${result.status})`);

  // Keep the last reading so the popup could show it without a round trip.
  if (typeof result.data.remaining === 'number') {
    await writeState({ remaining: result.data.remaining, plan: result.data.plan });
  }
  return result.data;
}

api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== 'ASK') return false;

  askOnce({
    text: message.text,
    mode: message.mode,
    title: message.title,
    host: message.host,
  })
    // Every failure looks the same from here. The pet says it cannot think; the
    // reason stays in the worker's log.
    .catch((error) => {
      console.warn('[pomodomon] ask failed:', error?.message ?? error);
      return { status: 'error' };
    })
    .then(sendResponse);

  return true; // keep the channel open for the async reply
});
