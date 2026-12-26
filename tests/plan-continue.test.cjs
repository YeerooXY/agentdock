'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const { MessageDispatcher } = require('../electron/message-dispatcher.cjs');
const { interrupted, progress } = require('../electron/plan-continue.cjs');
const { TaskLoop } = require('../electron/task-loop.cjs');
const { defaults } = require('../electron/task-routing.cjs');

const NOW = 1000000;
const item = (id, extra = {}) => ({ id, title: `Part ${id}`, criteria: 'The switch is saved.', kind: 'build', size: 'small', owns: [`src/${id}.js`], dependsOn: [], images: [], ...extra });
const plan = (...subtasks) => ({ contracts: 'Export save(value).', subtasks });
const account = (id, label) => ({ id, provider: id.split(':')[0], label, installed: true, signedIn: true, funding: 'included', available: true });
const repo = path.resolve('fixture');

function fixture(value, settings = {}) {
  const loop = new EventEmitter(), starts = [], used = { 'codex:default': 10, 'claude:default': 40, 'claude:work': 60 };
  const accounts = [account('codex:default', 'Codex'), account('claude:default', 'Claude'), account('claude:work', 'Claude Work')];
  const pool = accounts.map(({ id }) => ({ accountId: id, model: id.startsWith('codex') ? 'gpt-6-luna' : 'haiku' }));
  Object.assign(loop, {
    jobs: new Map(), pending: new Map(), applying: new Set(), now: () => NOW, root: os.tmpdir(), repositories: () => [{ path: repo, label: 'Shop' }], candidates: () => accounts,
    getSettings: () => ({ routing: { ...defaults, discoverAccounts: false, small: pool, medium: pool, large: pool }, ...settings }),
    getLimits: () => accounts.map(({ id }) => ({ accountId: id, observedAt: NOW, funding: 'included', windows: [{ key: 'week', usedPercent: used[id] }] })),
    assignment: raw => { const found = accounts.find(choice => choice.id === raw?.accountId); if (!found) throw Error('Missing account'); return { accountId: found.id, provider: found.provider, label: found.label, model: raw.model, funding: 'included' }; },
    changed: job => { loop.emit('changed', { id: job.id }); return true; }, view: job => structuredClone(job),
    dismiss: (id, { reason }) => { Object.assign(loop.jobs.get(id), { dismissedAt: NOW, dismissReason: reason }); return true; },
    start: async (args, { dispatch }) => {
      const job = { rounds: [], unresolved: [], ...args, id: 'child-' + starts.length, repoKey: repo, state: 'implementing', dispatchId: dispatch.parent.id };
      starts.push(args); loop.jobs.set(job.id, job); dispatch.parent.dispatchTasks.push({ itemId: dispatch.itemId, taskId: job.id }); return job;
    }
  });
  const service = loop.dispatcher = new MessageDispatcher(loop, { request: async () => ({ text: JSON.stringify(value) }) });
  const end = async (id, state, extra = {}) => { const job = loop.jobs.get(id); Object.assign(job, { state, finishedAt: NOW, ...extra }); loop.changed(job); await new Promise(setImmediate); return job; };
  const begin = async () => { const job = await service.create({ text: 'Add a switch.', repo, executionMode: 'serial' }); await service.approve({ id: job.id }); return loop.jobs.get(job.id); };
  return { loop, service, starts, used, end, begin };
}
const failedChecks = { changedFiles: ['src/one.js'], checks: 'npm test', unresolved: ['save is not exported.'], rounds: [{ check: { state: 'failed', outcome: 'failed', exitCode: 1 } }] };

test('a part that stopped names the reason, what waits and who could take it over', async () => {
  const f = fixture(plan(item('one'), item('two'), item('three'))), job = await f.begin();
  assert.equal(f.starts[0].implementer.accountId, 'codex:default');
  await f.end('child-0', 'needs-you', failedChecks);
  assert.equal(job.state, 'needs-you');
  assert.equal(job.error, 'Part one: 1 file changed. Checks failed (exit 1). 2 more tasks wait.');
  assert.deepEqual(job.stopped, { kind: 'failed', itemId: 'one', worker: 'Codex', other: { accountId: 'claude:default', model: 'haiku', label: 'Claude' } });

  await f.service.continue({ id: job.id, how: 'other' });
  assert.equal(job.state, 'building'); assert.equal(job.stopped, undefined); assert.equal(f.starts.length, 2);
  assert.equal(f.starts[1].title, 'Part one'); assert.equal(f.starts[1].implementer.accountId, 'claude:default');
  assert.match(f.starts[1].criteria, /An earlier worker stopped on this task\. Its changes are still in the work folder[\s\S]*save is not exported\./);
  assert.deepEqual([f.loop.jobs.get('child-0').supersededBy, f.loop.jobs.get('child-0').dismissReason], ['child-1', 'Another attempt replaced it.']);
  await assert.rejects(f.service.continue({ id: job.id, how: 'other' }), /no task to continue/, 'a second press starts nothing');

  await f.end('child-1', 'passed'); assert.equal(f.starts[2].title, 'Part two'); assert.doesNotMatch(f.starts[2].criteria, /earlier worker/);
  await f.end('child-2', 'passed'); await f.end('child-3', 'passed');
  assert.equal(job.state, 'accepted'); assert.equal(f.starts.length, 4);
});

test('the list says where each task of the plan stands', async () => {
  const f = fixture(plan(item('one'), item('two'), item('why', { kind: 'question', answer: 'Because.', owns: [] }), item('three'))), waiting = await f.service.create({ text: 'Add a switch.', repo, executionMode: 'serial' });
  const job = f.loop.jobs.get(waiting.id), now = () => progress(f.loop, job);
  assert.equal(now(), undefined, 'nothing runs before the approval');
  await f.service.approve({ id: job.id });
  assert.deepEqual(now(), { one: 'implementing', two: 'waiting', three: 'waiting' });
  await f.end('child-0', 'passed'); f.loop.jobs.get('child-1').state = 'queued';
  assert.deepEqual(now(), { one: 'done', two: 'queued', three: 'waiting' });
  await f.end('child-1', 'needs-you', failedChecks);
  assert.deepEqual(now(), { one: 'done', two: 'stopped', three: 'waiting' });
  await f.service.continue({ id: job.id, how: 'skip' });
  assert.deepEqual(now(), { one: 'done', two: 'skipped', three: 'implementing' });
  await f.end('child-2', 'passed'); assert.deepEqual(now(), { one: 'done', two: 'skipped', three: 'done' });
  const lanes = { ...job, state: 'building', executionMode: 'parallel', dispatchTasks: [{ itemId: 'lanes', taskId: 'lanes' }], plan: plan(item('one'), item('two')) };
  f.loop.jobs.set('lanes', { subtasks: [{ subtaskId: 'one', state: 'merged' }, { subtaskId: 'two', state: 'needs-you' }] });
  assert.deepEqual(progress(f.loop, lanes), { one: 'done', two: 'needs-you' });
});

test('the same worker tries again, or the plan goes on without the part', async () => {
  const f = fixture(plan(item('one'), item('two'))), job = await f.begin();
  await f.end('child-0', 'failed', { error: 'Codex exited with code 1.' });
  assert.equal(job.error, 'Part one: Codex exited with code 1. One more task waits.');
  await f.service.continue({ id: job.id, how: 'same' });
  assert.equal(f.starts[1].title, 'Part one'); assert.equal(f.starts[1].implementer.accountId, 'codex:default');
  await f.end('child-1', 'needs-you', failedChecks);
  await f.service.continue({ id: job.id, how: 'skip' });
  assert.equal(f.starts[2].title, 'Part two'); assert.equal(f.loop.jobs.get('child-1').dismissReason, 'Skipped in its plan.');
  await f.end('child-2', 'passed'); assert.equal(job.state, 'accepted');
  await assert.rejects(f.service.continue({ id: job.id, how: 'same' }), /no task to continue/);
  await assert.rejects(f.service.continue({ id: job.id }), /Choose how/);
});

test('accepting the stopped task lets the plan go on by itself; a closed plan stays closed', async () => {
  for (const closed of [false, true]) {
    const f = fixture(plan(item('one'), item('two'))), job = await f.begin();
    await f.end('child-0', 'needs-you', failedChecks);
    if (closed) job.dismissedAt = NOW;
    await f.end('child-0', 'accepted');
    assert.equal(f.starts.length, closed ? 1 : 2); assert.equal(job.state, closed ? 'needs-you' : 'building');
  }
});

test('the owner agrees to one account, so a change of the offer is shown before anything starts', async () => {
  const f = fixture(plan(item('one'))), job = await f.begin();
  await f.end('child-0', 'needs-you', failedChecks);
  f.used['claude:default'] = 100;
  await assert.rejects(f.service.continue({ id: job.id, how: 'other' }), /Claude is not free any more\. Claude Work can take the task instead\./);
  assert.equal(f.starts.length, 1); assert.equal(job.state, 'needs-you'); assert.equal(job.stopped.other.label, 'Claude Work');
  await f.service.continue({ id: job.id, how: 'other' });
  assert.equal(f.starts[1].implementer.accountId, 'claude:work');
  await f.end('child-1', 'needs-you', failedChecks);
  Object.assign(f.used, { 'codex:default': 100, 'claude:default': 100 });
  await assert.rejects(f.service.continue({ id: job.id, how: 'other' }), /not free any more|No other account is free/);
});

test('an account at its limit between two parts stops the plan at the next part and offers another', async () => {
  const f = fixture(plan(item('one'), item('two'))), job = await f.begin();
  f.used['codex:default'] = 100;
  await f.end('child-0', 'passed');
  assert.equal(f.starts.length, 1); assert.equal(job.stopped.itemId, 'two'); assert.match(job.error, /^Part two: The implementer allowance/);
  await f.service.continue({ id: job.id, how: 'other' });
  assert.equal(f.starts[1].title, 'Part two'); assert.equal(f.starts[1].implementer.accountId, 'claude:default');
  assert.doesNotMatch(f.starts[1].criteria, /earlier worker/, 'nobody worked on it before');
});

test('a design part waits for its concepts and then lets the plan go on', async () => {
  const f = fixture(plan(item('look', { kind: 'design' }), item('two'))), job = await f.begin();
  assert.equal(f.starts.length, 0); assert.equal(job.stopped.kind, 'design'); assert.match(job.error, /^Choose concepts for Part look first\..*One more task waits\.$/);
  await f.service.continue({ id: job.id, how: 'skip' });
  assert.equal(f.starts[0].title, 'Part two');
});

test('a plan that ran while Paddock closed goes on from where it was', async () => {
  for (const [state, title] of [['passed', 'Part two'], ['interrupted', 'Part one']]) {
    const f = fixture(plan(item('one'), item('two'))), job = await f.begin();
    Object.assign(f.loop.jobs.get('child-0'), { state, finishedAt: NOW }); Object.assign(job, { state: 'interrupted', error: 'Paddock closed while this plan ran.' });
    interrupted(job); assert.deepEqual(job.stopped, { kind: 'closed', itemId: 'one', worker: null, other: null });
    await f.service.continue({ id: job.id, how: 'same' });
    assert.equal(f.starts[1].title, title); assert.equal(job.state, 'building');
  }
  // A queued task starts again by itself after a restart. The plan follows it instead of starting a second one.
  const f = fixture(plan(item('one'), item('two'))), job = await f.begin();
  f.loop.jobs.get('child-0').state = 'queued'; job.state = 'interrupted'; interrupted(job);
  await assert.rejects(f.service.continue({ id: job.id, how: 'skip' }), /still running/);
  f.loop.pending.set('child-0', Promise.resolve()); await f.service.continue({ id: job.id, how: 'same' });
  assert.equal(f.starts.length, 1); f.loop.pending.clear(); await f.end('child-0', 'passed'); assert.equal(f.starts[1].title, 'Part two');
  const waiting = { executionMode: 'serial', plan: plan(item('one')), dispatchTasks: [] }; interrupted(waiting); assert.equal(waiting.stopped, undefined, 'a plan nobody approved has nothing to continue');
});

test('a plan loaded after a restart waits at its last task', async t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-restart-')), tasks = path.join(temp, 'tasks'); fs.mkdirSync(tasks);
  const saved = { id: 'plan-1', kind: 'owner-message', title: 'Add a switch.', message: 'Add a switch.', repo, executionMode: 'serial', startedAt: 1, rounds: [], state: 'building', approvedAt: 2, plan: plan(item('one'), item('two')), dispatchTasks: [{ itemId: 'one', taskId: 'child-1' }] };
  fs.writeFileSync(path.join(tasks, 'plan-1.json'), JSON.stringify(saved));
  fs.writeFileSync(path.join(tasks, 'plan-2.json'), JSON.stringify({ ...saved, id: 'plan-2', approvedAt: undefined, state: 'planning', plan: undefined, dispatchTasks: [] }));
  const loop = new TaskLoop(temp, { deferLoad: true, now: () => NOW }); t.after(() => { loop.interruptAll(); fs.rmSync(temp, { recursive: true, force: true }); });
  await loop.loadSavedTasks();
  const job = loop.jobs.get('plan-1');
  assert.deepEqual([job.state, job.error, job.stopped], ['interrupted', 'Paddock closed while this plan ran.', { kind: 'closed', itemId: 'one', worker: null, other: null }]);
  assert.deepEqual(loop.snapshot().find(entry => entry.id === 'plan-1').progress, { one: 'stopped', two: 'waiting' });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(tasks, 'plan-1.json'), 'utf8')).stopped, job.stopped, 'the next restart knows it too');
  assert.equal(loop.jobs.get('plan-2').stopped, undefined, 'an unfinished plan has nothing to continue');
});

test('a worker that changed nothing leaves its part open until someone agrees', async () => {
  const nothing = { diffStat: 'No task changes.', changedFiles: [], rounds: [{ implement: { summary: 'Everything is done.' }, check: { state: 'passed', outcome: 'passed', exitCode: 0 } }] };
  const f = fixture(plan(item('one'), item('two'))), job = await f.begin();
  await f.end('child-0', 'passed', nothing);
  assert.equal(job.state, 'needs-you'); assert.equal(job.error, 'Part one: The worker changed no files. One more task waits.');
  f.loop.changed(f.loop.jobs.get('child-0')); await new Promise(setImmediate);
  assert.equal(job.state, 'needs-you', 'a later refresh of the task does not count as consent');
  await f.service.continue({ id: job.id, how: 'other' });
  assert.equal(f.starts[1].implementer.accountId, 'claude:default'); assert.doesNotMatch(f.starts[1].criteria, /earlier worker/, 'there is nothing in the folder to keep');
  await f.end('child-1', 'passed', nothing); assert.equal(job.state, 'needs-you');
  await f.end('child-1', 'accepted', { acceptedAt: NOW }); assert.equal(f.starts[2].title, 'Part two');
  // A review that approves is enough, and so are the changes of the worker before.
  await f.end('child-2', 'accepted', { ...nothing, acceptedAt: NOW, acceptedBy: 'system' }); assert.equal(job.state, 'needs-you', 'automatic acceptance is not the owner');
  await f.service.continue({ id: job.id, how: 'same' });
  await f.end('child-3', 'passed', { ...nothing, rounds: [{ review: { state: 'done', verdict: 'approve' } }] }); assert.equal(job.state, 'accepted');
  const again = fixture(plan(item('one'))), other = await again.begin();
  await again.end('child-0', 'needs-you', failedChecks); await again.service.continue({ id: other.id, how: 'same' });
  await again.end('child-1', 'passed', nothing); assert.equal(other.state, 'accepted');
});

test('a plan that the owner stopped can go on later', async () => {
  const f = fixture(plan(item('one'), item('two'))), job = await f.begin();
  f.loop.stop = async id => { await f.end(id, 'stopped', { error: 'Stopped. All work was kept.' }); };
  await f.service.stop(job);
  assert.equal(job.state, 'stopped'); assert.deepEqual([job.stopped.kind, job.stopped.itemId], ['closed', 'one']); assert.equal(f.starts.length, 1);
  await f.service.continue({ id: job.id, how: 'same' });
  assert.equal(job.state, 'building'); assert.equal(f.starts[1].title, 'Part one'); assert.match(f.starts[1].criteria, /An earlier worker stopped/);
});

test('real tasks: the second account finishes the part, the plan goes on and one commit base stays', async t => {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-continue-'))), folder = path.join(temp, 'shop'), git = (...args) => execFileSync('git', args, { cwd: folder, encoding: 'utf8', stdio: 'pipe' });
  fs.mkdirSync(folder); git('init', '-q'); git('config', 'user.name', 'Check'); git('config', 'user.email', 'check@example.com');
  fs.writeFileSync(path.join(folder, 'app.js'), 'const a = 1;\n'); git('add', '.'); git('commit', '-qm', 'base');
  const workers = [], accounts = [{ ...account('codex:default', 'Codex'), executable: '/fake/codex.exe' }, { ...account('claude:default', 'Claude'), executable: '/fake/claude.exe' }];
  const spawnProcess = (executable, args, options) => {
    const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.kill = () => child.emit('close', null);
    child.stdin = { on() {}, end(text) { queueMicrotask(() => {
      const reply = result => child.stdout.emit('data', JSON.stringify({ type: 'result', result }) + '\n');
      if (executable === '/fake/codex.exe') { workers.push('codex'); fs.appendFileSync(path.join(options.cwd, 'app.js'), 'const broken = ;\n'); child.stdout.emit('data', '{"type":"item.completed","item":{"type":"agent_message","text":"Done."}}\n{"type":"turn.completed","usage":{}}\n'); return child.emit('close', 0); }
      if (executable === '/fake/claude.exe') { workers.push('claude'); fs.writeFileSync(path.join(options.cwd, 'app.js'), `const a = ${workers.length};\n`); assert.match(text, workers.length === 2 ? /An earlier worker stopped/ : /Part two/); reply('Fixed.'); return child.emit('close', 0); }
      child.emit('close', fs.readFileSync(path.join(options.cwd, 'app.js'), 'utf8').includes('broken') ? 1 : 0);
    }); } };
    return child;
  };
  const pool = [{ accountId: 'codex:default', model: 'gpt-6-luna' }, { accountId: 'claude:default', model: 'haiku' }], routing = { ...defaults, discoverAccounts: false, small: pool, medium: pool, large: pool };
  const loop = new TaskLoop(path.join(temp, 'data'), { candidates: () => accounts, repositories: () => [{ path: folder, label: 'Shop' }], getSettings: () => ({ routing }),
    getLimits: () => accounts.map(({ id }, index) => ({ accountId: id, observedAt: Date.now() - 1000, funding: 'included', windows: [{ key: 'week', usedPercent: 10 + index * 40 }] })), environment: () => ({}), spawnProcess, killProcess: child => child.kill() });
  t.after(async () => { loop.interruptAll(); await Promise.all([...loop.pending.values()]); fs.rmSync(temp, { recursive: true, force: true }); });
  loop.dispatcher.request = async () => ({ text: JSON.stringify(plan(item('one', { owns: ['app.js'] }), item('two', { owns: ['app.js'] }))) });
  const settle = async () => { for (let i = 0; i < 400 && (loop.pending.size || loop.jobs.get(id).state === 'building'); i++) await new Promise(resolve => setTimeout(resolve, 20)); };
  const { id } = await loop.dispatcher.create({ text: 'Add a switch.', repo: folder, executionMode: 'serial', checks: 'node --check app.js' });
  // No reviewer: this test is about the order of the workers.
  for (const sub of loop.jobs.get(id).plan.subtasks) sub.reviewer = null;
  await loop.dispatcher.approve({ id }); await settle();
  const job = loop.jobs.get(id);
  assert.equal(job.state, 'needs-you', job.error); assert.match(job.error, /^Part one: 1 file changed\. Checks failed \(exit 1\)\. One more task waits\.$/);
  assert.equal(job.stopped.other.label, 'Claude');
  await loop.dispatcher.continue({ id, how: 'other' });
  for (const sub of job.plan.subtasks) if (sub.id === 'two') sub.implementer = { accountId: 'claude:default', model: 'haiku' };
  await settle();
  assert.equal(job.state, 'accepted', job.error); assert.deepEqual(workers, ['codex', 'claude', 'claude']);
  assert.equal(fs.readFileSync(path.join(folder, 'app.js'), 'utf8'), 'const a = 3;\n');
  assert.deepEqual([...loop.jobs.values()].filter(task => task.dispatchId && !task.dismissedAt).map(task => task.state), ['passed', 'passed']);
  assert.equal(git('rev-list', '--count', 'HEAD').trim(), '1');
});
