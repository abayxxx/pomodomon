// Site blocking via declarativeNetRequest dynamic rules (DESIGN.md sec.10).
//
// Rules go up when a focus session starts and come down the moment it ends —
// blocking is never on during a break or while idle. Enforcement is soft by
// design (sec.9): we gate *content* by redirecting the page to the pet's block
// page, and never touch the user's tabs or navigation beyond that.

import { api } from '../common/api.js';
import { getBlocklist } from '../common/blocklist.js';

const BLOCK_PAGE = '/src/block/block.html';

/**
 * One redirect rule per domain. Because each rule already knows its domain, the
 * block page can be told which site it stood in for without any regex rewriting
 * of the request URL.
 */
export function buildRules(domains) {
  return domains.map((domain, index) => ({
    id: index + 1,
    priority: 1,
    action: {
      type: 'redirect',
      redirect: { extensionPath: `${BLOCK_PAGE}?site=${encodeURIComponent(domain)}` },
    },
    condition: {
      // `||domain^` matches the domain and any subdomain, on either scheme.
      urlFilter: `||${domain}^`,
      // Only whole-page loads. Blocking sub-resources would quietly break
      // unrelated sites that embed these domains.
      resourceTypes: ['main_frame'],
    },
  }));
}

async function currentRuleIds() {
  const rules = await api.declarativeNetRequest.getDynamicRules();
  return rules.map((rule) => rule.id);
}

/**
 * DNR only sees *new* requests, so a tab already parked on YouTube when the
 * session starts would sail on untouched. Reloading those tabs makes them hit
 * the rules we just installed.
 */
async function reloadBlockedTabs(domains) {
  const tabs = await api.tabs.query({ url: domains.map((domain) => `*://*.${domain}/*`) });
  await Promise.all(tabs.map((tab) => api.tabs.reload(tab.id)));
}

export async function enableBlocking() {
  const domains = await getBlocklist();
  await api.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: await currentRuleIds(),
    addRules: buildRules(domains),
  });
  await reloadBlockedTabs(domains);
}

export async function disableBlocking() {
  await api.declarativeNetRequest.updateDynamicRules({ removeRuleIds: await currentRuleIds() });
}
