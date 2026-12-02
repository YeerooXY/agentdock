'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { Workbench } = require('../electron/workbench.cjs');
const { Turns } = require('../electron/turns.cjs');
const { SharedHub } = require('../electron/shared.cjs');
const { Projects } = require('../electron/projects.cjs');
const { DOCK_TOOLS } = require('../electron/tool-contract.cjs');
const { TaskLoop } = require('../electron/task-loop.cjs');
const { prepareAntigravityWorkerMcp } = require('../electron/cli-launch.cjs');

function fixture(t) {
  const parent = fs.realpathSync(os.tmpdir()), root = fs.mkdtempSync(path.join(parent, 'paddock-context-revision-'));
  t.after(() => { assert.equal(path.dirname(fs.realpathSync(root)), parent); fs.rmSync(root, { recursive: true, force: true }); });
  const session = { id: 'owner', consoleKey: 'chat', launchId: 'launch-1', provider: 'codex', cwd: root, alive: true };
  const wb = new Workbench(root, {}, { nativeImage: {} }, { getSessions: () => ({ items: new Map([[session.id, session]]) }), getProject: () => root, onChange() {} });
  wb.turns = new Turns({ getSession: () => session });
  wb.projects = new Projects(root);
  const project = wb.projects.save({ name: 'Fixture', goals: 'Implement the requested feature', folders: [{ path: root }] });
  session.projectId = project.id;
  const hub = new SharedHub(root, { list: () => [] }, { workbench: wb });
  const context = async args => {
    const text = (await hub.invoke('dock_context', args || {}, session.id)).content[0].text;
    return { text, ...JSON.parse(text.split('\n')[0]) };
  };
  return { root, session, wb, hub, project, context };
}

test('Antigravity task launch can call configured MCP tools while its bridge grant is active', async t => {
  const { root, project, hub } = fixture(t);
  await hub.start();
  t.after(() => hub.close());
  const job = { id: 'task', projectId: project.id, title: 'Research timing', workFolder: root, state: 'implementing' };
  const step = { accountId: 'antigravity:default', provider: 'antigravity', label: 'Antigravity' };
  const connection = { id: 'fixture', name: 'Fixture tool', type: 'stdio', enabled: true, policy: { access: 'allowed', dailyBudget: 1 } };
  const tools = [{ name: 'observe', inputSchema: { type: 'object', additionalProperties: false } }];
  hub.config.connections = [connection];
  let calls = 0;
  hub.connect = async () => ({ tools, client: { callTool: async () => {
    calls++;
    return { content: [{ type: 'text', text: 'Observed timing' }] };
  } } });
  let request;
  const loop = new TaskLoop(root, {
    candidates: () => [{ id: step.accountId, executable: 'agy.exe' }],
    grantWorkerTools: (job, running) => hub.grantWorker(job, running),
  });
  loop.process = async (_job, launch, { environment, brief }) => {
    const { permissions } = JSON.parse(launch.args[launch.args.indexOf('--settings') + 1]);
    assert.ok(permissions.allow.includes('mcp(paddock/*)'));
    assert.ok(!permissions.deny.includes('mcp(*)'));
    assert.ok(permissions.deny.includes('command(*)'));
    assert.match(brief, /use Paddock dock_tools/);
    assert.ok(!launch.args.some(arg => arg.includes(environment.PADDOCK_BRIDGE_TOKEN)));
    request = (name, args = {}) => fetch(environment.PADDOCK_BRIDGE_URL, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + environment.PADDOCK_BRIDGE_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, arguments: args }),
    });
    const invoke = async (...args) => (await request(...args)).json();
    const context = await invoke('dock_context', { includeProject: true });
    assert.equal(JSON.parse(context.content[0].text.split('\n')[0]).projectId, project.id);
    const discovery = await invoke('dock_tools', { tool: 'fixture/observe' });
    assert.equal(JSON.parse(discovery.content[0].text)[0].name, 'fixture/observe');
    const management = await invoke('dock_call', { tool: 'dock/start_task' });
    assert.equal(management.isError, true);
    const call = () => invoke('dock_call', { tool: 'fixture/observe' });
    connection.policy.access = 'ask';
    hub.confirm = async () => false;
    assert.match((await call()).content[0].text, /declined/);
    connection.policy.access = 'allowed';
    assert.equal((await call()).content[0].text, 'Observed timing');
    assert.match((await call()).content[0].text, /budget/);
    connection.enabled = false;
    assert.match((await call()).content[0].text, /unavailable/);
    assert.equal(calls, 1);
    return { code: 0, native: { complete: true, text: 'Finished.' } };
  };
  assert.equal((await loop.providerTurn(job, step, 'Inspect timing', false)).summary, 'Finished.');
  assert.equal((await request('dock_tools')).status, 403);
});

test('Antigravity worker setup uses the existing managed bridge and rejects a workspace override', t => {
  const { root } = fixture(t);
  const home = path.join(root, 'home');
  const runtime = { node: process.execPath, tools: path.join(root, 'agent-tools.cjs') };
  const { file } = prepareAntigravityWorkerMcp(root, runtime, home);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).mcpServers.paddock, {
    command: runtime.node, args: [runtime.tools],
  });
  const override = path.join(root, '.agents', 'mcp_config.json');
  fs.mkdirSync(path.dirname(override));
  fs.writeFileSync(override, JSON.stringify({ mcpServers: { paddock: { command: 'custom' } } }));
  assert.throws(() => prepareAntigravityWorkerMcp(root, runtime, home), /workspace defines/);
});

test('caller revision omits unchanged instructions without starting a tracked turn', async t => {
  const f = fixture(t), first = await f.context({ includeProject: true });
  assert.equal(f.wb.turns.active.size, 0);
  assert.equal(first.unchanged, false); assert.equal(first.projectContextIncluded, true);
  assert.match(first.text, /Paddock shared instructions|Project details/);
  const second = await f.context({ includeProject: true, sinceContextRevision: first.contextRevision });
  assert.equal(second.unchanged, true); assert.deepEqual(second.contextRevision, first.contextRevision);
  assert.doesNotMatch(second.text, /Paddock shared instructions|Project details/);
  assert.ok(second.text.length < first.text.length / 4, `${second.text.length}/${first.text.length}`);
  assert.equal(f.wb.turns.active.size, 0);
  assert.doesNotMatch(second.text, /Current turnId|finish_turn/);
});

test('missing and obsolete receipts resend context independently for each caller', async t => {
  const f = fixture(t), first = await f.context();
  assert.equal((await f.context({ sinceContextRevision: first.contextRevision })).unchanged, true);
  assert.equal((await f.context()).unchanged, false, 'another caller has not acknowledged these instructions');
  f.hub.config.instructions += '\nKeep the existing file names.';
  const changed = await f.context({ sinceContextRevision: first.contextRevision });
  assert.equal(changed.unchanged, false); assert.match(changed.text, /Keep the existing file names/);
  assert.equal((await f.context({ sinceContextRevision: first.contextRevision })).unchanged, false);
  assert.equal((await f.context({ sinceContextRevision: changed.contextRevision })).unchanged, true);
});

test('launch, project, folder and profile identities invalidate context receipts', async t => {
  const f = fixture(t), first = await f.context();
  for (const [field, value] of [['launchId', 'launch-2'], ['consoleKey', 'another-chat'], ['cwd', os.tmpdir()], ['playtimeDataDir', os.tmpdir()], ['projectId', null]]) {
    const previous = f.session[field]; f.session[field] = value;
    assert.equal((await f.context({ sinceContextRevision: first.contextRevision })).unchanged, false, field);
    f.session[field] = previous;
  }
});

test('one context call supplies project details while preserving user approval', async t => {
  const f = fixture(t);
  f.wb.projects.get(f.project.id).decisions = [{ text: 'PROPOSED_ONLY', status: 'proposed' }];
  const plain = await f.context();
  const full = await f.context({ includeProject: true, sinceContextRevision: plain.contextRevision });
  assert.equal(full.unchanged, true); assert.equal(full.projectUnchanged, false); assert.equal(full.projectContextIncluded, true);
  assert.doesNotMatch(full.text, /PROPOSED_ONLY/);
  assert.equal(f.wb.projects.get(f.project.id).decisions[0].status, 'proposed');
});

test('folder configuration updates context while retired progress stays private', async t => {
  const f = fixture(t), first = await f.context({includeProject:true});
  const project = f.wb.projects.get(f.project.id);
  project.folders.push({path:f.root,label:'Additional folder'});
  project.goals='OLD_GOALS'; project.plan={scope:'OLD_SCOPE'}; project.lastProgress={summary:'OLD_PROGRESS'};
  const changed = await f.context({includeProject:true,sinceContextRevision:first.contextRevision});
  assert.equal(changed.projectUnchanged,false);assert.match(changed.text,/Additional folder/);assert.doesNotMatch(changed.text,/OLD_GOALS|OLD_SCOPE|OLD_PROGRESS|lastOutcome/);
});

test('permission and optional shared-policy changes invalidate receipts', async t => {
  const f = fixture(t);
  f.hub.config.connections = [{ id: 'fixture', name: 'Fixture', enabled: true, type: 'stdio', policy: { access: 'allowed', dailyBudget: null } }];
  const first = await f.context();
  f.hub.config.connections[0].policy.access = 'ask';
  const permission = await f.context({ sinceContextRevision: first.contextRevision });
  assert.equal(permission.unchanged, false); assert.match(permission.text, /ask first/);
  const original = f.hub.fullSummary.bind(f.hub);
  f.hub.fullSummary = () => original() + '\nChanged optional preview policy.';
  assert.equal((await f.context({ sinceContextRevision: permission.contextRevision })).unchanged, false);
});

test('live study state is always refreshed without repeating static course instructions', async t => {
  const f = fixture(t); let tick = 0;
  f.hub.studyContextSnapshot = () => ({ instructions: '\nCOURSE_RULES', state: {
    courseId: 'cpp', readAt: String(++tick), timer: { status: 'available', remainingMs: 5000 - tick },
    reflections: { status: 'available', recent: [{ text: 'Reflection ' + tick }] }
  } });
  const first = await f.context(), second = await f.context({ sinceContextRevision: first.contextRevision });
  assert.equal(second.unchanged, true); assert.doesNotMatch(second.text, /COURSE_RULES/);
  assert.match(second.text, /"remainingMs":4998/); assert.match(second.text, /Reflection 2/);
  f.hub.studyContextSnapshot = () => ({ instructions: '\nCOURSE_RULES', state: { reflections: { status: 'unavailable', recent: [] }, timer: { status: 'stale' } } });
  const unavailable = await f.context({ sinceContextRevision: first.contextRevision });
  assert.equal(unavailable.unchanged, true); assert.match(unavailable.text, /unavailable/); assert.match(unavailable.text, /stale/);
  assert.doesNotMatch(unavailable.text, /Reflection [12]|remainingMs/);
});

test('invalid receipt options fail before starting tracked work and schema exposes the contract', async t => {
  const f = fixture(t);
  for (const args of [{ sinceContextRevision: 'bad' }, { sinceContextRevision: 'a'.repeat(64), detail: 'study' }, { includeProject: 'yes' }, { includeProject: true, detail: 'project' }]) {
    await assert.rejects(f.context(args), /sinceContextRevision|includeProject/);
    assert.equal(f.wb.turns.active.size, 0);
  }
  const schema = DOCK_TOOLS.find(tool => tool.name === 'dock_context').inputSchema;
  assert.equal(schema.properties.sinceContextRevision.properties.instructions.pattern, '^[a-f0-9]{64}$');
  assert.equal(schema.properties.includeProject.type, 'boolean');
  const description = DOCK_TOOLS.find(tool => tool.name === 'dock_context').description;
  assert.doesNotMatch(description, /finish_turn/);
  assert.doesNotMatch(f.hub.summary(), /finish_turn|project_progress|save_result/);
});
