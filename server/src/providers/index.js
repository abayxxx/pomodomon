// Which model answers, decided by configuration rather than by code.
//
// The same shape as the payment contract in the backend design: one narrow
// interface, adapters behind it, chosen by an environment variable. Swapping
// OpenRouter for Gemini — or for anything OpenAI-compatible that appears next
// year — is a config change and a key, not a rewrite.
//
// Every adapter takes the same request and returns the same result:
//
//   complete({ system, user, maxTokens }) -> { text, tokensIn, tokensOut, model }
//
// Nothing above this layer knows which provider is in play, and nothing below
// it knows what a quota or an install is.

import { openAiCompatible } from './openai-compatible.js';
import { gemini } from './gemini.js';

/**
 * Whether the broker may route to backends that retain or train on prompts.
 *
 * `deny` (the default) restricts routing to providers that keep nothing. It is
 * also what makes OpenRouter's `:free` endpoints unreachable — they are free
 * precisely because the prompt is retained, so the two are mutually exclusive.
 *
 * Setting this to `allow` is therefore a real decision with a consequence
 * outside this file: the Chrome Web Store listing currently declares that the
 * extension collects nothing, and that stops being true. It is a variable
 * rather than a code edit so switching back costs a deploy, not a diff.
 */
function dataPolicy(env) {
  return env.PROVIDER_DATA_POLICY === 'allow' ? {} : { provider: { data_collection: 'deny' } };
}

const ADAPTERS = {
  // OpenRouter speaks the OpenAI chat API, so it needs no adapter of its own —
  // it is that adapter with a different base URL and a couple of extra headers.
  openrouter: (env) =>
    openAiCompatible({
      baseUrl: env.MODEL_BASE_URL || 'https://openrouter.ai/api/v1',
      apiKey: env.MODEL_API_KEY,
      model: env.MODEL_NAME || 'google/gemini-2.5-flash-lite',
      // OpenRouter attributes traffic by these and uses them for its listings.
      headers: {
        'HTTP-Referer': env.PUBLIC_ORIGIN || 'https://pomodomon.app',
        'X-Title': 'Pomodomon',
      },
      // See dataPolicy() above. Denying retention is the default and also
      // excludes the free endpoints, which is the trade being made either way.
      body: dataPolicy(env),
    }),

  // Anything else that speaks the OpenAI chat API: Groq, Together, DeepInfra,
  // a local llama.cpp server. Same adapter, different base URL.
  'openai-compatible': (env) =>
    openAiCompatible({
      baseUrl: env.MODEL_BASE_URL,
      apiKey: env.MODEL_API_KEY,
      model: env.MODEL_NAME,
    }),

  // Google's own REST API, for talking to Gemini directly rather than through
  // a broker. Cheaper per token; one more account to hold.
  gemini: (env) =>
    gemini({
      apiKey: env.MODEL_API_KEY,
      model: env.MODEL_NAME || 'gemini-2.5-flash-lite',
      baseUrl: env.MODEL_BASE_URL,
    }),
};

export function providerFor(env) {
  const name = env.MODEL_PROVIDER || 'openrouter';
  const build = ADAPTERS[name];
  if (!build) {
    throw new Error(`unknown MODEL_PROVIDER "${name}" (have: ${Object.keys(ADAPTERS).join(', ')})`);
  }
  if (!env.MODEL_API_KEY) throw new Error('MODEL_API_KEY is not set');
  return build(env);
}

export const PROVIDER_NAMES = Object.keys(ADAPTERS);
