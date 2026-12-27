'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { ChatTranscripts, chatAvailable } = require('../electron/mobile-chat.cjs');
const { antigravityRecord } = require('../electron/chat-antigravity.cjs');
const { SessionEventRuntime } = require('../electron/session-runtime.cjs');

const times = 'Created At: 2026-12-27T12:25:05+01:00\nCompleted At: 2026-12-27T12:25:06+01:00\n';
const user = text => ({ source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: '2026-12-27T11:25:00Z', content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe time is noon.\n</ADDITIONAL_METADATA>` });
const answer = (content, calls) => ({ source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-12-27T11:25:01Z', content, thinking: 'private', ...(calls ? { tool_calls: calls.map(([name, args]) => ({ name, args })) } : {}) });
const result = (content, status = 'DONE') => ({ source: 'MODEL', type: 'GENERIC', status, created_at: '2026-12-27T11:25:05Z', content: times + content });
function fixture(t, entries, createdAt = 0) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-agy-chat-')), id = crypto.randomUUID();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const folder = path.join(home, '.gemini/antigravity-cli/brain', id, '.system_generated/logs'), file = path.join(folder, 'transcript_full.jsonl');
  fs.mkdirSync(folder, { recursive: true });
  const add = list => fs.appendFileSync(file, list.map(x => `${JSON.stringify(x)}\n`).join(''));
  add(entries);
  const session = { id: 'one', launchId: 'first', provider: 'antigravity', cwd: 'C:\\Bakery', providerSessionId: id, createdAt };
  return { home, id, file, folder, add, session, chat: new ChatTranscripts({ find: (_, __, sessionId) => antigravityRecord(home, sessionId) }) };
}
const shown = items => items.map(x => [x.kind, x.name || x.text, x.summary, x.status].filter(Boolean));

test('an Antigravity record becomes messages and steps, and results reach their calls in order', async t => {
  const f = fixture(t, [user('What does it bake?'),
    answer('I look first.', [['read_file', { Path: 'C:\\Bakery\\menu.txt' }], ['run_command', { CommandLine: 'npm test', toolSummary: 'Run the tests' }]]),
    result('bread'), { source: 'SYSTEM', type: 'SYSTEM_MESSAGE', status: 'DONE', content: 'internal' }]);
  const first = await f.chat.read(f.session);
  assert.deepEqual(shown(first.items), [['user', 'What does it bake?'], ['assistant', 'I look first.'],
    ['tool', 'Read', 'menu.txt', 'done'], ['tool', 'Shell', 'Run the tests', 'running']]);
  assert.equal(first.items[2].output, 'bread');
  assert.doesNotMatch(JSON.stringify(first), /private|internal|The time is noon|Created At/);
  f.add([result('Command exited with code 1.\nOutput:\nfailed'), answer('It bakes bread.')]);
  const next = await f.chat.read(f.session, { epoch: first.epoch, after: first.cursor });
  assert.deepEqual(shown(next.items), [['tool', 'Shell', 'Run the tests', 'error'], ['assistant', 'It bakes bread.']]);
});

test('edits, connected tools, previews, plans and questions read like those of the other agents', async t => {
  const preview = crypto.randomUUID();
  const f = fixture(t, [user('Go'), answer('', [
    ['edit_file', { Path: 'C:\\Bakery\\a.txt', Target: 'old', Replacement: 'new' }], ['edit_file', { Path: 'C:\\Bakery\\b.txt', Edits: [{ Target: '1', Replacement: '2' }] }],
    ['call_mcp_tool', { ServerName: 'paddock', ToolName: 'dock_call', Arguments: { tool: 'dock/show_preview', arguments: { question: 'Which cake?' } } }],
    ['exit_plan_mode', { plan: '# Bake' }], ['ask_question', { questions: [{ question: 'Which flour?', options: ['Rye', 'Wheat'] }] }], ['new_tool', { Value: 'x' }]]),
  result('ok'), result('target content not found', 'ERROR'), result(`{"id":"${preview}"}`), result('approved'), result('Q1: Rye'), result('ok')]);
  const { items } = await f.chat.read(f.session);
  assert.deepEqual(shown(items), [['user', 'Go'], ['tool', 'Edit', 'a.txt', 'done'], ['tool', 'Edit', 'b.txt', 'error'], ['tool', 'Preview', 'Which cake?', 'done'],
    ['assistant', '# Bake'], ['tool', 'Question', 'Which flour?', 'done'], ['tool', 'new_tool', 'x', 'done']]);
  assert.equal(items[1].detail, '- old\n+ new'); assert.equal(items[3].preview, preview); assert.match(items[5].detail, /- Rye/); assert.equal(items[5].output, 'Q1: Rye');
});

test('a new message and an earlier launch end open steps, and a compaction gives the notes for another agent', async t => {
  const call = answer('', [['run_command', { CommandLine: 'sleep 9' }]]);
  const f = fixture(t, [user('First'), call, user('Second')]);
  assert.equal((await f.chat.read(f.session)).items[1].status, 'stopped');
  const late = fixture(t, [user('First'), call], Date.now() + 1e9);
  assert.equal((await late.chat.read(late.session)).items[1].status, 'stopped');
  f.add([{ source: 'SYSTEM', type: 'CHECKPOINT', status: 'DONE', content: 'What was done' }, user('Third')]);
  const whole = await f.chat.whole(f.session);
  assert.deepEqual([whole.first, whole.notes, whole.items.map(x => x.text)], ['First', 'What was done', ['Third']]);
});

test('only the record of this conversation is read', async t => {
  const f = fixture(t, [user('Hello')]);
  assert.equal(await antigravityRecord(f.home, f.id), fs.realpathSync.native(f.file));
  await assert.rejects(antigravityRecord(f.home, crypto.randomUUID()));
  assert.equal(chatAvailable(f.session), true);
  for (const change of [{ purpose: 'login' }, { purpose: 'setup' }, { remote: true }]) assert.equal(chatAvailable({ ...f.session, ...change }), false);
  assert.deepEqual(await f.chat.read({ ...f.session, providerSessionId: null }), { available: false, reason: 'waiting' });
});

test('the program reports work, questions and the end of a turn, also cut between two reads', () => {
  const alerts = [], items = new Map(), host = { items, emit: (name, value) => { if (name === 'attention') alerts.push(value.state); }, listItem: id => ({ ...items.get(id) }) };
  const runtime = new SessionEventRuntime(host), session = { id: 'a', launchId: 'b', provider: 'antigravity', purpose: 'agent', alive: true, state: 'open' };
  items.set('a', session);
  const report = (text, end = '\x1b\\') => { runtime.readStatus(session, `x\x1b]7501;${text}${end}y`); return session.state; };
  assert.equal(report('state=done:app=antigravity'), 'open');
  assert.equal(report('state=working:app=antigravity'), 'active');
  assert.equal(session.said, true);
  assert.equal(report('state=blocked:kind=permission:app=antigravity', '\x07'), 'attention');
  runtime.readStatus(session, '\x1b]7501;sta'); runtime.readStatus(session, 'te=working:app=antigravity\x1b'); runtime.readStatus(session, '\\');
  assert.equal(session.state, 'active');
  assert.equal(report('state=done:app=antigravity'), 'ready');
  report('state=working'); assert.equal(report('state=idle'), 'open');
  assert.deepEqual(alerts, ['attention', 'ready']);
  const other = { ...session, id: 'c', provider: 'kiro' }; items.set('c', other);
  runtime.readStatus(other, '\x1b]7501;state=working\x07'); assert.equal(other.state, 'open');
});
