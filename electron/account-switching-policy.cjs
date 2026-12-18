'use strict';

function accountIdForLimit(limit) {
  if (limit?.accountId) return limit.accountId;
  if (limit?.provider === 'codex') return 'codex:default';
  if (limit?.provider === 'claude' && limit.id === 'claude:account') return 'claude:default';
  return null;
}

function isDefaultAccountLimit(limit) {
  return typeof limit?.provider === 'string' && accountIdForLimit(limit) === `${limit.provider}:default`;
}

// Added profiles have UUID ids. A saved reading for one that no longer exists (a late
// check finishing after the account was removed) is dropped instead of shown as a card.
const PROFILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function limitsForProfiles(limits, hasProfile) {
  return limits.filter(limit => { const id = accountIdForLimit(limit); return !PROFILE_ID.test(id || '') || hasProfile(id); });
}

module.exports = { accountIdForLimit, isDefaultAccountLimit, limitsForProfiles };
