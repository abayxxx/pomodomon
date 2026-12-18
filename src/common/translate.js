// Chrome exposes availability per pair, but no API for listing languages.
// https://developer.chrome.com/docs/ai/translator-api#supported_languages
export const LANGUAGES = Object.freeze(
  'ar bg bn cs da de el en es fi fr he hi hr hu id it ja kn ko lt mr nl no pl pt ro ru sk sl sv ta te th tr uk vi zh zh-Hant'.split(' '),
);

export function languageCode(tag) {
  if (!tag || typeof tag !== 'string') return '';
  try {
    const locale = new Intl.Locale(tag);
    if (locale.language === 'zh' && locale.maximize().script === 'Hant') return 'zh-Hant';
    if (locale.language === 'nb' || locale.language === 'nn') return 'no';
    return LANGUAGES.includes(locale.language) ? locale.language : '';
  } catch {
    return '';
  }
}

export function targetLanguage(preference, browserLanguage) {
  return languageCode(preference) || languageCode(browserLanguage) || 'en';
}

const names = new Intl.DisplayNames(['en'], { type: 'language' });
export function languageOptions() {
  return LANGUAGES.map(code => [code, names.of(code)])
    .sort((a, b) => a[1].localeCompare(b[1], 'en'));
}

// A short selection often yields "und". Prefer the surrounding element's
// language over a low-confidence guess. The reader can always override it.
async function detect(text, hint, signal, progress) {
  let detector;
  // Fall back to the page language if detection stalls.
  const detection = AbortSignal.any([signal, AbortSignal.timeout(languageCode(hint) ? 3000 : 15000)]);
  try {
    if (globalThis.LanguageDetector && await LanguageDetector.availability() === 'available') {
      detection.throwIfAborted();
      progress('Detecting language…');
      detector = await LanguageDetector.create({ signal: detection });
      const [best] = await detector.detect(text, { signal: detection });
      if (best?.confidence >= 0.6 && best.detectedLanguage !== 'und') {
        return languageCode(best.detectedLanguage);
      }
    }
  } catch {
    // Detection can be disabled independently from translation.
    signal.throwIfAborted();
  } finally {
    detector?.destroy();
  }
  return languageCode(hint);
}

function monitor(model, progress) {
  return (events) => events.addEventListener('downloadprogress', ({ loaded }) => {
    if (loaded < 1) progress(`Downloading ${model} · ${Math.round(loaded * 100)}%`);
  });
}

// Settings is the only place we request new language packs. Start both
// sessions on the click, since Chrome can require transient activation.
export async function prepareTranslation(source, target, signal, progress) {
  if (!globalThis.Translator) return { error: 'Local translation requires a supported browser.' };
  if (source === target) return { error: 'Choose two different languages.' };
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(120000)]);
  progress('Preparing language pack…');
  try {
    const pack = Translator.create({
      sourceLanguage: source, targetLanguage: target, signal: timeout,
      monitor: monitor('language pack', progress),
    }).then(session => session.destroy());
    const detector = prepareDetector(AbortSignal.any([signal, AbortSignal.timeout(15000)]));
    await pack;
    signal.throwIfAborted();
    progress('Preparing language detection…');
    return { detector: await detector };
  } catch (error) {
    if (error.name === 'NotSupportedError') return { error: 'This language pair is unavailable.' };
    return { error: 'Could not prepare this pack. Check your connection and try again.' };
  }
}

async function prepareDetector(signal) {
  if (!globalThis.LanguageDetector) return false;
  try {
    const detector = await LanguageDetector.create({ signal });
    detector.destroy();
    return true;
  } catch {
    return false;
  }
}

// Only called from a reader action. No network fallback, relay or Ask quota.
export async function translate({ text, source, target, hint, preparedPairs = [], signal, progress, onSource }) {
  let translator;
  try {
    signal.throwIfAborted();
    if (!globalThis.Translator) {
      return { error: 'Local translation is unavailable here. Try Chrome on an HTTPS page.' };
    }
    const from = source || await detect(text, hint, signal, progress);
    signal.throwIfAborted();
    if (!from) return { error: 'Choose the original language above to translate this text.' };
    onSource(from);
    if (from === target) return { error: 'These languages match. Choose a different language above.' };

    const pair = { sourceLanguage: from, targetLanguage: target };
    const state = await Translator.availability(pair);
    signal.throwIfAborted();
    if (state === 'unavailable') {
      return { error: 'This language pair is unavailable here. Try another pair.' };
    }
    // Chrome can report "downloadable" on a new origin even for a pack
    // installed by the extension. Only open those pairs we prepared in Settings.
    if (state !== 'available' && !preparedPairs.includes(from + ':' + target)) {
      return { error: `Prepare ${names.of(from)} → ${names.of(target)} in Pomodomon Settings first.` };
    }
    progress('Translating…');
    translator = await Translator.create({ ...pair, signal });
    signal.throwIfAborted();
    return { answer: await translator.translate(text, { signal }) };
  } catch (error) {
    if (signal.aborted) return null;
    if (error.name === 'QuotaExceededError') return { error: 'Select a shorter passage and try again.' };
    if (error.name === 'NotAllowedError') {
      return { error: 'Check your language pack in Settings. This page may restrict translation.' };
    }
    return { retry: true, error: 'Could not translate locally. Check the language pack in Settings and try again.' };
  } finally {
    translator?.destroy();
  }
}
