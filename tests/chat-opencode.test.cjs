'use strict';
// The chat view of OpenCode. The rows have the shape that OpenCode 1.19.6 writes into its database.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { ChatTranscripts, chatAvailable } = require('../electron/mobile-chat.cjs');
const { ContinuedChats } = require('../electron/chat-text.cjs');

const CHAT = 'ses_d3dc29754ffeFqxSQD3qmjWhY3', shown = items => items.map(x => [x.kind, x.name || x.text, x.summary, x.status].filter(Boolean));
function fixture(t, { createdAt = 0 } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-oc-chat-')), folder = path.join(home, '.local/share/opencode'), before = process.env.XDG_DATA_HOME;
  delete process.env.XDG_DATA_HOME; fs.mkdirSync(folder, { recursive: true });
  const db = new DatabaseSync(path.join(folder, 'opencode.db')); let clock = 1000, last = 0;
  t.after(() => { db.close(); fs.rmSync(home, { recursive: true, force: true }); if (before !== undefined) process.env.XDG_DATA_HOME = before; });
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=OFF; CREATE TABLE message (id text PRIMARY KEY, session_id text, time_created integer, time_updated integer, data text); CREATE TABLE part (id text PRIMARY KEY, message_id text, session_id text, time_created integer, time_updated integer, data text)');
  const id = kind => `${kind}_${String(++last).padStart(6, '0')}`;
  const save = (table, key, columns, data) => db.prepare(`INSERT INTO ${table} (id, ${Object.keys(columns).join(', ')}, time_created, time_updated, data) VALUES (?, ${Object.keys(columns).map(() => '?').join(', ')}, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, time_updated = excluded.time_updated`).run(key, ...Object.values(columns), ++clock, clock, JSON.stringify(data));
  const message = (data, key = id('msg'), chat = CHAT) => { save('message', key, { session_id: chat }, data); return key; };
  const part = (owner, data, key = id('prt'), chat = CHAT) => { save('part', key, { message_id: owner, session_id: chat }, data); return key; };
  const user = (text, more = []) => { const key = message({ role: 'user' }); part(key, { type: 'text', text }); more.forEach(data => part(key, data)); return key; };
  const session = { id: 'one', launchId: 'first', provider: 'opencode', purpose: 'agent', cwd: 'C:\\Bakery', providerSessionId: CHAT, createdAt };
  return { home, db, message, part, user, session, chat: new ChatTranscripts({ home }), now: () => clock };
}
const tool = (name, input, state = {}) => ({ type: 'tool', tool: name, callID: `call_${name}`, state: { status: 'completed', input, output: 'ok', metadata: {}, ...state } });

test('messages, thoughts and steps of OpenCode become a chat, and what it adds itself stays out', async t => {
  const f = fixture(t);
  f.user('What does it bake?', [{ type: 'text', synthetic: true, text: 'Called the Read tool' }, { type: 'file', mime: 'image/png', url: 'data:' }, { type: 'file', mime: 'text/plain', url: 'file:' }]);
  const answer = f.message({ role: 'assistant' });
  f.part(answer, { type: 'step-start' }); f.part(answer, { type: 'reasoning', text: '\nThe menu says it.\nI read it.', time: { start: 1, end: 2 } });
  f.part(answer, tool('read', { filePath: 'C:\\Bakery\\menu.txt' }, { output: 'bread' })); f.part(answer, tool('bash', { command: 'npm test', description: 'Run the tests' }, { output: 'failed', metadata: { exit: 1 } }));
  f.part(answer, tool('edit', { filePath: 'C:\\Bakery\\a.txt', oldString: 'old', newString: 'new' })); f.part(answer, tool('new_tool', { value: 'x' }, { status: 'error', error: 'Not allowed' }));
  f.part(answer, { type: 'text', text: 'It bakes bread.' }); f.part(answer, { type: 'step-finish', tokens: {} });
  const helper = f.message({ role: 'assistant' }, undefined, 'ses_helper00000'); f.part(helper, { type: 'text', text: 'private' }, undefined, 'ses_helper00000');
  const { items, available } = await f.chat.read(f.session);
  assert.equal(available, true);
  assert.deepEqual(shown(items), [['user', 'What does it bake?'], ['tool', 'Thinking', 'The menu says it.', 'done'], ['tool', 'Read', 'menu.txt', 'done'], ['tool', 'Shell', 'Run the tests', 'error'],
    ['tool', 'Edit', 'a.txt', 'done'], ['tool', 'new_tool', 'x', 'error'], ['assistant', 'It bakes bread.']]);
  assert.equal(items[0].images, 1); assert.match(items[1].detail, /I read it\.$/); assert.equal(items[2].output, 'bread'); assert.equal(items[4].detail, '- old\n+ new'); assert.equal(items[5].output, 'Not allowed');
});

test('the chats of one piece of work read as one, and a new one goes on below', async t => {
  const f = fixture(t), next = 'ses_d3d4f0c40ffe81QIjeevZKgSZw', ask = { questions: [{ question: 'Rye or wheat?', options: [{ label: 'Rye' }, { label: 'Wheat' }] }] };
  f.user('Bake bread'); const answer = f.message({ role: 'assistant' }); f.part(answer, tool('question', ask, { metadata: { answers: [['Rye']] } })); f.part(answer, { type: 'text', text: 'It is in the oven.' });
  const first = await f.chat.read(f.session); f.message({ role: 'user' }, undefined, 'ses_somebody000');
  Object.assign(f.session, { earlierChats: [CHAT], providerSessionId: next });
  const task = f.message({ role: 'user' }, undefined, next); f.part(task, { type: 'text', text: 'Now cakes' }, undefined, next);
  const then = await f.chat.read(f.session, { epoch: first.epoch, after: first.cursor }); assert.deepEqual([then.reset, shown(then.items)], [false, [['user', 'Now cakes']]], 'the phone keeps what it has');
  const reply = f.message({ role: 'assistant' }, undefined, next); f.part(reply, { type: 'text', text: 'With cherries.' }, undefined, next);
  const chats = new ContinuedChats({ redact: text => text.replace('cherries', '[hidden]'), transcripts: new ChatTranscripts({ home: f.home }) });
  assert.deepEqual(await chats.said(f.session), [['user', 'Bake bread'], ['user', 'Rye or wheat? Rye'], ['assistant', 'It is in the oven.'], ['user', 'Now cakes'], ['assistant', 'With [hidden].']].map(([kind, text]) => ({ kind, text })));
  assert.equal((await chats.transcripts.whole(f.session)).first, 'Bake bread'); assert.deepEqual(await chats.said({ ...f.session, providerSessionId: null }), []);
});

test('a step and a thought show as soon as they start and finish in place', async t => {
  const f = fixture(t); f.user('Go'); const answer = f.message({ role: 'assistant' });
  const think = f.part(answer, { type: 'reasoning', text: '', time: { start: 1 } }), first = await f.chat.read(f.session), chats = new ContinuedChats({ redact: text => text.replace('secret', '[hidden]'), transcripts: new ChatTranscripts({ home: f.home }) });
  // What the last sign of life of a long run is made of.
  const signs = await chats.signs(f.session); assert.deepEqual([signs.step.name, signs.step.summary], ['Thinking', '']); assert.equal((await chats.signs(f.session)).rev, signs.rev, 'nothing new'); assert.equal(await chats.signs({ ...f.session, provider: 'shell' }), null);
  assert.deepEqual(shown(first.items), [['user', 'Go'], ['tool', 'Thinking', 'running']]);
  f.part(answer, { type: 'reasoning', text: 'A plan', time: { start: 1, end: 2 } }, think);
  const write = f.part(answer, tool('write', {}, { status: 'pending' })), next = await f.chat.read(f.session, { epoch: first.epoch, after: first.cursor });
  assert.deepEqual(shown(next.items), [['tool', 'Thinking', 'A plan', 'done'], ['tool', 'Write', 'running']]);
  assert.deepEqual((await f.chat.read(f.session, { epoch: first.epoch, after: next.cursor })).items, [], 'the same rows are no news');
  f.message({ role: 'assistant', tokens: { total: 5 } }, answer);
  assert.deepEqual((await f.chat.read(f.session, { epoch: first.epoch, after: next.cursor })).items, [], 'new numbers of the answer are none either');
  f.part(answer, tool('write', { filePath: 'C:\\Bakery\\b.txt', content: 'x' }), write); f.part(answer, { type: 'text', text: 'Done.' });
  assert.deepEqual(shown((await f.chat.read(f.session, { epoch: first.epoch, after: next.cursor })).items), [['tool', 'Write', 'b.txt', 'done'], ['assistant', 'Done.']]);
});

test('hidden thoughts leave no row, and what was left open does not run for ever', async t => {
  const f = fixture(t, { createdAt: 1005 }); f.user('Go'); const old = f.message({ role: 'assistant' });
  f.part(old, tool('bash', { command: 'sleep 9' }, { status: 'running' }));
  const done = f.message({ role: 'assistant', time: { completed: 5 } });
  while (f.now() < 1010) f.message({ role: 'user' });
  f.part(done, { type: 'reasoning', text: '', time: { start: 1, end: 2 } }); f.part(done, { type: 'reasoning', text: 'Half a', time: { start: 1 } });
  assert.deepEqual(shown((await f.chat.read(f.session)).items), [['user', 'Go'], ['tool', 'Shell', 'sleep 9', 'stopped'], ['tool', 'Thinking', 'Half a', 'stopped']]);
});

test('questions, refusals, connected tools, previews and failures read like those of the other agents', async t => {
  const f = fixture(t), preview = crypto.randomUUID(), ask = { questions: [{ question: 'Which flour?', header: 'Flour', multiple: true, options: [{ label: 'Rye', description: 'Dark' }, { label: 'Wheat', description: 'Light' }] }] };
  f.user('Go'); const answer = f.message({ role: 'assistant' }), question = f.part(answer, tool('question', ask, { status: 'running' }));
  const first = await f.chat.read(f.session); assert.deepEqual(shown(first.items).at(-1), ['tool', 'Question', 'Which flour?', 'running']);
  assert.deepEqual((await f.chat.question(f.session))[0].options.map(x => x.label), ['Rye', 'Wheat']);
  f.part(answer, tool('question', ask, { output: 'User has answered your questions', metadata: { answers: [['Rye', 'Wheat']] } }), question);
  assert.equal(await f.chat.question(f.session), null);
  f.part(answer, tool('bash', { command: 'rm x' }, { status: 'error', error: 'The user rejected permission to use this specific tool call.' }));
  f.part(answer, tool('bash', { command: 'rm y' }, { status: 'error', error: 'The user rejected permission to use this specific tool call with the following feedback: Keep y' }));
  f.part(answer, tool('paddock_dock_call', { tool: 'dock/show_preview', arguments: { question: 'Which cake?' } }, { output: `{"id":"${preview}"}` }));
  f.part(answer, tool('paddock_dock_context', { detail: 'chat' })); f.part(answer, tool('apply_patch', { patchText: '*** Begin Patch\n*** Update File: menu.txt\n@@\n-a\n+b\n*** End Patch' }));
  f.message({ role: 'assistant', error: { name: 'MessageAbortedError', data: { message: 'Aborted' } } }); f.message({ role: 'assistant', error: { name: 'APIError', data: { message: 'The model is not there.' } } });
  const { items } = await f.chat.read(f.session);
  assert.deepEqual(shown(items), [['user', 'Go'], ['tool', 'Question', 'Which flour?', 'done'], ['user', 'Rye\nWheat'], ['tool', 'Shell', 'rm x', 'stopped'], ['tool', 'Shell', 'rm y', 'stopped'], ['user', 'Keep y'],
    ['tool', 'Preview', 'Which cake?', 'done'], ['tool', 'paddock', 'dock_context chat', 'done'], ['tool', 'Edit', 'menu.txt', 'done'], ['assistant', 'The model is not there.']]);
  assert.equal(items.find(x => x.name === 'Preview').preview, preview); assert.match(items[1].detail, /- Rye: Dark/);
});

test('a long chat keeps its newest part, and another agent gets the first message and the notes', async t => {
  const f = fixture(t); f.user('The first wish');
  for (let i = 0; i < 700; i++) f.user(`Wish ${i}`);
  const read = await f.chat.read(f.session);
  assert.equal(read.earlier, true); assert.equal(read.items.length, 200); assert.equal(read.items.at(-1).text, 'Wish 699');
  const notes = f.message({ role: 'assistant', summary: true }); f.part(notes, { type: 'text', text: '## Goal\nBake' }); f.user('And now?');
  assert.doesNotMatch(JSON.stringify((await f.chat.read(f.session)).items), /## Goal/, 'its own notes are no answer');
  const whole = await f.chat.whole(f.session); assert.deepEqual([whole.notes, whole.items.map(x => x.text)], ['## Goal\nBake', ['And now?']]);
  assert.match(await new ContinuedChats({ transcripts: f.chat }).read(f.session, 'OpenCode'), /with OpenCode in C:\\Bakery[\s\S]*The first wish[\s\S]*## Goal[\s\S]*And now\?/);
});

test('messages that were taken back disappear, and without a chat the phone waits', async t => {
  const f = fixture(t); f.user('Keep'); const gone = f.user('Undo'), first = await f.chat.read(f.session);
  f.db.prepare('DELETE FROM part WHERE message_id = ?').run(gone); f.db.prepare('DELETE FROM message WHERE id = ?').run(gone);
  await f.chat.read(f.session, { epoch: first.epoch, after: first.cursor });
  const again = await f.chat.read(f.session, { epoch: first.epoch, after: first.cursor });
  assert.equal(again.reset, true); assert.deepEqual(shown(again.items), [['user', 'Keep']]);
  assert.deepEqual(await f.chat.read({ ...f.session, id: 'two', providerSessionId: null }), { available: false, reason: 'waiting' });
  assert.deepEqual(await new ChatTranscripts({ home: path.join(f.home, 'nobody') }).read(f.session), { available: false, reason: 'waiting' });
  assert.equal(chatAvailable(f.session), true);
  for (const change of [{ purpose: 'login' }, { purpose: 'setup' }, { remote: true }]) assert.equal(chatAvailable({ ...f.session, ...change }), false);
});
