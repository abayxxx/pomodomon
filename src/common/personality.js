// What the pet does when you say hello.
//
// Hovering the corner pet plays one of its reaction animations and pops a line
// of dialogue. Both are picked at random, but never the same reaction twice in
// a row: true randomness produces immediate repeats often enough that it reads
// as broken rather than spontaneous.
//
// Pure and DOM-free so the picking rules can be tested. `random` is injectable
// for the same reason.

/** Reactions the pet can play on hover. Every one must exist in sprite.js ROW. */
export const HOVER_ANIMATIONS = [
  'wave',
  'doodle',
  'sip',
  'stretch',
  'peek',
  'bounce',
  'think',
  'wobble',
  'shake',
  'nap',
  'cheer',
  'spin',
];

/**
 * Lines to go with each reaction. Kept short — a speech bubble beside a 64px
 * pet has room for a few words, not a sentence.
 */
export const LINES = {
  wave: ['hi again!', 'there you are', 'hey buddy', 'oh! hello', 'missed you', 'welcome back'],
  doodle: [
    'just sketching',
    'look what I drew',
    'one sec…',
    'art time',
    'do you like it?',
    'almost finished',
  ],
  sip: ['tea break', 'want some?', '*slurp*', 'ahh, warm', 'refill?', 'still hot'],
  stretch: ['*yaaawn*', 'so sleepy', 'need a nap', 'long day', 'five more minutes'],
  peek: ['what are we doing?', 'anything fun?', 'hmm…', 'ooh, what is that?', 'just looking'],
  bounce: ['ready when you are!', 'let us go!', 'so excited', 'shall we?', 'I am ready!'],
  think: ['hmm…', 'wondering', 'big thoughts', 'what if…', 'thinking about snacks'],
  wobble: ['wobble wobble', 'boing', 'I am very squishy', 'jiggle!', 'wheee'],
  shake: ['nope nope nope', 'shaking it off', 'no thank you', 'brrr', 'waking up!'],
  nap: ['five more minutes', 'zzz…', 'so comfy', 'do not look at me', 'melting'],
  cheer: ['hooray!', 'we did it!', 'yaaay', 'proud of you', 'best day'],
  spin: ['wheee!', 'spinny', 'ta-daa', 'look at me go', 'dizzy now'],
};

/**
 * During a session the pet stays in character — it's working too, so it talks
 * about the work rather than offering you tea.
 */
export const FOCUS_LINES = [
  'eyes on the book',
  "we've got this",
  'nearly there',
  'keep going!',
  'doing great',
  'shh, studying',
  'do not stop now',
  'still with you',
  'focus, focus',
  'you are doing it',
  'almost there',
  'I believe in you',
];

/** Lines for a pet that has been left alone for a day or more. */
export const NEGLECTED_LINES = [
  'you came back!',
  'I waited for you',
  'study with me?',
  'it has been ages',
  'I got lonely',
  'shall we start again?',
  'where were you?',
];

function pick(items, random) {
  return items[Math.floor(random() * items.length)];
}

/**
 * A reaction that isn't the one just played. With three animations, excluding
 * the previous leaves two — still unpredictable, never a stutter.
 */
export function pickHoverAnimation(previous, random = Math.random) {
  const options = HOVER_ANIMATIONS.filter((name) => name !== previous);
  return pick(options.length ? options : HOVER_ANIMATIONS, random);
}

/**
 * Which animation a hover should play — `null` means don't change what the pet
 * is doing.
 *
 * Mid-session the answer is always null: the pet is working too, so it stays
 * at its book and just says something. Breaking off to wave or drink tea while
 * the timer runs undercuts the whole premise of studying *with* you.
 */
export function pickReaction({ focusing = false } = {}, previous = null, random = Math.random) {
  if (focusing) return null;
  return pickHoverAnimation(previous, random);
}

/**
 * The line to show with a reaction. Mood beats animation: mid-session it talks
 * about focusing, and after an absence it says so, whatever its hands are doing.
 */
export function pickLine(animation, { focusing = false, neglected = false } = {}, random = Math.random) {
  if (focusing) return pick(FOCUS_LINES, random);
  if (neglected) return pick(NEGLECTED_LINES, random);
  return pick(LINES[animation] ?? LINES.wave, random);
}
