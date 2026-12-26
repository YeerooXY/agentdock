'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { CliSetup } = require('../electron/cli-setup.cjs');
const { CliUpdates, compareVersions } = require('../electron/cli-updates.cjs');
const { aside } = require('../electron/npm-put-back.cjs');
const { atomicJson } = require('../electron/storage.cjs');
const parent = path.resolve(__dirname, '../test-data');

function fixture(t, { latest = { '@openai/codex': '0.175.0', cline: '3.0.76' }, running = new Set() } = {}) {
  fs.mkdirSync(parent, { recursive: true }); const root = fs.mkdtempSync(path.join(parent, 'cli-updates-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const runtime = { node: process.execPath, npm: path.join(root, 'npm-cli.js') }; fs.writeFileSync(runtime.npm, '');
  const pkg = (prefix, name, version) => { const dir = path.join(prefix, 'node_modules', ...name.split('/')); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version })); };
  // Codex as a global npm install with a shim beside node_modules; Cline managed by Paddock; Kiro from a vendor installer.
  const globalPrefix = path.join(root, 'npm-global'); pkg(globalPrefix, '@openai/codex', '0.166.0');
  const managed = path.join(root, 'agents', 'cline'); pkg(managed, 'cline', '3.0.76'); fs.mkdirSync(path.join(managed, 'node_modules', '.bin'), { recursive: true });
  const files = { codex: path.join(globalPrefix, 'codex.cmd'), cline: path.join(managed, 'node_modules', '.bin', 'cline.cmd'), kiro: path.join(root, 'kiro', 'kiro-cli.exe') };
  const calls = [];
  const setup = new CliSetup(root, runtime, { platform: 'win32', detect: id => files[id] || null,
    run: async (command, args, options) => { calls.push({ command, args, options }); if (args.includes('@openai/codex@latest')) pkg(globalPrefix, '@openai/codex', '0.175.0'); },
    verify: async () => ({ stdout: 'kiro-cli 3.8.1' }) });
  let settings = {};
  const updates = new CliUpdates(setup, { getSettings: () => settings, persistSettings: next => { settings = next; }, isRunning: id => running.has(id),
    fetch: async url => { const name = decodeURIComponent(url.split('/').slice(-2, -1)[0]); return { ok: true, json: async () => ({ version: latest[name] }) }; } });
  setup.updates = updates;
  return { setup, updates, calls, globalPrefix, managed, getSettings: () => settings };
}

test('versions compare numerically and prereleases sort below releases', () => {
  assert.ok(compareVersions('0.174.0', '0.166.0') > 0);
  assert.ok(compareVersions('1.10.0', '1.9.9') > 0);
  assert.ok(compareVersions('2.0.0-beta.1', '2.0.0') < 0);
  assert.equal(compareVersions('3.0.76', '3.0.76'), 0);
});

test('check reports installed and latest versions by install kind', async t => {
  const { setup, updates } = fixture(t);
  await updates.check(['codex', 'cline', 'kiro']);
  const byId = Object.fromEntries(setup.snapshot().filter(a => a.update).map(a => [a.id, a.update]));
  assert.deepEqual([byId.codex.kind, byId.codex.version, byId.codex.target], ['npm', '0.166.0', '0.175.0']);
  assert.deepEqual([byId.cline.kind, byId.cline.target], ['npm', null], 'up to date shows no target');
  assert.deepEqual([byId.kiro.kind, byId.kiro.version, byId.kiro.checkable, byId.kiro.lockable], ['vendor', '3.8.1', false, false]);
});

test('global npm installs update in place with --global and the same prefix', async t => {
  const { updates, calls, globalPrefix } = fixture(t);
  await updates.check(['codex']);
  const status = await updates.update('codex');
  const args = calls[0].args;
  assert.equal(args[args.indexOf('--prefix') + 1], globalPrefix);
  assert.ok(args.includes('--global') && args.at(-1) === '@openai/codex@latest');
  assert.equal(status.version, '0.175.0'); assert.equal(status.target, null);
});

test('managed installs keep their folder; consoles in use block updates', async t => {
  const running = new Set(['cline']);
  const { updates, calls, managed } = fixture(t, { running });
  await assert.rejects(updates.update('cline'), /Close the Cline consoles/);
  running.clear(); await updates.update('cline', '3.0.70');
  const args = calls[0].args;
  assert.equal(args[args.indexOf('--prefix') + 1], managed);
  assert.ok(args.includes('--save-exact') && !args.includes('--global') && args.at(-1) === 'cline@3.0.70');
  await assert.rejects(updates.update('cline', '1.0; rm -rf'), /version such as/);
});

test('lock saves an exact version, targets it and is refused for vendor-only CLIs', async t => {
  const { updates, getSettings } = fixture(t);
  await updates.check(['codex', 'kiro']);
  await updates.setMode('codex', { mode: 'lock' });
  assert.deepEqual(getSettings().cliUpdates.codex, { mode: 'lock', version: '0.166.0' }, 'defaults to the installed version');
  assert.equal(updates.status('codex').target, null, 'locked at the installed version needs nothing');
  await updates.setMode('codex', { mode: 'lock', version: '0.170.0' });
  assert.equal(updates.status('codex').target, '0.170.0');
  assert.equal(updates.updatesLocked('codex'), true);
  await assert.rejects(updates.setMode('kiro', { mode: 'lock', version: '1.0.0' }), /cannot be locked/);
  await assert.rejects(updates.setMode('codex', { mode: 'sometimes' }), /Notify, Auto or Lock/);
});

test('npm installs default to Auto; vendor installs to Notify', async t => {
  const { updates } = fixture(t);
  await updates.check(['codex', 'kiro']);
  assert.equal(updates.status('codex').mode, 'auto');
  assert.equal(updates.status('kiro').mode, 'notify');
});

test('scheduled runs update Auto CLIs only and skip ones in use', async t => {
  const running = new Set();
  const { updates, calls } = fixture(t, { running });
  await updates.setMode('codex', { mode: 'notify' });
  await updates.runScheduled();
  assert.equal(calls.length, 0, 'Notify never updates on its own');
  await updates.setMode('codex', { mode: 'auto' }); running.add('codex');
  await updates.runScheduled(); assert.equal(calls.length, 0);
  running.clear(); await updates.runScheduled();
  assert.equal(calls.length, 1); assert.equal(updates.status('codex').version, '0.175.0');
});

test('update all updates each waiting CLI, frees its files first and reports failures', async t => {
  const running = new Set(['cline']);
  const { updates, calls } = fixture(t, { running, latest: { '@openai/codex': '0.175.0', cline: '3.0.80' } });
  const freed = [], rechecked = []; updates.beforeUpdate = id => { freed.push(id); }; updates.afterUpdate = id => { rechecked.push(id); };
  await updates.check(['codex', 'cline', 'kiro']);
  const results = await updates.updateAll();
  assert.deepEqual(results.map(r => [r.id, r.ok]), [['codex', true], ['cline', false]]);
  assert.match(results[1].error, /Close the Cline consoles/);
  assert.deepEqual(freed, ['codex']); assert.equal(calls.length, 1);
  assert.deepEqual(rechecked, ['codex']); // Usage is read again once the update ends.
});

// An npm folder as npm leaves it when it is stopped: the old files moved aside, the new ones half there.
function stopped(t, { complete = false } = {}) {
  fs.mkdirSync(parent, { recursive: true }); const root = fs.realpathSync(fs.mkdtempSync(path.join(parent, 'cli-stopped-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const prefix = path.join(root, 'npm-global'), shim = path.join(prefix, 'codex.cmd'), folder = path.join(prefix, 'node_modules', '@openai', 'codex');
  const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
  write(shim, 'old'); write(path.join(folder, 'package.json'), '{"version":"0.166.0"}'); write(path.join(folder, 'codex.exe'), 'old');
  const npmStops = () => {
    for (const file of [shim, folder]) fs.renameSync(file, path.join(path.dirname(file), aside(file)));
    write(path.join(folder, 'package.json'), '{"version":"0.175.0"}'); if (complete) write(shim, 'new');
  };
  let run = async () => {};
  const setup = new CliSetup(root, { node: process.execPath, npm: 'npm-cli.js' }, { platform: 'win32', detect: id => id === 'codex' && fs.existsSync(shim) ? shim : null, run: (...args) => run(...args), verify: async () => ({ stdout: 'codex-cli' }) });
  const updates = new CliUpdates(setup, { getSettings: () => ({}), persistSettings() {}, isRunning: () => false, fetch: async () => ({ ok: true, json: async () => ({ version: '0.175.0' }) }) });
  setup.updates = updates;
  return { setup, updates, prefix, shim, folder, npmStops, onRun: next => { run = next; }, version: () => JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')).version, left: () => [prefix, path.dirname(folder)].flatMap(dir => fs.readdirSync(dir)).filter(name => name.startsWith('.')) };
}

test('the names of files that npm moves aside are the ones npm uses', () => {
  const retirePath = require('../node_modules/npm/node_modules/@npmcli/arborist/lib/retire-path.js');
  for (const file of [path.join(parent, 'codex.cmd'), path.join(parent, 'node_modules', '@openai', 'codex')]) assert.equal(path.join(path.dirname(file), aside(file)), retirePath(file));
});

test('an update that fails half-way leaves the old version working', async t => {
  const f = stopped(t);
  f.onRun(async (command, args, options) => { options.onStart(0x7ffffffe); f.npmStops(); throw new Error('Installation timed out. Retry or open the setup guide.'); });
  await assert.rejects(f.updates.update('codex'), /timed out/);
  assert.equal(f.setup.executable('codex'), f.shim); assert.equal(f.version(), '0.166.0'); assert.equal(fs.readFileSync(path.join(f.folder, 'codex.exe'), 'utf8'), 'old');
  assert.deepEqual(f.left(), []); assert.equal(fs.existsSync(f.updates.unfinished('codex')), false);
  assert.match(f.updates.status('codex').error, /timed out/, 'Settings names the reason, also for an automatic update');
});

test('the next start brings back an agent whose update was cut off, and keeps a finished one', async t => {
  const f = stopped(t); f.npmStops();
  atomicJson(f.updates.unfinished('codex'), { prefix: f.prefix, pid: process.pid, at: Date.now() });
  await f.updates.recover();
  assert.equal(fs.existsSync(f.shim), false, 'npm is still at work, so nothing is touched');
  // Since yesterday Windows can have given its number to another program.
  atomicJson(f.updates.unfinished('codex'), { prefix: f.prefix, pid: process.pid, at: Date.now() - 24 * 60 * 60 * 1000 });
  await f.updates.recover();
  assert.equal(f.setup.executable('codex'), f.shim); assert.equal(f.version(), '0.166.0'); assert.deepEqual(f.left(), []);
  assert.equal(fs.existsSync(f.updates.unfinished('codex')), false);

  const done = stopped(t, { complete: true }); done.npmStops();
  atomicJson(done.updates.unfinished('codex'), { prefix: done.prefix, pid: 0x7ffffffe, at: Date.now() });
  await done.updates.recover();
  assert.equal(done.version(), '0.175.0', 'a version that starts stays');
  assert.equal(fs.existsSync(done.updates.unfinished('codex')), false);
});

test('work that starts without a person waits for a running update', async t => {
  const f = stopped(t); let end, waited = false;
  f.onRun(() => new Promise(resolve => { end = resolve; }));
  const update = f.updates.update('codex'); while (!end) await new Promise(resolve => setTimeout(resolve, 5));
  const settled = f.updates.settled('codex').then(() => { waited = true; });
  await new Promise(resolve => setTimeout(resolve, 30)); assert.equal(waited, false);
  end(); await update; await settled; assert.equal(waited, true);
});
