'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Workbench } = require('../electron/workbench.cjs');

test('only the originating console can stop, steer, resume or apply its task', async () => {
  const repo = process.cwd(), id = 'task', called = [];
  const workbench = Object.create(Workbench.prototype);
  const sessions = new Map([
    ['new-launch', { id: 'new-launch', consoleKey: 'owner', cwd: repo, alive: true }],
    ['other', { id: 'other', consoleKey: 'other', cwd: repo, alive: true }],
    ['worker', { id: 'worker', consoleKey: 'worker', cwd: repo, alive: true, taskId: id }]
  ]);
  workbench.getSessions = () => ({ items: sessions });
  workbench.getTasks = () => ({
    status(key, folder) {
      assert.equal(key, id);
      assert.equal(folder, repo);
      return { id, originConsoleKey: 'owner' };
    },
    stop(key) { called.push(['stop', key]); return { id, state: 'stopped' }; },
    resume(key, account) { called.push(['resume', key, account.accountId]); return { id, state: 'implementing' }; },
    message(key, body) { called.push(['message', key, body]); return { queued: true }; },
    applyTask(key) { called.push(['apply', key]); return { id, state: 'accepted', mergeBack: { merged: 'revision' } }; }
  });
  const calls = [
    ['stop_task', { id }],
    ['resume_task', { id, implementer: { accountId: 'replacement' } }],
    ['message_task', { id, text: 'Read the test output.' }],
    ['apply_task', { id }]
  ];
  for (const [name, args] of calls) {
    await assert.rejects(workbench.invoke('dock/' + name, args, 'other'), /console that started/);
    await assert.rejects(workbench.invoke('dock/' + name, args, 'worker'), /coordinating console/);
  }
  assert.deepEqual(called, []);
  for (const [name, args] of calls) await workbench.invoke('dock/' + name, args, 'new-launch');
  assert.deepEqual(called, [['stop', id], ['resume', id, 'replacement'], ['message', id, 'Read the test output.'], ['apply', id]]);
});
