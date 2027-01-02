'use strict';
// What an agent can do with schedules, through the same door as every other tool of Paddock.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { Workbench } = require('../electron/workbench.cjs');

function open(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-schedule-tools-'))), notices = []; let changes = 0;
  const session = { id: 'one', consoleKey: 'one', alive: true, name: 'Shop', provider: 'codex', accountId: 'codex:default', permissions: 'default', projectId: 'p1', cwd: root }, worker = { ...session, id: 'two', consoleKey: 'two', taskId: 'job' };
  const sessions = Object.assign(new EventEmitter(), { items: new Map([['one', session], ['two', worker]]), list: () => [] }), jobs = new Map();
  const workbench = new Workbench(root, null, {}, { testMode: true, onChange: () => changes++, getSessions: () => sessions, getProject: () => root, getTasks: () => ({ jobs, getLimits: () => [] }), getSettings: () => ({ agentPermissions: 'default' }) });
  workbench.alerts.on('notification', item => notices.push(item));
  t.after(() => { workbench.stop(); fs.rmSync(root, { recursive: true, force: true }); });
  return { root, session, sessions, jobs, workbench, notices, changes: () => changes };
}

test('an agent suggests a schedule, the owner hears of it, and a task worker cannot', async t => {
  const f = open(t), { workbench } = f, before = f.changes();
  const answer = await workbench.invoke('dock/suggest_schedule', { text: 'Check the orders', days: ['Monday', 'Friday'], time: '08:00', everyHours: 4, until: '16:00' }, 'one');
  assert.equal(answer.runs, 'Mon and Fri every 4 hours from 08:00 to 16:00'); assert.match(answer.note, /turns it on/); assert.ok(f.changes() > before);
  assert.deepEqual([f.notices[0].title, f.notices[0].destination, f.notices[0].kind], ['Shop suggests a schedule', 'schedules', 'question']);
  const [item] = workbench.snapshot().schedules; assert.deepEqual([item.name, item.proposed, item.on, item.launch.provider, item.chat], ['Check the orders', true, false, 'codex', 'new']);
  const [listed] = await workbench.invoke('dock/schedules', {}, 'one'); assert.deepEqual([listed.state, listed.agent, listed.lastRun], ['waits for the owner', 'Codex', null]);
  await assert.rejects(workbench.invoke('dock/suggest_schedule', { text: 'x', date: '2020-01-01', time: '08:00' }, 'one'), /time is over/);
  await assert.rejects(workbench.invoke('dock/suggest_schedule', { text: 'x', time: '08:00' }, 'one'), /at least one day/);
  await assert.rejects(workbench.invoke('dock/suggest_schedule', { text: 'x', days: ['Monday'], time: '08:00' }, 'two'), /cannot have a schedule/);
  const names = owner => workbench.tools(owner).map(tool => tool.name); assert.ok(names('one').includes('dock/suggest_schedule')); assert.equal(names('two').some(name => /schedule/.test(name)), false);
  assert.equal(await workbench.call('schedules.remove', { id: item.id }), true); assert.deepEqual(workbench.snapshot().schedules, []);
});

test('a chat whose list or tasks are not finished is still in use', t => {
  const { workbench, session, jobs } = open(t), { schedules } = workbench; assert.equal(schedules.inUse(session), false);
  workbench.goals.items = [{ consoleKey: 'one', state: 'paused' }]; assert.equal(schedules.inUse(session), true); workbench.goals.items = [{ consoleKey: 'one', state: 'done' }]; assert.equal(schedules.inUse(session), false);
  jobs.set('a', { originConsoleKey: 'one', state: 'implementing' }); assert.equal(schedules.inUse(session), true); jobs.set('a', { originConsoleKey: 'other', state: 'implementing' }); assert.equal(schedules.inUse(session), false); workbench.goals.items = [];
});
