'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { Goals } = require('../electron/goals.cjs');
const { Results } = require('../electron/results.cjs');
const plan = require('../electron/goal-plan.cjs');
const { goalCommands } = require('../electron/goal-commands.cjs');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const tick = (ms = 5) => new Promise(resolve => setTimeout(resolve, ms));
const until = async (check, what) => { for (let i = 0; i < 300; i++) { if (check()) return; await tick(); } assert.fail(`Never happened: ${what || check}`); };
const LIST = { app: { url: 'http://localhost:5173/', start: 'npm run dev' }, points: [{ text: 'The star saves a recipe', check: 'try' }, { text: 'You like how it looks', check: 'you' }, { text: 'Everything old still works', check: 'test', command: 'npm test' }] };

/** A console whose agent does what the test says, a second agent with prepared answers and prepared check results. */
function fixture(t, { answers = [LIST], checks = [], limits = [] } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-goals-')));
  const f = { root, sent: [], alerts: [], asked: [], checked: [], checks, answers, limits, time: 1_000_000 };
  f.session = { id: 'one', consoleKey: 'key', launchId: 'l1', name: 'Recipe app', provider: 'claude', accountId: 'claude:default', cwd: root, alive: true, terminal: {}, state: 'open', buffer: '\x1b[?2004h> ', cols: 90, rows: 20 };
  f.sessions = Object.assign(new EventEmitter(), { items: new Map([['one', f.session]]), acknowledge: () => {},
    write: (id, data) => { if (data === '\r' || data === '\x1b') { f.session.lastInputAt = (f.session.lastInputAt || 0) + 1; f.session.state = data === '\r' ? 'active' : 'open'; if (data === '\x1b') f.sent.push('ESC'); f.sessions.emit('changed'); } else f.sent.push(data.replace(/\x1b\[20[01]~/g, '')); } });
  f.results = new Results(root, { trash: async dir => fs.rmSync(dir, { recursive: true, force: true }) });
  const helper = { ask: async (goal, session, prompt, { read, signal }) => { f.asked.push(prompt); const answer = f.answers.shift(); await tick(); if (signal.aborted) throw new Error('Stopped.'); if (answer instanceof Error) throw answer; return { value: read(answer), by: { label: 'Codex', provider: 'codex' } }; } };
  const check = async ({ points, missing, signal }) => { f.checked.push(points.map(point => point.id)); await tick(); const next = f.checks.shift() || {}; if (next instanceof Error) throw next; if (next.wait) await until(() => signal.aborted, 'the check was stopped');
    return { missing: missing && next.missing || [], results: new Map(points.flatMap(point => next[point.id] === null ? [] : [[point.id, { ok: next[point.id] === undefined, note: next[point.id] || '', pictures: next.pictures || [] }]])) }; };
  f.options = { getSessions: () => f.sessions, getLoop: () => ({ git: async () => 'abc\n', getLimits: () => f.limits }), results: f.results, alerts: { send: item => f.alerts.push(item) }, chat: async () => 'They want stars.', helper, check, pause: async () => {}, settleMs: 5, now: () => f.time };
  f.goals = new Goals(root, f.options); f.sessions.on('changed', () => f.goals.watch());
  t.after(() => { f.goals.stop(); fs.rmSync(root, { recursive: true, force: true }); });
  f.stop = state => { f.session.state = state || 'ready'; f.sessions.emit('changed'); };
  f.goal = () => f.goals.list()[0];
  f.go = async () => { const id = f.goals.start({ consoleId: 'one', text: 'People can save recipes as favourites.' }); await until(() => f.goal().state === 'draft'); await f.goals.begin({ id }); return id; };
  return f;
}

test('unclear requests get questions first, and no answer means the suggested one', async t => {
  const f = fixture(t, { answers: [{ questions: [{ question: 'Where do favourites show?', options: ['On their own page', 'On top of the list'] }, { question: 'No choice?', options: ['One'] }] }, LIST] });
  const id = f.goals.start({ consoleId: 'one', text: ' People can save recipes as favourites. ' });
  assert.equal(f.goal().state, 'planning');
  await until(() => f.goal().state === 'asking');
  assert.deepEqual(f.goal().questions, [{ question: 'Where do favourites show?', options: ['On their own page', 'On top of the list'] }]);
  assert.match(f.asked[0], /They want stars\.[\s\S]*People can save recipes/);
  assert.deepEqual([f.alerts[0].title, f.alerts[0].message, f.alerts[0].kind], ['Recipe app has a question', 'Where do favourites show?', 'question']);
  assert.throws(() => f.goals.answer({ id, answers: [] }), /Answer every question/);
  f.goals.answer({ id, answers: [null] });
  await until(() => f.goal().state === 'draft');
  assert.match(f.asked[1], /Where do favourites show\? On their own page[\s\S]*Ask nothing more/);
  // The person's own decision is the last one, and nothing was typed into the chat so far.
  assert.deepEqual(f.goal().points.map(point => [point.id, point.check, point.command]), [['p1', 'try', undefined], ['p2', 'test', 'npm test'], ['p3', 'you', undefined]]);
  assert.deepEqual(f.sent, []);
});

test('the list can be changed before the start, but no command can come in with it', async t => {
  const f = fixture(t); const id = f.goals.start({ consoleId: 'one', text: 'Stars' });
  await until(() => f.goal().state === 'draft');
  f.goals.edit({ id, minutes: 60, points: [{ id: 'p1', text: 'The star\nsaves', command: 'evil' }, { id: 'p3', text: 'Looks right' }, { text: 'Newest first', check: 'test', command: 'evil' }] });
  assert.deepEqual(f.goal().points.map(({ id: point, text, check, command }) => [point, text, check, command]), [['p1', 'The star saves', 'try', undefined], ['p4', 'Newest first', 'try', undefined], ['p3', 'Looks right', 'you', undefined]]);
  assert.equal(f.goal().minutes, 60);
  for (const bad of [{ points: [] }, { points: [{ text: ' ' }] }, { minutes: 7 }]) assert.throws(() => f.goals.edit({ id, ...bad }));
  await f.goals.begin({ id });
  assert.throws(() => f.goals.edit({ id, minutes: 30 }), /before the start/);
  assert.match(f.sent[0], /^Stars\n\nIt is finished when all of this is true:\n1\. The star saves\n2\. Newest first\n3\. Looks right\n/);
});

test('what is not true goes back to the agent, and a last look checks everything again', async t => {
  const f = fixture(t, { checks: [{ p1: 'The star was empty after a restart.', pictures: [PNG] }, {}, {}] });
  const id = await f.go();
  assert.equal(f.goals.holds({ ...f.session, state: 'ready' }), true);
  f.stop();
  await until(() => f.sent.length === 2, 'the second message');
  assert.equal(f.sent[1], `${plan.CHECKED}\n- The star saves a recipe: The star was empty after a restart.\n\nTrue so far: 1 of 3. Find the cause, fix it and go on.`);
  assert.deepEqual([f.goal().state, f.goal().round, f.goal().points[0].status], ['working', 2, 'bad']);
  const picture = f.goal().points[0].pictures[0].id;
  assert.ok(fs.existsSync(f.results.path(picture)));
  f.stop();
  await until(() => f.goal().state === 'yours');
  // Round 1 had both, round 2 the open one and the tests, and then both once more.
  assert.deepEqual(f.checked, [['p1', 'p2'], ['p1', 'p2'],]);
  assert.equal(f.results.items.some(item => item.id === picture), false);
  assert.deepEqual([f.alerts.at(-1).title, f.alerts.at(-1).kind], ['Recipe app is ready for you to look at', 'ready']);
  assert.equal(f.goals.holds({ ...f.session, state: 'ready' }), false);
  f.goals.approve({ id });
  assert.equal(f.goal().state, 'done');
});

test('a point that was true is looked at again before the end', async t => {
  const list = { app: null, points: [{ text: 'One', check: 'read' }, { text: 'Two', check: 'read' }] };
  const f = fixture(t, { answers: [list], checks: [{ p2: 'No.' }, {}, { p1: 'Broken now.' }, {}, {}] });
  await f.go(); f.stop();
  await until(() => f.sent.length === 2); f.stop();
  await until(() => f.sent.length === 3);
  assert.match(f.sent[2], /- One: Broken now\./);
  f.stop(); await until(() => f.goal().state === 'done');
  assert.deepEqual(f.checked, [['p1', 'p2'], ['p2'], ['p1', 'p2'], ['p1'], ['p1', 'p2']]);
  assert.equal(f.alerts.at(-1).title, 'Recipe app is finished');
});

test('what the request asked for and the list missed is added once', async t => {
  const f = fixture(t, { answers: [{ app: null, points: [{ text: 'One', check: 'read' }] }], checks: [{ missing: ['A star can be taken away'] }, {}, { missing: ['Never asked again'] }] });
  await f.go(); f.stop();
  await until(() => f.sent.length === 2);
  assert.match(f.sent[1], /- A star can be taken away: The second agent found this in your request\./);
  f.stop(); await until(() => f.goal().state === 'done');
  assert.deepEqual(f.goal().points.map(point => point.text), ['One', 'A star can be taken away']);
});

test('a point nobody could check is for the person', async t => {
  const f = fixture(t, { answers: [{ app: null, points: [{ text: 'One', check: 'read' }] }], checks: [{ p1: null }] });
  await f.go(); f.stop();
  await until(() => f.goal().state === 'yours');
  assert.deepEqual([f.goal().points[0].check, f.goal().points[0].note], ['you', 'The second agent could not check this.']);
});

test('it pauses after three rounds without progress, and when the time is over', async t => {
  const f = fixture(t, { checks: [{ p1: 'No.', p2: 'No.' }, { p1: 'No.', p2: 'No.' }, { p1: 'No.', p2: 'No.' }, { p1: 'No.', p2: 'No.' }] });
  const id = await f.go(); f.stop();
  await until(() => f.sent.length === 2); f.stop();
  await until(() => f.sent.length === 3); f.stop();
  await until(() => f.goal().state === 'paused');
  assert.equal(f.goal().reason, '3 rounds in a row brought nothing new.');
  assert.equal(f.sent.length, 3);
  assert.equal(f.alerts.at(-1).title, 'Recipe app is paused');
  await f.goals.resume({ id });
  assert.deepEqual([f.goal().state, f.sent.length], ['working', 4]);
  f.time += 24 * 3600_000; f.stop();
  await until(() => f.goal().state === 'paused');
  assert.equal(f.goal().reason, '4 hours are over.');
});

test('a used up limit waits for its reset, and the waiting does not count as work', async t => {
  const f = fixture(t, { checks: [{}] }); await f.go();
  const stopAt = f.goal().stopAt;
  f.limits = [{ accountId: 'claude:default', observedAt: f.time, windows: [{ key: 'five', usedPercent: 100, resetsAt: f.time + 1 }] }];
  f.stop('error');
  await until(() => f.goal().state === 'waiting');
  assert.equal(f.goal().waitUntil, f.time + 60_001);
  assert.deepEqual(f.checked, []);
  assert.equal(f.goals.running(), true);
  assert.equal(f.goal().stopAt, stopAt);
});

test('another model ends the waiting for a limit, and an open question of the agent does not', async t => {
  const f = fixture(t, { checks: [{}] }); await f.go();
  Object.assign(f.session, { provider: 'antigravity', accountId: 'agy', model: 'claude-sonnet-5-5' });
  f.limits = [{ accountId: 'agy', observedAt: f.time, windows: [{ key: 'claude-and-gpt-models-five-hour', modelGroup: 'claude-and-gpt-models', usedPercent: 100, resetsAt: f.time + 4 * 3600_000 }, { key: 'gemini-models-weekly', modelGroup: 'gemini-models', usedPercent: 27, resetsAt: f.time + 90 * 3600_000 }] }];
  f.stop('error'); await until(() => f.goal().state === 'waiting');
  const stopAt = f.goal().stopAt; f.time += 600_000;
  f.stop('open'); assert.equal(f.goal().state, 'waiting', 'the same model still has nothing left');
  f.session.shownModel = 'Gemini Neon';
  f.stop('attention'); assert.equal(f.goal().state, 'waiting');
  f.stop('ready'); await until(() => f.goal().state === 'working' && f.sent.length === 2);
  assert.equal(f.goal().stopAt, stopAt + 600_000);
  assert.equal(f.sent[1], plan.againMessage(f.goal()));
});

test('a message that was only typed is sent with one more Enter, and after two the person is told', async t => {
  const f = fixture(t); await f.go();
  const unsent = () => { f.session.unsent = f.session.lastInputAt; f.stop('open'); };
  unsent(); await until(() => f.session.lastInputAt === 2, 'the second Enter');
  assert.deepEqual([f.goal().state, f.session.state, f.sent.length], ['working', 'active', 1]);
  unsent(); await until(() => f.session.lastInputAt === 3, 'the third Enter');
  unsent(); await until(() => f.goal().state === 'paused');
  assert.equal(f.goal().reason, 'The last message was typed but not sent. Send it in the console, then go on here.');
  assert.deepEqual([f.session.lastInputAt, f.alerts.at(-1).title], [3, 'Recipe app is paused']);
});

test('the person stops, writes or closes, and nothing goes on behind their back', async t => {
  const f = fixture(t, { checks: [{ wait: true }, {}] }); const id = await f.go();
  // Escape in the terminal.
  f.stop('open');
  assert.deepEqual([f.goal().state, f.goal().reason], ['paused', 'You stopped the agent.']);
  assert.equal(f.alerts.some(item => /paused/.test(item.title)), false);
  await f.goals.resume({ id });
  f.stop(); await until(() => f.goal().state === 'checking');
  // The agent goes on during the check, so the check is out of date.
  f.stop('active');
  await until(() => f.goal().state === 'working');
  await tick(20); assert.equal(f.sent.length, 2);
  f.goals.pauseGoal({ id });
  assert.deepEqual([f.goal().state, f.sent.at(-1)], ['paused', 'ESC']);
  f.stop('ready'); await tick(20);
  assert.equal(f.checked.length, 1);
  // It is at work already: no second message on top.
  f.session.state = 'active'; const before = f.sent.length;
  await f.goals.resume({ id }); assert.equal(f.sent.length, before);
  f.stop(); await until(() => f.goal().state === 'yours');
  await f.goals.change({ id, text: 'The star is too small.' });
  assert.match(f.sent.at(-1), /Please change this: The star is too small\./);
  assert.deepEqual([f.goal().state, f.goal().points.at(-2).text, f.goal().points.at(-1).status], ['working', 'The star is too small.', 'wait']);
  f.sessions.items.clear(); f.sessions.emit('changed');
  assert.equal(f.goals.items[0].reason, 'The console was closed.');
});

test('an open choice of the agent and an open question hold the next message back', async t => {
  const f = fixture(t, { checks: [{ p1: 'No.' }] }); f.goals.busy = () => true; await f.go();
  f.stop(); await tick(30);
  assert.deepEqual([f.goal().state, f.checked.length], ['working', 0]);
  f.goals.busy = () => false; f.stop('active');
  f.session.buffer = '\x1b[2J\x1b[H Do you want to run this command?\r\n \u276f 1. Yes\r\n   2. No\r\n\r\n Esc to cancel';
  f.stop(); await until(() => f.goal().state === 'paused');
  assert.match(f.goal().reason, /Answer the open question in this chat first, then go on\./);
});

test('failures of the second agent are shown, and a restart keeps the list', async t => {
  const f = fixture(t, { answers: [new Error('No account is free.'), LIST] });
  const id = f.goals.start({ consoleId: 'one', text: 'Stars' });
  await until(() => f.goal().state === 'failed');
  assert.equal(f.goal().reason, 'No account is free.');
  f.goals.retry({ id }); await until(() => f.goal().state === 'draft'); await f.goals.begin({ id });
  const again = new Goals(f.root, f.options);
  assert.deepEqual([again.list()[0].state, again.list()[0].reason, again.list()[0].points.length], ['paused', 'Paddock was closed.', 3]);
  assert.throws(() => f.goals.start({ consoleId: 'one', text: 'Other' }), /already working/);
  await f.goals.close({ id });
  assert.deepEqual(f.goals.list(), []);
  const commands = goalCommands(() => f.goals);
  await assert.rejects(commands['goals.begin']({ id }), /closed already/);
  for (const [fields, text] of [[{ provider: 'shell' }, 'x'], [{ taskId: 't' }, 'x'], [{}, ' ']]) { Object.assign(f.session, { provider: 'claude', taskId: undefined }, fields); await assert.rejects(commands['goals.start']({ consoleId: 'one', text })); }
});

test('answers of the second agent are limited to what Paddock can check', () => {
  const app = { url: 'http://localhost:3000', start: 'npm run dev' };
  assert.deepEqual(plan.parsePlan({ app, points: [{ text: 'A', check: 'try' }, { text: 'a', check: 'try' }, { text: 'T', check: 'test' }, { text: 'C', check: 'test', command: 'npm test\nrm -rf /' }] }),
    { app: { url: 'http://localhost:3000/', start: 'npm run dev' }, points: [{ text: 'A', check: 'try' }, { text: 'T', check: 'read' }, { text: 'C', check: 'read' }] });
  // Only this PC: a real website has real customers.
  for (const url of ['https://example.com', 'http://localhost.evil.com', 'file:///C:/x', 'http://me@localhost']) assert.equal(plan.appOf({ url }), null);
  for (const folder of ['../x', 'C:\\x', '/etc', 'a/../../b']) assert.equal(plan.appOf({ folder }), null);
  assert.deepEqual(plan.parsePlan({ app: null, points: [{ text: 'Nice', check: 'look' }, { text: 'Works', check: 'try' }] }).points, [{ text: 'Works', check: 'read' }, { text: 'Nice', check: 'you' }]);
  assert.throws(() => plan.parsePlan({ points: [] }), /no points/);
  assert.deepEqual(plan.jsonOf('Sure:\n```json\n{"a": {"b": 1}}\n```'), { a: { b: 1 } });
  assert.throws(() => plan.jsonOf('no'), /no JSON/);
});
