'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { shortName } = require('../electron/schedules.cjs');
const { fixture, until, quiet, BOX, QUESTION, MINUTE, HOUR } = require('./fixtures/schedule-consoles.cjs');

const DAY = 24 * HOUR, time = (hour, minute = 0, day = 1) => new Date(2027, 0, day, hour, minute).getTime();

test('at its time a schedule opens a chat with its name, sends the message and is done when the agent is', async t => {
  const f = fixture(t); f.add({ launch: { provider: 'claude', projectId: 'p1', model: 'sonnet', effort: 'high', accountId: 'second', permissions: 'unrestricted' } }); f.schedules.begin();
  assert.deepEqual([f.item().says, f.item().on, f.item().nextAt], ['Every day at 09:00', true, time(9)]);
  f.pass(59 * MINUTE); await quiet(); assert.equal(f.opened.length, 0);
  f.pass(MINUTE); await f.works();
  const { raw, options } = f.opened[0];
  assert.deepEqual([raw.provider, raw.projectId, raw.model, raw.effort, raw.permissions, raw.name, raw.nameMode, raw.accountId, options.accountId], ['claude', 'p1', 'sonnet', 'high', 'unrestricted', 'Morning report', 'custom', undefined, 'second']);
  assert.deepEqual(f.sent.map(({ text }) => text), ['What changed since yesterday?']);
  assert.deepEqual([f.item().nextAt, f.run().consoleId, f.run().at], [time(9, 0, 2), 'c1', time(9)]);
  f.schedules.said({ consoleKey: f.last().consoleKey, state: 'ready', summary: 'Three files changed.' });
  f.reports('ready', { providerSessionId: 'chat-1' }); await f.is('done');
  assert.deepEqual([f.run().summary, f.run().endedAt, f.run().chat, f.alerts.length], ['Three files changed.', f.time, true, 0]);
  assert.equal(JSON.stringify(f.item()).includes('chat-1'), false, 'the number of the chat stays in the file');
});

test('without its clock nothing runs, so a copy of Paddock that only tests something starts no agent', async t => {
  const f = fixture(t); f.add(); f.time += 3 * DAY; f.sessions.emit('changed'); await quiet();
  assert.equal(f.opened.length, 0); assert.equal(f.item().runs.length, 0);
});

test('the next run takes the place of the last chat', async t => {
  const f = fixture(t); f.add(); f.schedules.begin(); f.pass(HOUR); await f.works();
  Object.assign(f.last(), { slot: 5, width: 2, height: 2 }); f.reports('ready'); await f.is('done');
  f.pass(DAY); await until(() => f.opened.length === 2); await f.works();
  assert.deepEqual(f.ended, ['c1']);
  assert.deepEqual([f.opened[1].raw.slot, f.opened[1].raw.width, f.opened[1].raw.height], [5, 2, 2]);
  assert.deepEqual(f.item().runs.map(run => [run.state, run.consoleId]), [['working', 'c2'], ['done', null]]);
});

test('a chat that the person uses stays, and the next one opens beside it', async t => {
  const uses = { 'a message of the person': f => f.types('And last week?'), 'work in the background': f => { f.last().background = ['npm run dev']; }, 'another name': f => { f.last().name = 'Mine'; },
    'another chat in it': f => { f.last().providerSessionId = 'other'; }, 'something else of Paddock': f => f.used.add('c1'), 'a change of the account': f => { f.last().switching = true; }, 'new work': f => { f.last().state = 'active'; } };
  for (const [what, use] of Object.entries(uses)) {
    const f = fixture(t); f.add(); f.schedules.begin(); f.pass(HOUR); await f.works(); f.reports('ready', { providerSessionId: 'chat-1' }); await f.is('done');
    use(f); f.pass(DAY); await until(() => f.opened.length === 2, what);
    assert.deepEqual([f.ended, f.opened[1].raw.slot], [[], undefined], what);
  }
});

test('an answer to what the run asked does not keep its chat, and what was typed is remembered after a restart', async t => {
  const f = fixture(t); f.add(); f.schedules.begin(); f.pass(HOUR); await f.works();
  f.reports('attention'); await f.is('asking'); f.types('1'); f.reports('active'); await f.is('working'); f.reports('ready'); await f.is('done');
  f.pass(DAY); await until(() => f.opened.length === 2); assert.deepEqual(f.ended, ['c1']);
  await f.works(); f.reports('ready'); await f.is('done'); f.types('Thanks'); f.restart(); f.schedules.begin();
  f.pass(DAY); await until(() => f.opened.length === 3); assert.deepEqual(f.ended, ['c1']);
});

test('a run in the same chat goes on in it, open or closed', async t => {
  const f = fixture(t); const id = f.add({ chat: 'same' }); f.schedules.begin(); f.pass(HOUR); await f.works(); f.reports('ready', { providerSessionId: '11111111-1111-4111-8111-111111111111' }); await f.is('done');
  f.types('Something else'); f.reports('ready'); f.pass(DAY); await until(() => f.sent.length === 3); assert.equal(f.opened.length, 1); await f.works(); f.reports('ready'); await f.is('done');
  // Closed: the same chat opens again, when it still is on this PC.
  await f.sessions.end('c1'); const folder = path.join(f.root, 'claude', 'projects', 'x'); fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, '11111111-1111-4111-8111-111111111111.jsonl'), '{"sessionId":"11111111-1111-4111-8111-111111111111"}\n');
  f.pass(DAY); await until(() => f.opened.length === 2); assert.equal(f.opened[1].options.resumeId, '11111111-1111-4111-8111-111111111111'); await f.works(); f.reports('ready'); await f.is('done');
  // Another agent cannot read it, so that one starts anew, and the old chat stays open.
  f.schedules.put({ id, launch: { provider: 'codex', accountId: null } }); f.pass(DAY); await until(() => f.opened.length === 3);
  assert.deepEqual([f.opened[2].raw.provider, f.opened[2].options.resumeId, f.ended], ['codex', undefined, ['c1']]);
  await f.works(); f.reports('ready', { providerSessionId: 'gone' }); await f.is('done');
  f.schedules.put({ id, launch: { provider: 'claude' } }); f.pass(DAY); await until(() => f.opened.length === 4); await f.works(); f.reports('ready', { providerSessionId: '22222222-2222-4222-8222-222222222222' }); await f.is('done');
  await f.sessions.end('c4'); f.pass(DAY); await until(() => f.opened.length === 5); assert.equal(f.opened[4].options.resumeId, undefined, 'its chat was deleted, so a new one begins');
});

test('a chat that is busy, or has a text that nobody sent, is not disturbed', async t => {
  const f = fixture(t); f.add({ chat: 'same' }); f.schedules.begin(); f.pass(HOUR); await f.works(); f.reports('ready'); await f.is('done');
  f.types('Go on'); f.types('\r'); f.pass(DAY); await f.is('starting'); await until(() => f.run().reason); assert.match(f.run().reason, /once the chat is free/);
  f.last().buffer = `${BOX}half a sentence`; f.reports('ready'); await until(() => /unsent text/.test(f.run().reason)); assert.equal(f.sent.length, 2);
  f.last().buffer = BOX; await f.works(); assert.equal(f.sent.at(-1).text, 'What changed since yesterday?');
});

test('a run that was missed comes later once, or not at all when the person wants that', async t => {
  const f = fixture(t); f.add({ name: 'Late' }); f.add({ name: 'Only then', late: false }); f.restart(); f.time += 3 * DAY + 5 * HOUR; f.schedules.begin();
  await until(() => f.opened.length === 1); await quiet();
  assert.deepEqual([f.opened.length, f.opened[0].raw.name], [1, 'Late']);
  const [only, late] = f.schedules.list();
  assert.deepEqual([only.runs.length, only.runs[0].state, only.runs[0].reason, only.nextAt, late.nextAt], [1, 'skipped', 'Paddock was not running at that time.', time(9, 0, 5), time(9, 0, 5)]);
  // A PC that wakes up a minute late is on time.
  f.time = time(9, 1, 5); f.schedules.tick(); await until(() => f.item(0).runs[0].state !== 'skipped');
});

test('once means one run', async t => {
  const f = fixture(t); f.add({ when: { kind: 'once', date: '2027-01-02', time: '07:00' } }); f.schedules.begin();
  f.pass(DAY); await f.works(); assert.deepEqual([f.item().on, f.item().nextAt], [false, null]); f.reports('ready'); await f.is('done');
  f.pass(3 * DAY); await quiet(); assert.equal(f.opened.length, 1);
  assert.throws(() => f.schedules.turn({ id: f.item().id, on: true }), /time is over/);
  f.schedules.runNow({ id: f.item().id }); await until(() => f.opened.length === 2);
});

test('whose only time is over begins again with a new one, and one that the person turned off stays off', t => {
  const f = fixture(t), once = (date, time = '07:00') => ({ kind: 'once', date, time }), id = f.add({ when: once('2027-01-02') }), put = fields => { f.schedules.put({ id, ...fields }); return [f.item().on, f.item().nextAt]; };
  f.schedules.turn({ id, on: false }); assert.deepEqual(put({ when: once('2027-01-03') }), [false, null]);
  f.time = time(8, 0, 9); assert.deepEqual(put({ name: 'Another name' }), [false, null]); assert.deepEqual(put({ when: once('2027-01-10') }), [true, time(7, 0, 10)]);
});

test('while a run is at work or waits for an answer the next one is left out, in one line', async t => {
  const f = fixture(t); f.add({ when: { kind: 'days', days: [0, 1, 2, 3, 4, 5, 6], time: '09:00', hours: 1, to: '18:00' } }); f.schedules.begin(); f.pass(HOUR); await f.works();
  f.pass(3 * HOUR); await quiet(); assert.equal(f.opened.length, 1);
  assert.deepEqual(f.item().runs.map(run => [run.state, run.times, run.at]), [['skipped', 3, time(12)], ['working', undefined, time(9)]]); assert.match(f.run().reason, /still at work/);
  f.reports('attention'); f.pass(HOUR); assert.match(f.run().reason, /waited for your answer/); assert.equal(f.item().runs.length, 3);
  f.reports('active'); f.reports('ready'); await until(() => f.item().runs[2].state === 'done'); f.pass(HOUR); await until(() => f.opened.length === 2);
  // The list stays short, and the run at work always stays in it.
  for (let i = 0; i < 30; i++) f.schedules.skip(f.schedules.items[0], f.time, `Reason ${i}`);
  assert.equal(f.item().runs.length, 11); assert.ok(['starting', 'working'].includes(f.item().runs.at(-1).state));
});

test('a used up limit delays a run, and only one run waits for it', async t => {
  const f = fixture(t); f.add({ when: { kind: 'days', days: [0, 1, 2, 3, 4, 5, 6], time: '09:00', hours: 1, to: '18:00' } }); f.schedules.begin(); f.time = time(8, 59); f.usedUp(3); f.pass(MINUTE); await f.is('waiting');
  assert.equal(f.run().until, time(12)); assert.equal(f.schedules.running(), true); assert.equal(f.opened.length, 0);
  f.pass(2 * HOUR); f.usedUp(1); assert.equal(f.item().runs.length, 1);
  assert.throws(() => f.schedules.runNow({ id: f.item().id }), /still used up/);
  f.pass(HOUR + MINUTE); await until(() => f.opened.length === 1); await f.works(); assert.equal(f.sent[0].text, 'What changed since yesterday?');
});

test('a limit that stops the work lets it go on in the same chat', async t => {
  const f = fixture(t); f.add(); f.schedules.begin(); f.pass(HOUR); await f.works(); f.onRefresh = () => f.usedUp(2);
  f.last().buffer = "\x1b[?2004hYou've hit your limit · resets 11am\r\n> "; f.reports('ready'); await f.is('waiting');
  assert.deepEqual([f.usageChecks, f.run().until], [1, f.time + 2 * HOUR + MINUTE]);
  f.pass(2 * HOUR + 2 * MINUTE); await until(() => f.sent.length === 2); assert.match(f.sent[1].text, /^Go on with the task/); assert.equal(f.opened.length, 1);
  await f.works(); f.last().buffer = BOX; f.reports('ready'); await f.is('done'); assert.equal(f.usageChecks, 1, 'an answer that names no limit needs no look');
});

test('after an error it tries again three times', async t => {
  const f = fixture(t); f.add(); f.schedules.begin(); f.pass(HOUR); await f.works();
  for (const minutes of [1, 5, 15]) { f.reports('error'); await f.is('waiting'); assert.deepEqual([f.run().until - f.time, f.run().reason], [minutes * MINUTE, 'The agent stopped with an error.']); f.pass(minutes * MINUTE); await f.works(); }
  f.reports('error'); await f.is('failed'); assert.equal(f.sent.length, 4);
  assert.deepEqual([f.alerts.length, f.alerts[0].title, f.alerts[0].kind, f.alerts[0].sessionId], [1, 'Morning report stopped', 'error', 'c1']);
});

test('a question before the start reaches the person once, and the message follows the answer', async t => {
  const f = fixture(t, { screen: QUESTION }); f.add(); f.schedules.begin(); f.pass(HOUR); await f.is('asking'); await quiet();
  assert.deepEqual([f.sent.length, f.alerts.length, f.alerts[0].title, f.alerts[0].sessionId], [0, 1, 'Morning report needs you', 'c1']);
  f.last().buffer = BOX; await f.works(); assert.equal(f.sent.length, 1);
  // A program without a sign-in shows its choices without the line that names the keys.
  const g = fixture(t, { screen: '\x1b[?2004hSelect login method:\r\n❯ 1. Claude account\r\n  2. Console account' }); g.add(); g.schedules.begin(); g.pass(HOUR); await g.is('asking'); assert.equal(g.sent.length, 0);
  // And one that never shows a message box needs the person as well.
  const h = fixture(t, { screen: 'Loading' }); h.add(); h.schedules.begin(); h.pass(HOUR); await h.is('asking'); assert.match(h.run().reason, /message box did not open/); assert.equal(h.sent.length, 0);
});

test('a question before it goes on is no end of its work', async t => {
  const f = fixture(t); f.add(); f.schedules.begin(); f.pass(HOUR); await f.works(); f.usedUp(); f.reports('error'); await f.is('waiting');
  f.limits = []; f.last().buffer = QUESTION; f.pass(3 * HOUR); await f.is('asking'); await quiet(); assert.deepEqual([f.run().state, f.sent.length, f.alerts.length], ['asking', 1, 1]);
  f.last().buffer = BOX; await f.works(); assert.equal(f.sent.length, 2); f.reports('ready'); await f.is('done');
});

test('a question that the person closes without an answer ends the run', async t => {
  const f = fixture(t); f.add(); f.schedules.begin(); f.pass(HOUR); await f.works(); f.last().buffer = QUESTION; f.reports('attention'); await f.is('asking');
  // Looking at the chat does not answer it.
  f.reports('open'); f.pass(MINUTE); await quiet(); assert.equal(f.run().state, 'asking');
  f.last().buffer = BOX; f.pass(MINUTE); await f.is('stopped'); assert.equal(f.run().reason, 'You stopped it.');
});

test('the end of a run is what really happened', async t => {
  const end = async (what, state, reason) => { const f = fixture(t); f.add(); f.schedules.begin(); f.pass(HOUR); await f.works(); await what(f); await f.is(state); assert.match(f.run().reason, reason); return f; };
  await end(f => f.reports('open'), 'stopped', /^You stopped it/);
  await end(f => f.sessions.end('c1'), 'stopped', /chat was closed/);
  const crashed = await end(f => f.reports('error', { alive: false, restoreError: 'Claude Code stopped with error code 1.' }), 'failed', /error code 1/); assert.equal(crashed.alerts.length, 0, 'Paddock tells of that already');
  // Work that goes on in the background is part of the run.
  const f = fixture(t); f.add(); f.schedules.begin(); f.pass(HOUR); await f.works(); f.reports('ready', { background: ['npm test'] }); await quiet(); assert.equal(f.run().state, 'working');
  f.reports('open', { background: [] }); await f.is('done');
});

test('a message that stayed in the message box is sent with one more Enter', async t => {
  const f = fixture(t); f.add(); f.schedules.begin(); f.pass(HOUR); await f.works(); const first = f.last().lastInputAt;
  f.reports('open', { unsent: first }); await until(() => f.last().state === 'active'); assert.equal(f.run().state, 'working'); assert.ok(f.last().lastInputAt > first);
  f.reports('open', { unsent: f.last().lastInputAt }); await until(() => f.last().state === 'active'); f.reports('open', { unsent: f.last().lastInputAt }); await f.is('failed'); assert.match(f.run().reason, /typed but not sent/);
});

test('after a restart a run that was at work has stopped, and one that had not begun still begins', async t => {
  const f = fixture(t); f.add(); f.schedules.begin(); f.pass(HOUR); await f.works(); f.restart(); assert.deepEqual([f.run().state, f.run().reason], ['stopped', 'Paddock was closed.']);
  const g = fixture(t, { screen: 'Loading' }); g.add(); g.schedules.begin(); g.pass(HOUR); await until(() => g.opened.length === 1); g.restart(); assert.equal(g.run().state, 'starting'); await quiet(); assert.equal(g.sent.length, 0);
  g.last().buffer = BOX; g.schedules.begin(); await g.works(); assert.deepEqual([g.opened.length, g.sent.length], [1, 1]);
  const h = fixture(t); h.add(); h.schedules.begin(); h.time = time(8, 59); h.usedUp(3); h.pass(MINUTE); await h.is('waiting'); h.restart(); h.schedules.begin(); assert.equal(h.run().state, 'waiting'); h.pass(3 * HOUR); await h.works();
  // Closing Paddock ends the consoles, which is no end of the run.
  const i = fixture(t); i.add(); i.schedules.begin(); i.pass(HOUR); await i.works(); i.schedules.stop(); await i.sessions.end('c1'); assert.equal(i.schedules.list()[0].runs[0].state, 'working');
});

test('what it needs is missing: the run says so and the last chat stays', async t => {
  const f = fixture(t); const id = f.add(); f.schedules.begin(); f.pass(HOUR); await f.works(); f.reports('ready'); await f.is('done');
  f.projects = []; f.pass(DAY); await f.is('failed'); assert.match(f.run().reason, /Project not found/);
  assert.deepEqual([f.ended, f.alerts.at(-1).title, f.alerts.at(-1).destination, f.item().on], [[], 'Morning report did not run', 'schedules', true]);
  f.projects = [{ id: 'p1', folders: [{ path: f.root }] }]; f.schedules.items[0].launch.accountId = 'signed-out'; f.schedules.runNow({ id }); await until(() => /not signed in/.test(f.run().reason)); assert.deepEqual(f.ended, []);
  // The place of the last chat can be gone, but not the run.
  f.schedules.items[0].launch.accountId = null; const { create } = f.sessions; f.sessions.create = async (raw, options) => { if (raw.slot) throw new Error('That space is already open.'); return create(raw, options); };
  f.schedules.runNow({ id }); await f.works(); assert.equal(f.opened.at(-1).raw.slot, undefined);
});

test('two schedules at the same time open one after the other', async t => {
  const f = fixture(t); f.add({ name: 'One' }); f.add({ name: 'Two' }); let open = 0, most = 0; const { create } = f.sessions;
  f.sessions.create = async (...args) => { most = Math.max(most, ++open); await quiet(); open--; return create(...args); };
  f.schedules.begin(); f.pass(HOUR); await until(() => f.opened.length === 2); assert.equal(most, 1);
});

test('the clock of the PC is set back: the next time counts from there', async t => {
  const f = fixture(t); f.add(); f.schedules.begin(); f.pass(2 * HOUR); await f.works(); f.reports('ready'); await f.is('done'); assert.equal(f.item().nextAt, time(9, 0, 2));
  f.time = time(7, 0, 1); f.schedules.tick(); assert.equal(f.item().nextAt, time(9, 0, 1));
});

test('what has not begun can be called off, and a deleted schedule sends nothing any more', async t => {
  const f = fixture(t, { screen: 'Loading' }); const id = f.add(); f.schedules.runNow({ id }); assert.throws(() => f.schedules.runNow({ id }), /running already/); await until(() => f.opened.length === 1);
  f.schedules.cancel({ id }); assert.equal(f.run().state, 'stopped'); f.last().buffer = BOX; await quiet(); assert.equal(f.sent.length, 0); assert.throws(() => f.schedules.cancel({ id }), /ended already/); f.screen = BOX;
  f.schedules.runNow({ id }); await f.works(); assert.throws(() => f.schedules.cancel({ id }), /Stop it in its chat/); f.reports('ready'); await f.is('done');
  f.screen = 'Loading'; f.schedules.runNow({ id }); await until(() => f.opened.length === 3); f.schedules.remove({ id }); f.last().buffer = BOX; await quiet();
  assert.deepEqual([f.sent.length, f.schedules.list().length, f.sessions.items.size, f.alerts.length], [1, 0, 1, 0]); assert.throws(() => f.schedules.remove({ id }), /deleted already/);
});

test('the chat of a run opens, also after it was closed', async t => {
  const f = fixture(t); const id = f.add({ launch: { provider: 'opencode', projectId: 'p1' } }); f.schedules.begin(); f.pass(HOUR); await f.works(); f.reports('ready', { providerSessionId: 'ses_1' }); await f.is('done');
  const runId = f.run().id; assert.equal((await f.schedules.open({ id, runId })).id, 'c1'); await f.sessions.end('c1'); assert.deepEqual([f.run().consoleId, f.run().chat], [null, true]);
  f.schedules.put({ id, launch: { provider: 'claude' } });
  const again = await f.schedules.open({ id, runId }); assert.deepEqual([again.provider, again.providerSessionId, f.opened.at(-1).options.resumeId], ['opencode', 'ses_1', 'ses_1']);
  await assert.rejects(f.schedules.open({ id, runId: 'x' }), /no longer in the list/);
});

test('an agent can suggest a schedule with at most its own rights, and nothing runs before the yes', async t => {
  const f = fixture(t); f.schedules.begin(); const asks = { name: 'Nightly tests', text: 'Run the\u202e tests\u200b.\x07', when: { kind: 'days', days: [1], time: '03:00' }, launch: { provider: 'codex', permissions: 'unrestricted', accountId: 'second' }, on: true, proposed: false, chat: 'new' };
  const session = { id: 'x', consoleKey: 'x', alive: true, name: 'Shop', provider: 'claude', accountId: 'claude:default', permissions: 'default', projectId: 'p1', cwd: path.join(f.root, 'tree', 'app'), worktree: { path: path.join(f.root, 'tree'), repository: f.root }, launchModel: 'opus' };
  const said = f.schedules.propose(session, asks); assert.equal(said.runs, 'Mondays at 03:00');
  const item = f.item(); assert.deepEqual([item.proposed, item.by, item.on, item.nextAt, item.text], [true, 'Shop', false, null, 'Run the tests.']);
  assert.deepEqual(item.launch, { provider: 'claude', accountId: 'claude:default', model: 'opus', effort: null, permissions: 'default', projectId: 'p1', cwd: path.join(f.root, 'app') });
  assert.deepEqual([f.alerts[0].title, f.alerts[0].destination], ['Shop suggests a schedule', 'schedules']);
  f.pass(8 * DAY); await quiet(); assert.equal(f.opened.length, 0); assert.throws(() => f.schedules.runNow({ id: item.id }), /Turn this schedule on first/);
  fs.mkdirSync(path.join(f.root, 'app')); f.schedules.turn({ id: item.id, on: true }); assert.deepEqual([f.item().on, f.item().proposed, f.item().by], [true, undefined, undefined]);
  for (const other of [null, { ...session, taskId: 'job' }, { ...session, remote: {} }, { ...session, provider: 'shell' }, { ...session, alive: false }]) assert.throws(() => f.schedules.propose(other, asks), /cannot have a schedule/);
  for (let i = 0; i < 10; i++) f.schedules.propose(session, asks); assert.throws(() => f.schedules.propose(session, asks), /not answered the last suggestions/);
  assert.throws(() => fixture(t).schedules.propose(session, { ...asks, when: { kind: 'once', date: '2026-01-01', time: '09:00' } }), /time is over/);
});

test('what cannot run is refused with what to do', t => {
  const f = fixture(t), refused = (fields, words) => assert.throws(() => f.add(fields), words), launch = fields => ({ launch: { provider: 'claude', projectId: 'p1', ...fields } });
  refused({ text: '  \n ' }, /Write what the agent should do/); refused({ text: 'x'.repeat(16_001) }, /16,000/); refused({ name: 'x'.repeat(61) }, /below 60/);
  refused(launch({ provider: 'gemini' }), /Codex, Claude Code, Google Antigravity or OpenCode/); refused(launch({ provider: 'shell' }), /do not report/); refused(launch({ projectId: null, cwd: 'relative' }), /project or a folder/); refused(launch({ projectId: 'gone' }), /Project not found/);
  refused(launch({ projectId: null, cwd: path.join(f.root, 'gone') }), /folder of this schedule was not found/); refused(launch({ accountId: 'signed-out' }), /not signed in/); refused(launch({ model: '--evil' }), /model from the list/); refused(launch({ effort: 'huge' }), /effort from the list/);
  refused({ when: { kind: 'once', date: '2026-12-31', time: '09:00' } }, /time is over/); assert.equal(f.schedules.list().length, 0);
  // A change names only what changes, and rights that nobody chose are the careful ones.
  const id = f.add({ name: '' }); assert.deepEqual([f.item().name, f.item().launch.permissions, f.item().chat, f.item().late], ['What changed since yesterday?', 'default', 'new', true]);
  f.schedules.put({ id, text: 'Something else' }); assert.deepEqual([f.item().name, f.item().text, f.item().says], ['What changed since yesterday?', 'Something else', 'Every day at 09:00']);
  f.schedules.turn({ id, on: false }); f.schedules.put({ id, when: { kind: 'once', date: '2026-12-31', time: '09:00' } }); assert.deepEqual([f.item().on, f.item().nextAt], [false, null]);
  assert.throws(() => f.schedules.put({ id: 'gone', text: 'x' }), /deleted already/);
});

test('a damaged file, or one with entries of a newer Paddock, does not keep the app from starting', t => {
  const f = fixture(t, { saved: [{ id: 'a', text: 'x', when: { kind: 'moon' }, launch: { provider: 'claude', projectId: 'p1' } }, null, { id: 'b', text: 'Fine', on: true, when: { kind: 'days', days: [1], time: '09:00' }, launch: { provider: 'claude', projectId: 'p1' }, runs: 'x' }] });
  assert.deepEqual(f.schedules.list().map(item => [item.id, item.runs]), [['b', []]]); f.schedules.begin(); assert.equal(f.item().nextAt, time(9, 0, 4));
  fs.writeFileSync(path.join(f.root, 'schedules.json'), '{'); f.restart(); assert.deepEqual(f.schedules.list(), []); assert.ok(fs.readdirSync(f.root).some(name => name.endsWith('.corrupt')));
});

test('a schedule without a name is called after its first words', () => {
  assert.equal(shortName(' Check the mail\nand more'), 'Check the mail');
  assert.equal(shortName('Look at every open pull request of this project and tell me which one is ready'), 'Look at every open pull request of this project and tell…');
});

test('the PC and the phone have the same commands, and a phone chooses neither a folder nor rights', async t => {
  const { scheduleCommands, mobileSchedules, phoneSchedules } = require('../electron/schedule-commands.cjs'), f = fixture(t), defaults = { cwd: '' }, pc = scheduleCommands(() => f.schedules), phone = mobileSchedules(() => f.schedules, () => defaults);
  assert.deepEqual(Object.keys(pc), Object.keys(phone)); f.projects[0].folders.push({ path: path.join(f.root, 'site') }); fs.mkdirSync(path.join(f.root, 'site'));
  const when = { kind: 'days', days: [1], time: '09:00' }, asks = launch => phone['schedules.put'](null, { name: 'Mail', text: 'Hi', when, launch: { provider: 'claude', projectId: 'p1', ...launch } });
  const { id } = await asks({ cwd: 'C:\\Windows', permissions: 'unrestricted', folderIndex: 1 }); assert.deepEqual([f.item().launch.cwd, f.item().launch.permissions], [path.join(f.root, 'site'), 'default']);
  await assert.rejects(asks({ projectId: 'gone' }), /Choose a project/); await assert.rejects(asks({ folderIndex: 7 }), /Choose a project/); await assert.rejects(asks({ projectId: null }), /Choose a project/);
  f.projects.push({ id: 'old', name: 'Old', status: 'archived', folders: [{ path: f.root }] }); await assert.rejects(asks({ projectId: 'old' }), /Choose a project/); assert.equal(f.schedules.list().length, 1);
  // What the owner allowed on the PC stays when the phone changes something else.
  await pc['schedules.put']({ id, launch: { permissions: 'unrestricted' } }); await phone['schedules.put'](null, { id, text: 'Hello', launch: { model: 'opus' } });
  assert.deepEqual([f.item().text, f.item().launch.permissions, f.item().launch.model, f.item().launch.cwd], ['Hello', 'unrestricted', 'opus', path.join(f.root, 'site')]);
  assert.equal(await phone['schedules.turn'](null, { id, on: false }), true); assert.equal(f.item().on, false);
  const shown = phoneSchedules(f.schedules)[0]; assert.equal(JSON.stringify(shown).includes(JSON.stringify(f.root).slice(1, -1)), false); assert.deepEqual([shown.launch.folder, shown.says], ['', 'Mondays at 09:00']);
  await pc['schedules.put']({ id, launch: { projectId: null, cwd: path.join(f.root, 'site') } }); assert.equal(phoneSchedules(f.schedules)[0].launch.folder, 'site');
  // Without a project it is the folder in which the consoles of the phone open.
  defaults.cwd = f.root; await phone['schedules.put'](null, { id, launch: { projectId: 'p1' } }); assert.deepEqual([f.item().launch.projectId, f.item().launch.cwd], ['p1', null]);
  await phone['schedules.put'](null, { id, launch: { projectId: null } }); assert.deepEqual([f.item().launch.projectId, f.item().launch.cwd, f.item().launch.permissions], [null, f.root, 'unrestricted']);
  // The chat itself comes with the state of the PC, without its paths.
  f.schedules.runNow({ id }); await f.works(); assert.deepEqual(await phone['schedules.open'](null, { id, runId: f.run().id }), { id: 'c1' });
  await assert.rejects(scheduleCommands(() => null)['schedules.run']({ id }), /unavailable/); await assert.rejects(pc['schedules.run'](null), /Choose a schedule/); assert.deepEqual(phoneSchedules(null), []);
});
