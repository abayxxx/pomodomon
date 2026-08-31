// The OpenAI chat-completions shape, which most of the industry now speaks.
//
// Covers OpenRouter, Groq, Together, DeepInfra, vLLM and llama.cpp servers —
// they differ in base URL and in which fields they bother to return, not in the
// call itself.

/** Anything longer than this is a bug or an attack, not an explanation. */
const MAX_OUTPUT_TOKENS = 160;

export function openAiCompatible({ baseUrl, apiKey, model, headers = {}, body = {} }) {
  if (!baseUrl) throw new Error('MODEL_BASE_URL is required for this provider');
  if (!model) throw new Error('MODEL_NAME is required for this provider');

  return {
    name: `openai-compatible:${model}`,
    model,

    async complete({ system, user, maxTokens = MAX_OUTPUT_TOKENS, signal }) {
      const response = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        signal,
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`,
          ...headers,
        },
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          // Low but not zero: an explanation should be steady, not robotic.
          temperature: 0.3,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          ...body,
        }),
      });

      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        // Carries the status so the caller can tell "we are rate limited" from
        // "the key is wrong" in the logs. The user never sees any of it.
        const error = new Error(`provider ${response.status}: ${detail.slice(0, 300)}`);
        error.status = response.status;
        throw error;
      }

      const payload = await response.json();
      const choice = payload.choices?.[0];
      const text = choice?.message?.content?.trim() ?? '';

      // A refusal comes back as a normal 200 with an empty or stopped message,
      // so it has to be detected here rather than caught as an error.
      if (!text) {
        const error = new Error('provider returned no content');
        error.declined = choice?.finish_reason === 'content_filter';
        throw error;
      }

      return {
        text,
        tokensIn: payload.usage?.prompt_tokens ?? 0,
        tokensOut: payload.usage?.completion_tokens ?? 0,
        model: payload.model || model,
      };
    },
  };
}
