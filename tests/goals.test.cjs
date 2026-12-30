'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { Goals } = require('../electron/goals.cjs');
const plan = require('../electron/goal-plan.cjs');
const { goalCommands } = require('../electron/goal-commands.cjs');
const { fixture, until, tick, PNG, LIST } = require('./fixtures/goal-console.cjs');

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
  assert.equal(f.goal().reason, 'The time is over.');
});

test('a point that is too long ends after a whole word, in every language', () => {
  const long = 'The page opens offline, lets a person build a board, play, watch, step back, and see the current best route and turn count, all of it without a server.';
  assert.equal(plan.pointText(long), 'The page opens offline, lets a person build a board, play, watch, step back, and see the current best route and turn count, all of it…');
  assert.deepEqual([plan.pointText(' Short\n one. '), plan.pointText('盤'.repeat(200))], ['Short one.', `${'盤'.repeat(139)}…`]);
  assert.equal(plan.parsePlan({ app: null, points: [{ text: long, check: 'read' }] }).points[0].text.length < 141, true);
});

test('when the time is over the agent comes to an end, and a last check says how far it is', async t => {
  const f = fixture(t, { checks: [{ p2: '2 of 9 fail.' }, {}] }), timers = [], { after } = f.goals; f.goals.after = (goal, ms, action) => { if (ms > 1000) timers.push({ ms, action }); else after.call(f.goals, goal, ms, action); };
  const id = await f.go(), [limit] = timers; assert.equal(limit.ms, 4 * 3600_000);
  f.time += limit.ms; await limit.action(); assert.match(f.sent[1], /^The time for this task is over\. Start nothing new .* Then stop, and say what is done/); assert.equal(f.goal().state, 'working');
  f.stop('active'); assert.equal(timers.at(-1).ms, 600_000); timers.at(-1).action(); assert.equal(f.sent.at(-1), 'ESC', 'it did not come to an end by itself');
  await until(() => f.goal().state === 'paused'); assert.deepEqual([f.goal().reason, f.goal().points.map(point => point.status), f.sent.length], ['The time is over.', ['wait', 'bad', 'wait'], 3], 'after a failed test nobody looks at the rest');
  // An open question ends it at once, because nobody works.
  await f.goals.resume({ id }); f.stop('attention'); const again = timers.at(-1); assert.equal(again.ms, 3600_000); f.time += again.ms; await again.action();
  assert.deepEqual([f.goal().state, f.goal().reason, f.sent.length], ['paused', 'The time is over.', 4]);
});

test('a pause does not use up the time, and neither does a pause while it waits', async t => {
  const f = fixture(t, { checks: [{}] }), id = await f.go(), { stopAt } = f.goal();
  f.time += 3600_000; f.goals.pauseGoal({ id }); f.time += 5 * 3600_000; await f.goals.resume({ id });
  assert.equal(f.goal().stopAt, stopAt + 5 * 3600_000); assert.equal('pausedAt' in f.goal(), false, 'the screens do not need it');
  f.limits = [{ accountId: 'claude:default', observedAt: f.time, windows: [{ key: 'five', usedPercent: 100, resetsAt: f.time + 3600_000 }] }];
  f.stop('error'); await until(() => f.goal().state === 'waiting'); f.time += 1800_000; f.goals.pauseGoal({ id }); f.limits = [];
  f.time += 1800_000; await f.goals.resume({ id }); assert.equal(f.goal().stopAt, stopAt + 6 * 3600_000);
  // With little left there is still an hour, or all of a shorter time.
  f.time = f.goal().stopAt - 60_000; f.goals.pauseGoal({ id }); await f.goals.resume({ id }); assert.equal(f.goal().stopAt, f.time + 3600_000);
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

test('the person chooses who checks, also while it works, and the next work in that console keeps the choice', async t => {
  const f = fixture(t), both = [{ id: 'codex:default', label: 'Codex', provider: 'codex' }, { id: 'local', label: 'Qwen (local)', provider: 'opencode' }]; let ready = both;
  f.options.helper.choices = session => { assert.equal(session.id, 'one'); return ready; };
  const id = await f.go(); assert.deepEqual([f.goal().checker, f.goal().checkers], ['', both]);
  f.goals.chooseChecker({ id, checker: 'local' }); assert.deepEqual([f.goal().checker, f.goal().state], ['local', 'working']);
  assert.throws(() => f.goals.chooseChecker({ id, checker: 'claude:gone' }), /cannot check now/); assert.equal(f.goal().checker, 'local');
  // The chosen one keeps its name when it cannot check for a while.
  ready = [both[0]]; f.goals.pauseGoal({ id }); assert.deepEqual(f.goal().checkers, both);
  await f.goals.close({ id }); f.answers.push(LIST);
  f.goals.start({ consoleId: 'one', text: 'More' }); assert.equal(f.goal().checker, 'local'); await until(() => f.goal().state === 'draft');
  f.goals.chooseChecker({ id: f.goal().id }); assert.equal(f.goal().checker, '');
});

test('what the second agent leaves open is for the person, even when it was false before', async t => {
  const f = fixture(t, { answers: [{ app: null, points: [{ text: 'It fits', check: 'look' }, { text: 'Works', check: 'read' }] }] }), check = f.goals.check; let round = 0;
  f.goals.check = async request => { const answer = await check(request); round++; answer.results.set('p1', round === 1 ? { ok: false, note: 'Small buttons.', pictures: [] } : { ok: null, note: 'Only eyes can tell.', pictures: [] }); return answer; };
  f.answers[0].app = { url: 'http://localhost:1/', start: 'x' };
  await f.go(); f.stop(); await until(() => f.sent.length === 2); f.stop(); await until(() => f.goal().state === 'yours');
  assert.deepEqual(f.goal().points.map(point => [point.check, point.status, point.note]), [['you', 'wait', 'Only eyes can tell.'], ['read', 'ok', '']]);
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
  assert.deepEqual([plan.appOf({ folder: '.', page: 'simulator.html' }), plan.appOf({ folder: '.', page: '../x.html' }), plan.appOf({ folder: '.', page: 'a.js' })], [{ folder: '.', page: 'simulator.html' }, { folder: '.' }, { folder: '.' }]);
  // A text is checked without a browser.
  assert.deepEqual(plan.parsePlan({ app: null, points: [{ text: 'Every claim holds', check: 'claim' }] }).points, [{ text: 'Every claim holds', check: 'claim' }]);
  assert.deepEqual(plan.parsePlan({ app: null, points: [{ text: 'Nice', check: 'look' }, { text: 'Works', check: 'try' }] }).points, [{ text: 'Works', check: 'read' }, { text: 'Nice', check: 'you' }]);
  assert.throws(() => plan.parsePlan({ points: [] }), /no points/);
  assert.deepEqual(plan.jsonOf('Sure:\n```json\n{"a": {"b": 1}}\n```'), { a: { b: 1 } });
  assert.throws(() => plan.jsonOf('no'), /no JSON/);
});
