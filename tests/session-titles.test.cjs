'use strict';
// The state of a console, read from the program's own window title. The titles and screens are what
// Codex 0.179 and Claude Code 2.1.358 wrote on this PC.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Sessions } = require('../electron/sessions.cjs');
const { atomicJson } = require('../electron/storage.cjs');
const { requestDigest, requestsFile } = require('../electron/request-digest.cjs');
const parent = path.resolve(__dirname, '..', 'test-data');
const title = text => `\x1b]0;${text}\x07`;
const CODEX = { works: title('⠹ publish the pages | bakery'), asks: title('[ ! ] Action Required | publish the pages | bakery'), idle: title('publish the pages | bakery') };
const CLAUDE = { works: title('◐ Claude Code'), idle: title('✳ Claude Code') };

async function open(t, provider = 'codex') {
  fs.mkdirSync(parent, { recursive: true });
  const root = fs.mkdtempSync(path.join(parent, 'titles-')); let terminal;
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const sessions = new Sessions(root, {
    nativeCodex: () => 'codex.exe', findProgram: name => name === 'claude' ? 'claude.exe' : process.execPath, prepareCodexSession: async () => [],
    pty: { spawn: () => terminal = { onData(fn) { this.data = fn; }, onExit(fn) { this.exit = fn; }, kill() { this.exit({ exitCode: 0 }); }, write() {} } }
  });
  t.after(async () => { await sessions.stop(); fs.rmSync(root, { recursive: true, force: true }); });
  const { id, launchId } = await sessions.create({ provider, cwd: root }), alerts = [];
  sessions.on('attention', value => alerts.push(value.state));
  return {
    root, id, launchId, alerts, state: () => sessions.items.get(id).state, item: sessions.items.get(id), sessions,
    says: text => terminal.data(text), press: key => { sessions.acknowledge(id); sessions.write(id, key); },
    async later(seconds) { t.mock.timers.tick(seconds * 1000); await sessions.pollEvents(); return sessions.items.get(id).state; }
  };
}

test('a question of Codex needs the person, once, and work goes on after any answer', async t => {
  const c = await open(t);
  c.press('publish the pages'); c.press('\r'); c.says(CODEX.works); assert.equal(c.state(), 'active');
  t.mock.timers.tick(1000); c.says(CODEX.asks); assert.equal(c.state(), 'attention');
  // The title blinks once a second, also after the person has looked.
  c.sessions.acknowledge(c.id); c.says(title('[ . ] Action Required | publish the pages | bakery')); c.says(CODEX.asks);
  assert.equal(c.state(), 'open'); assert.deepEqual(c.alerts, ['attention']);
  c.press('y'); c.says(CODEX.works); assert.equal(c.state(), 'active', 'the letter y answers without Enter');
  t.mock.timers.tick(1000); c.says(CODEX.asks); assert.deepEqual(c.alerts, ['attention', 'attention'], 'the next question counts again');
});

test('a turn that ends without a notice frees the console', async t => {
  const c = await open(t);
  // The account has nothing left: Codex gives up at once.
  c.press('\r'); c.says(CODEX.works); t.mock.timers.tick(800); c.says(CODEX.idle);
  assert.equal(await c.later(2), 'active'); assert.equal(await c.later(2), 'open');
  // Escape after a long time.
  c.press('\r'); c.says(CODEX.works); assert.equal(await c.later(60), 'active');
  c.press('\x1b'); c.says(CODEX.idle); assert.equal(await c.later(4), 'open');
  // A command such as /status starts no work.
  c.press('/status'); c.press('\r'); assert.equal(c.state(), 'active'); assert.equal(await c.later(4), 'open');
  assert.deepEqual(c.alerts, [], 'the person was there');
});

test('a long turn that stops by itself is announced once', async t => {
  const c = await open(t);
  c.press('\r'); c.says(CODEX.works); t.mock.timers.tick(600000); c.says(CODEX.idle);
  assert.equal(await c.later(4), 'active', 'the notice of a normal end may still come');
  assert.equal(await c.later(5), 'ready'); assert.equal(await c.later(30), 'ready'); assert.deepEqual(c.alerts, ['ready']);
  c.press('\r'); c.says(CODEX.works); t.mock.timers.tick(600000); c.says(CODEX.idle);
  atomicJson(path.join(c.root, 'events', `${c.id}.${c.launchId}.state.json`), { session: c.id, launchId: c.launchId, state: 'ready', at: Date.now() });
  assert.equal(await c.later(1), 'ready'); await c.later(30); assert.deepEqual(c.alerts, ['ready', 'ready'], 'a normal end is not announced twice');
});

test('Claude Code: its own menu is the person\'s, a question after work is not', async t => {
  const c = await open(t, 'claude');
  const menu = ' Select model\r\n ❯ 1. Default ✔\r\n   2. Sonnet\r\n Enter to confirm · Esc to cancel\r\n', question = ' Which colour?\r\n ❯ 1. Blue\r\n   2. Green\r\n Enter to select · ↑/↓ to navigate · Esc to cancel\r\n';
  c.says(CLAUDE.idle); c.press('/model'); c.press('\r'); c.says(menu); assert.equal(await c.later(4), 'open'); assert.deepEqual(c.alerts, []);
  c.press('\r'); c.says(CLAUDE.works); t.mock.timers.tick(20000); c.says(question); c.says(CLAUDE.idle);
  assert.equal(await c.later(9), 'attention'); assert.deepEqual(c.alerts, ['attention']);
});

test('a title without a mark never ends work the screen still shows', async t => {
  const c = await open(t);
  c.says(title('bakery')); c.press('\r'); c.says('Working (12s · esc to interrupt)\r\n');
  assert.equal(await c.later(4), 'active'); assert.equal(await c.later(60), 'active');
});

test('a program that only starts, and the console of a task, report nothing', async t => {
  const c = await open(t);
  c.says(CODEX.works); c.says(CODEX.asks); assert.equal(c.state(), 'open');
  c.press('\r'); c.item.taskId = 'task'; c.item.state = 'active'; c.says(CODEX.works); c.says(CODEX.asks); assert.equal(c.state(), 'active'); c.says(CODEX.idle); assert.equal(await c.later(30), 'active');
  assert.deepEqual(c.alerts, []);
});

test('a permission question names its call until a key can answer it, and nothing of the call is stored', async t => {
  const c = await open(t, 'claude'), helper = path.resolve(__dirname, '../electron/agent-event.cjs'), file = path.join(c.root, 'events', `${c.id}.${c.launchId}.state.json`);
  const env = { ...process.env, PADDOCK_DATA_DIR: c.root, PADDOCK_SESSION_ID: c.id, PADDOCK_LAUNCH_ID: c.launchId };
  const hook = async input => { assert.equal(spawnSync(process.execPath, [helper, input.hook_event_name], { env, input: JSON.stringify(input), windowsHide: true }).status, 0); await c.sessions.pollEvents(); return c.item.request; };
  const ask = (command, agent_id) => hook({ hook_event_name: 'PermissionRequest', session_id: 'conversation', agent_id, tool_name: 'Bash', tool_input: { command } });
  const first = requestDigest('Bash', { command: 'git push origin main' });
  assert.equal(await ask('git push origin main'), first); assert.equal(c.state(), 'attention');
  // Every request stays on a list of its own, because the state names only the last one.
  await ask('git push origin main', 'a1');
  const listed = fs.readFileSync(requestsFile(c.root, c.id, c.launchId), 'utf8');
  assert.equal(listed, `conversation - ${first}\nconversation a1 ${first}\n`); assert.doesNotMatch(fs.readFileSync(file, 'utf8') + listed, /git push/);
  assert.equal(await hook({ hook_event_name: 'Notification', notification_type: 'permission_prompt', message: 'Claude needs your permission' }), first, 'the reminder changes nothing');
  for (const key of ['\x1b[B', '\x1b[I', '\x1b[?1;2c']) { c.press(key); assert.equal(c.item.request, first); }
  for (const key of ['\r', '2', '\x1b', '\x1b[Z', '\x1b[<0;12;9M']) {
    assert.equal(await ask('git push origin main'), first); c.press(key); assert.equal(c.item.request, undefined, JSON.stringify(key));
  }
  // A message leaves the question open, and the console goes on needing the person. The next Enter answers it.
  const message = async () => {
    await ask('git push origin main');
    for (const key of ['\x1b[200~and write\na note\x1b[201~', '\r']) c.sessions.write(c.id, key);
    assert.equal(await hook({ hook_event_name: 'UserPromptSubmit', prompt: 'and write\na note' }), first); assert.equal(c.state(), 'attention');
  };
  await message(); c.press('\r'); assert.equal(c.item.request, undefined); assert.equal(c.state(), 'active');
  await message(); c.says(CLAUDE.works); assert.equal(c.item.request, undefined, 'answered somewhere else'); assert.equal(c.state(), 'active'); c.says(CLAUDE.idle);
  await ask('git push origin main'); assert.equal(await hook({ hook_event_name: 'PermissionRequest', tool_name: 'AskUserQuestion', tool_input: { questions: [] } }), '', 'a question of its own is about no command');
  c.press('\x1b[200~rather red\x1b[201~'); assert.equal(c.item.request, ''); c.press('\r'); assert.equal(c.item.request, undefined, 'a message answers that one');
  await ask('git push origin main'); assert.equal(await hook({ hook_event_name: 'Stop' }), undefined);
});

test('Claude Code: the next of several questions needs the person again', async t => {
  const c = await open(t, 'claude'), box = '\x1b[2J\x1b[H\u25cf Fine.\r\n\r\n\u276f \r\n  manual mode on\r\n', asks = file => `\x1b[2J\x1b[H Read(${file})\r\n Do you want to proceed?\r\n \u276f 1. Yes\r\n   2. No\r\n\r\n Esc to cancel \u00b7 Tab to amend\r\n`;
  c.says(CLAUDE.idle); c.press('read both'); c.press('\r'); c.says(CLAUDE.works); t.mock.timers.tick(8000);
  // Both hooks arrive together, before the first question.
  c.says(asks('a.js')); c.says(CLAUDE.idle); Object.assign(c.item, { state: 'attention', request: 'second' });
  c.press('\r'); c.says(asks('b.js')); assert.equal(c.state(), 'active');
  assert.equal(await c.later(2), 'active'); assert.equal(await c.later(2), 'attention');
  assert.match(c.item.request, /^next-\d+$/, 'another question than the first'); assert.deepEqual(c.alerts, ['attention']);
  c.press('\r'); c.says(box); assert.equal(c.state(), 'active'); assert.equal(c.item.request, undefined);
  assert.equal(await c.later(4), 'open'); assert.deepEqual(c.alerts, ['attention']);
  // A menu the person opens after an answer is their own.
  Object.assign(c.item, { state: 'attention', request: 'third' }); c.press('\r'); c.press('/model'); c.press('\r'); c.says(asks('c.js'));
  assert.equal(await c.later(4), 'open'); assert.equal(c.item.request, undefined);
});
