// The rules behind "ask your buddy what this means".
//
// Everything here is pure and DOM-free so it can be tested on its own — the
// content script does the drawing, this decides what a request even is.
//
// Two things this module deliberately does not do: it does not talk to a
// network, and it does not know how to render an answer. The transport is
// injected, which is what lets the UI ship and be exercised before there is
// anything on the other end of it.

/**
 * Three fixed intents rather than free-form chat.
 *
 * A prompt the user writes is a chat box, and a chat box in the corner of every
 * page is exactly the distraction this extension exists to block. Fixed intents
 * also keep the request cheap and the answer short enough for a speech box.
 */
export const MODES = Object.freeze(['define', 'explain', 'simplify']);

/**
 * Per-mode input caps, not one global one.
 *
 * A single tight cap looks like prudent cost control and isn't: input is the
 * cheaper half of a cost already well under a hundredth of a cent, so squeezing
 * it saves almost nothing — while a 500-character sentence out of real
 * documentation is ordinary, and truncating it hands someone an explanation of
 * a fragment. Define is capped hard because a definition request longer than 80
 * characters isn't one.
 */
export const CAPS = Object.freeze({ define: 80, explain: 500, simplify: 500 });

/** Below this it's a stray click, not a question. */
export const MIN_LENGTH = 3;

export const DEFAULT_MODE = 'explain';

export function capFor(mode) {
  return CAPS[mode] ?? CAPS[DEFAULT_MODE];
}

/**
 * Which question the selection implies.
 *
 * Showing three buttons would make every user choose every time in order to
 * catch the occasional wrong guess. One word is a definition; anything longer
 * is an explanation. Simplify is never inferred — nothing about a selection
 * implies it, which is what the mode menu is for.
 */
export function inferMode(text) {
  const trimmed = (text ?? '').trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  return words <= 2 && trimmed.length <= 40 ? 'define' : 'explain';
}

export function normaliseMode(mode) {
  return MODES.includes(mode) ? mode : DEFAULT_MODE;
}

/**
 * Is this askable? Returns the reason it isn't, so the box can say so in the
 * pet's own words rather than failing silently.
 */
export function validate(text, mode) {
  const trimmed = (text ?? '').trim();
  if (trimmed.length < MIN_LENGTH) return { ok: false, reason: 'too-short' };
  const cap = capFor(mode);
  if (trimmed.length > cap) return { ok: false, reason: 'too-long', cap, length: trimmed.length };
  return { ok: true, text: trimmed };
}

/**
 * The sentence surrounding a character offset.
 *
 * This is what makes Alt-clicking a sentence work. It runs over the whole
 * block's text rather than one text node, because technical documentation is
 * full of inline `code` tags and a sentence split across three nodes is still
 * one sentence.
 *
 * Deliberately naive about abbreviations: "e.g." ends a sentence as far as this
 * is concerned. Getting that right needs a dictionary, and the cost of being
 * wrong is a slightly short selection the user can redo by dragging.
 */
export function sentenceBounds(text, index) {
  const source = text ?? '';
  if (!source) return { start: 0, end: 0 };
  // Clamped to the last *character*, not past it. A caret sitting one beyond
  // the end sits after the final full stop, and the search would then start a
  // new empty sentence rather than returning the one that just ended.
  const at = Math.min(Math.max(index ?? 0, 0), source.length - 1);

  const isEnd = (i) => '.!?'.includes(source[i]);
  const breaks = (i) => i >= source.length || /\s/.test(source[i]);

  let start = 0;
  for (let i = at - 1; i > 0; i -= 1) {
    if (source[i] === '\n') { start = i + 1; break; }
    if (isEnd(i) && breaks(i + 1)) { start = i + 1; break; }
  }

  let end = source.length;
  for (let i = at; i < source.length; i += 1) {
    if (source[i] === '\n') { end = i; break; }
    if (isEnd(i) && breaks(i + 1)) { end = i + 1; break; }
  }

  while (start < end && /\s/.test(source[start])) start += 1;
  while (end > start && /\s/.test(source[end - 1])) end -= 1;
  return { start, end };
}

/** "about 3 hours" / "about 20 minutes" — how the pet says when it's free. */
export function formatWait(ms) {
  const minutes = Math.max(1, Math.ceil((ms ?? 0) / 60_000));
  if (minutes < 90) return `about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  const hours = Math.round(minutes / 60);
  return `about ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}

/**
 * What the pet says in each outcome. Kept here rather than in the view so the
 * wording is testable and lives beside the rules that produce it.
 */
export function messageFor(result) {
  switch (result?.status) {
    case 'ok':
      return result.answer;
    case 'too-long':
      return `That is a long one. I can take ${result.cap} characters and you picked ${result.length}. Try a shorter piece?`;
    case 'capped':
      return `I need a rest. Ask me again in ${formatWait(result.resetInMs)}.`;
    case 'declined':
      return 'I would rather not answer that one.';
    default:
      return 'I cannot think straight right now. Try again in a bit?';
  }
}

/**
 * A transport that answers without a network.
 *
 * The live path goes through the service worker to the metering service (see
 * src/background/ask-relay.js). This exists so the request rules above can be
 * tested without one, and so the box can be driven locally with no key.
 */
export function stubTransport({ delayMs = 700 } = {}) {
  return (request) =>
    new Promise((resolve) => {
      setTimeout(
        () =>
          resolve({
            status: 'ok',
            answer:
              `I cannot explain "${request.text.slice(0, 40)}" yet — nobody has taught me how. ` +
              'This is a preview of where the answer will go.',
            remaining: null,
          }),
        delayMs,
      );
    });
}

/**
 * Ask a question. `transport` is whatever will one day be a fetch to the
 * service; everything before it is validation this side owns.
 */
export async function ask({ text, mode, transport, title = '', host = '' }) {
  const chosen = normaliseMode(mode);
  const check = validate(text, chosen);
  if (!check.ok) {
    return check.reason === 'too-long'
      ? { status: 'too-long', cap: check.cap, length: check.length }
      : { status: 'error' };
  }

  try {
    const result = await transport({ text: check.text, mode: chosen, title, host });
    return result ?? { status: 'error' };
  } catch {
    // The pet never shows a status code. It just says it can't think.
    return { status: 'error' };
  }
}
