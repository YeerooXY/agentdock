'use strict';
// Keep going with a model on this PC: one point after the other, each in a chat of its own.
const test = require('node:test');
const assert = require('node:assert/strict');
const plan = require('../electron/goal-plan.cjs');
const { minutesFor, nextPoint } = require('../electron/goal-steps.cjs');
const { fixture, until, tick } = require('./fixtures/goal-console.cjs');

const POINTS = { app: null, points: [{ text: 'The solver is right', check: 'test', command: 'npm test' }, { text: 'The paper has proofs', check: 'read' }, { text: 'The rules are in one place', check: 'read' }, { text: 'You like it', check: 'you' }] };
const local = (t, options) => fixture(t, { local: true, answers: [structuredClone(POINTS)], ...options });
const says = (f, ...items) => { for (const [kind, text] of items) f.said.push({ kind, text }); };
const task = message => { assert.ok(message.startsWith(plan.STEP), message.slice(0, 80)); return message.split('\n')[1]; };

test('every point gets a chat of its own with what the ones before it leave behind', async t => {
  const f = local(t); says(f, ['user', 'Use whole numbers.'], ['assistant', 'Fine.']);
  await f.go();
  assert.match(f.asked[0], /in the order in which they are best done/, 'the list is made for one point at a time');
  assert.equal(task(f.sent[0]), 'The solver is right'); assert.deepEqual(f.chats, [], 'the first point stays in the chat where the person explained what they want');
  assert.match(f.sent[0], /It is one part of this request:\n\nPeople can save recipes as favourites\./); assert.match(f.sent[0], /Not for this chat, each gets one of its own:\n- The paper has proofs\n- The rules are in one place\n/);
  assert.doesNotMatch(f.sent[0], /You like it|Already true|earlier chats/);
  assert.deepEqual([f.goal().now, f.goal().points.some(point => 'turn' in point), 'leaveAt' in f.goal()], ['p1', false, false], 'the screens hear which point it is');
  says(f, ['user', f.sent[0]], ['assistant', 'I look around.'], ['user', 'And no libraries.'], ['assistant', 'game.py has the solver.\nRun npm test.']); f.stop();
  await until(() => f.sent.length === 2, 'the second point');
  assert.deepEqual(f.chats, ['The paper has proofs']); assert.equal(task(f.sent[1]), 'The paper has proofs'); assert.deepEqual(f.checked, [['p1']], 'the other points wait');
  assert.match(f.sent[1], /Already true, so keep it that way:\n- The solver is right\n\nNot for this chat[^\n]*\n- The rules are in one place\n/);
  assert.match(f.sent[1], /The solver is right \(checked and true\)\ngame\.py has the solver\.\nRun npm test\.\n\nThe person also said:\n- Use whole numbers\.\n- And no libraries\.\n/);
  assert.equal(f.goal().points[0].wrote, 'game.py has the solver.\nRun npm test.');
  f.stop(); await until(() => f.sent.length === 3); f.stop();
  await until(() => f.goal().state === 'yours');
  // A true test runs again after each point, and at the end there is one look at everything.
  assert.deepEqual(f.checked, [['p1'], ['p1', 'p2'], ['p1', 'p3'], ['p1', 'p2', 'p3']]);
  assert.deepEqual([f.goal().now, f.chats.length, f.goal().round], [null, 2, 3]);
});

test('a point that stays false waits until the others had their turn, and comes back with the last finding', async t => {
  const f = local(t, { checks: [{ p1: 'It crashes.' }, { p1: 'It crashes on walls.' }, { p1: 'Wrong for two exits.' }] }); await f.go(); f.stop();
  await until(() => f.sent.length === 2);
  assert.equal(f.sent[1], `${plan.CHECKED}\n- The solver is right: It crashes.\n\nTrue so far: 0 of 4. Find the cause, fix it and go on. End with the lines for the next chat again.`);
  f.stop(); await until(() => f.sent.length === 3); assert.deepEqual(f.chats, [], 'the same chat repairs it first'); f.stop();
  await until(() => f.sent.length === 4); assert.equal(task(f.sent[3]), 'The paper has proofs'); assert.match(f.sent[3], /each gets one of its own:\n- The solver is right \(not finished, and gets another chat later\. Do your task with what is there\)\n- The rules/);
  assert.match(f.sent[3], /\n- Waiting uses up your time\. Try each script on the smallest cases first, and give none more than 3 minutes unless/);
  f.stop(); await until(() => f.sent.length === 5); assert.equal(task(f.sent[4]), 'The rules are in one place'); f.stop();
  await until(() => f.sent.length === 6); assert.equal(task(f.sent[5]), 'The solver is right'); assert.match(f.sent[5], /The last check of it said:\nWrong for two exits\./);
  f.stop(); await until(() => f.goal().state === 'yours');
  assert.deepEqual(f.checked, [['p1'], ['p1'], ['p1'], ['p2'], ['p3'], ['p1'], ['p1', 'p2', 'p3']]);
});

test('when its time is over the agent hears that, and is stopped when it does not come to an end', async t => {
  const f = local(t, { checks: [{ p1: 'Half done.' }] }), id = await f.go(), [share] = f.timers;
  assert.equal(share.ms, 60 * 60_000, 'a third of four hours would be 80 minutes');
  assert.match(f.sent[0], /This chat ends at about \d\d:\d\d\./);
  f.time += share.ms; share.action(); await until(() => f.sent.length === 2); assert.match(f.sent[1], /^The time for this task is over\./); assert.equal(f.goal().state, 'working');
  await until(() => f.timers.at(-1).ms === 600_000, 'ten more minutes');
  const stops = []; f.session.link = { stop: chat => stops.push(chat) }; f.session.providerSessionId = 'ses_1'; says(f, ['user', f.sent[0]], ['assistant', 'Now let me']);
  f.timers.at(-1).action(); assert.deepEqual(stops, ['ses_1']); f.stop('open');
  await until(() => f.sent.length === 3); assert.equal(task(f.sent[2]), 'The paper has proofs', 'one failed check is enough when its time is over');
  // The timers of the first point mean nothing any more.
  share.action(); f.timers.find(timer => timer.ms === 600_000).action(); await tick(20); assert.equal(f.sent.length, 3); assert.equal(stops.length, 1);
  f.stop('open'); assert.deepEqual([f.goal().state, f.goal().reason], ['paused', 'You stopped the agent.'], 'the person can still stop it');
  // At the end of all the time the point is told once, and checked, and nothing new begins.
  await f.goals.resume({ id }); const [own, all] = f.timers.slice(-2).sort((a, b) => a.ms - b.ms), { length } = f.sent; f.time += 24 * 3600_000; await all.action(); own.action(); await tick(20);
  assert.equal(f.sent.length, length + 1); assert.match(f.sent.at(-1), /^The time for this task is over\..* with the lines for the next chat/);
  f.stop(); await until(() => f.goal().state === 'paused'); assert.equal(f.goal().reason, 'The time is over.');
});

test('a test that a later point breaks is repaired in that chat, and a point that broke before the end comes first', async t => {
  const f = local(t, { checks: [{}, { p1: '2 of 9 fail.' }, {}, {}, { p2: 'A proof is gone.' }, {}, {}] }); await f.go(); f.stop();
  await until(() => f.sent.length === 2); f.stop(); await until(() => f.sent.length === 3);
  assert.match(f.sent[2], /Not true yet:\n- The solver is right: 2 of 9 fail\.\n- The paper has proofs\n\nTrue so far: 0 of 4/, 'nobody has looked at the paper yet'); assert.equal(f.chats.length, 1);
  f.stop(); await until(() => f.sent.length === 4); assert.equal(task(f.sent[3]), 'The rules are in one place'); f.stop();
  await until(() => f.sent.length === 5); assert.match(f.sent[4], /Not true yet:\n- The paper has proofs: A proof is gone\./, 'the look at everything found it');
  f.stop(); await until(() => f.goal().state === 'yours');
  assert.deepEqual(f.checked, [['p1'], ['p1', 'p2'], ['p1', 'p2'], ['p1', 'p3'], ['p1', 'p2', 'p3'], ['p1', 'p2'], ['p1', 'p2', 'p3']]);
});

// The night of 29 December 2026: the tests of point 1 failed over the paper, its chat was not the one to repair that, and
// it got every turn that was left. The simulator never got one.
test('a point whose time is over with failing tests keeps them, and the others get their first turn before its second', async t => {
  const f = local(t, { checks: [{}, { p1: '2 of 9 fail.' }, {}, {}, {}] }); await f.go(); f.stop(); await until(() => f.sent.length === 2);
  assert.match(f.sent[1], /\n- All tests together have to end within 5 minutes, because they run after every step\./); assert.doesNotMatch(f.sent[0], /All tests together/, 'nobody knows yet how long they take');
  const share = f.timers.at(-1); f.time += share.ms; share.action(); await until(() => f.sent.length === 3); assert.match(f.sent[2], /A test that fails because the work is wrong stays\./); f.stop();
  await until(() => f.sent.length === 4); assert.equal(task(f.sent[3]), 'The rules are in one place');
  assert.deepEqual(f.goals.items[0].points.slice(0, 2).map(({ check, status, broke }) => [check, status, broke]), [['test', 'bad', 'p2'], ['read', 'wait', false]], 'the paper is still for the agent, not for the person');
  assert.match(f.sent[3], /each gets one of its own:\n- The solver is right \(fails now, and the chat that broke it repairs it\)\n- The paper has proofs\n/); f.stop();
  await until(() => f.sent.length === 5); assert.equal(task(f.sent[4]), 'The paper has proofs');
  assert.match(f.sent[4], /That work broke what was true before\. Repair it here too:\n- The solver is right: 2 of 9 fail\.\n\nIt is one part/); assert.doesNotMatch(f.sent[4], /each gets one of its own/);
  f.stop(); await until(() => f.goal().state === 'yours'); assert.equal('seconds' in f.goal().points[0], false);
  assert.deepEqual(f.checked, [['p1'], ['p1', 'p2'], ['p3'], ['p1', 'p2'], ['p1', 'p2', 'p3']], 'what failed before says nothing about the third point');
});

test('it pauses when two tries at each open point brought nothing', async t => {
  const f = local(t, { answers: [{ app: null, points: [{ text: 'One', check: 'read' }] }], checks: Array(6).fill({ p1: 'No.' }) }), id = await f.go();
  for (let sent = 1; sent < 6; sent++) { f.stop(); await until(() => f.sent.length === sent + 1); }
  assert.deepEqual(f.chats, ['One'], 'a new look at it after three checks'); f.stop(); await until(() => f.goal().state === 'paused');
  assert.equal(f.goal().reason, 'Two tries at each open point brought nothing new.');
  await f.goals.resume({ id }); assert.match(f.sent.at(-1), /Not true yet:\n- One: No\./); f.stop(); await until(() => f.goal().state === 'done');
});

test('after a pause it goes on with the point, or with the next one, and what the person wrote counts for all that follow', async t => {
  const f = local(t, { checks: [{}, { wait: true }] }), id = await f.go();
  const stops = []; f.session.link = { stop: chat => stops.push(chat) }; f.session.providerSessionId = 'ses_1';
  f.goals.pauseGoal({ id }); assert.deepEqual([stops, f.sent.length, f.goal().state], [['ses_1'], 1, 'paused'], 'one Escape would not stop it');
  f.stop('open'); await f.goals.resume({ id }); assert.equal(f.sent[1], 'Go on with this until all of it is true:\n1. The solver is right');
  // The time runs out while the first point turns true.
  f.time += 24 * 3600_000; f.stop(); await until(() => f.goal().state === 'paused'); assert.equal(f.goal().reason, 'The time is over.');
  says(f, ['user', f.sent[1]], ['assistant', 'Done.'], ['user', 'Write the paper in German.'], ['assistant', 'I will.']);
  await f.goals.resume({ id }); assert.equal(task(f.sent[2]), 'The paper has proofs'); assert.match(f.sent[2], /The person also said:\n- Write the paper in German\.\n/);
  f.stop(); await until(() => f.checks.length === 0); f.stop('active'); await until(() => f.goal().state === 'working');
  f.checks.push({ p2: null }); f.stop(); await until(() => f.sent.length === 4); assert.equal(task(f.sent[3]), 'The rules are in one place');
  assert.deepEqual([f.goal().points.at(1).check, f.goal().points.at(1).note], ['you', 'The second agent could not check this.'], 'it is for the person, and the work goes on');
});

test('a wish after the end is a task of its own, in full', async t => {
  const f = local(t, { answers: [{ app: null, points: [{ text: 'One', check: 'read' }, { text: 'You like it', check: 'you' }] }] }), id = await f.go(); f.stop(); await until(() => f.goal().state === 'yours');
  const wish = `Make the walls darker. ${'And calmer. '.repeat(20)}`.trim(); await f.goals.change({ id, text: wish });
  assert.equal(task(f.sent.at(-1)), wish); assert.equal(f.chats.length, 1); assert.deepEqual(f.goal().points.map(point => [point.id, point.text.length <= 140]), [['p1', true], ['p3', true], ['p2', true]]);
  f.stop(); await until(() => f.goal().state === 'yours'); assert.deepEqual(f.checked.slice(-2), [['p3'], ['p1', 'p3']]);
});

test('without a new chat the work goes on in the old one, and errors of the program do not add up over the hours', async t => {
  const f = local(t, { checks: [{}, {}, {}, {}] }); f.sessions.newChat = async () => { throw new Error('not reachable'); }; await f.go();
  const [goal] = f.goals.items; f.stop('error'); await until(() => goal.stumbled || f.timers.some(timer => timer.ms === 60_000)); f.timers.findLast(timer => timer.ms === 60_000).action();
  await until(() => f.sent.length === 2); f.stop(); await until(() => f.sent.length === 3); assert.equal(task(f.sent[2]), 'The paper has proofs');
  f.stop('error'); await until(() => f.timers.filter(timer => timer.ms === 60_000).length === 2, 'the first pause again, and not a longer one');
});

test('the time is shared among what is open, and nobody waits behind a point that does not get done', () => {
  const goal = { stopAt: 240 * 60_000, points: [{ id: 'p1', check: 'test', status: 'bad', turn: 1 }, { id: 'p2', check: 'read', status: 'ok' }, { id: 'p3', check: 'read', status: 'wait' }, { id: 'p4', check: 'try', status: 'bad', turn: 4 }, { id: 'p5', check: 'you', status: 'wait' }] };
  const minutes = () => [0, 120, 230, 300].map(minute => minutesFor(goal, minute * 60_000)), [first, , third, fourth] = goal.points;
  assert.deepEqual([nextPoint(goal).id, minutes()], ['p3', [60, 60, 15, 15]], 'the only one without a turn shares with nobody'); fourth.broke = true; assert.equal(nextPoint(goal).id, 'p3');
  third.turn = 5; assert.deepEqual([nextPoint(goal).id, minutes()], ['p4', [60, 32, 15, 15]], 'what worked before is quick to repair, and the check of each needs time too');
  fourth.broke = 'p1'; assert.deepEqual([nextPoint(goal).id, minutes()], ['p1', [60, 52, 15, 15]], 'the first one repairs what it broke'); first.status = 'ok'; assert.equal(nextPoint(goal).id, 'p4');
});

test('other consoles still get the whole list at once', async t => {
  const f = fixture(t, { answers: [structuredClone(POINTS)] }); await f.go();
  assert.match(f.sent[0], /It is finished when all of this is true:\n1\. The solver is right\n/); assert.match(f.asked[0], /the most important first/); assert.equal('now' in f.goal(), false); await tick();
});

test('a text gets a chat that tries to disprove it, and the ones before it hear about that', async t => {
  const f = local(t, { answers: [{ app: { folder: '.' }, points: [{ text: 'The paper has proofs', check: 'read' }, { text: 'Every claim in it holds', check: 'claim' }, { text: 'Both sides can be played', check: 'try' }] }] }); await f.go();
  assert.match(f.sent[0], /\n- Another chat will try to disprove what you write\. Write "proved" only where every step holds for every case\./);
  f.stop(); await until(() => f.sent.length === 2);
  assert.match(f.sent[1], /\n- Some of the text is wrong, and you did not write it\. Find out what\.\n- Begin with what it calls proved[^\n]+with a script, on all small cases one after the other[^\n]+\n- As soon as a claim falls, correct it/); assert.doesNotMatch(f.sent[1], /Another chat will try/);
  f.stop(); await until(() => f.sent.length === 3); assert.match(f.sent[2], /\n- Paddock presses every button of the page in every choice\./);
  assert.match(plan.firstMessage({ text: 'x', points: [{ text: 'It holds', check: 'claim' }] }), /When the text is written, try to disprove each claim/); assert.doesNotMatch(plan.firstMessage({ text: 'x', points: [{ text: 'It works', check: 'read' }] }), /disprove/);
});
