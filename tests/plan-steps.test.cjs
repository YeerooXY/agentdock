'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { MessageDispatcher, messagePrompt } = require('../electron/message-dispatcher.cjs');
const { planStyle, checkParts, routePart, partErrors, partBrief, partGuide, assertPartFits, normalizePlanSteps } = require('../electron/plan-steps.cjs');
const { validatePlan, SplitTasks } = require('../electron/task-plan.cjs');
const { taskGuidance } = require('../electron/task-guidance.cjs');
const { defaults } = require('../electron/task-routing.cjs');
const { initialSettings } = require('../electron/settings.cjs');

const NOW = 1000000, LOCAL = 'opencode:strata';
const local = (extra = {}) => ({ id: LOCAL, provider: 'opencode', label: 'qwen3-coder (local)', installed: true, local: true, readiness: 'ready', available: true, context: 64000, model: 'strata/local', executable: 'opencode', ...extra });
const models = (...ids) => ids.map(id => ({ id, available: true, funding: 'included', observedAt: NOW }));
const claude = { id: 'claude:default', provider: 'claude', label: 'Claude', installed: true, signedIn: true, funding: 'included', available: true, model: 'claude-opus-5-5', models: models('claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5') };
const codex = { id: 'codex:default', provider: 'codex', label: 'Codex', installed: true, signedIn: true, funding: 'included', available: true, models: models('gpt-6.1-terra', 'gpt-6-luna') };
const item = (id, extra = {}) => ({ id, title: id, criteria: 'The switch is saved.', kind: 'build', size: 'small', owns: [`src/${id}.js`], dependsOn: [], images: [], read: ['src/example.js'], steps: [`In src/${id}.js, export save(value).`, 'Call save("on").'], ...extra });
const plan = (...subtasks) => ({ contracts: 'Export save(value).', subtasks });

function repository(t, files = {}) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-steps-')); t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  fs.mkdirSync(path.join(folder, 'src'));
  for (const [name, size] of Object.entries({ 'src/example.js': 1000, 'src/one.js': 2000, 'src/two.js': 2000, ...files })) fs.writeFileSync(path.join(folder, name), 'x'.repeat(size));
  return folder;
}
function fixture(t, answers, { candidates = [local(), claude, codex], settings = {}, files, git } = {}) {
  const repo = repository(t, files), loop = new EventEmitter(), starts = [], requests = [], queue = [answers].flat();
  Object.assign(loop, {
    jobs: new Map(), pending: new Map(), now: () => NOW, repositories: () => [{ path: repo, label: 'Shop' }], candidates: () => candidates, git,
    getSettings: () => ({ routing: { ...defaults, small: [], medium: [], large: [] }, planSteps: 'auto', ...settings }),
    getLimits: () => [claude.id, codex.id].map(accountId => ({ accountId, observedAt: NOW, funding: 'included', windows: [{ key: 'week', usedPercent: 20 }] })),
    assignment: raw => { const found = candidates.find(choice => choice.id === raw?.accountId); if (!found) throw Error('Missing account'); return { accountId: found.id, provider: found.provider, label: found.label, model: raw.model, funding: found.local ? 'local' : 'included' }; },
    changed: job => { loop.emit('changed', { id: job.id }); return true; }, view: job => structuredClone(job),
    start: async (args, { dispatch }) => { const job = { ...args, id: 'child-' + starts.length, state: 'implementing', dispatchId: dispatch.parent.id }; starts.push(args); loop.jobs.set(job.id, job); dispatch.parent.dispatchTasks.push({ itemId: dispatch.itemId, taskId: job.id }); return job; }
  });
  const service = loop.dispatcher = new MessageDispatcher(loop, { request: async (job, step, prompt) => {
    requests.push({ step: { ...step }, prompt });
    const answer = queue.length > 1 ? queue.shift() : queue[0];
    if (answer instanceof Error) throw answer;
    return { text: typeof answer === 'string' ? answer : JSON.stringify(answer), usage: { inputTokens: 10, outputTokens: 20 } };
  } });
  return { loop, service, starts, requests, repo, args: { text: 'Add a switch.', repo, executionMode: 'serial', accountId: claude.id } };
}

test('plans are written in steps while the model on this PC takes tasks, or by the owner’s choice', () => {
  const loop = (candidates, settings = {}) => ({ candidates: () => candidates, now: () => NOW, getSettings: () => ({ routing: defaults, ...settings }) });
  const ready = planStyle(loop([local(), claude]));
  assert.equal(ready.steps, true);
  assert.deepEqual(ready.local, { id: LOCAL, name: 'qwen3-coder (local)', context: 64000, sizes: ['small'] });
  assert.equal(ready.room, 52500, '15,000 tokens of files at 64K');
  assert.equal(planStyle(loop([local({ context: 262144 })])).room, 140000, 'a big context is not filled up');
  for (const candidates of [[claude], [local({ readiness: 'offline', available: false }), claude]]) assert.deepEqual([planStyle(loop(candidates)).steps, planStyle(loop(candidates)).local], [false, null]);
  assert.equal(planStyle(loop([local()], { routing: { ...defaults, localTasks: 'none' } })).steps, false, 'the model takes no tasks');
  assert.deepEqual(planStyle(loop([local()], { routing: { ...defaults, localTasks: 'medium' } })).local.sizes, ['small', 'medium']);
  assert.equal(planStyle(loop([claude], { planSteps: 'always' })).steps, true);
  const never = planStyle(loop([local()], { planSteps: 'never' }));
  assert.equal(never.steps, false); assert.equal(never.local.id, LOCAL, 'its size limit still counts');
  assert.equal(normalizePlanSteps('sometimes'), 'auto');
  assert.equal(initialSettings({}, os.tmpdir(), {}).planSteps, 'auto');
});

test('the planner learns the limits of the small model only when plans are written in steps', () => {
  const plain = messagePrompt('Add a switch.', []);
  assert.doesNotMatch(plain, /"steps"/); assert.match(plain, /estimate likely files/);
  const steps = messagePrompt('Add a switch.', [], { steps: true, local: { name: 'qwen3-coder (local)', context: 64000 }, room: 52500 }, 'npm test');
  assert.match(steps, /qwen3-coder \(local\), a model with 64K of context/); assert.match(steps, /at most 51 KB together/);
  assert.match(steps, /`npm test` runs after each one/); assert.match(steps, /"read":\["relative\/file"\],"steps":\["one instruction"\]/);
  assert.doesNotMatch(steps, /estimate likely files/);
});

test('read and steps are optional, checked and kept in a plan', () => {
  const base = { id: 'one', title: 'one', criteria: 'Done.', owns: ['src/one.js'], dependsOn: [], size: 'small', kind: 'build' };
  assert.deepEqual(validatePlan({ contracts: '', subtasks: [{ ...base, read: ['src/example.js'], steps: [' Do it. '] }] }, { ownerMessage: true }).plan.subtasks[0].steps, ['Do it.']);
  assert.equal('steps' in validatePlan({ contracts: '', subtasks: [{ ...base, read: [], steps: [] }] }, { ownerMessage: true }).plan.subtasks[0], false);
  for (const wrong of [{ read: 'src/one.js' }, { read: ['../secret'] }, { read: ['src/**'] }, { steps: [''] }, { steps: Array(13).fill('Do it.') }, { steps: ['x'.repeat(801)] }]) {
    assert.equal(partErrors(wrong).length, 1, JSON.stringify(wrong).slice(0, 60));
    assert.match(validatePlan({ contracts: '', subtasks: [{ ...base, ...wrong }] }, { ownerMessage: true }).errors.join(), /Subtask 1: (?:read|steps) must list/);
  }
  assert.equal(partBrief({ read: ['a.js'], steps: ['First.', 'Second.'] }), 'Read these files first:\na.js\n\nDo these steps in order:\n1. First.\n2. Second.');
  assert.equal(partBrief(), '');
});

test('parts are measured on disk and every problem names its item', async t => {
  const folder = repository(t, { 'src/big.js': 60000 }), style = { steps: true, local: { id: LOCAL, name: 'qwen3-coder' }, room: 52500 };
  const check = (...subtasks) => checkParts(folder, subtasks, style);
  const good = await check(item('one'), item('new', { owns: ['src/new.js'], read: ['src/one.js'] }), item('after', { owns: ['src/two.js'], read: ['src/new.js'] }));
  assert.deepEqual(good.problems, [], 'an item may read a file that an earlier item creates');
  assert.deepEqual(good.parts.get('one'), { bytes: 3000, room: 52500, fits: true, measured: true });
  const bad = await check(item('one', { owns: ['src/**'], read: ['src/missing.js'], steps: undefined }), item('big', { owns: ['src/big.js'] }));
  assert.deepEqual(bad.problems, ['one: name exact files instead of src/**.', 'one: src/missing.js does not exist.', 'one: add 2 to 8 steps.', 'big: its files have about 60 KB and the limit is 51 KB. Split it or rate it higher.']);
  assert.deepEqual([bad.parts.get('one').measured, bad.parts.get('one').fits, bad.parts.get('big').fits], [false, false, false]);
  // Larger items may stay open, and questions and designs are not measured.
  const other = await check(item('wide', { size: 'medium', owns: ['src/**'], steps: undefined }), item('why', { kind: 'question', owns: [] }), item('look', { kind: 'design', owns: ['src/**'] }));
  assert.deepEqual(other.problems, []); assert.deepEqual([...other.parts.keys()], ['wide']);
  assert.equal((await checkParts(folder, [item('one')], { steps: false, local: null, room: 1 })).parts.size, 0);
});

test('a part that is too large for the model on this PC goes to another account, or stays with a warning', () => {
  const model = { id: LOCAL, name: 'qwen3-coder' }, large = { bytes: 100000, room: 52500, fits: false };
  const route = (...accounts) => (eligible = () => true) => { const found = accounts.find(accountId => eligible({ accountId })); return { implementer: found ? { accountId: found } : null, reviewer: null, reasons: found ? [`Small task. ${found}.`] : [], warnings: [] }; };
  assert.equal(routePart(route(LOCAL, codex.id), { ...large, fits: true }, model).implementer.accountId, LOCAL);
  const moved = routePart(route(LOCAL, codex.id), large, model);
  assert.equal(moved.implementer.accountId, codex.id); assert.match(moved.reasons[0], /about 98 KB and qwen3-coder can take 51 KB at once, so another account does it/);
  assert.match(routePart(route(LOCAL, codex.id), { ...large, bytes: 10 }, model).reasons[0], /names no exact files and steps for qwen3-coder, so another account does it/);
  const kept = routePart(route(LOCAL), large, model);
  assert.equal(kept.implementer.accountId, LOCAL); assert.match(kept.warnings[0], /No other account is free, so the result may be incomplete/);
});

test('a plan in steps is written by a stronger model and hands each part its files and steps', async t => {
  const f = fixture(t, plan(item('one'), item('two', { dependsOn: ['one'] })), { git: async (_repo, args) => args.at(-1) === 'paddock.checks' ? 'npm test\n' : '' });
  const job = await f.service.create(f.args);
  assert.equal(job.state, 'plan-ready'); assert.equal(f.requests.length, 1);
  assert.deepEqual([f.requests[0].step.accountId, f.requests[0].step.model], [claude.id, 'claude-sonnet-5-5'], 'the middle tier of the console’s account reads the code');
  assert.equal(job.timeLimitMinutes, 10); assert.equal(job.checks, 'npm test');
  const [first] = job.plan.subtasks;
  assert.deepEqual([first.implementer.accountId, first.implementer.label, first.part.fits], [LOCAL, 'qwen3-coder (local)', true]);
  await f.service.approve({ id: job.id });
  assert.deepEqual(f.starts[0].steps, item('one').steps); assert.deepEqual(f.starts[0].read, ['src/example.js']);
  assert.match(f.starts[0].criteria, /Files to change: src\/one\.js/); assert.equal(f.starts[0].checks, 'npm test');
});

test('one correction with the exact problems replaces a plan the small model cannot carry out', async t => {
  const vague = plan(item('one', { owns: ['src/**'], steps: undefined })), f = fixture(t, [vague, plan(item('one'))]);
  const job = await f.service.create(f.args);
  assert.equal(job.state, 'plan-ready'); assert.equal(f.requests.length, 2);
  assert.match(f.requests[1].prompt, /Correct these problems[\s\S]*- one: name exact files instead of src\/\*\*\.\n- one: add 2 to 8 steps\./);
  assert.match(f.requests[1].prompt, /Your previous answer:\n\{/);
  assert.deepEqual(job.plan.subtasks[0].owns, ['src/one.js']);
  assert.deepEqual([job.rounds[0].implement.state, job.rounds[0].repair.state, job.rounds[0].repair.usage.inputTokens], ['done', 'done', 10]);

  const invalid = fixture(t, ['Sure, here is the plan.', plan(item('one'))]);
  assert.equal((await invalid.service.create(invalid.args)).state, 'plan-ready', 'an unreadable answer is corrected too');
  for (const second of ['Still no JSON.', Error('The provider stopped.')]) {
    const kept = fixture(t, [vague, second]), result = await kept.service.create(kept.args);
    assert.equal(result.state, 'plan-ready', 'a usable first plan stays'); assert.deepEqual(result.plan.subtasks[0].owns, ['src/**']);
    assert.notEqual(result.plan.subtasks[0].implementer.accountId, LOCAL, 'an unclear part is not for the small model');
  }
  const lost = fixture(t, ['No JSON.', 'No JSON either.']), failed = await lost.service.create(lost.args);
  assert.equal(failed.state, 'failed'); assert.match(failed.error, /invalid JSON/); assert.equal(lost.requests.length, 2);
});

test('without a model on this PC the lightest model plans once, without steps', async t => {
  const f = fixture(t, plan(item('one', { owns: ['src/**'], steps: undefined })), { candidates: [claude, codex] }), job = await f.service.create(f.args);
  assert.equal(f.requests.length, 1); assert.equal(f.requests[0].step.model, 'claude-haiku-5-5');
  assert.doesNotMatch(f.requests[0].prompt, /"steps"/); assert.equal(job.timeLimitMinutes, 5); assert.equal(job.plan.subtasks[0].part, undefined);
});

test('large parts and parts with pictures do not go to the model on this PC', async t => {
  const f = fixture(t, plan(item('big', { owns: ['src/big.js'], size: 'small' })), { files: { 'src/big.js': 90000 } }), job = await f.service.create(f.args);
  assert.notEqual(job.plan.subtasks[0].implementer.accountId, LOCAL);
  assert.match(job.plan.subtasks[0].assignmentReason, /can take 51 KB at once, so another account does it/);
  const picture = path.join(f.repo, 'screen.png'); fs.writeFileSync(picture, 'picture');
  const seen = fixture(t, plan(item('one', { images: [picture] })));
  const withPicture = await seen.service.create({ ...seen.args, images: [picture] });
  assert.equal(withPicture.plan.subtasks[0].implementer.accountId, codex.id, 'only Codex looks at attached pictures');
});

test('a split task gets the same limits, one correction and measured parts', async t => {
  const repo = repository(t, { 'src/big.js': 90000 }), prompts = [], answers = [
    { contracts: 'Export save(value).', subtasks: [{ ...item('one', { owns: ['src/**'], steps: undefined }), difficulty: 1, complexity: 1 }, { ...item('two'), difficulty: 1, complexity: 2 }] },
    { contracts: 'Export save(value).', subtasks: [{ ...item('one'), difficulty: 1, complexity: 1 }, { ...item('two', { owns: ['src/big.js'] }), difficulty: 1, complexity: 2 }] }];
  const candidates = [local(), codex], loop = { now: () => NOW, candidates: () => candidates, getSettings: () => ({ routing: { ...defaults, small: [], medium: [], large: [] } }), getLimits: () => [], changed() {}, record: async () => {},
    assignment: raw => ({ ...raw, label: candidates.find(choice => choice.id === raw.accountId).label }), finish: async (job, state, error) => Object.assign(job, { state, error }),
    provider: async (_job, _step, prompt) => { prompts.push(prompt); return { text: '```json\n' + JSON.stringify(answers.shift()) + '\n```' }; } };
  const job = { id: 'job', title: 'Add a switch', criteria: 'It is saved.', checks: 'npm test', workFolder: repo, state: 'planning', planner: {}, planReviewer: null };
  await new SplitTasks(loop).plan(job);
  assert.equal(job.state, 'plan-ready'); assert.equal(prompts.length, 2);
  assert.match(prompts[0], /difficulty and complexity of 1 or 2 is small/); assert.match(prompts[1], /one: name exact files instead of src\/\*\*/);
  assert.deepEqual(job.subtasks.map(sub => sub.implementer.accountId), [LOCAL, codex.id]);
  assert.deepEqual(job.subtasks[0].steps, item('one').steps); assert.match(job.subtasks[1].assignmentReason, /another account does it/);
});

test('agents learn how to write a part and cannot give the local model files it cannot take', async t => {
  const folder = repository(t, { 'src/big.js': 90000 }), style = { local: { id: LOCAL, name: 'qwen3-coder', context: 64000, sizes: ['small'] }, room: 52500 };
  const guide = partGuide(style);
  assert.deepEqual([guide.accountId, guide.maxFileKB, guide.contextTokens, guide.takes], [LOCAL, 51, 64000, ['small']]); assert.match(guide.writeParts, /at most 3 files/);
  assert.equal(partGuide({ local: null, room: 1 }), null);
  await assertPartFits(folder, { owns: ['src/one.js', 'src/new.js'], read: ['src/example.js'] }, style);
  await assert.rejects(assertPartFits(folder, { owns: ['src/big.js'] }, style), /about 88 KB and qwen3-coder can take 51 KB at once\. Split the task/);
  await assert.rejects(assertPartFits(folder, { owns: ['src/one.js'], read: ['src/gone.js'] }, style), /src\/gone\.js does not exist/);
  await assertPartFits(folder, { owns: ['src/big.js'] }, { local: null });
});

test('the model on this PC gets the owner’s rules without the long references', () => {
  const config = { instructions: 'Keep replies short.', guideIds: ['web-design'] }, job = { title: 'Add a switch to the desktop app dashboard' };
  const full = taskGuidance(config, job, {}, { name: 'Shop' }, { skills: 'SKILL TEXT' }), short = taskGuidance(config, job, {}, { name: 'Shop' }, { skills: 'SKILL TEXT', small: true });
  assert.match(full, /SKILL TEXT/); assert.match(full, /Website reference/);
  assert.match(short, /Keep replies short\./); assert.match(short, /Shop/); assert.doesNotMatch(short, /SKILL TEXT|Website reference/);
  assert.ok(short.length < full.length / 4);
});
