// What the pet gates while you focus. A malformed entry here becomes a
// declarativeNetRequest rule the browser rejects — and one bad rule fails the
// whole batch, silently disabling blocking altogether.

import './stub-api.js';

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_BLOCKLIST,
  addDomain,
  normaliseDomain,
  removeDomain,
  sanitiseBlocklist,
} from '../src/common/blocklist.js';

test('a pasted url becomes a bare domain', () => {
  for (const input of [
    'https://www.youtube.com/watch?v=abc',
    'http://youtube.com',
    'youtube.com/',
    '  YouTube.com  ',
    'https://user:pw@www.youtube.com:443/feed#top',
    'youtube.com.',
  ]) {
    assert.equal(normaliseDomain(input), 'youtube.com', input);
  }
});

test('subdomains are kept, because only www is redundant', () => {
  // Rules match ||domain^, which already covers every subdomain of what's
  // stored — but m.youtube.com is a narrower choice a user may have meant.
  assert.equal(normaliseDomain('m.youtube.com'), 'm.youtube.com');
});

test('things that are not domains are rejected rather than stored', () => {
  for (const input of ['', '   ', 'localhost', 'not a domain', 'http://', '...', null, undefined, 42, {}]) {
    assert.equal(normaliseDomain(input), null, JSON.stringify(input));
  }
});

test('unicode domains pass through, since browsers resolve them', () => {
  assert.equal(normaliseDomain('münchen.de'), 'münchen.de');
});

test('adding keeps the list sorted and free of duplicates', () => {
  const list = addDomain(addDomain(['b.com'], 'a.com'), 'b.com');
  assert.deepEqual(list, ['a.com', 'b.com']);
  // Nothing to add: the same list comes straight back, untouched.
  const unchanged = ['a.com'];
  assert.equal(addDomain(unchanged, null), unchanged);
  assert.equal(addDomain(unchanged, ''), unchanged);
});

test('removing a domain that is not there changes nothing', () => {
  assert.deepEqual(removeDomain(['a.com'], 'b.com'), ['a.com']);
  assert.deepEqual(removeDomain(['a.com', 'b.com'], 'a.com'), ['b.com']);
});

test('a stored list is scrubbed of anything unusable', () => {
  assert.deepEqual(sanitiseBlocklist(['B.com', 'https://a.com/x', 'nonsense', 'b.com']), [
    'a.com',
    'b.com',
  ]);
});

test('a missing list becomes the defaults, an empty one stays empty', () => {
  // An explicitly empty list is a real choice — someone who cleared it.
  // The defaults come back in their declared order, not sorted — that order is
  // roughly 'most tempting first', which is how the stats page lists them.
  assert.deepEqual(sanitiseBlocklist('nope'), [...DEFAULT_BLOCKLIST]);
  assert.deepEqual(sanitiseBlocklist([]), []);
});

test('the shipped defaults are all valid domains', () => {
  for (const domain of DEFAULT_BLOCKLIST) {
    assert.equal(normaliseDomain(domain), domain, `${domain} would be dropped`);
  }
});
