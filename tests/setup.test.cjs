'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { initialSettings } = require('../electron/settings.cjs');
const { defaults: routingDefaults, validateRouting } = require('../electron/task-routing.cjs');
const { runtimeFiles } = require('../electron/runtime.cjs');
const { Sessions } = require('../electron/sessions.cjs');

test('fresh installs choose an available console; existing and unfinished setups keep their choices', () => {
  const folder = path.resolve(__dirname, '..');
  for (const [capabilities, provider] of [[{}, 'shell'], [{ claude: true }, 'claude'], [{ codex: true, claude: true }, 'codex']]) {
    const settings = initialSettings({}, folder, capabilities);
    assert.equal(settings.setupComplete, false); assert.equal(settings.consoleDefaults.provider, provider);
    assert.equal(settings.keepAwakeWhileWorking, true);
    assert.equal(settings.autoSaveResults, undefined); assert.equal(settings.consoleTextSize, 13); assert.deepEqual(settings.grid, { columns: 2, rows: 2 });
  }
  const existing = { consoleDefaults: { provider: 'custom', cwd: folder, command: 'my-agent' }, agentPermissions: 'unrestricted', slotNames: { 4: 'Trader' }, vimControls: true };
  const migrated = initialSettings(existing, 'unused', {});
  assert.equal(migrated.setupComplete, true); assert.equal(migrated.consoleDefaults.command, 'my-agent');
  assert.equal(migrated.consoleDefaults.cwd, folder); assert.equal(migrated.agentPermissions, 'unrestricted');
  assert.equal(migrated.vimControls, true); assert.equal(migrated.slotNames[4], 'Trader');
  assert.equal(migrated.keepAwakeWhileWorking, true); assert.equal(migrated.consoleTextSize, 21, 'consoles keep the size they had'); assert.deepEqual(migrated.grid, { columns: 3, rows: 3 });
  assert.equal(initialSettings({ ...existing, consoleTextSize: 14 }, folder, {}).consoleTextSize, 14);
  assert.equal(migrated.autoSaveResults, undefined);
  assert.equal(initialSettings({ ...existing, autoSaveResults: false }, folder, {}).autoSaveResults, undefined);
  assert.equal(initialSettings({ ...existing, keepAwakeWhileWorking: false }, folder, {}).keepAwakeWhileWorking, false);
  assert.equal(initialSettings({ ...existing, setupComplete: false }, folder, {}).setupComplete, false);
  const switching = JSON.parse(JSON.stringify(initialSettings({ ...existing, accountSwitchThreshold: 75, autoSwitchAccounts: true }, folder, {})));
  assert.equal('accountSwitchThreshold' in switching, false, 'removed switch threshold is not saved again');
  assert.equal('autoSwitchAccounts' in switching, false, 'removed automatic switching is not saved again');
});

test('removed capture settings are dropped without changing other settings', () => {
  const folder = path.resolve(__dirname, '..');
  const old = { autoSaveResults: true, notifications: false, consoleDefaults: { provider: 'shell', cwd: folder } };
  const migrated = initialSettings(old, folder, {});
  assert.equal(migrated.autoSaveResults, undefined);
  assert.equal(migrated.resultsPolicyVersion, undefined);
  assert.equal(migrated.notifications, false);
  assert.deepEqual(migrated.consoleDefaults, { provider: 'shell', cwd: folder, name: '', command: '' });
  assert.equal(initialSettings({ ...migrated, autoSaveResults: true }, folder, {}).autoSaveResults, undefined);
  assert.equal(initialSettings({ ...migrated, autoSaveResults: false }, folder, {}).autoSaveResults, undefined);
});

test('saved legacy routing is migrated before validation without losing preferences', () => {
  const saved = { routing: {
    small: [{ accountId: 'codex:default', model: 'gpt-6.1-terra' }, { accountId: 'kiro:default', model: 'unknown-model' }],
    medium: [], large: [], defaultReviewer: { accountId: 'opencode:default', model: 'opencode-go/gpt-6-luna' },
    claudeReviewsOnly: true, excludedModels: ['model-to-exclude']
  } };
  const migrated = initialSettings(saved, 'unused', {}).routing;
  assert.equal(migrated.schemaVersion, 2); assert.equal(migrated.small.length, 2);
  assert.deepEqual(migrated.levels.L1.map(item => item.accountId), ['codex:default', 'kiro:default']);
  assert.equal(migrated.levels.L1[1].needsSetup, true); assert.deepEqual(migrated.defaultReviewer, saved.routing.defaultReviewer);
  assert.equal(migrated.claudeReviewsOnly, true); assert.deepEqual(migrated.excludedModels, saved.routing.excludedModels);
  assert.deepEqual(migrated.roles.claude, { builder: false, reviewer: true });
  assert.deepEqual(initialSettings({ ...saved, routing: migrated }, 'unused', {}).routing, migrated);
});

test('malformed saved routing loads safely and migration errors fall back to defaults', () => {
  const malformedPool = initialSettings({ routing: { ...routingDefaults, small: 'x' } }, 'unused', {});
  assert.deepEqual(malformedPool.routing.small, routingDefaults.small);
  // This malformed setup field is valid JSON but fails validation's string conversion.
  const routing = { ...routingDefaults, needsSetup: [{ level: { toString: null } }] };
  const settings = initialSettings({ routing, notifications: false }, 'unused', {});
  assert.deepEqual(settings.routing, validateRouting(routingDefaults));
  assert.equal(settings.notifications, false);
});

test('individual console end confirmation defaults on and accepts only an explicit false', () => {
  const folder = path.resolve(__dirname, '..');
  assert.equal(initialSettings({}, folder, {}).confirmConsoleEnd, true);
  assert.equal(initialSettings({ restoreConsoles: false }, folder, {}).confirmConsoleEnd, true);
  assert.equal(initialSettings({ confirmConsoleEnd: false }, folder, {}).confirmConsoleEnd, false);
  for (const malformed of [null, 0, 'false', {}]) {
    assert.equal(initialSettings({ confirmConsoleEnd: malformed }, folder, {}).confirmConsoleEnd, true);
  }
});

test('source helpers prefer the prepared Node runtime and retain PATH fallback before preparation', t => {
  const prepared = path.resolve(__dirname, '..', '.build', 'runtime', require('../electron/runtime.cjs').nodeName);
  const exists = fs.existsSync;
  let ready = true;
  t.mock.method(fs, 'existsSync', file => file === prepared ? ready : exists(file));
  assert.equal(runtimeFiles({ findProgram: () => { throw Error('Do not use the older PATH runtime'); } }).node, prepared);
  ready = false;
  assert.equal(runtimeFiles({ findProgram: () => 'system-node.exe' }).node, 'system-node.exe');
});

test('packaged sessions use their bundled runtime and helpers without Node on PATH', async t => {
  const parent = path.resolve(__dirname, '..', 'test-data'); fs.mkdirSync(parent, { recursive: true });
  const root = fs.mkdtempSync(path.join(parent, 'packaged paths '));
  t.after(() => { assert.equal(path.dirname(fs.realpathSync(root)), fs.realpathSync(parent)); fs.rmSync(root, { recursive: true, force: true }); });
  const bundledNode = path.join(root, 'runtime', require('../electron/runtime.cjs').nodeName);
  fs.mkdirSync(path.dirname(bundledNode), { recursive: true }); fs.writeFileSync(bundledNode, 'fixture');
  const runtime = runtimeFiles({ isPackaged: true, resourcesPath: root, findProgram: () => { throw new Error('Must not search PATH'); } });
  const calls = [];
  const sessions = new Sessions(root, {
    prepareCodexSession: async () => [],
    runtime, findProgram: () => null, nativeCodex: () => 'C:\\Agents\\codex.exe', claude: { kind: 'native', path: 'C:\\Agents\\claude.exe' },
    pty: { spawn(executable, args) { calls.push({ executable, args }); return { onData() {}, onExit() {} }; } }
  });
  await sessions.create({ provider: 'codex', cwd: root });
  const notify = calls[0].args.find(x => x.startsWith('notify='));
  assert.deepEqual(JSON.parse(notify.slice(7)), [runtime.node, runtime.event, 'codex-notify']);
  const claude = await sessions.create({ provider: 'claude', cwd: root });
  const config = JSON.parse(fs.readFileSync(path.join(root, 'sessions', claude.id, 'claude-settings.json'), 'utf8'));
  assert.equal(config.hooks.Stop[0].hooks[0].command, `"${runtime.node.replaceAll('\\', '/')}" "${runtime.event.replaceAll('\\', '/')}" Stop`);
  fs.unlinkSync(runtime.node);
  assert.throws(() => runtimeFiles({ isPackaged: true, resourcesPath: root }), /runtime is missing/);
});
