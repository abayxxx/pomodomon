// The rules behind the answer box. The sentence finder gets the most attention
// because it is the one piece with genuinely fiddly edges, and it runs on text
// the extension did not write.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CAPS,
  DEFAULT_MODE,
  MIN_LENGTH,
  MODES,
  ask,
  capFor,
  formatWait,
  inferMode,
  messageFor,
  normaliseMode,
  sentenceBounds,
  stubTransport,
  validate,
} from '../src/common/ask.js';

const sentence = (text, index) => {
  const { start, end } = sentenceBounds(text, index);
  return text.slice(start, end);
};

// --- modes -------------------------------------------------------------------

test('one word is a definition, a sentence is an explanation', () => {
  assert.equal(inferMode('rootMargin'), 'define');
  assert.equal(inferMode('  synchronous layout  '), 'define');
  assert.equal(inferMode('The threshold option accepts a single number.'), 'explain');
});

test('a long two-word phrase is not a definition request', () => {
  // Two words can still be 60 characters of pasted identifier.
  assert.equal(inferMode('SupercalifragilisticExpialidocious AntidisestablishmentarianismValue'), 'explain');
});

test('simplify is never inferred — it only comes from the menu', () => {
  assert.notEqual(inferMode('anything at all here'), 'simplify');
  assert.ok(MODES.includes('simplify'));
});

test('an unknown mode falls back rather than uncapping the request', () => {
  assert.equal(normaliseMode('freestyle'), DEFAULT_MODE);
  assert.equal(capFor('freestyle'), CAPS[DEFAULT_MODE]);
  assert.equal(capFor('define'), 80);
});

// --- validation --------------------------------------------------------------

test('a stray click is not a question', () => {
  assert.equal(validate('a', 'explain').ok, false);
  assert.equal(validate('   ', 'explain').reason, 'too-short');
  assert.equal(validate('x'.repeat(MIN_LENGTH), 'explain').ok, true);
});

test('over the cap is refused with the numbers needed to explain why', () => {
  const long = 'x'.repeat(120);
  const result = validate(long, 'define');
  assert.equal(result.ok, false);
  assert.equal(result.cap, 80);
  assert.equal(result.length, 120);
  // The same text is fine as an explanation — that is the point of per-mode caps.
  assert.equal(validate(long, 'explain').ok, true);
});

test('validation measures the trimmed text, not the whitespace around it', () => {
  const padded = `   ${'x'.repeat(80)}   `;
  assert.equal(validate(padded, 'define').ok, true);
});

// --- sentence detection ------------------------------------------------------

const PARA =
  'The threshold option accepts a number. A threshold of 0.0 means the callback ' +
  'fires at once! Does it? Yes.';

test('a click inside a sentence selects that whole sentence', () => {
  assert.equal(sentence(PARA, 10), 'The threshold option accepts a number.');
  assert.equal(sentence(PARA, 60), 'A threshold of 0.0 means the callback fires at once!');
  assert.equal(sentence(PARA, PARA.indexOf('Does') + 2), 'Does it?');
});

test('a decimal point does not end a sentence', () => {
  // '0.0' only survives because a terminator has to be followed by whitespace.
  assert.ok(sentence(PARA, 60).includes('0.0'));
});

test('clicking the first or last character still works', () => {
  assert.equal(sentence(PARA, 0), 'The threshold option accepts a number.');
  assert.equal(sentence(PARA, PARA.length - 1), 'Yes.');
  // A caret one past the end lands in the last sentence, not in nothing.
  assert.equal(sentence(PARA, PARA.length), 'Yes.');
});

test('a newline is a boundary even without punctuation', () => {
  const text = 'A heading with no full stop\nAnd the body after it.';
  assert.equal(sentence(text, 5), 'A heading with no full stop');
  assert.equal(sentence(text, 35), 'And the body after it.');
});

test('text with no terminator at all is one sentence', () => {
  assert.equal(sentence('just some words', 4), 'just some words');
});

test('the result never carries leading or trailing whitespace', () => {
  const text = 'One.    Two.';
  assert.equal(sentence(text, 9), 'Two.');
});

test('empty input and out-of-range offsets do not throw', () => {
  assert.deepEqual(sentenceBounds('', 5), { start: 0, end: 0 });
  assert.deepEqual(sentenceBounds(null, 0), { start: 0, end: 0 });
  assert.equal(sentence('Hello there.', -50), 'Hello there.');
  assert.equal(sentence('Hello there.', 9999), 'Hello there.');
});

// --- what the pet says -------------------------------------------------------

test('waiting time reads like a person saying it', () => {
  assert.equal(formatWait(60_000), 'about 1 minute');
  assert.equal(formatWait(20 * 60_000), 'about 20 minutes');
  assert.equal(formatWait(3 * 3_600_000), 'about 3 hours');
  assert.equal(formatWait(0), 'about 1 minute', 'never "about 0 minutes"');
});

test('every outcome has words, and none of them are a status code', () => {
  assert.equal(messageFor({ status: 'ok', answer: 'Because.' }), 'Because.');
  assert.match(messageFor({ status: 'capped', resetInMs: 3 * 3_600_000 }), /about 3 hours/);
  assert.match(messageFor({ status: 'too-long', cap: 80, length: 200 }), /80 characters/);
  assert.match(messageFor({ status: 'declined' }), /rather not/);
  for (const result of [{ status: 'error' }, {}, null, { status: 'weird' }]) {
    assert.equal(messageFor(result), 'I cannot think straight right now. Try again in a bit?');
  }
});

// --- the request path --------------------------------------------------------

test('a request that fails validation never reaches the transport', async () => {
  let called = false;
  const transport = async () => { called = true; return { status: 'ok', answer: 'hi' }; };
  const result = await ask({ text: 'x'.repeat(200), mode: 'define', transport });
  assert.equal(result.status, 'too-long');
  assert.equal(called, false);
});

test('a transport that throws becomes an error the pet can say', async () => {
  const result = await ask({
    text: 'a real sentence to explain',
    mode: 'explain',
    transport: async () => { throw new Error('offline'); },
  });
  assert.equal(result.status, 'error');
});

test('a transport returning nothing is still an error, not a blank box', async () => {
  const result = await ask({
    text: 'a real sentence to explain',
    mode: 'explain',
    transport: async () => undefined,
  });
  assert.equal(result.status, 'error');
});

test('the transport gets the trimmed text and a normalised mode', async () => {
  let seen = null;
  await ask({
    text: '  spaced out sentence  ',
    mode: 'nonsense',
    transport: async (request) => { seen = request; return { status: 'ok', answer: 'ok' }; },
  });
  assert.equal(seen.text, 'spaced out sentence');
  assert.equal(seen.mode, DEFAULT_MODE);
});

test('the stub is honest about not being connected to anything', async () => {
  const result = await ask({
    text: 'what does this mean',
    mode: 'explain',
    transport: stubTransport({ delayMs: 0 }),
  });
  assert.equal(result.status, 'ok');
  assert.match(result.answer, /preview/i, 'the placeholder must not read as a real answer');
});
