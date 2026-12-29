'use strict';
// The questions before something ends a console that still works, and the note for the restart script.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { EventEmitter } = require('node:events');
const { workOf, endingAll, mayRestart, RunningNote } = require('../electron/running-work.cjs');
const { desktopSessionCommands } = require('../electron/desktop-session-commands.cjs');
const { endSession } = require('../electron/session-end.cjs');

const chat = (name, state, more = {}) => ({ id: name, name, alive: true, state, ...more });

test('says in a few words what a console does', () => {
  for (const [session, said] of [
    [chat('a', 'active'), 'writing a reply'], [chat('a', 'active', { taskId: 't' }), 'working on its task'], [chat('a', 'attention'), 'waiting for your answer'],
    [chat('a', 'ready', { background: ['Read the food pages', ''] }), 'Read the food pages, a command in the background'],
    [chat('a', 'ready'), ''], [chat('a', 'open', { background: [] }), ''], [chat('a', 'active', { alive: false }), ''], [chat('a', 'active', { dismissed: true }), ''],
    [chat('a', 'active', { remote: { hostId: 'h' } }), ''], [undefined, '']
  ]) assert.equal(workOf(session), said, JSON.stringify(session));
});

test('a dialog that ends everything lists who still works', () => {
  assert.equal(endingAll([chat('Quiet', 'ready')], 'This stops.', 'Panels reopen.'), 'Panels reopen.');
  assert.equal(endingAll([chat('Bakery', 'ready', { background: ['Read the food pages'] }), chat('Quiet', 'open'), chat('Garden', 'active')], 'This stops when you quit.', 'Panels reopen.'),
    'Still working:\nBakery: Read the food pages\nGarden: writing a reply\n\nThis stops when you quit. Panels reopen.');
  assert.match(endingAll(Array.from({ length: 10 }, (_, i) => chat(`C${i}`, 'active')), 'This stops.'), /C7: writing a reply\nand 2 more\n\nThis stops\.$/);
});

test('switching the account or the model asks while something runs, and only then', async () => {
  const items = new Map([['busy', chat('Bakery', 'ready', { background: ['Read the food pages'] })], ['quiet', chat('Quiet', 'ready')], ['far', chat('Far', 'ready', { background: ['x'], remote: { hostId: 'h' } })]]);
  const asked = [], done = []; let answer = 0;
  const commands = desktopSessionCommands({ getWindow: () => null, dialog: { showMessageBox: async (_window, config) => { asked.push(config); return { response: answer }; } },
    sessions: { items, switchAccount: async payload => { done.push(['account', payload.id]); return { ok: true }; }, switchSettings: async payload => { done.push(['model', payload.id]); return { ok: true }; } } });
  assert.deepEqual(await commands['session.switch']({ id: 'busy' }), { kept: true }); assert.deepEqual(await commands['session.settings']({ id: 'busy' }), { kept: true });
  assert.deepEqual(done, []); assert.deepEqual(asked.map(x => [x.message, x.buttons, x.defaultId, x.cancelId]), [
    ['Switch “Bakery” to another account?', ['Keep running', 'Switch account'], 0, 0], ['Change the model of “Bakery”?', ['Keep running', 'Change model'], 0, 0]]);
  assert.equal(asked[0].detail, 'Still running in this chat: Read the food pages.\n\nThe chat starts again for this, and what runs in it stops.');
  answer = 1; assert.deepEqual(await commands['session.switch']({ id: 'busy' }), { ok: true }); assert.equal(asked.length, 3);
  for (const id of ['quiet', 'far', 'gone']) await commands['session.settings']({ id });
  assert.equal(asked.length, 3, 'nothing runs in the others'); assert.deepEqual(done, [['account', 'busy'], ['model', 'quiet'], ['model', 'far'], ['model', 'gone']]);
  assert.equal(await mayRestart(chat('a', 'ready'), {}), true);
});

test('ending a console says what still runs in it', async () => {
  const details = [], item = chat('Bakery', 'ready', { slot: 1, background: ['Read the food pages'] });
  const options = { sessions: { list: () => [{ ...item }], end: async () => {} }, getSettings: () => ({ slotNames: {} }), persistSettings() {}, window: null, testMode: false, dialog: { showMessageBox: async (_window, config) => { details.push(config.detail); return { response: 0 }; } } };
  assert.equal(await endSession('Bakery', options), false); delete item.background; await endSession('Bakery', options);
  assert.deepEqual(details, ['Still working: Read the food pages.\n\nThis stops with the console.', 'This stops the console and any agent running inside it.']);
});

test('the note for the restart script names the chats that work and their programs', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-running-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const list = [chat('Bakery', 'ready', { background: ['Read the food pages'] }), chat('Quiet', 'ready')], sessions = Object.assign(new EventEmitter(), { list: () => list, items: new Map([['Bakery', { terminal: { pid: 11 } }], ['Quiet', { terminal: { pid: 12 } }]]) });
  const note = new RunningNote(root, sessions), file = path.join(root, 'running.json'), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(read(), { paddock: process.pid, chats: [{ name: 'Bakery', pid: 11, state: 'background' }] });
  fs.rmSync(file); sessions.emit('changed'); assert.equal(fs.existsSync(file), false, 'written only when it changes');
  list[1].state = 'active'; sessions.emit('changed'); assert.deepEqual(read().chats[1], { name: 'Quiet', pid: 12, state: 'active' });
  list.length = 0; sessions.emit('changed'); assert.deepEqual(read().chats, []); note.dispose(); assert.equal(sessions.listenerCount('changed'), 0);
});

test('the header names it, and a limit, a question or a reply comes first', async () => {
  const { shownState, stillRunning } = await import('../src/console/panels.js'), { stateMark } = await import('../src/console/state-mark.js');
  const background = ['Read <b>food</b>', ''];
  assert.equal(shownState(chat('a', 'ready', { background })), 'running'); assert.equal(shownState(chat('a', 'open', { background })), 'running');
  for (const [state, more, shown] of [['active', {}, 'active'], ['attention', {}, 'attention'], ['error', {}, 'error'], ['ready', { limitReached: true }, 'limit'], ['ready', { background: [] }, 'ready']]) assert.equal(shownState(chat('a', state, { background, ...more })), shown);
  assert.deepEqual(stillRunning(chat('a', 'active', { background })), []); assert.deepEqual(stillRunning(chat('a', 'ready')), []);
  const html = stateMark(chat('a', 'ready', { background }));
  assert.match(html, /<button [^>]*data-account-menu-toggle[^>]*aria-controls="running-a"[^>]*>/); assert.match(html, /Read &lt;b&gt;food&lt;\/b&gt;/); assert.match(html, /A command in the background/); assert.ok(!html.includes('<b>'));
  assert.match(stateMark(chat('a', 'ready')), /^<span class="panel-status" data-shown="ready"><span class="status ready">/);
});
