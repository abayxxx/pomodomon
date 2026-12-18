import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { sanitiseSettings } from '../src/common/settings.js';
import { languageCode, prepareTranslation, targetLanguage, translate } from '../src/common/translate.js';

afterEach(() => {
  delete globalThis.LanguageDetector;
  delete globalThis.Translator;
});

const request = (overrides = {}) => translate({
  text: 'Good morning!',
  source: '',
  target: 'id',
  signal: new AbortController().signal,
  onSource() {},
  progress() {},
  ...overrides,
});

test('translation is opt-in independently of Ask on existing installs', () => {
  assert.equal(sanitiseSettings({ askEnabled: true }).translateEnabled, false);
  assert.equal(sanitiseSettings({ translateEnabled: 'true' }).translateEnabled, false);
  const settings = sanitiseSettings({ translateEnabled: true });
  assert.deepEqual(settings.preparedPairs, []);
  assert.equal(settings.translateEnabled, true);
  assert.equal(settings.translationTarget, 'browser');
});

test('browser locale, script, manual override and unsupported locale', () => {
  assert.equal(targetLanguage('browser', 'id-ID'), 'id');
  assert.equal(targetLanguage('en', 'id-ID'), 'en');
  assert.equal(targetLanguage('browser', 'zh-TW'), 'zh-Hant');
  assert.equal(targetLanguage('browser', 'zh-CN'), 'zh');
  assert.equal(targetLanguage('browser', 'xx'), 'en');
  assert.equal(languageCode('not_a_tag'), '');
});

test('auto detection and translation release both sessions', async () => {
  const events = [];
  globalThis.LanguageDetector = {
    availability: async () => 'available',
    create: async () => ({
      detect: async () => [{ detectedLanguage: 'en', confidence: 0.99 }],
      destroy: () => events.push('detector closed'),
    }),
  };
  globalThis.Translator = {
    availability: async () => 'downloadable',
    create: async ({ sourceLanguage, targetLanguage }) => {
      events.push([sourceLanguage, targetLanguage]);
      return {
        translate: async text => { events.push(text); return 'Selamat pagi!'; },
        destroy: () => events.push('translator closed'),
      };
    },
  };
  const result = await request({ hint: 'fr', preparedPairs: ['en:id'] });
  assert.equal(result.answer, 'Selamat pagi!');
  assert.deepEqual(events, ['detector closed', ['en', 'id'], 'Good morning!', 'translator closed']);
});

test('low-confidence words use page language or prompt for a manual choice', async () => {
  globalThis.LanguageDetector = {
    availability: async () => 'available',
    create: async () => ({
      detect: async () => [{ detectedLanguage: 'de', confidence: 0.25 }],
      destroy() {},
    }),
  };
  globalThis.Translator = { availability: async () => 'unavailable' };
  let from;
  assert.match((await request()).error, /original language/);
  assert.match((await request({ hint: 'en-GB', onSource: code => { from = code; } })).error, /pair/);
  assert.equal(from, 'en');
});

test('unsupported browsers and same-language input never need a service', async () => {
  assert.match((await request()).error, /unavailable/);
  globalThis.Translator = {};
  assert.match((await request({ source: 'id' })).error, /languages match/);
});

test('dismissal while checking availability cancels before downloading', async () => {
  const controller = new AbortController();
  let started = false;
  globalThis.Translator = {
    availability: async () => { controller.abort(); return 'downloadable'; },
    create: async () => { started = true; },
  };
  assert.equal(await request({ source: 'en', signal: controller.signal }), null);
  assert.equal(started, false);
});

test('a new pair always sends the reader to Settings before any download', async () => {
  let attempts = 0;
  globalThis.LanguageDetector = {
    availability: async () => 'downloadable',
    create: async () => { attempts++; },
  };
  globalThis.Translator = {
    availability: async () => 'downloadable',
    create: async () => { attempts++; },
  };
  const result = await request({ hint: 'en', preparedPairs: ['fr:id'] });
  assert.match(result.error, /Settings/);
  assert.equal(attempts, 0);
});

test('activation starts the pack and detector together and releases both', async () => {
  const calls = [];
  const messages = [];
  globalThis.Translator = {
    create: async ({ sourceLanguage, targetLanguage, monitor }) => {
      calls.push(sourceLanguage + ':' + targetLanguage);
      monitor({ addEventListener: (_, fn) => fn({ loaded: 0.5 }) });
      return { destroy: () => calls.push('pack closed') };
    },
  };
  globalThis.LanguageDetector = {
    create: async () => {
      calls.push('detector');
      return { destroy: () => calls.push('detector closed') };
    },
  };
  const ready = prepareTranslation('en', 'id', new AbortController().signal, msg => messages.push(msg));
  assert.deepEqual(calls, ['en:id', 'detector']);
  assert.deepEqual(await ready, { detector: true });
  assert.ok(messages.some(msg => msg.includes('50%')));
  assert.ok(calls.includes('pack closed') && calls.includes('detector closed'));
});

test('a failed download does not report readiness', async () => {
  globalThis.Translator = { create: async () => { throw new Error('offline'); } };
  const result = await prepareTranslation('en', 'id', new AbortController().signal, () => {});
  assert.match(result.error, /try again/);
});
