// The stats page — where growth becomes visible (DESIGN.md sec.6).
//
// Read-only: it renders the profile the service worker maintains and never
// writes to it.

import { languageCode, languageOptions, targetLanguage, prepareTranslation } from '../common/translate.js';
import { api } from '../common/api.js';
import {
  PROFILE_KEY,
  currentStreak,
  dayKey,
  displayName,
  formatDuration,
  getProfile,
  normaliseName,
  parseDay,
  setProfile,
  stageLabel,
} from '../common/progress.js';
import { animateSprite, installKeyframes, paintSprite } from '../common/sprite.js';
import { SPECIES } from '../common/species.js';
import { PET_SIZES, SETTINGS_KEY, getSettings, updateSettings } from '../common/settings.js';
import {
  BLOCKLIST_KEY,
  DEFAULT_BLOCKLIST,
  addDomain,
  getBlocklist,
  normaliseDomain,
  removeDomain,
  setBlocklist,
} from '../common/blocklist.js';

/** A year of weeks, plus the current partial one. */
/** The hero pet, larger than anywhere else in the extension. */
const PET_SCALE = 1.5;

const WEEKS = 53;
const DAYS_PER_WEEK = 7;

/**
 * Sequential scale for the heatmap. Four steps of one hue, light to dark, so
 * more focus reads as more ink; level 0 is a separate warm neutral so an empty
 * day never looks like a small one. Thresholds are in minutes.
 */
const LEVELS = [
  { min: 60, level: 4 },
  { min: 30, level: 3 },
  { min: 15, level: 2 },
  { min: 1, level: 1 },
];

const els = {
  petSprite: document.getElementById('pet-sprite'),
  petName: document.getElementById('pet-name'),
  stageLabel: document.getElementById('stage-label'),
  heroSub: document.getElementById('hero-sub'),
  rename: document.getElementById('rename'),
  nameInput: document.getElementById('name-input'),
  statTotal: document.getElementById('stat-total'),
  statSessions: document.getElementById('stat-sessions'),
  statStreak: document.getElementById('stat-streak'),
  statBest: document.getElementById('stat-best'),
  heatmap: document.getElementById('heatmap'),
  legendSteps: document.getElementById('legend-steps'),
  heatmapView: document.getElementById('heatmap-view'),
  tableView: document.getElementById('table-view'),
  viewToggle: document.getElementById('view-toggle'),
  daysBody: document.getElementById('days-body'),
  tableEmpty: document.getElementById('table-empty'),
  journey: document.getElementById('journey'),
  journeyEmpty: document.getElementById('journey-empty'),
  blocklist: document.getElementById('blocklist'),
  blocklistEmpty: document.getElementById('blocklist-empty'),
  blocklistReset: document.getElementById('blocklist-reset'),
  addDomain: document.getElementById('add-domain'),
  domainInput: document.getElementById('domain-input'),
  domainError: document.getElementById('domain-error'),
  petSize: document.getElementById('pet-size'),
  speciesPicker: document.getElementById('species-picker'),
  speciesNote: document.getElementById('species-note'),
  translateToggle: document.getElementById('translate-toggle'),
  translationTarget: document.getElementById('translation-target'),
  translateNotice: document.getElementById('translate-notice'),
  translationSource: document.getElementById('translation-source'),
  translateRetry: document.getElementById('translate-retry'),
};

// The frames play here, so the keyframes have to exist in this document.
installKeyframes(document, PET_SCALE);

const longDate = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const monthOnly = new Intl.DateTimeFormat(undefined, { month: 'short' });

function levelFor(minutes) {
  return LEVELS.find((step) => minutes >= step.min)?.level ?? 0;
}

// --- heatmap -----------------------------------------------------------------

/** The Sunday that starts the grid, WEEKS-1 weeks before this week's Sunday. */
function gridStart(today) {
  const start = new Date(today);
  start.setDate(start.getDate() - start.getDay() - (WEEKS - 1) * DAYS_PER_WEEK);
  return start;
}

/**
 * The calendar behind the heatmap: every cell in column-major order (which is
 * the order a 7-row column-flow grid fills), plus which columns start a month.
 * Pure and DOM-free so the date arithmetic can be tested on its own.
 */
export function buildCalendar(today) {
  const start = gridStart(today);
  const days = [];
  const months = [];
  let lastMonth = null;

  for (let week = 0; week < WEEKS; week += 1) {
    for (let weekday = 0; weekday < DAYS_PER_WEEK; weekday += 1) {
      const date = new Date(start);
      date.setDate(start.getDate() + week * DAYS_PER_WEEK + weekday);
      days.push({ date, key: dayKey(date), isFuture: date > today });
    }

    // Label a column when its month differs from the previous column's.
    const columnDate = new Date(start);
    columnDate.setDate(start.getDate() + week * DAYS_PER_WEEK);
    if (columnDate.getMonth() !== lastMonth) {
      months.push({ date: columnDate, column: week + 1 });
      lastMonth = columnDate.getMonth();
    }
  }

  return { start, days, months };
}

function renderHeatmap(history, today) {
  const calendar = buildCalendar(today);

  const cells = calendar.days.map(({ date, key, isFuture }) => {
    const cell = document.createElement('div');
    cell.className = 'cell';

    if (isFuture) {
      // Keep the grid rectangular without implying a zero.
      cell.classList.add('is-future');
      return cell;
    }

    const minutes = history[key] ?? 0;
    cell.dataset.level = String(levelFor(minutes));
    cell.title = minutes
      ? `${longDate.format(date)} — ${formatDuration(minutes)} focused`
      : `${longDate.format(date)} — no focus`;
    return cell;
  });

  const months = calendar.months.map(({ date, column }) => {
    const label = document.createElement('span');
    label.className = 'month';
    label.textContent = monthOnly.format(date);
    label.style.gridColumn = String(column);
    return label;
  });

  const monthRow = document.createElement('div');
  monthRow.className = 'months';
  monthRow.style.setProperty('--weeks', String(WEEKS));
  monthRow.append(...months);

  const grid = document.createElement('div');
  grid.className = 'grid';
  grid.append(...cells);

  els.heatmap.replaceChildren(monthRow, grid);
}

function renderLegend() {
  els.legendSteps.replaceChildren(
    ...[0, 1, 2, 3, 4].map((level) => {
      const swatch = document.createElement('div');
      swatch.className = 'cell';
      swatch.dataset.level = String(level);
      swatch.title = level === 0 ? 'No focus' : `Level ${level}`;
      return swatch;
    }),
  );
}

// --- table view (the same data, without relying on colour) -------------------

function renderTable(history) {
  const rows = Object.entries(history)
    .filter(([, minutes]) => minutes > 0)
    .sort((a, b) => b[0].localeCompare(a[0]));

  els.tableEmpty.hidden = rows.length > 0;
  els.daysBody.replaceChildren(
    ...rows.map(([key, minutes]) => {
      const tr = document.createElement('tr');
      const day = document.createElement('td');
      day.textContent = longDate.format(parseDay(key));
      const total = document.createElement('td');
      total.textContent = formatDuration(minutes);
      tr.append(day, total);
      return tr;
    }),
  );
}

// --- journey -----------------------------------------------------------------

function renderJourney(journey) {
  els.journeyEmpty.hidden = journey.length > 0;
  els.journey.replaceChildren(
    ...journey.map((entry, index) => {
      const li = document.createElement('li');

      const dot = document.createElement('span');
      dot.className = 'dot';

      const text = document.createElement('span');
      text.textContent =
        index === 0 ? `Hatched as a ${stageLabel(entry.stage).toLowerCase()}` : `Became a ${stageLabel(entry.stage).toLowerCase()}`;

      const when = document.createElement('span');
      when.className = 'when';
      when.textContent = longDate.format(new Date(entry.at));

      li.append(dot, text, when);
      return li;
    }),
  );
}

// --- page --------------------------------------------------------------------

function render(profile) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  animateSprite(els.petSprite, profile.stage, 'idle', PET_SCALE, profile.species);
  els.petName.textContent = displayName(profile);
  els.stageLabel.textContent = stageLabel(profile.stage);
  // Don't overwrite what someone is in the middle of typing.
  if (document.activeElement !== els.nameInput) {
    els.nameInput.value = profile.petName ?? '';
  }

  const firstDay = profile.journey[0]?.at;
  els.heroSub.textContent = firstDay
    ? ` · studying together since ${longDate.format(new Date(firstDay))}`
    : ' · start a session to begin your story';

  els.statTotal.textContent = formatDuration(profile.totalFocusMinutes);
  els.statSessions.textContent = String(profile.sessionsCompleted);
  els.statStreak.textContent = String(currentStreak(profile));
  els.statBest.textContent = String(profile.bestStreak);

  renderSpecies(profile);
  renderHeatmap(profile.history, today);
  renderLegend();
  renderTable(profile.history);
  renderJourney(profile.journey);
}

// --- which creature ----------------------------------------------------------

/**
 * The picker shows each creature as itself, at the stage the pet has actually
 * reached — choosing between five babies when yours is a grown scholar would
 * misrepresent what you'd get.
 *
 * Switching is free and keeps every earned minute. The pet's hours, streak and
 * journey are the things that were earned; which body they live in is a
 * preference, and one that should be changeable on a whim.
 */
function renderSpecies(profile) {
  els.speciesPicker.replaceChildren(
    ...SPECIES.map((species) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'species';
      button.setAttribute('aria-pressed', String(species.id === profile.species));

      const art = document.createElement('span');
      art.className = 'species-art';
      art.setAttribute('role', 'img');
      art.setAttribute('aria-hidden', 'true');
      // A still frame, not an animation: five looping creatures side by side is
      // a fairground, and the row has to be scannable.
      paintSprite(art, profile.stage, 'idle', 1, species.id);

      const name = document.createElement('span');
      name.className = 'species-name';
      name.textContent = species.label;

      const blurb = document.createElement('span');
      blurb.className = 'species-blurb';
      blurb.textContent = species.blurb;

      button.append(art, name, blurb);
      button.addEventListener('click', async () => {
        if (species.id === profile.species) return;
        // Everything else on the page — and every open tab — follows from the
        // storage write, so this only has to save.
        await setProfile({ ...(await getProfile()), species: species.id });
      });
      return button;
    }),
  );
}

// --- blocklist ---------------------------------------------------------------

function showDomainError(message) {
  els.domainError.textContent = message;
  els.domainError.hidden = !message;
}

function renderBlocklist(domains) {
  els.blocklistEmpty.hidden = domains.length > 0;
  els.blocklist.replaceChildren(
    ...domains.map((domain) => {
      const li = document.createElement('li');
      li.append(document.createTextNode(domain));

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '\u00d7';
      remove.title = `Stop blocking ${domain}`;
      remove.setAttribute('aria-label', `Stop blocking ${domain}`);
      remove.addEventListener('click', async () => {
        renderBlocklist(await setBlocklist(removeDomain(await getBlocklist(), domain)));
      });

      li.append(remove);
      return li;
    }),
  );
}

els.addDomain.addEventListener('submit', async (event) => {
  event.preventDefault();
  const raw = els.domainInput.value;
  // Accepts a pasted URL as readily as a bare domain.
  const domain = normaliseDomain(raw);
  if (!domain) {
    showDomainError(`"${raw.trim()}" doesn't look like a site address.`);
    return;
  }

  const current = await getBlocklist();
  if (current.includes(domain)) {
    showDomainError(`${domain} is already blocked.`);
    return;
  }

  showDomainError('');
  els.domainInput.value = '';
  renderBlocklist(await setBlocklist(addDomain(current, domain)));
});

els.domainInput.addEventListener('input', () => showDomainError(''));

els.blocklistReset.addEventListener('click', async () => {
  showDomainError('');
  renderBlocklist(await setBlocklist([...DEFAULT_BLOCKLIST]));
});

// --- the on-page pet ---------------------------------------------------------

function renderPetSize(current) {
  els.petSize.replaceChildren(
    ...PET_SIZES.map((size) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = size.label;
      button.title = `${size.px}px`;
      button.setAttribute('aria-pressed', String(size.id === current));
      button.addEventListener('click', async () => {
        // Every open tab picks this up through storage.onChanged.
        const settings = await updateSettings({ petSize: size.id });
        renderPetSize(settings.petSize);
      });
      return button;
    }),
  );
}

const browserLanguage = api.i18n.getUILanguage();
const languages = languageOptions();
const defaultName = languages.find(([code]) => code === targetLanguage('browser', browserLanguage))[1];
els.translationTarget.add(new Option(languageCode(browserLanguage)
  ? `Browser language (${defaultName})` : 'Browser language (English fallback)', 'browser'));
for (const [code, label] of languages) {
  els.translationSource.add(new Option(label, code));
  els.translationTarget.add(new Option(label, code));
}

let preparation;

function notice(message, retry = false) {
  els.translateNotice.textContent = message;
  els.translateNotice.hidden = !message;
  els.translateRetry.hidden = !retry;
}

function selectedTarget() {
  return targetLanguage(els.translationTarget.value, browserLanguage);
}

function renderTranslation(settings) {
  const enabled = settings?.translateEnabled === true;
  els.translateToggle.setAttribute('aria-pressed', String(enabled));
  els.translateToggle.textContent = enabled ? 'On' : 'Off';
  els.translationTarget.value = languageCode(settings?.translationTarget) || 'browser';
  const target = selectedTarget();
  els.translationSource.value = languageCode(settings?.translationSource) || (target === 'en' ? 'id' : 'en');
  if (preparation) return;
  if (!globalThis.Translator) {
    els.translateToggle.disabled = !enabled;
    notice('Local translation is unavailable. Try desktop Chrome 138 or later.');
  } else if (enabled) {
    const ready = settings.preparedPairs?.includes(els.translationSource.value + ':' + target);
    notice(ready ? 'Language pack ready.' : 'Prepare this language pair before translating.', !ready);
  } else {
    notice('');
  }
}

async function configureTranslation(enabled) {
  preparation?.abort();
  const controller = new AbortController();
  preparation = controller;
  const source = els.translationSource.value;
  const target = selectedTarget();
  const patch = {
    translateEnabled: enabled,
    translationTarget: els.translationTarget.value,
    translationSource: source,
  };
  // Start Chrome's model requests during the user gesture, before storage I/O.
  const ready = enabled && prepareTranslation(source, target, controller.signal, message => {
    if (!controller.signal.aborted) notice(message);
  });
  const saved = await updateSettings(patch);
  if (controller.signal.aborted) return;
  if (!enabled) {
    preparation = null;
    renderTranslation(saved);
    return;
  }
  const result = await ready;
  if (controller.signal.aborted) return;
  if (result.error) {
    preparation = null;
    notice(result.error, true);
    return;
  }
  const { preparedPairs: previous } = await getSettings();
  if (controller.signal.aborted) return;
  const preparedPairs = [...new Set([...previous, source + ':' + target])];
  await updateSettings({ preparedPairs });
  if (controller.signal.aborted) return;
  preparation = null;
  notice(result.detector ? 'Ready. Your browser will detect the original language.' :
    'Pack ready. Choose the original language manually if detection is unavailable.');
}

els.translateToggle.addEventListener('click', () => {
  configureTranslation(els.translateToggle.getAttribute('aria-pressed') === 'false');
});
els.translateRetry.addEventListener('click', () => configureTranslation(true));
for (const select of [els.translationSource, els.translationTarget]) {
  select.addEventListener('change', () => {
    if (els.translationSource.value === selectedTarget()) {
      if (select === els.translationTarget) {
        els.translationSource.value = selectedTarget() === 'en' ? 'id' : 'en';
      } else {
        els.translationTarget.value = selectedTarget() === 'en' ? 'id' : 'en';
      }
    }
    configureTranslation(els.translateToggle.getAttribute('aria-pressed') === 'true');
  });
}

els.rename.addEventListener('submit', async (event) => {
  event.preventDefault();
  // An empty box clears the name rather than storing '' — displayName() then
  // falls back to "your buddy".
  const petName = normaliseName(els.nameInput.value);
  const profile = await getProfile();
  render(await setProfile({ ...profile, petName }));
  els.nameInput.blur();
});

els.viewToggle.addEventListener('click', () => {
  const showTable = els.viewToggle.getAttribute('aria-pressed') === 'false';
  els.viewToggle.setAttribute('aria-pressed', String(showTable));
  els.viewToggle.textContent = showTable ? 'Heatmap view' : 'Table view';
  els.heatmapView.hidden = showTable;
  els.tableView.hidden = !showTable;
});

// Stay live if a session finishes while the page is open.
api.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[PROFILE_KEY]) render(changes[PROFILE_KEY].newValue);
  if (changes[BLOCKLIST_KEY]) renderBlocklist(changes[BLOCKLIST_KEY].newValue ?? []);
  if (changes[SETTINGS_KEY]) {
    renderTranslation(changes[SETTINGS_KEY].newValue);
    renderPetSize(changes[SETTINGS_KEY].newValue?.petSize);
  }
});

getProfile().then(render);
getBlocklist().then(renderBlocklist);
getSettings().then((settings) => {
  renderTranslation(settings);
  renderPetSize(settings.petSize);
});
