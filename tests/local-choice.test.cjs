'use strict';
// The local model as a choice of its own for a new console, on the PC and on a phone. No model runs.
const test = require('node:test'), assert = require('node:assert/strict'), http = require('node:http');
const { StrataReadiness, localLaunch } = require('../electron/local-models.cjs');
const { desktopSessionCommands } = require('../electron/desktop-session-commands.cjs');
const { mobileConsoleCommands } = require('../electron/mobile-console-commands.cjs');
const { mobileLaunch } = require('../electron/mobile-console.cjs');

const profile = port => ({ id: 'strata', name: 'Strata (local)', protocol: 'chat', url: `http://127.0.0.1:${port}/v1/chat/completions`, keyId: '' });
const agents = (...ids) => ({ snapshot: () => ids.map(id => ({ id, installed: true })) });
/** A stand-in for Strata. `now.state` is what its model does, and `now.off` that nobody answers. */
async function strata(t) {
  const now = { state: 'idle', off: false }, server = http.createServer((request, response) => {
    if (now.off) return request.socket.destroy();
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify(request.url === '/metrics' ? { live: { state: now.state } } : request.url === '/v1/models' ? { data: [{ id: 'local-model', meta: { n_ctx: 262144 } }] } : {}));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => { server.closeAllConnections(); server.close(); });
  let profiles = [profile(server.address().port)];
  const models = new StrataReadiness({ getProfiles: () => profiles });
  return { now, models, forget: () => { profiles = []; } };
}
const refusing = Error('The local model is not running.');
/** Consoles that note what was opened. The local model does not answer while `off` is set. */
function consoles(more = {}) {
  const opened = [], state = { off: false };
  return { opened, state, sessions: { items: new Map(), grid: { columns: 2, rows: 2 }, cliSetup: agents('opencode', 'codex'),
    accounts: { choices: provider => provider === 'opencode' ? [{ id: 'opencode:default', label: 'OpenCode' }] : [] },
    async beforeCreate(launch) { if (launch.model === 'strata/local' && state.off) throw refusing; },
    async create(launch, options) { await this.beforeCreate(launch); opened.push([launch, options]); return { id: 'new' }; }, ...more } };
}

test('the choice says what the model does, and what to do when it could not answer', async t => {
  const { now, models, forget } = await strata(t);
  assert.deepEqual(models.choice(), { name: 'Strata', readiness: 'unchecked', busy: false, problem: null }, 'nobody asked it yet, so nothing is wrong');
  assert.deepEqual(await models.check(), { name: 'Strata', readiness: 'ready', busy: false, problem: null });
  for (const [state, busy] of [['reading', true], ['generating', true], ['idle', false], ['unloaded', false]]) { now.state = state; assert.equal((await models.check()).busy, busy, state); }
  await models.mustAnswer();
  now.off = true; const { readiness, problem } = await models.check();
  assert.equal(readiness, 'offline'); assert.match(problem, /not running\. Start its server/); await assert.rejects(models.mustAnswer(), { message: problem });
  now.off = false; await models.mustAnswer(); assert.equal(models.choice().problem, null, 'it was started in between');
  forget(); assert.match(models.choice().problem, /No local model is chosen/); await assert.rejects(models.mustAnswer(), /No local model is chosen/);
});

test('choosing it opens OpenCode with that model, and every other choice stays as it was', () => {
  assert.deepEqual(localLaunch({ provider: 'opencode', accountId: 'opencode:strata', cwd: 'C:/work', model: 'other' }), { provider: 'opencode', cwd: 'C:/work', model: 'strata/local' });
  for (const launch of [undefined, null, {}, { provider: 'codex', accountId: 'codex:default', model: 'x' }]) assert.equal(localLaunch(launch), launch);
});

test('the PC opens it, and a model that is off leaves no worktree behind', async () => {
  const { opened, state, sessions } = consoles(), made = [];
  const { 'session.create': create } = desktopSessionCommands({ sessions, getSettings: () => ({ consoleDefaults: { provider: 'codex', model: 'gpt', cwd: 'C:/work' }, agentPermissions: 'default' }), persistSettings() {}, publish() {},
    accounts: sessions.accounts, worktrees: { create: async folder => { made.push(folder); return { cwd: 'C:/tree', repository: folder, path: 'C:/tree', branch: 'paddock/x', base: 'a'.repeat(40) }; } } });
  const press = { provider: 'opencode', accountId: 'opencode:strata', cwd: 'C:/work', worktree: true };
  state.off = true; await assert.rejects(create(press), refusing); assert.deepEqual([made, opened], [[], []]);
  state.off = false; await create(press);
  const [launch, options] = opened[0]; assert.deepEqual([launch.provider, launch.model, launch.cwd, launch.accountId, options], ['opencode', 'strata/local', 'C:/tree', undefined, undefined]);
});

test('a phone gets the local model and a terminal beside the accounts', async t => {
  const { now, models } = await strata(t), { opened, state, sessions } = consoles(), made = [];
  const commands = mobileConsoleCommands({ sessions, localModels: models, defaults: () => ({ provider: 'codex', model: 'gpt', command: '', cwd: 'C:/work' }), authorized: () => true,
    worktrees: () => ({ repository: async folder => folder, create: async folder => { made.push(folder); return {}; } }), endMobileSession: () => () => {} });
  const { local, terminal } = await commands['console.agents']();
  assert.deepEqual(local, { id: 'opencode:strata', name: 'Strata', readiness: 'unchecked', busy: false, problem: null });
  assert.equal(terminal, process.platform === 'win32' ? 'PowerShell' : 'Shell');
  now.state = 'generating'; assert.equal((await commands['console.local']()).busy, true);
  now.off = true; assert.match((await commands['console.local']()).problem, /Start its server on the PC, then/, 'the phone is somewhere else');

  await commands['console.create']({}, { agent: 'opencode', accountId: 'opencode:strata' });
  await commands['console.create']({}, { agent: 'shell' });
  assert.deepEqual(opened.map(([launch, options]) => [launch.provider, launch.model, launch.command, launch.cwd, options]), [['opencode', 'strata/local', '', 'C:/work', undefined], ['shell', '', '', 'C:/work', undefined]]);
  state.off = true; await assert.rejects(commands['console.create']({}, { agent: 'opencode', accountId: 'opencode:strata', worktree: true }), /repository|not running/); assert.deepEqual(made, []);
  // The account belongs to OpenCode alone, and a phone still cannot start a command of its own.
  assert.throws(() => mobileLaunch(sessions, {}, { agent: 'codex', accountId: 'opencode:strata' }), /signed-in account/);
  assert.throws(() => mobileLaunch(sessions, {}, { agent: 'custom' }), /installed/);
  now.off = false; sessions.cliSetup = agents('codex'); assert.match((await commands['console.local']()).problem, /Local models run in OpenCode\. Install it on the PC/);
  const older = mobileConsoleCommands({ sessions, defaults: () => ({}) }); assert.equal((await older['console.agents']()).local, null);
});
