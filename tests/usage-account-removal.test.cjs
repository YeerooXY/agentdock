'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict');
test('Usage does not recreate removed accounts from cached checks, limits or visibility settings', () => {
  const code = require('esbuild').buildSync({ entryPoints: [require('node:path').join(__dirname, '../src/pages/usage-page.js')], bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.png': 'dataurl', '.svg': 'dataurl' } }).outputFiles[0].text;
  const module = { exports: {} };
  require('node:vm').runInNewContext(code, { module, exports: module.exports, document: { addEventListener() {} } });
  const { usagePage } = module.exports;
  const removed = 'cb75b00b-2caf-4295-8256-0d28514a1531';
  const state = { accounts: [{ id: 'codex:default', provider: 'codex' }], usageAccounts: [{ id: 'codex:default', provider: 'codex', hasUsage: true }, { id: removed, provider: 'codex', label: 'Removed account', hasUsage: true }],
    limits: [{ id: 'old', accountId: removed, provider: 'codex', windows: [] }], usageChecks: [], settings: { usageShown: [removed] }, ledger: [], agents: [] };
  const page = usagePage({ getState: () => state, providerName: name => name });
  const html = page.render();
  assert.ok(html.includes('data-usage-account-id="codex:default"'));
  assert.ok(!html.includes(removed));
  assert.ok(!html.includes('Removed account'));
});

test('Usage cards offer Rename with Remove for named accounts and Hide for CLI accounts, and no API ledger', () => {
  const code = require('esbuild').buildSync({ entryPoints: [require('node:path').join(__dirname, '../src/pages/usage-page.js')], bundle: true, platform: 'node', format: 'cjs', write: false, loader: { '.png': 'dataurl', '.svg': 'dataurl' } }).outputFiles[0].text;
  const module = { exports: {} };
  require('node:vm').runInNewContext(code, { module, exports: module.exports, document: { addEventListener() {} } });
  const named = '73d4d01e-b86f-484c-8ab9-9561100f25a6';
  const state = { accounts: [{ id: 'claude:default', provider: 'claude', profile: false }, { id: named, provider: 'claude', profile: true, label: 'Work' }],
    usageAccounts: [{ id: 'claude:default', provider: 'claude', label: 'Default Claude', profile: false, hasUsage: true }, { id: named, provider: 'claude', label: 'Work', profile: true, hasUsage: true }],
    limits: [], usageChecks: [], settings: {}, ledger: [{ id: 'x', at: Date.now(), provider: 'strata', status: 'completed', model: 'm' }], agents: [] };
  const html = module.exports.usagePage({ getState: () => state, providerName: () => 'Claude Code' }).render();
  assert.match(html, new RegExp(`data-usage-remove="${named}" aria-label="Remove Work"`));
  assert.match(html, /data-usage-hide="claude:default" aria-label="Hide Claude Code from Usage"/);
  assert.ok(!html.includes('data-usage-remove="claude:default"'));
  assert.equal((html.match(/data-action="account-rename"/g) || []).length, 2);
  assert.ok(!/API ledger|usage-analytics|Request log/.test(html));
});
