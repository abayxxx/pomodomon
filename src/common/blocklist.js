// Which sites the pet gates while you're focusing.
//
// Stored as bare registrable domains ('youtube.com'), never URLs — the rule
// builder in src/background/blocking.js turns each one into a match for the
// domain plus all its subdomains.

import { api } from './api.js';

export const BLOCKLIST_KEY = 'blocklist';

/** What you get before touching anything; editable on the stats page. */
export const DEFAULT_BLOCKLIST = [
  'youtube.com',
  'twitter.com',
  'x.com',
  'instagram.com',
  'facebook.com',
  'reddit.com',
  'tiktok.com',
  'twitch.tv',
  'netflix.com',
];

/**
 * Turn whatever someone typed into a bare domain, or null if it can't be one.
 *
 * People paste URLs rather than type domains, so a whole address has to work.
 * `www.` is stripped because the rules match `||domain^`, which already covers
 * every subdomain — keeping it would show up as a second, redundant entry.
 */
export function normaliseDomain(input) {
  // Not `?? ''` — that catches null and undefined but lets a number through to
  // .trim(), which throws. Storage can hold anything.
  if (typeof input !== 'string') return null;
  const value0 = input.trim().toLowerCase();
  if (!value0) return null;
  let value = value0;

  value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//, ''); // scheme
  value = value.split('/')[0]; // path
  value = value.split('?')[0].split('#')[0]; // query and fragment
  value = value.split('@').pop(); // user info
  value = value.split(':')[0]; // port
  value = value.replace(/^www\./, '');
  value = value.replace(/\.+$/, ''); // trailing dot

  // Two labels minimum, letters/digits/hyphens only. Unicode passes through —
  // browsers resolve it — but nothing with whitespace or stray punctuation.
  if (!/^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+$/u.test(value)) return null;
  return value;
}

/** Add a domain, keeping the list sorted and duplicate-free. */
export function addDomain(domains, domain) {
  if (!domain || domains.includes(domain)) return domains;
  return [...domains, domain].sort();
}

export function removeDomain(domains, domain) {
  return domains.filter((entry) => entry !== domain);
}

/**
 * Only well-formed domains reach the rule builder. A malformed entry would
 * otherwise become a `declarativeNetRequest` rule the browser rejects — and
 * one bad rule fails the whole batch, silently disabling blocking.
 */
export function sanitiseBlocklist(raw) {
  if (!Array.isArray(raw)) return [...DEFAULT_BLOCKLIST];
  const clean = raw.map(normaliseDomain).filter(Boolean);
  return [...new Set(clean)].sort();
}

export async function getBlocklist() {
  const stored = await api.storage.local.get(BLOCKLIST_KEY);
  // An explicitly empty list is a real choice; only a missing one gets defaults.
  if (!(BLOCKLIST_KEY in stored)) return [...DEFAULT_BLOCKLIST];
  return sanitiseBlocklist(stored[BLOCKLIST_KEY]);
}

export async function setBlocklist(domains) {
  await api.storage.local.set({ [BLOCKLIST_KEY]: domains });
  return domains;
}
