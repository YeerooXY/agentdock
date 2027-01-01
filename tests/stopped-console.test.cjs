'use strict';
// A console whose program ended although nobody quit it: it stays open with its last words, a reason and a way back.
const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { Sessions } = require('../electron/sessions.cjs');
const { AccountProfiles } = require('../electron/account-profiles.cjs');
const { endSession } = require('../electron/session-end.cjs');
const parent = path.resolve(__dirname, '..', 'test-data'); fs.mkdirSync(parent, { recursive: true });

function fixture(t) {
  const root = fs.mkdtempSync(path.join(parent, 'stopped-')), terminals = [];
  const accounts = new AccountProfiles(root, { home: root, env: {} });
  const sessions = new Sessions(root, {
    accounts, nativeCodex: () => 'C:\\Programs\\codex.exe', findProgram: () => process.execPath, claude: { kind: 'native', path: 'C:\\Programs\\claude.exe' }, prepareCodexSession: async () => [],
    pty: { spawn(executable, args) { const terminal = { executable, args, onData(fn) { this.say = fn; }, onExit(fn) { this.end = exitCode => fn({ exitCode }); }, write() {}, resize() {}, kill() { this.end(1); } }; terminals.push(terminal); return terminal; } }
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const open = raw => sessions.create({ cwd: root, name: 'Bakery', permissions: 'default', ...raw }), now = id => sessions.list().find(item => item.id === id);
  return { root, accounts, sessions, terminals, open, now };
}

test('an agent that stops with an error keeps its console, its last words and its chat', async t => {
  const f = fixture(t), chat = crypto.randomUUID(), { id } = await f.open({ provider: 'codex' });
  f.sessions.items.get(id).providerSessionId = chat; f.sessions.write(id, 'bake the bread');
  f.terminals[0].say('no route to the service\r\n'); f.terminals[0].end(7);
  assert.deepEqual([f.now(id).alive, f.now(id).state, f.now(id).restoreError], [false, 'error', 'Codex stopped with error code 7.']);
  assert.match(f.sessions.buffer(id).data, /no route to the service/);
  assert.equal(f.sessions.savedConsoles()[0].providerSessionId, chat, 'it comes back after a restart of Paddock');
  const again = await f.sessions.retry(id);
  assert.equal(again.alive, true); assert.equal(again.slot, 1); assert.equal(f.now(id), undefined); assert.deepEqual(f.terminals[1].args.slice(f.terminals[1].args.indexOf('resume')).slice(0, 2), ['resume', chat]);
});

test('a program that ends before a key was pressed stopped by itself, also without an error', async t => {
  const f = fixture(t), { id } = await f.open({ provider: 'claude' });
  f.terminals[0].end(0);
  assert.equal(f.now(id).restoreError, 'Claude Code stopped by itself.');
});

test('a normal quit, End, a shell and the end of Paddock leave an empty place', async t => {
  const f = fixture(t);
  const quit = await f.open({ provider: 'claude' }); f.sessions.write(quit.id, '/exit\r'); f.terminals[0].end(0);
  const shell = await f.open({ provider: 'shell' }); f.terminals[1].end(1);
  const ended = await f.open({ provider: 'codex' }); await f.sessions.end(ended.id);
  for (const { id } of [quit, shell, ended]) assert.equal(f.now(id)?.restoreError, undefined);
  assert.deepEqual(f.sessions.savedConsoles(), []);
  const open = await f.open({ provider: 'codex' }); await f.sessions.stop();
  assert.equal(f.now(open.id).alive, false); assert.equal(f.now(open.id).restoreError, undefined, 'Paddock itself ended it');
});

test('Ctrl+C right before the end is a quit, also when the program calls it an error', async t => {
  const f = fixture(t), { id } = await f.open({ provider: 'codex' });
  f.sessions.write(id, '\x03'); f.terminals[0].end(130);
  assert.equal(f.now(id)?.restoreError, undefined); assert.deepEqual(f.sessions.savedConsoles(), []);
  const later = await f.open({ provider: 'codex' }); f.sessions.write(later.id, '\x03'); f.sessions.items.get(later.id).quitKeyAt -= 60000;
  f.terminals[1].end(1); assert.equal(f.now(later.id).restoreError, 'Codex stopped with error code 1.', 'it only stopped an answer a minute ago');
});

test('a saved chat that does not open says so, and a later stop gives its own reason', async t => {
  const f = fixture(t), entry = { slot: 1, provider: 'codex', name: 'Bakery', cwd: f.root, permissions: 'default', providerSessionId: crypto.randomUUID() };
  const first = await f.sessions.restore(entry); f.terminals[0].end(1);
  assert.match(f.now(first.id).restoreError, /^The saved chat could not be reopened\./);
  const second = await f.sessions.retry(first.id); f.sessions.write(second.id, 'go on'); f.terminals[1].end(1);
  assert.equal(f.now(second.id).restoreError, 'Codex stopped with error code 1.');
});

test('a saved chat names the folder that is gone and opens once it is back', async t => {
  const f = fixture(t), cwd = path.join(f.root, 'bakery'), entry = { slot: 2, provider: 'codex', name: 'Recipes', cwd, permissions: 'default', providerSessionId: crypto.randomUUID() };
  const saved = await f.sessions.restore(entry);
  assert.equal(f.now(saved.id).restoreError, 'The folder bakery was not found.'); assert.ok(f.sessions.buffer(saved.id).data.includes(cwd), 'the console shows the whole path');
  const still = await f.sessions.retry(saved.id); assert.equal(still.alive, false); assert.equal(f.sessions.savedConsoles()[0].cwd, cwd, 'it is not forgotten');
  fs.mkdirSync(cwd); const back = await f.sessions.retry(still.id);
  assert.equal(back.alive, true); assert.equal(back.slot, 2); assert.ok(f.terminals[0].args.includes(entry.providerSessionId));
});

test('a sign-in that fails stays open, starts again, and closes without a question', async t => {
  const f = fixture(t), account = f.accounts.create('codex', 'Anna'), first = await f.sessions.createLoginConsole(account.id, f.root);
  f.terminals[0].end(1);
  assert.equal(f.now(first.id).restoreError, 'The sign-in was not completed.'); assert.deepEqual(f.sessions.savedConsoles(), [], 'a restart of Paddock forgets it');
  const second = await f.sessions.retry(first.id); assert.equal(second.purpose, 'login'); assert.equal(f.now(first.id), undefined);
  f.terminals[1].end(1);
  // The program is gone by the next try, so the console stays.
  const find = f.sessions.nativeCodex; f.sessions.nativeCodex = () => null;
  await assert.rejects(f.sessions.retry(second.id), /was not found/); assert.ok(f.now(second.id).restoreError); f.sessions.nativeCodex = find;
  let asked = 0; const end = () => endSession(second.id, { sessions: f.sessions, getSettings: () => ({}), persistSettings() {}, dialog: { showMessageBox: async () => { asked++; return { response: 0 }; } } });
  assert.equal(await end(), true); assert.equal(asked, 0); assert.equal(f.now(second.id), undefined);
});
