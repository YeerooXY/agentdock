'use strict';
// A chat that its used up limit stopped goes on by itself, with agents that do what the test says and a clock that stands still.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { LimitWaits, waitCommands } = require('../electron/limit-waits.cjs');
const { limitEnds } = require('../electron/limit-ends.cjs');
const { fixture, until, quiet, tick, BOX, QUESTION, MINUTE, HOUR } = require('./fixtures/schedule-consoles.cjs');

const DAY = 24 * HOUR, LIMIT = `You've hit your session\r\nlimit, resets 10am\r\n${BOX}`;

/** An open chat whose account has nothing left for two hours. */
async function open(t, { always = false, start = true } = {}) {
  const f = fixture(t); f.always = always; f.busy = new Set();
  const make = () => { f.waits = new LimitWaits(f.root, { getSessions: () => f.sessions, getLimits: () => f.limits, alerts: { send: item => f.alerts.push(item) }, inUse: session => f.busy.has(session.id), always: () => f.always, now: () => f.time,
    refreshUsage: async () => { f.usageChecks++; f.onRefresh?.(); }, pause: () => tick(0), settleMs: 2 }); };
  make(); f.sessions.on('changed', () => f.waits.watch()); f.schedules.on('tick', () => f.waits.tick());
  f.open = (fields = {}) => f.sessions.create({ provider: 'claude', projectId: 'p1', name: 'Shop', ...fields }, { accountId: 'claude:default' });
  f.again = () => { f.waits.close(); f.schedules.stop(); make(); };
  f.chat = f.sessions.items.get((await f.open()).id); f.usedUp();
  if (start) { f.types('\r'); f.reports('error'); f.at = f.waits.start({ id: f.chat.id, launchId: f.chat.launchId }).at; }
  f.sends = count => until(() => f.sent.length === count && f.waits.items[0]?.runs[0].state === 'working', `message ${count} is sent, but the run is ${f.waits.items[0]?.runs[0].state}: ${f.waits.items[0]?.runs[0].reason}`);
  f.rests = (state, fields) => { Object.assign(f.chat, { state, ...fields }); f.sessions.emit('changed'); };
  return f;
}

test('once its limit is back the chat gets one message, and everything ends with its work', async t => {
  const f = await open(t); assert.equal(f.at, f.time + 2 * HOUR + MINUTE); assert.deepEqual(f.chat.goesOn, { at: f.at, reason: '' });
  assert.deepEqual(f.waits.start({ id: f.chat.id }), { at: f.at }); assert.equal(f.waits.items.length, 1); assert.equal(f.waits.running(), true);
  f.pass(2 * HOUR); await quiet(); assert.equal(f.sent.length, 0);
  f.limits = []; f.pass(2 * MINUTE); await f.sends(1); await quiet();
  assert.match(f.sent[0].text, /^Go on with the task where you stopped/); assert.deepEqual([f.sent.length, f.chat.goesOn, f.alerts.length], [1, undefined, 0]);
  f.rests('ready'); await until(() => !f.waits.items.length, 'nothing waits any more'); f.pass(DAY); await quiet(); assert.equal(f.sent.length, 1);
});

test('the next limit lets it wait again, and so does a longer one beside the first', async t => {
  const f = await open(t); f.usedUp(5); f.pass(2 * HOUR + 2 * MINUTE); await quiet();
  assert.deepEqual([f.sent.length, f.chat.goesOn.at], [0, f.limits[0].windows[0].resetsAt + MINUTE]);
  f.limits = []; f.time = f.chat.goesOn.at; f.schedules.tick(); await f.sends(1); f.usedUp(4); f.rests('error');
  await until(() => f.chat.goesOn?.at === f.limits[0].windows[0].resetsAt + MINUTE, 'it waits for the next limit');
  f.limits = []; f.time = f.chat.goesOn.at; f.schedules.tick(); await f.sends(2);
});

test('an old reading of a used up limit still counts until the limit resets', () => {
  const now = Date.now(), reading = (windows, observedAt = now - 3 * HOUR) => [{ accountId: 'claude:default', observedAt, windows }], chat = { provider: 'claude', accountId: 'claude:default' };
  assert.equal(limitEnds(chat, reading([{ key: 'five', usedPercent: 100, resetsAt: now + HOUR }]), now), now + HOUR + MINUTE);
  assert.equal(limitEnds(chat, reading([{ key: 'five', usedPercent: 100, resetsAt: now - 1 }]), now), null); assert.equal(limitEnds(chat, reading([{ key: 'five', usedPercent: 100 }]), now), null);
  assert.equal(limitEnds(chat, reading([{ key: 'five', usedPercent: 99, resetsAt: now + HOUR }]), now), null);
  // A chat that does not say its model can be one of those that still have something left.
  const gemini = reading([{ key: 'g', modelGroup: 'gemini', usedPercent: 100, resetsAt: now + HOUR }]).map(item => ({ ...item, accountId: 'antigravity:default' }));
  assert.equal(limitEnds({ provider: 'antigravity' }, gemini, now), null);
});

test('whoever goes on by themselves gets no message', async t => {
  // A message that the limit refused changes nothing.
  const f = await open(t); f.types('What about now?'); f.types('\r'); f.rests('error'); assert.ok(f.chat.goesOn);
  // The limit was reset early, and the agent has worked.
  f.limits = []; f.types('And now?'); f.types('\r'); f.rests('ready'); assert.equal(f.chat.goesOn, undefined); assert.equal(f.waits.items.length, 0);
  // Another account has a limit of its own.
  f.usedUp(); f.waits.start(f.chat); f.rests('open', { accountId: 'second' }); assert.equal(f.waits.items.length, 0); f.chat.accountId = 'claude:default';
  // "Keep going" waits for limits by itself.
  f.waits.start(f.chat); f.busy.add(f.chat.id); f.rests('open'); assert.equal(f.waits.items.length, 0); assert.throws(() => f.waits.start(f.chat), /goes on by itself already/); f.busy.clear();
  // At work when the time comes.
  f.waits.start(f.chat); const before = f.sent.length; f.types('\r'); f.limits = []; f.pass(3 * HOUR); await quiet(); assert.equal(f.sent.length, before); f.rests('ready'); assert.equal(f.waits.items.length, 0);
  f.usedUp(); f.waits.start(f.chat); f.waits.stop(f.chat); f.limits = []; f.pass(3 * HOUR); await quiet(); assert.deepEqual([f.sent.length, f.chat.goesOn], [before, undefined]);
});

test('an unsent text is not mixed with the message: the person hears of it once', async t => {
  const f = await open(t); f.limits = []; f.chat.buffer = '\x1b[?2004h> Half a sentence'; f.pass(3 * HOUR); await until(() => f.chat.goesOn?.reason, 'it says why'); await quiet();
  assert.match(f.chat.goesOn.reason, /unsent text stands in the chat/); assert.deepEqual([f.sent.length, f.alerts.map(item => [item.title, item.sessionId])], [0, [['Shop waits for you', f.chat.id]]]);
  // They send it, and the agent works on that.
  f.types('\r'); await until(() => !f.waits.items.length, 'nothing waits'); await quiet(); assert.equal(f.sent.length, 0); assert.equal(f.chat.goesOn, undefined);
});

test('a question of the program is for the person', async t => {
  const f = await open(t); f.limits = []; f.chat.buffer = QUESTION; f.pass(3 * HOUR); await until(() => f.alerts.length === 1, 'the person hears of it'); await quiet();
  assert.deepEqual([f.alerts.length, f.alerts[0].title, f.sent.length], [1, 'Shop needs you', 0]);
  f.chat.buffer = BOX; await f.sends(1);
});

test('it still waits after a restart, but not for a chat that was closed or after days', async t => {
  const f = await open(t), { consoleKey } = f.chat; f.again(); delete f.chat.goesOn; f.sessions.items.clear(); f.sessions.emit('changed'); assert.equal(f.waits.items.length, 1);
  await f.open({ consoleKey }); f.chat = f.last(); assert.deepEqual(f.chat.goesOn, { at: f.at, reason: '' });
  f.limits = []; f.pass(3 * HOUR); await f.sends(1); f.rests('ready'); await until(() => !f.waits.items.length);
  f.usedUp(); f.waits.start(f.chat); await f.sessions.end(f.chat.id); assert.equal(f.waits.items.length, 0); assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.root, 'limit-waits.json'), 'utf8')), { waits: [] });
  f.chat = f.sessions.items.get((await f.open()).id); f.waits.start(f.chat); f.again(); f.limits = []; f.time += 2 * DAY; f.schedules.tick(); await quiet(); assert.deepEqual([f.waits.items.length, f.sent.length], [0, 1]);
  fs.writeFileSync(path.join(f.root, 'limit-waits.json'), '{"waits":[null,{"until":1},{"consoleKey":"x"}]}'); f.again(); assert.equal(f.waits.items.length, 0);
});

test('with the setting every chat waits that its limit stopped, and no other', async t => {
  const f = await open(t, { start: false, always: true }), turn = (state, buffer) => { f.chat.buffer = buffer; f.types('\r'); f.rests(state); return quiet(); };
  f.limits = []; await turn('ready', BOX); assert.equal(f.chat.goesOn, undefined);
  // The last reading is some minutes old, so it is read again once the chat names a limit, also in a narrow console.
  f.onRefresh = () => f.usedUp(); await turn('ready', LIMIT); assert.ok(f.chat.goesOn); assert.equal(f.usageChecks, 1);
  f.waits.stop(f.chat); await quiet(); assert.equal(f.chat.goesOn, undefined);
  // The last bit of a limit was enough.
  await turn('ready', BOX); assert.equal(f.chat.goesOn, undefined);
  f.always = false; await turn('error', LIMIT); assert.equal(f.chat.goesOn, undefined);
  f.always = true; f.busy.add(f.chat.id); await turn('error', LIMIT); assert.equal(f.chat.goesOn, undefined);
  // The person stopped the agent.
  f.busy.clear(); await turn('open', LIMIT); assert.equal(f.chat.goesOn, undefined);
});

test('the PC and the phone say why it cannot wait', async t => {
  const f = await open(t, { start: false }), commands = waitCommands(() => f.waits); f.limits = [];
  await assert.rejects(commands['waits.start']({ id: f.chat.id }), /has something left/); await assert.rejects(commands['waits.start']({ id: 'gone' }), /open chat/); await assert.rejects(commands['waits.start']({ id: f.chat.id, launchId: 'old' }), /open chat/);
  await assert.rejects(waitCommands(() => null)['waits.stop']({}), /cannot wait/); assert.equal(await commands['waits.stop']({ id: f.chat.id }), true); await assert.rejects(commands['waits.start'](), /open chat/);
  f.usedUp(100); assert.deepEqual(await commands['waits.start'](f.chat), { at: f.time + 100 * HOUR + MINUTE });
  // Until a weekly limit ends the PC may sleep.
  assert.equal(f.waits.running(), false);
});
