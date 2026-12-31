'use strict';
// The last sign of life of a run, and what happens when none comes any more.
const test = require('node:test');
const assert = require('node:assert/strict');
const plan = require('../electron/goal-plan.cjs');
const { fixture, until, tick } = require('./fixtures/goal-console.cjs');

/** A console with the model on this PC. `f.word()` is something that OpenCode says. */
function local(t, options) {
  const f = fixture(t, { local: true, ...options }), session = f.session;
  session.providerSessionId = 'ses_1'; session.link = { heard: undefined, stop: chat => { f.stops.push(chat); setTimeout(() => f.stop('open'), 5); } }; f.stops = []; f.word = () => { session.link.heard = f.time; };
  return f;
}
const pulse = f => f.goal().pulse;

test('every word counts as a sign, and the screens hear of what is new and once in a while that it goes on', async t => {
  const f = local(t); await f.go(); let news = 0; f.goals.on('changed', () => news++); assert.equal(pulse(f).at, f.time, 'the message itself is the beginning');
  await f.pass(3, f.word); assert.equal(f.time - pulse(f).at, 0); assert.ok(news >= 3 && news <= 5, `${news} times in three minutes`);
  f.signs = { rev: 1, step: { id: 's1', name: 'Shell', summary: 'python solve.py' } }; await f.pass(1, f.word); const { since } = pulse(f).step; assert.deepEqual(pulse(f).step, { name: 'Shell', summary: 'python solve.py', since }); await f.pass(1, f.word); assert.equal(pulse(f).step.since, since);
  f.signs = { rev: 2, step: null }; await f.pass(.25, f.word); assert.equal('step' in pulse(f), false); assert.equal('quiet' in pulse(f), false); assert.deepEqual(f.alerts.filter(item => /stuck|nothing new/.test(item.title)), []);
  f.goals.pauseGoal({ id: f.goal().id }); assert.equal(pulse(f), undefined);
});

test('a model that reads or writes is alive, also when its program says nothing for a long time', async t => {
  const f = local(t); await f.go(); let read = 0; f.model = { state: 'reading', read, total: 80_000 };
  await f.pass(12, () => { f.model = { state: 'reading', read: read += 1500, total: 80_000 }; }); assert.deepEqual([pulse(f).model, pulse(f).quiet, f.stops], [{ state: 'reading', read: 72_000, total: 80_000 }, undefined, []]);
  f.word(); await f.pass(.25, f.word); assert.equal('model' in pulse(f), false, 'its words say enough');
  // The numbers stand still: the server is stuck itself.
  await f.pass(3); assert.equal(pulse(f).quiet, true); assert.deepEqual(f.stops, []); await f.pass(2.5); assert.deepEqual(f.stops, ['ses_1']);
  // Another server cannot say that it still reads, so it gets more time.
  await until(() => f.sent.length === 2); f.model = { state: 'there' }; f.word(); await f.pass(9); assert.equal('quiet' in pulse(f), false); await f.pass(5); assert.deepEqual([pulse(f).quiet, f.stops.length], [true, 1]); await f.pass(1.25); assert.equal(f.stops.length, 2);
});

test('a silent agent is stopped and gets its task again, and after two times in a row it pauses', async t => {
  const f = local(t), id = await f.go(); f.word(); await f.pass(2); assert.equal(pulse(f).quiet, true); assert.equal(f.sent.length, 1); await f.pass(3);
  await until(() => f.sent.length === 2, 'the task once more'); assert.equal(f.sent[1], plan.againMessage(f.goals.items[0])); assert.deepEqual([f.stops, f.goal().state, f.goal().stuck.times], [['ses_1'], 'working', 1]);
  assert.deepEqual([f.alerts.at(-1).title, f.alerts.at(-1).message], ['Recipe app was stuck', 'Nothing came for 5 minutes, so Paddock stopped it and sent the task again.']);
  // It works again, so the next time is a first one.
  await f.pass(1, f.word); await f.pass(5.25); await until(() => f.sent.length === 3); assert.deepEqual([f.goal().state, f.goal().stuck.times], ['working', 2]);
  await f.pass(5.25); await until(() => f.goal().state === 'paused'); assert.equal(f.goal().reason, 'The agent got stuck twice in a row, also after Paddock had sent the task again.'); assert.equal(f.stops.length, 3); assert.equal(f.alerts.at(-1).title, 'Recipe app is paused');
  await tick(20); assert.deepEqual([f.goal().state, f.goal().reason.slice(0, 19)], ['paused', 'The agent got stuck'], 'its stop is no stop of the person'); await f.goals.resume({ id }); assert.equal(f.goal().state, 'working');
});

test('a command may take its time, and after half an hour the person hears what it is', async t => {
  const f = local(t); await f.go(); f.word(); f.signs = { rev: 1, step: { id: 's1', name: 'Shell', summary: 'python all_boards.py' } };
  await f.pass(14); assert.equal('quiet' in pulse(f), false); await f.pass(2); assert.equal(pulse(f).quiet, true); await f.pass(15); assert.deepEqual(f.stops, []);
  const told = f.alerts.filter(item => /nothing new/.test(item.title)); assert.deepEqual(told.map(({ title, message }) => [title, message]), [['Recipe app: nothing new for 30 minutes', 'It is still at this: python all_boards.py']]);
  // A thought is no command.
  f.signs = { rev: 2, step: { id: 's2', name: 'Thinking', summary: '' } }; f.word(); await f.pass(5.25); assert.deepEqual(f.stops, ['ses_1']);
});

test('a model that is switched off is waited for, without using up the time, and the work goes on by itself', async t => {
  const f = local(t); await f.go(); const { stopAt } = f.goal(); f.word(); f.model = null; await f.pass(1.5);
  assert.deepEqual([f.goal().state, f.goal().reason, f.goal().waitUntil], ['waiting', 'The model on this PC does not answer. The work goes on by itself once it does.', null]); assert.equal(f.alerts.at(-1).title, 'Recipe app waits for its model'); assert.equal(f.goals.running(), false, 'the PC may sleep');
  const { since } = f.goals.state(f.goals.items[0]).waits; await f.pass(20); f.model = { state: 'unloaded' };
  // OpenCode asks its model again by itself, so it needs no message.
  await f.pass(.25); assert.deepEqual([f.goal().state, f.goal().reason, f.sent.length], ['working', '', 1]); assert.equal(f.goal().stopAt, stopAt + f.time - since);
  f.word(); f.stop(); await until(() => f.sent.length === 2, 'the next point');
  // Here its turn ended with the error.
  f.model = null; f.stop('error'); await until(() => f.goal().state === 'waiting'); assert.equal(f.sent.length, 2); f.stop('open'); f.stop('ready'); assert.equal(f.goal().state, 'waiting', 'only the model ends it');
  f.model = { state: 'idle' }; await f.pass(.25); await until(() => f.sent.length === 3); assert.deepEqual([f.goal().state, f.sent[2]], ['working', plan.againMessage(f.goals.items[0])]);
});

test('a model that Paddock starts is on its way, so nobody is told that it is away', async t => {
  const f = local(t); await f.go(); f.model = { state: 'starting' }; await f.pass(1.5); assert.deepEqual([f.goal().state, f.alerts.filter(item => /waits/.test(item.title))], ['working', []]);
  f.model = null; await f.pass(1); assert.equal(f.goal().state, 'waiting'); f.model = { state: 'starting' }; await f.pass(1); assert.equal(f.goal().state, 'waiting', 'a check could not ask it yet');
  f.model = { state: 'idle' }; await f.pass(.25); assert.deepEqual([f.goal().state, f.sent.length], ['working', 1]);
});

test('a check by the model on this PC waits for it too, and is done again', async t => {
  const f = local(t, { checks: [{ wait: true }, new Error('The second agent gave no usable answer.'), {}] }), id = await f.go(); f.goals.items[0].checker = 'opencode:strata';
  f.stop(); await until(() => f.checked.length === 1); await f.pass(1); assert.equal(f.goal().state, 'checking'); f.model = null; await f.pass(1); await until(() => f.goal().state === 'waiting');
  f.model = { state: 'idle' }; await f.pass(.25); await until(() => f.checked.length === 2); f.model = null; await until(() => ['waiting', 'paused'].includes(f.goal().state) && f.checks.length === 1); assert.equal(f.goal().state, 'waiting');
  f.model = { state: 'idle' }; await f.pass(.25); await until(() => f.sent.length === 2); assert.deepEqual(f.checked, [['p1'], ['p1'], ['p1']]); f.goals.pauseGoal({ id });
});

test('other agents write down what is finished: after a long silence the person hears of it once', async t => {
  const f = fixture(t); await f.go(); let rev = 7; f.signs = { rev, step: null }; await f.pass(1); assert.equal(f.time - pulse(f).at, 60_000, 'the first look only says how long the record is');
  await f.pass(2, () => { f.signs = { rev: ++rev, step: null }; }); assert.equal(pulse(f).at, f.time); await f.pass(9); assert.equal('quiet' in pulse(f), false); await f.pass(1); assert.equal(pulse(f).quiet, true);
  await f.pass(10); const told = () => f.alerts.filter(item => /nothing new/.test(item.title)); assert.deepEqual(told().map(({ title, message, kind }) => [title, message, kind]), [['Recipe app: nothing new for 15 minutes', 'Look at its console, or pause it and go on.', 'question']]); assert.deepEqual([f.sent.length, f.goal().state], [1, 'working']);
  f.signs = { rev: ++rev, step: null }; await f.pass(.25); assert.equal('quiet' in pulse(f), false); await f.pass(15); assert.equal(told().length, 2);
});

test('a question to the person is no silence, and neither are the hours in which the PC slept', async t => {
  const f = local(t); await f.go(); f.word(); f.stop('attention'); await f.pass(40); assert.deepEqual([pulse(f).asks, pulse(f).quiet, f.stops], [true, undefined, []]);
  f.stop('active'); f.word(); await f.pass(1, f.word); assert.equal('asks' in pulse(f), false); f.time += 8 * 3600_000; await f.goals.pulse.tick(); await f.pass(1); assert.deepEqual([pulse(f).quiet, f.stops], [undefined, []]);
});
