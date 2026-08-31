// Google's own REST API, for talking to Gemini without a broker in between.
//
// Worth knowing if you use this adapter: Google's *free* API tier reserves the
// right to use submitted content to improve their models. This service sends
// other people's reading material, so it must be pointed at a paid key — the
// privacy policy is not survivable otherwise.

const MAX_OUTPUT_TOKENS = 160;
const DEFAULT_BASE = 'https://generativelanguage.googleapis.com/v1beta';

export function gemini({ apiKey, model, baseUrl }) {
  const base = (baseUrl || DEFAULT_BASE).replace(/\/$/, '');

  return {
    name: `gemini:${model}`,
    model,

    async complete({ system, user, maxTokens = MAX_OUTPUT_TOKENS, signal }) {
      const response = await fetch(
        `${base}/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          signal,
          headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: 'user', parts: [{ text: user }] }],
            generationConfig: { maxOutputTokens: maxTokens, temperature: 0.3 },
          }),
        },
      );

      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        const error = new Error(`gemini ${response.status}: ${detail.slice(0, 300)}`);
        error.status = response.status;
        throw error;
      }

      const payload = await response.json();
      const candidate = payload.candidates?.[0];
      const text = candidate?.content?.parts?.map((part) => part.text).join('').trim() ?? '';

      if (!text) {
        const error = new Error('gemini returned no content');
        // SAFETY means the model declined; everything else is a real failure.
        error.declined = candidate?.finishReason === 'SAFETY' || Boolean(payload.promptFeedback?.blockReason);
        throw error;
      }

      return {
        text,
        tokensIn: payload.usageMetadata?.promptTokenCount ?? 0,
        tokensOut: payload.usageMetadata?.candidatesTokenCount ?? 0,
        model,
      };
    },
  };
}
