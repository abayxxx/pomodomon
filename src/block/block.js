// The page a blocked site lands on during focus.
//
// It reads the session the same way the popup does — derive from `endsAt`, let
// the service worker own the truth — and gets out of the way the instant focus
// ends, since the redirect rules come down at the same moment.

import { api } from '../common/api.js';
import { getBlocklist } from '../common/blocklist.js';
import { PROFILE_KEY, displayName, getProfile } from '../common/progress.js';
import { animateSprite, installKeyframes } from '../common/sprite.js';
import { PHASE, SESSION_KEY, formatClock, getSession, remainingMs } from '../common/session.js';

/** The block page is full-screen, so the pet gets to be twice its usual size. */
const PET_SCALE = 2;

const views = {
  blocked: document.getElementById('view-blocked'),
  free: document.getElementById('view-free'),
};

const els = {
  headline: document.getElementById('headline'),
  remaining: document.getElementById('remaining'),
  endSession: document.getElementById('end-session'),
  continueLink: document.getElementById('continue'),
  petSprite: document.getElementById('pet-sprite'),
  stillStudying: document.getElementById('still-studying'),
};

// The frames play here, so the keyframes have to exist in this document.
installKeyframes(document, PET_SCALE);

let session = null;
let profile = null;
let stage = 0;
let site = null;
let ticker = null;

/**
 * This page is web-accessible, so any site can open it with an arbitrary
 * `?site=`. Only echo the value back — and only build a link from it — once
 * it's confirmed to be one of our own blocked domains, so the parameter can
 * never smuggle in a `javascript:` URL or someone else's branding.
 */
async function resolveSite() {
  const requested = new URLSearchParams(location.search).get('site');
  if (!requested) return null;
  const blocklist = await getBlocklist();
  return blocklist.includes(requested) ? requested : null;
}

function showView(name) {
  for (const [key, view] of Object.entries(views)) {
    view.hidden = key !== name;
  }
}

function renderRemaining() {
  els.remaining.textContent = formatClock(remainingMs(session));
}

function render() {
  stopTicking();

  if (session.phase === PHASE.FOCUS) {
    // Still working — the pet is at its book, not scolding you.
    animateSprite(els.petSprite, stage, 'study', PET_SCALE, profile?.species);
    els.headline.textContent = site ? `${site} can wait.` : 'Not now.';
    els.stillStudying.textContent = `${displayName(profile)} is still studying — `;
    renderRemaining();
    showView('blocked');
    ticker = setInterval(renderRemaining, 1000);
    return;
  }

  // Focus is over (finished or stopped) and the rules are already gone, so
  // offer the way back rather than making them retype the address.
  animateSprite(els.petSprite, stage, 'celebrate', PET_SCALE, profile?.species);
  els.continueLink.href = site ? `https://${site}` : '#';
  els.continueLink.hidden = !site;
  showView('free');
}

function stopTicking() {
  if (ticker !== null) {
    clearInterval(ticker);
    ticker = null;
  }
}

els.endSession.addEventListener('click', async () => {
  // Soft enforcement, always a way out — the pet guilts, it never cages.
  session = await api.runtime.sendMessage({ type: 'STOP' });
  render();
});

api.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[PROFILE_KEY]) {
    profile = changes[PROFILE_KEY].newValue ?? profile;
    stage = profile?.stage ?? stage;
  }
  if (changes[SESSION_KEY]) session = changes[SESSION_KEY].newValue;
  if (changes[SESSION_KEY] || changes[PROFILE_KEY]) render();
});

Promise.all([getSession(), getProfile(), resolveSite()]).then(
  ([initialSession, initialProfile, resolvedSite]) => {
    session = initialSession;
    profile = initialProfile;
    stage = profile.stage;
    site = resolvedSite;
    render();
  },
);
