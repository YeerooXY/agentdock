'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict');
const { accountIdForLimit, isDefaultAccountLimit } = require('../electron/account-switching-policy.cjs');
test('saved usage preserves default accounts without recreating removed named profiles', () => {
  assert.equal(isDefaultAccountLimit({ provider: 'codex' }), true);
  assert.equal(isDefaultAccountLimit({ provider: 'claude', id: 'claude:account' }), true);
  assert.equal(isDefaultAccountLimit({ provider: 'antigravity', accountId: 'antigravity:default' }), true);
  assert.equal(isDefaultAccountLimit({ provider: 'codex', accountId: 'cb75b00b-2caf-4295-8256-0d28514a1531' }), false);
  assert.equal(isDefaultAccountLimit({ provider: 'claude', accountId: 'af33e776-3122-4055-84bb-1ca3a749d366' }), false);
  assert.equal(accountIdForLimit({ provider: 'codex', accountId: 'kept-profile' }), 'kept-profile');
  assert.equal(isDefaultAccountLimit(null), false);
});

test('saved readings of removed profiles are dropped; default accounts are kept', () => {
  const { limitsForProfiles } = require('../electron/account-switching-policy.cjs');
  const kept = '11111111-2222-3333-4444-555555555555', removed = 'cb75b00b-2caf-4295-8256-0d28514a1531';
  const limits = [{ provider: 'codex', accountId: 'codex:default' }, { provider: 'codex' }, { provider: 'claude', accountId: kept }, { provider: 'codex', accountId: removed }];
  assert.deepEqual(limitsForProfiles(limits, id => id === kept), limits.slice(0, 3));
});
