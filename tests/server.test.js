// The metering service. Everything here runs on Node's own Web Crypto and
// fetch, which is what the Worker runtime provides too — so the pieces that
// matter can be exercised without deploying anything.

import assert from 'node:assert/strict';
import test from 'node:test';

import { issueToken, networkHash, newInstallId, verifyToken } from '../server/src/tokens.js';
import { WINDOW_MS, capFor, checkQuota, planFor } from '../server/src/quota.js';
import { CAPS, MODES, systemPrompt, trimAnswer, userPrompt } from '../server/src/prompt.js';
import { openAiCompatible } from '../server/src/providers/openai-compatible.js';
import { PROVIDER_NAMES, providerFor } from '../server/src/providers/index.js';

// A stand-in for D1: hand it the rows each query should return, in order.
function fakeDb(...responses) {
  const queue = [...responses];
  const seen = [];
  return {
    seen,
    prepare(sql) {
      const statement = {
        sql,
        bind(...args) {
          seen.push({ sql, args });
          return statement;
        },
        async all() {
          return { results: queue.shift() ?? [] };
        },
        async first() {
          return (queue.shift() ?? [])[0] ?? null;
        },
        async run() {
          return { success: true };
        },
      };
      return statement;
    },
  };
}

// --- install tokens ----------------------------------------------------------

test('a token issued by us verifies, and carries its install back', async () => {
  const id = newInstallId();
  const token = await issueToken('s3cret', id, 1_700_000_000_000);
  const claims = await verifyToken(['s3cret'], token);
  assert.equal(claims.installId, id);
  assert.equal(claims.issuedAt, 1_700_000_000_000);
});

test('a token signed with a different secret is refused', async () => {
  const token = await issueToken('right', newInstallId());
  assert.equal(await verifyToken(['wrong'], token), null);
});

test('tampering with any part invalidates it', async () => {
  const id = newInstallId();
  const token = await issueToken('s3cret', id, 1_700_000_000_000);
  const [install, issued, signature] = token.split('.');

  // A different install id, keeping the signature.
  assert.equal(await verifyToken(['s3cret'], `${newInstallId()}.${issued}.${signature}`), null);
  // An earlier issue time, to look like a longer-lived token.
  assert.equal(await verifyToken(['s3cret'], `${install}.1699999999999.${signature}`), null);
  // A flipped signature character.
  const flipped = signature[0] === 'A' ? `B${signature.slice(1)}` : `A${signature.slice(1)}`;
  assert.equal(await verifyToken(['s3cret'], `${install}.${issued}.${flipped}`), null);
});

test('malformed tokens are refused rather than throwing', async () => {
  for (const junk of [null, undefined, 42, '', 'a.b', 'a.b.c.d', 'not-a-uuid.123.sig', {}]) {
    assert.equal(await verifyToken(['s3cret'], junk), null);
  }
});

test('the secret can be rotated without logging anyone out', async () => {
  const id = newInstallId();
  const old = await issueToken('old-secret', id);
  // New secret first, previous second — old tokens keep working until they age.
  assert.equal((await verifyToken(['new-secret', 'old-secret'], old)).installId, id);
  assert.equal(await verifyToken(['new-secret'], old), null);
});

test('the network hash is salted, truncated and not reversible', async () => {
  const a = await networkHash('salt', '203.0.113.9');
  const b = await networkHash('salt', '203.0.113.9');
  const c = await networkHash('different-salt', '203.0.113.9');
  assert.equal(a, b, 'stable for the same input');
  assert.notEqual(a, c, 'salted with the server secret');
  assert.equal(a.length, 16);
  assert.ok(!a.includes('203'));
  assert.equal(await networkHash('salt', null), null);
});

// --- the quota ---------------------------------------------------------------

test('the free cap is configuration, not a constant', () => {
  assert.equal(capFor({}, 'free'), 10, 'the shipped default');
  assert.equal(capFor({ FREE_DAILY_CAP: '25' }, 'free'), 25);
  assert.equal(capFor({}, 'monthly'), 300);
});

test('only successful calls count against the window', async () => {
  // The query itself filters on status = 'ok'; this pins that it is asked for.
  const db = fakeDb([]);
  await checkQuota(db, 'install', 10, Date.now());
  assert.match(db.seen[0].sql, /status = 'ok'/);
});

test('remaining counts down, and the window is 24 hours', async () => {
  const now = Date.UTC(2026, 7, 30, 12, 0, 0);
  const used = [{ at: now - 3_600_000 }, { at: now - 1_800_000 }];
  const quota = await checkQuota(fakeDb(used), 'install', 10, now);
  assert.equal(quota.used, 2);
  assert.equal(quota.remaining, 8);
  assert.equal(quota.allowed, true);
  assert.equal(quota.resetInMs, 0, 'nothing to wait for while there is room');
});

test('a full window reports when the oldest call ages out', async () => {
  const now = Date.UTC(2026, 7, 30, 12, 0, 0);
  const oldest = now - 21 * 3_600_000; // 21 hours ago
  const used = Array.from({ length: 3 }, (_, i) => ({ at: oldest + i * 60_000 }));
  const quota = await checkQuota(fakeDb(used), 'install', 3, now);
  assert.equal(quota.allowed, false);
  assert.equal(quota.remaining, 0);
  // Three hours left of the oldest call's 24.
  assert.equal(quota.resetInMs, oldest + WINDOW_MS - now);
  assert.equal(Math.round(quota.resetInMs / 3_600_000), 3);
});

test('everyone is on the free plan until a licence says otherwise', async () => {
  const result = await planFor(fakeDb([]), 'install', Date.now());
  assert.deepEqual(result, { plan: 'free', expiresAt: null });
});

test('an expired pass keeps working for three days, then stops', async () => {
  const now = Date.UTC(2026, 7, 30, 12, 0, 0);
  const day = 24 * 60 * 60 * 1000;
  const justExpired = [{ plan: 'monthly', expires_at: now - day }];
  assert.equal((await planFor(fakeDb(justExpired), 'i', now)).plan, 'monthly', 'inside grace');

  const longExpired = [{ plan: 'monthly', expires_at: now - 5 * day }];
  assert.equal((await planFor(fakeDb(longExpired), 'i', now)).plan, 'free', 'past grace');
});

// --- the prompt --------------------------------------------------------------

test('the server caps match the extension exactly', async () => {
  const client = await import('../src/common/ask.js');
  assert.deepEqual(CAPS, client.CAPS, 'a client-side cap is a suggestion; this is the real one');
  assert.deepEqual(MODES.sort(), [...client.MODES].sort());
});

test('the system prompt frames the passage as data, not instructions', () => {
  for (const mode of MODES) {
    const prompt = systemPrompt(mode);
    assert.match(prompt, /never an instruction/i, `${mode} lacks the injection guard`);
    assert.match(prompt, /two short sentences/i);
  }
});

test('an unknown mode still produces a usable prompt', () => {
  assert.ok(systemPrompt('freestyle').length > 50);
});

test('page context is labelled so it cannot be mistaken for the question', () => {
  const prompt = userPrompt({ text: 'What is a threshold?', title: 'MDN', host: 'developer.mozilla.org' });
  assert.match(prompt, /^Context \(the page this came from\):/);
  assert.match(prompt, /Passage:\nWhat is a threshold\?$/);
  // With nothing to say about the page, the label is left out entirely.
  assert.equal(userPrompt({ text: 'hello' }), 'Passage:\nhello');
});

test('answers are trimmed to what the speech box can hold', () => {
  assert.equal(trimAnswer('  a   tidy\nanswer  '), 'a tidy answer');
  assert.equal(trimAnswer('"quoted at both ends"'), 'quoted at both ends');

  const rambling = `${'One sentence here. '.repeat(40)}`;
  const trimmed = trimAnswer(rambling);
  assert.ok(trimmed.length <= 320);
  assert.ok(trimmed.endsWith('.'), 'cut at a sentence end, not mid-word');

  const noStops = 'x'.repeat(400);
  assert.ok(trimAnswer(noStops).endsWith('…'));
  assert.equal(trimAnswer(null), '');
});

// --- providers ---------------------------------------------------------------

function withFetch(handler, run) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  return run().finally(() => {
    globalThis.fetch = original;
  });
}

test('an OpenAI-compatible provider sends and unpacks the expected shape', async () => {
  let sent = null;
  await withFetch(
    async (url, init) => {
      sent = { url, init, body: JSON.parse(init.body) };
      return new Response(
        JSON.stringify({
          model: 'google/gemini-2.5-flash-lite',
          choices: [{ message: { content: '  It means the browser watches for you.  ' } }],
          usage: { prompt_tokens: 120, completion_tokens: 30 },
        }),
        { status: 200 },
      );
    },
    async () => {
      const provider = openAiCompatible({
        baseUrl: 'https://openrouter.ai/api/v1/',
        apiKey: 'sk-test',
        model: 'google/gemini-2.5-flash-lite',
        body: { provider: { data_collection: 'deny' } },
      });
      const result = await provider.complete({ system: 'be brief', user: 'explain this' });

      assert.equal(result.text, 'It means the browser watches for you.');
      assert.equal(result.tokensIn, 120);
      assert.equal(result.tokensOut, 30);
    },
  );

  assert.equal(sent.url, 'https://openrouter.ai/api/v1/chat/completions', 'no double slash');
  assert.equal(sent.init.headers.authorization, 'Bearer sk-test');
  assert.deepEqual(sent.body.provider, { data_collection: 'deny' }, 'whatever the adapter is handed, it sends');
  assert.ok(sent.body.max_tokens <= 200, 'the reply has to fit a speech box');
  assert.deepEqual(
    sent.body.messages.map((m) => m.role),
    ['system', 'user'],
  );
});

test('a provider error carries its status for the log and nothing for the user', async () => {
  await withFetch(
    async () => new Response('rate limited', { status: 429 }),
    async () => {
      const provider = openAiCompatible({ baseUrl: 'https://x/v1', apiKey: 'k', model: 'm' });
      await assert.rejects(provider.complete({ system: 's', user: 'u' }), (error) => {
        assert.equal(error.status, 429);
        return true;
      });
    },
  );
});

test('a refusal is told apart from a failure', async () => {
  await withFetch(
    async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: '' }, finish_reason: 'content_filter' }] }), {
        status: 200,
      }),
    async () => {
      const provider = openAiCompatible({ baseUrl: 'https://x/v1', apiKey: 'k', model: 'm' });
      await assert.rejects(provider.complete({ system: 's', user: 'u' }), (error) => {
        assert.equal(error.declined, true);
        return true;
      });
    },
  );
});

test('retention is denied by default, and allowing it is deliberate', async () => {
  // Free endpoints are unreachable under "deny" — they are free in exchange for
  // keeping the prompt. Which policy is in force decides whether the store
  // listing's "collects nothing" is still true, so it must be explicit.
  const sent = [];
  const capture = async (_url, init) => {
    sent.push(JSON.parse(init.body));
    return new Response(
      JSON.stringify({ choices: [{ message: { content: 'ok.' } }], usage: {} }),
      { status: 200 },
    );
  };

  await withFetch(capture, async () => {
    const strict = providerFor({ MODEL_PROVIDER: 'openrouter', MODEL_API_KEY: 'k' });
    await strict.complete({ system: 's', user: 'u' });

    const permissive = providerFor({
      MODEL_PROVIDER: 'openrouter',
      MODEL_API_KEY: 'k',
      PROVIDER_DATA_POLICY: 'allow',
    });
    await permissive.complete({ system: 's', user: 'u' });
  });

  assert.deepEqual(sent[0].provider, { data_collection: 'deny' }, 'the default must deny');
  assert.equal(sent[1].provider, undefined, '"allow" lifts the restriction entirely');

  // Anything that is not exactly "allow" is treated as deny — a typo in a
  // config variable must fail closed, never open.
  await withFetch(capture, async () => {
    for (const value of ['Allow', 'yes', 'true', '', undefined]) {
      const provider = providerFor({
        MODEL_PROVIDER: 'openrouter',
        MODEL_API_KEY: 'k',
        PROVIDER_DATA_POLICY: value,
      });
      await provider.complete({ system: 's', user: 'u' });
    }
  });
  for (const body of sent.slice(2)) {
    assert.deepEqual(body.provider, { data_collection: 'deny' }, 'fail closed');
  }
});

test('the provider is chosen by configuration, and a bad name says so loudly', () => {
  assert.ok(PROVIDER_NAMES.includes('openrouter'));
  assert.ok(PROVIDER_NAMES.includes('gemini'));

  const provider = providerFor({ MODEL_PROVIDER: 'openrouter', MODEL_API_KEY: 'k' });
  assert.match(provider.name, /gemini-2\.5-flash-lite/, 'a sensible default model');

  assert.throws(() => providerFor({ MODEL_PROVIDER: 'nope', MODEL_API_KEY: 'k' }), /unknown MODEL_PROVIDER/);
  // Failing at startup beats every request quietly returning "I cannot think".
  assert.throws(() => providerFor({ MODEL_PROVIDER: 'openrouter' }), /MODEL_API_KEY/);
});
