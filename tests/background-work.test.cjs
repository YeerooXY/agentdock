'use strict';
// What goes on in a chat after its reply, read from the records of Claude Code 2.1.358 and Codex 0.180.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { BackgroundWork } = require('../electron/background-work.cjs');

const START = Date.parse('2026-12-29T11:00:00Z'), at = seconds => new Date(START + seconds * 1000).toISOString();
const call = (id, name, input, seconds = 1, more = {}) => ({ type: 'assistant', timestamp: at(seconds), message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] }, ...more });
const answer = (id, toolUseResult, seconds = 1, more = {}) => ({ type: 'user', timestamp: at(seconds), toolUseResult, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'Running.' }] }, ...more });
const notice = (id, status) => `<task-notification>\n<task-id>${id}</task-id>\n<summary>Text</summary>${status ? `\n<status>${status}</status>` : ''}\n</task-notification>`;
const queued = (id, status, seconds = 2) => ({ type: 'queue-operation', operation: 'enqueue', timestamp: at(seconds), content: notice(id, status) });
const command = (call_, task, description, seconds) => [call(call_, 'Bash', { command: 'sleep 9', description, run_in_background: true }, seconds), answer(call_, { stdout: '', backgroundTaskId: task }, seconds)];
const watcher = (call_, task, description, seconds) => [call(call_, 'Monitor', { description, command: 'x' }, seconds), answer(call_, { taskId: task, timeoutMs: 60000, persistent: false }, seconds)];

function chat(t, provider = 'claude', more = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-background-')), file = path.join(home, 'record.jsonl');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  t.mock.timers.reset(); t.mock.timers.enable({ apis: ['Date'], now: START + 1000 });
  fs.mkdirSync(path.join(home, 'sessions')); fs.writeFileSync(file, '');
  const session = { id: 's', provider, launchId: 'one', providerSessionId: 'chat-1', accountConfigDir: home, alive: true, said: true, state: 'ready', createdAt: START, terminal: { pid: 4242 }, ...more };
  const work = new BackgroundWork({ find: async (_folder, _provider, id) => { if (id === 'none') throw new Error('No record yet.'); return file; }, redact: text => text.replace('hunter2', '[redacted]') });
  return { home, file, session, work,
    write: (...entries) => fs.appendFileSync(file, entries.flat().map(entry => `${JSON.stringify(entry)}\n`).join('')),
    status: (status, pid = 4242, sessionId = 'chat-1') => fs.writeFileSync(path.join(home, 'sessions', `${pid}.json`), JSON.stringify({ pid, sessionId, status, updatedAt: pid })),
    async look() { const changed = await work.look(session); return [changed, session.background]; } };
}

test('a command is named while it goes on after the reply', async t => {
  const c = chat(t);
  c.status('busy'); c.session.state = 'active'; c.write(command('t1', 'b1', 'Read the food pages'));
  assert.deepEqual(await c.look(), [false, undefined], 'a reply is work itself');
  c.session.state = 'ready'; c.status('shell');
  assert.deepEqual(await c.look(), [true, ['Read the food pages']]);
  assert.deepEqual(await c.look(), [false, ['Read the food pages']], 'nothing new to tell');
  c.write(command('t2', 'b2', 'Publish 3.16.0'));
  assert.deepEqual(await c.look(), [true, ['Read the food pages', 'Publish 3.16.0']]);
  c.write(queued('b1', 'completed')); assert.deepEqual(await c.look(), [true, ['Publish 3.16.0']]);
  c.write(queued('b2', 'failed')); c.status('idle');
  assert.deepEqual(await c.look(), [true, undefined]);
});

test('watchers and other agents count too', async t => {
  const c = chat(t); c.status('shell');
  c.write(watcher('t1', 'm1', 'Watch the oven'));
  c.write(call('t2', 'Agent', { description: 'Look for bakeries', prompt: 'x' }), answer('t2', { status: 'async_launched', agentId: 'a1', description: 'Look for bakeries' }));
  assert.deepEqual((await c.look())[1], ['Watch the oven', 'Look for bakeries']);
  c.write(queued('m1')); assert.equal((await c.look())[0], false, 'a message of a watcher is not its end');
  c.write(call('t3', 'TaskStop', { task_id: 'm1' }), answer('t3', { message: 'Successfully stopped task: m1 (x)', task_id: 'm1', task_type: 'local_bash' }));
  assert.deepEqual((await c.look())[1], ['Look for bakeries']);
  // The end also reaches the chat as a message, for example after a reply that was still being written.
  c.write({ type: 'user', timestamp: at(9), message: { role: 'user', content: notice('a1', 'completed') } });
  assert.deepEqual((await c.look())[1], [''], 'something goes on that the record does not name');
});

test('a watcher ends without a status when its time is up', async t => {
  const c = chat(t); c.status('shell'); c.write(watcher('t1', 'm1', 'Watch the oven'), watcher('t2', 'm2', 'Watch the door'), command('t3', 'b3', 'Read the food pages'));
  assert.deepEqual((await c.look())[1], ['Watch the oven', 'Watch the door', 'Read the food pages']);
  const says = (id, event) => ({ type: 'queue-operation', operation: 'enqueue', timestamp: at(2), content: `<task-notification>\n<task-id>${id}</task-id>\n<summary>Monitor event: "x"</summary>\n<event>${event}</event>\n</task-notification>` });
  c.write(says('m1', '[Monitor expired after 8s with no events delivered.]'), says('m2', 'The log says [Monitor expired after 8s]'));
  assert.deepEqual((await c.look())[1], ['Watch the door', 'Read the food pages'], 'the same words in what a watcher reports are no end');
});

test('an idle program has nothing left, also when the record does not say so', async t => {
  const c = chat(t); c.status('shell'); c.write(command('t1', 'b1', 'Read the food pages'));
  assert.deepEqual((await c.look())[1], ['Read the food pages']);
  c.write(watcher('t2', 'm2', 'Never seen')); t.mock.timers.tick(5000); c.status('idle');
  assert.deepEqual(await c.look(), [true, undefined]);
  c.status('shell'); c.write(command('t3', 'b3', 'Publish 3.16.0', 8));
  assert.deepEqual((await c.look())[1], ['Publish 3.16.0']);
});

test('another agent makes the program busy, as every reply does for a moment at its end', async t => {
  const c = chat(t); c.status('busy'); c.write(command('t1', 'b1', 'Look for bakeries'));
  assert.deepEqual(await c.look(), [false, undefined]); assert.deepEqual(await c.look(), [true, ['Look for bakeries']]);
  c.status('idle'); assert.deepEqual(await c.look(), [true, undefined]);
  c.status('busy'); assert.deepEqual(await c.look(), [false, undefined]); c.status('idle'); assert.deepEqual(await c.look(), [false, undefined]);
});

test('only what this start of the program began counts', async t => {
  const c = chat(t); c.status('shell');
  c.write(answer('t0', { backgroundTaskId: 'old' }, -60), call('t1', 'Bash', { description: 'Made by a helper' }, 1, { isSidechain: true }), answer('t1', { backgroundTaskId: 'side' }, 1, { isSidechain: true }), command('t2', 'b2', 'Mine'));
  assert.deepEqual((await c.look())[1], ['Mine']);
  c.session.launchId = 'two'; c.session.createdAt = START + 60000;
  assert.deepEqual((await c.look())[1], [''], 'a new start begins with an empty list');
  c.session.alive = false; assert.deepEqual(await c.look(), [true, undefined]);
});

test('while the chat asks something the record alone tells', async t => {
  const c = chat(t); c.status('busy'); c.session.state = 'attention'; c.write(command('t1', 'b1', 'Read the food pages'));
  assert.deepEqual((await c.look())[1], ['Read the food pages']);
  c.write(queued('b1', 'completed')); await c.look(); assert.deepEqual((await c.look())[1], undefined);
});

test('names are one short line without secrets', async t => {
  const c = chat(t); c.status('shell');
  c.write(command('t1', 'b1', 'Log in with hunter2\nand more'), call('t2', 'Bash', { command: 'x'.repeat(300) }), answer('t2', { backgroundTaskId: 'b2' }), answer('unknown', { backgroundTaskId: 'b3' }));
  const names = (await c.look())[1];
  assert.equal(names[0], 'Log in with [redacted]'); assert.equal(names[1].length, 120); assert.ok(names[1].endsWith('…')); assert.equal(names[2], '');
});

test('the program is found by its chat when another one started it', async t => {
  const c = chat(t); c.write(command('t1', 'b1', 'Read the food pages'));
  c.status('shell', process.pid, 'another chat'); assert.deepEqual(await c.look(), [false, undefined]);
  c.status('shell', process.pid); assert.deepEqual((await c.look())[1], ['Read the food pages']);
  fs.rmSync(path.join(c.home, 'sessions', `${process.pid}.json`)); c.status('shell', 999999);
  assert.deepEqual((await c.look())[1], undefined, 'that program has ended');
});

test('a long record is read from near its end, and then only what is new', async t => {
  const c = chat(t); c.status('shell');
  const picture = megabytes => ({ type: 'user', timestamp: at(1), message: { role: 'user', content: [{ type: 'image', data: 'A'.repeat(megabytes * 1024 * 1024) }] } });
  c.write(command('t0', 'b0', 'Far away'), picture(9), picture(9), command('t1', 'b1', 'Near the end'));
  assert.deepEqual((await c.look())[1], ['Near the end']);
  // A line that is still being written waits for its end.
  const text = `${JSON.stringify(queued('b1', 'completed'))}\n`; fs.appendFileSync(c.file, text.slice(0, 60));
  assert.equal((await c.look())[0], false); fs.appendFileSync(c.file, text.slice(60)); c.status('idle');
  assert.deepEqual(await c.look(), [true, undefined]);
  c.status('shell'); c.write(picture(9), command('t2', 'b2', 'After a picture'));
  assert.deepEqual((await c.look())[1], ['After a picture']);
  fs.writeFileSync(c.file, ''); await c.look(); c.write(command('t3', 'b3', 'In a new file')); assert.deepEqual((await c.look())[1], ['In a new file']);
});

test('Codex names the command and tells its end', async t => {
  const c = chat(t, 'codex'), entry = payload => ({ timestamp: at(1), type: 'response_item', payload });
  const start = [entry({ type: 'function_call', name: 'exec_command', call_id: 'c1', arguments: JSON.stringify({ cmd: 'npm run build\nnpm test' }) }), entry({ type: 'function_call_output', call_id: 'c1', output: 'Chunk ID: 1\nProcess running with session ID 71\n' })];
  c.write(start); assert.deepEqual(await c.look(), [false, undefined], 'an older Codex does not write down the end');
  c.write({ timestamp: at(1), type: 'state', payload: { command_sessions: { sessions: { 71: { status: 'Running' } } } } });
  assert.deepEqual(await c.look(), [true, ['npm run build']]);
  c.write({ timestamp: at(2), type: 'event_msg', payload: { type: 'item_completed', item: { type: 'CommandExecution', id: 'c1', process_id: '71', status: 'completed' } } });
  assert.deepEqual(await c.look(), [true, undefined]);
});

test('chats without a record on this PC say nothing', async t => {
  for (const more of [{ provider: 'shell' }, { claudeTarget: { kind: 'wsl' } }, { remote: { hostId: 'h' } }, { providerSessionId: null }, { said: undefined }]) {
    const c = chat(t, 'claude', more); c.status('shell'); c.write(command('t1', 'b1', 'Read the food pages')); assert.deepEqual(await c.look(), [false, undefined], JSON.stringify(more));
  }
  const c = chat(t, 'claude', { providerSessionId: 'none' }); c.status('shell'); assert.deepEqual((await c.look())[1], [''], 'the program tells it before the record is there');
});
