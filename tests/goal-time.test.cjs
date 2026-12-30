'use strict';
// How long "Keep going" works: any time, or none, and it can be changed on the way.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Goals } = require('../electron/goals.cjs');
const { goalCommands } = require('../electron/goal-commands.cjs');
const { fixture, until, tick } = require('./fixtures/goal-console.cjs');

const HOUR = 3600_000, FALSE = { p1: 'No.' };
const drafted = async f => { const id = f.goals.start({ consoleId: 'one', text: 'Stars' }); await until(() => f.goal().state === 'draft'); return id; };

test('any length can be chosen before the start, and without a limit it works until the list is true', async t => {
  const f = fixture(t, { checks: [FALSE, FALSE, {}] }), id = await drafted(f), choose = goalCommands(() => f.goals)['goals.time'];
  for (const minutes of [5, 90.5, -60, '60', NaN, null, undefined, 40 * 24 * 60]) await assert.rejects(choose({ id, minutes }), /between 10 minutes and 30 days, or no limit/, String(minutes));
  await choose({ id, minutes: 9 * 60 }); assert.equal(f.goal().minutes, 540); assert.equal(f.goal().stopAt, null, 'the clock has not started');
  await choose({ id, minutes: 0 }); await f.goals.begin({ id }); assert.deepEqual([f.goal().minutes, f.goal().stopAt], [0, null]);
  // Days later it still goes on, because every round brings something or asks for more.
  f.time += 100 * HOUR; f.stop(); await until(() => f.sent.length === 2); f.time += 100 * HOUR; f.goals.pauseGoal({ id }); assert.equal(f.goal().left, null);
  await f.goals.resume({ id }); assert.equal(f.goal().stopAt, null); f.stop(); await until(() => f.sent.length === 5); f.stop(); await until(() => f.goal().state === 'yours');
  // An older phone still sends the time with the list.
  await f.goals.close({ id }); f.answers.push(structuredClone(require('./fixtures/goal-console.cjs').LIST)); const next = await drafted(f); f.goals.edit({ id: next, minutes: 120 }); assert.equal(f.goal().minutes, 120);
  await assert.rejects(goalCommands(() => f.goals)['goals.time']({ id: 'gone', minutes: 60 }), /closed already/);
});

test('while it works, waits or is paused, the chosen time is what is left from now on', async t => {
  const f = fixture(t, { checks: [FALSE, {}] }), long = []; const { after } = f.goals; f.goals.after = (goal, ms, action) => { if (ms > 1000) long.push({ ms, action }); else after.call(f.goals, goal, ms, action); };
  const id = await f.go(), choose = minutes => f.goals.time.choose({ id, minutes }); f.time += HOUR;
  choose(120); assert.equal(f.goal().stopAt, f.time + 2 * HOUR); assert.equal(long.at(-1).ms, 2 * HOUR);
  // The first end means nothing any more.
  const { length } = f.sent; f.time += 3 * HOUR - 1; await long[0].action(); assert.equal(f.sent.length, length); assert.equal(f.goal().state, 'working');
  choose(0); assert.equal(f.goal().stopAt, null); await long[1].action(); assert.equal(f.sent.length, length); choose(60); assert.equal(long.at(-1).ms, HOUR);
  f.goals.pauseGoal({ id }); f.time += 5 * HOUR; choose(30); assert.equal(f.goal().left, 30 * 60_000); f.time += HOUR; await f.goals.resume({ id }); assert.equal(f.goal().stopAt, f.time + 30 * 60_000, 'a pause takes nothing of it');
  f.limits = [{ accountId: 'claude:default', observedAt: f.time, windows: [{ key: 'five', usedPercent: 100, resetsAt: f.time + 4 * HOUR }] }];
  f.stop('error'); await until(() => f.goal().state === 'waiting'); f.time += 2 * HOUR; choose(45); f.time += 2 * HOUR; f.limits = []; const before = f.sent.length; f.goals.time.waited(f.goals.items[0]); assert.equal(f.goal().stopAt, f.time + 45 * 60_000, 'neither does the waiting');
  await until(() => f.sent.length === before + 1); f.stop('ready'); await until(() => f.sent.length === before + 2);
  // More time takes back the end that the agent has heard of already.
  f.time = f.goal().stopAt; await long.findLast(timer => timer.ms === 45 * 60_000).action(); assert.match(f.sent.at(-1), /^The time for this task is over/); const cut = long.at(-1); assert.equal(cut.ms, 600_000);
  choose(300); cut.action(); assert.notEqual(f.sent.at(-1), 'ESC'); f.stop(); await until(() => f.goal().state === 'yours'); choose(90); assert.equal(f.goal().minutes, 90);
});

test('the time chosen last is the next suggestion, also after a restart', async t => {
  const f = fixture(t), id = await drafted(f); assert.equal(f.goal().minutes, 240); assert.throws(() => f.goals.time.choose({ id: 'x', minutes: 60 }), /closed already/);
  f.goals.time.choose({ id, minutes: 0 }); await f.goals.close({ id });
  const again = new Goals(f.root, f.options); again.start({ consoleId: 'one', text: 'More' }); assert.equal(again.list()[0].minutes, 0); assert.throws(() => again.time.choose({ id: again.list()[0].id, minutes: 60 }), /The list comes first/); again.stop();
  // A damaged file must not keep the next run from starting.
  fs.writeFileSync(path.join(f.root, 'goal-choices.json'), '{'); f.answers.push(new Error('x')); await tick(20); assert.equal(f.goals.chosen().minutes, undefined);
});

test('the clock on the screen stands still while nothing works', async t => {
  const f = fixture(t, { checks: [{}] }), id = await f.go(), worked = () => (f.goal().endedAt || f.time) - f.goal().startedAt; f.time += HOUR; assert.deepEqual([worked(), f.goal().endedAt], [HOUR, null]);
  f.goals.pauseGoal({ id }); f.time += 7 * HOUR; assert.equal(worked(), HOUR); assert.equal(f.goal().left, 3 * HOUR); await f.goals.resume({ id }); f.time += HOUR; assert.equal(worked(), 2 * HOUR);
  f.limits = [{ accountId: 'claude:default', observedAt: f.time, windows: [{ key: 'five', usedPercent: 100, resetsAt: f.time + HOUR }] }];
  f.stop('error'); await until(() => f.goal().state === 'waiting'); f.time += HOUR; assert.equal(worked(), 2 * HOUR); f.limits = []; const { length } = f.sent; f.goals.time.waited(f.goals.items[0]); assert.equal(worked(), 2 * HOUR); await until(() => f.sent.length > length);
  f.time += HOUR; f.stop(); await until(() => f.goal().state === 'yours'); f.time += 9 * HOUR; assert.equal(worked(), 3 * HOUR); await f.goals.change({ id, text: 'Bigger.' }); f.time += HOUR; assert.deepEqual([worked(), f.goal().endedAt], [4 * HOUR, null]);
});

test('the hours in which Paddock was closed are not taken from the work', async t => {
  const f = fixture(t); f.time = Date.now(); await f.go(); const file = path.join(f.root, 'goals.json'), closed = f.time + 2 * HOUR; fs.utimesSync(file, closed / 1000, closed / 1000);
  const again = new Goals(f.root, { ...f.options, now: () => f.time + 12 * HOUR }); t.after(() => again.stop()); const [goal] = again.list();
  assert.deepEqual([goal.state, goal.reason, Math.round(goal.left / HOUR)], ['paused', 'Paddock was closed.', 2]); await again.resume({ id: goal.id }); assert.equal(Math.round((again.list()[0].stopAt - f.time) / HOUR), 14);
});

test('two quick presses of "Go on" send one message, and the folder is looked at in the right moments', async t => {
  const f = fixture(t, { checks: [FALSE, {}] }), id = await f.go(); assert.deepEqual(f.marks, [0, 0], 'while the list is written, and at the start');
  f.stop(); await until(() => f.sent.length === 2); f.goals.pauseGoal({ id }); await until(() => f.marks.length === 4); assert.deepEqual(f.marks.slice(2), [1, 2], 'after each round, and a pause ends one');
  await Promise.all([f.goals.resume({ id }), f.goals.resume({ id })]); assert.deepEqual([f.sent.length, f.goal().round, f.marks.slice(4)], [4, 3, ['on']]);
  f.stop(); await until(() => f.goal().state === 'yours'); await f.goals.change({ id, text: 'Bigger.' }); assert.deepEqual(f.marks.slice(5), [3, 'on']);
});
