// The popup is a pure view: it renders session state and sends intents to the
// service worker. It never runs the timer itself — it only re-derives the
// remaining time from `endsAt` so the clock stays right even though the popup
// is destroyed every time it closes.

import { api } from '../common/api.js';
import {
  DEFAULT_FOCUS_MINUTES,
  FOCUS_CHOICES_MINUTES,
  PHASE,
  SESSION_KEY,
  breakMinutesFor,
  formatClock,
  getSession,
  isRunning,
  remainingMs,
} from '../common/session.js';
import {
  PROFILE_KEY,
  displayName,
  formatDuration,
  getProfile,
  isNeglected,
  normaliseName,
  setProfile,
  stageLabel,
} from '../common/progress.js';
import { paintSprite } from '../common/sprite.js';
import { SETTINGS_KEY, getSettings, updateSettings } from '../common/settings.js';

const views = {
  idle: document.getElementById('view-idle'),
  running: document.getElementById('view-running'),
  done: document.getElementById('view-done'),
};

const els = {
  focusChoices: document.getElementById('focus-choices'),
  startFocus: document.getElementById('start-focus'),
  phaseLabel: document.getElementById('phase-label'),
  clock: document.getElementById('clock'),
  stop: document.getElementById('stop'),
  doneMessage: document.getElementById('done-message'),
  startNext: document.getElementById('start-next'),
  skip: document.getElementById('skip'),
  profileLine: document.getElementById('profile-line'),
  petSprite: document.getElementById('pet-sprite'),
  openStats: document.getElementById('open-stats'),
  naming: document.getElementById('naming'),
  nameInput: document.getElementById('name-input'),
  lede: document.querySelector('#view-idle .lede'),
  showPet: document.getElementById('show-pet'),
};

let session = null;
let profile = null;
let settings = null;
let chosenMinutes = DEFAULT_FOCUS_MINUTES;
let ticker = null;

const send = (message) => api.runtime.sendMessage(message);

// ------------------------------------------------------------------ rendering

function showView(name) {
  for (const [key, view] of Object.entries(views)) {
    view.hidden = key !== name;
  }
}

function renderFocusChoices() {
  els.focusChoices.replaceChildren(
    ...FOCUS_CHOICES_MINUTES.map((minutes) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = `${minutes}m`;
      button.dataset.minutes = String(minutes);
      button.addEventListener('click', () => {
        chosenMinutes = minutes;
        // Update in place rather than rebuilding: everything that depends on
        // the choice has to move together, and a rebuild would drop focus
        // mid-keyboard-navigation.
        syncChoice();
      });
      return button;
    }),
  );
}

/** Keep the selected chip and the start button's label in agreement. */
function syncChoice() {
  for (const button of els.focusChoices.children) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.minutes) === chosenMinutes));
  }
  els.startFocus.textContent = `Start ${chosenMinutes} min focus`;
}

function renderClock() {
  els.clock.textContent = formatClock(remainingMs(session));
}

/**
 * A line of personality on the idle screen. It notices you've been away and
 * notices the hour — small touches, but they're what make the pet feel like it
 * remembers you (DESIGN.md sec.7).
 */
function greeting() {
  const name = displayName(profile);
  if (profile && isNeglected(profile)) return `${name} missed you.`;

  const hour = new Date().getHours();
  if (hour < 5) return `${name} is up late with you.`;
  if (hour < 11) return `${name} is ready for a good morning.`;
  if (hour >= 21) return `${name} is settling in for the evening.`;
  return 'Ready when you are.';
}

/** The portrait mirrors both who the pet is now and what it's doing. */
function renderSprite() {
  let state = 'idle';
  if (session?.phase === PHASE.FOCUS) state = 'study';
  else if (!isRunning(session) && session?.lastOutcome) state = 'celebrate';
  paintSprite(els.petSprite, profile?.stage ?? 0, state, 1, profile?.species);
}

function renderProfile() {
  // Nothing banked yet — don't lead with a zero, it's a sadder first run.
  if (!profile || profile.totalFocusMinutes === 0) {
    els.profileLine.hidden = true;
    return;
  }
  // The sprite already shows the stage, so the line leads with the name.
  els.profileLine.replaceChildren(
    Object.assign(document.createElement('b'), { textContent: displayName(profile) }),
    document.createTextNode(` · ${formatDuration(profile.totalFocusMinutes)} focused`),
  );
  els.profileLine.hidden = false;
}

function render() {
  stopTicking();
  renderSprite();
  renderProfile();
  // The only route back after using the pet's own hide button.
  els.showPet.hidden = !settings?.petHidden;

  if (isRunning(session)) {
    els.phaseLabel.textContent = session.phase === PHASE.FOCUS ? 'Focusing' : 'On a break';
    renderClock();
    showView('running');
    startTicking();
    return;
  }

  if (session.lastOutcome) {
    const { phase, bankedMinutes = 0, grewTo, milestoneHours } = session.lastOutcome;
    const finishedFocus = phase === PHASE.FOCUS;
    const breakMinutes = breakMinutesFor(session.round);
    const name = displayName(profile);

    if (grewTo != null) {
      // The moment the whole loop is built around (DESIGN.md sec.4).
      els.doneMessage.textContent = `${name} grew up! Say hello to your ${stageLabel(grewTo).toLowerCase()}.`;
    } else if (milestoneHours != null) {
      els.doneMessage.textContent = `${milestoneHours} ${milestoneHours === 1 ? 'hour' : 'hours'} studied together!`;
    } else if (finishedFocus) {
      els.doneMessage.textContent = bankedMinutes
        ? `Nice work! ${bankedMinutes} min banked.`
        : 'Session done — but you were away, so nothing banked.';
    } else {
      els.doneMessage.textContent = 'Break over — ready to go again?';
    }

    // Ask for a name once the pet has earned one, never before.
    els.naming.hidden = Boolean(profile?.petName) || !profile?.sessionsCompleted;

    els.startNext.textContent = finishedFocus
      ? `Start ${breakMinutes} min break`
      : `Start ${chosenMinutes} min focus`;
    showView('done');
    return;
  }

  renderFocusChoices();
  syncChoice();
  els.lede.textContent = greeting();
  showView('idle');
}

// The countdown is cosmetic; the alarm in the service worker is what actually
// ends the session, so a drifting interval here can't desync anything.
function startTicking() {
  ticker = setInterval(renderClock, 1000);
}

function stopTicking() {
  if (ticker !== null) {
    clearInterval(ticker);
    ticker = null;
  }
}

// -------------------------------------------------------------------- intents

els.startFocus.addEventListener('click', async () => {
  session = await send({ type: 'START', phase: PHASE.FOCUS, minutes: chosenMinutes });
  render();
});

els.stop.addEventListener('click', async () => {
  session = await send({ type: 'STOP' });
  render();
});

els.startNext.addEventListener('click', async () => {
  const finishedFocus = session.lastOutcome?.phase === PHASE.FOCUS;
  session = await send(
    finishedFocus
      ? { type: 'START', phase: PHASE.BREAK, minutes: breakMinutesFor(session.round) }
      : { type: 'START', phase: PHASE.FOCUS, minutes: chosenMinutes },
  );
  render();
});

els.naming.addEventListener('submit', async (event) => {
  event.preventDefault();
  const petName = normaliseName(els.nameInput.value);
  if (!petName) return;
  profile = await setProfile({ ...profile, petName });
  render();
});

els.showPet.addEventListener('click', async () => {
  settings = await updateSettings({ petHidden: false });
  render();
});

els.openStats.addEventListener('click', () => {
  api.runtime.openOptionsPage();
  window.close(); // the popup can't stay open behind a new tab anyway
});

els.skip.addEventListener('click', async () => {
  session = await send({ type: 'DISMISS_OUTCOME' });
  render();
});

// Catches a session ending — and the minutes it banked — while the popup is open.
api.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (!changes[SESSION_KEY] && !changes[PROFILE_KEY] && !changes[SETTINGS_KEY]) return;
  if (changes[SESSION_KEY]) session = changes[SESSION_KEY].newValue;
  if (changes[PROFILE_KEY]) profile = changes[PROFILE_KEY].newValue;
  if (changes[SETTINGS_KEY]) settings = changes[SETTINGS_KEY].newValue;
  render();
});

// Re-render on wake so a suspended popup never shows a stale clock.
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible') {
    [session, profile, settings] = await Promise.all([getSession(), getProfile(), getSettings()]);
    render();
  }
});

Promise.all([getSession(), getProfile(), getSettings()]).then(
  ([initialSession, initialProfile, initialSettings]) => {
    session = initialSession;
    profile = initialProfile;
    settings = initialSettings;
    render();
  },
);
