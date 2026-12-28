'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { SharedHub } = require('../electron/shared.cjs');
const { SetupRequests } = require('../electron/setup-requests.cjs');
const { Workbench } = require('../electron/workbench.cjs');
const { searchTools } = require('../electron/tool-search.cjs');

test('agents discover REA before setup, by name and ID, without starting a provider', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-discovery-'));
  let ready = false;
  const hub = new SharedHub(root, { list: () => [] }, { integrations: { snapshot: () => [{ id: 'rea', available: true, ready }] } });
  t.after(async () => { await hub.close(); fs.rmSync(root, { recursive: true, force: true }); });
  hub.connect = () => { throw Error('Discovery must not launch an unconnected provider'); };
  const discover = async args => { const result = JSON.parse((await hub.invoke('dock_tools', args)).content[0].text); return Array.isArray(result) ? result : result.tools; };
  assert.match(hub.summary(), /Reverse Engineer Anything \(rea\)/);
  assert.match(hub.summary(), /Before reporting a tool missing, check dock\/setup_status/);
  assert.deepEqual(await discover({}), []);
  for (const args of [{ connection: 'rea' }, { connection: 'Reverse Engineer Anything' }, { connection: 'REA' }, { tool: 'rea/unknown' }]) {
    const notice = (await discover(args)).find(x => x.connection === 'rea');
    assert.equal(notice.state, 'setup-required');
    assert.equal(notice.setup, 'Tools → Reverse Engineer Anything');
    assert.equal(notice.inputSchema, undefined);
    assert.equal(notice.name, undefined);
  }
  const setup = new SetupRequests(root, { getHub: () => hub, getAgents: () => [] });
  assert.equal(setup.status().integrations.find(x => x.id === 'rea').ready, false);
  ready = true;
  assert.equal((await discover({ connection: 'rea' }))[0].state, 'ready-to-connect');
  assert.equal(setup.status().integrations.find(x => x.id === 'rea').ready, true);
  hub.config.connections = [{ id: 'rea', enabled: false }];
  const disabled = (await discover({ connection: 'rea' }))[0];
  assert.equal(disabled.state, 'disabled');
  assert.match(disabled.error, /disabled/);
  await assert.rejects(hub.invoke('dock_call', { tool: 'rea/unknown', arguments: {} }), /Tool connection is unavailable/);
});

test('connected tool discovery returns real schemas and retains connection failures', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-discovery-'));
  const hub = new SharedHub(root, { list: () => [] });
  t.after(async () => { await hub.close(); fs.rmSync(root, { recursive: true, force: true }); });
  assert.equal(hub.builtinTools().find(x => x.id === 'rea').ready, null);
  hub.config.connections = [{ id: 'rea', enabled: true }];
  hub.connect = async () => ({ tools: [{ name: 'inspect', inputSchema: { type: 'object' } }] });
  const result = JSON.parse((await hub.invoke('dock_tools', { connection: 'Reverse Engineer Anything' })).content[0].text);
  assert.deepEqual(result.tools.map(x => x.name), ['rea/inspect']);
  assert.equal(result.tools[0].inputSchema, undefined);
  const exact = JSON.parse((await hub.invoke('dock_tools', { tool: 'rea/inspect' })).content[0].text);
  assert.deepEqual(exact[0].inputSchema, { type: 'object' });
  hub.connect = async () => { throw Error('Provider unavailable'); };
  const failed = JSON.parse((await hub.invoke('dock_tools', { connection: 'rea' })).content[0].text);
  assert.equal(failed.tools[0].connection, 'rea');
  assert.match(failed.tools[0].error, /Provider unavailable/);
});

test('default discovery fetches missing counts once and summarizes integrations without dumping catalogs', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-discovery-'));
  const hub = new SharedHub(root, { list: () => [] });
  t.after(async () => { await hub.close(); fs.rmSync(root, { recursive: true, force: true }); });
  hub.config.connections = [
    { id: 'rea', name: 'Reverse Engineer Anything', integration: 'rea', enabled: true },
    { id: 'upscayl-local', name: 'Upscayl (local)', description: 'Enlarge local images.\nLong details stay out of discovery.', enabled: true },
    { id: 'meshy', name: 'Meshy', enabled: false },
  ];
  let connects = 0;
  hub.connect = async connection => {
    assert.equal(connection.id, 'upscayl-local'); connects++;
    hub.status.set(connection.id, { ok: true, count: 2 });
    return { tools: [{ name: 'models' }, { name: 'upscale_image' }] };
  };
  hub.status.set('rea', { ok: true, count: 207, at: Date.now() });
  const overview = JSON.parse((await hub.invoke('dock_tools')).content[0].text);
  assert.deepEqual(overview.map(item => item.connection), ['rea', 'upscayl-local']);
  assert.match(overview[0].description, /Inspect existing apps/);
  assert.equal(overview[1].description, 'Enlarge local images.');
  assert.equal(overview[0].toolCount, 207);
  assert.equal(overview[1].toolCount, 2);
  await hub.invoke('dock_tools'); assert.equal(connects, 1);
  assert.doesNotMatch(JSON.stringify(overview), /inputSchema|Long details|inspect_native/);
  assert.ok(JSON.stringify(overview).length < 1000);
});

test('compact descriptions stop at sentences or whole words and exact schemas retain full descriptions', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-discovery-'));
  const hub = new SharedHub(root, { list: () => [] });
  t.after(async () => { await hub.close(); fs.rmSync(root, { recursive: true, force: true }); });
  const description = 'Generate a model. Once the user approves the selected model, generate a refined asset with the configured provider settings and account permissions.';
  hub.config.connections = [{ id: 'meshy', name: 'Meshy', enabled: true }];
  hub.connect = async () => ({ tools: [
    { name: 'generate', description, inputSchema: { type: 'object' } },
    { name: 'long', description: 'Generate '.repeat(20), inputSchema: { type: 'object' } },
    { name: 'sentence', description: 'Generate '.repeat(16) + 'once the user approves. Further details follow.', inputSchema: { type: 'object' } },
  ] });
  const compact = JSON.parse((await hub.invoke('dock_tools', { connection: 'meshy' })).content[0].text);
  assert.equal(compact.tools[0].description, 'Generate a model.');
  assert.match(compact.tools[1].description, /Generate…$/);
  assert.ok(compact.tools[1].description.length <= 120);
  assert.equal(compact.tools[2].description, 'Generate '.repeat(16) + 'once the user approves.');
  const exact = JSON.parse((await hub.invoke('dock_tools', { tool: 'meshy/generate' })).content[0].text);
  assert.equal(exact[0].description, description);
});

test('connection search returns matching names and individual lookup returns the exact schema', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-discovery-'));
  const hub = new SharedHub(root, { list: () => [] });
  t.after(async () => { await hub.close(); fs.rmSync(root, { recursive: true, force: true }); });
  hub.config.connections = [{ id: 'rea', name: 'Reverse Engineer Anything', enabled: true }];
  const schema = { type: 'object', properties: { target: { type: 'string' } }, required: ['target'] };
  hub.connect = async () => ({ tools: [
    { name: 'inspect_android_package', description: 'Inspect an APK.', inputSchema: schema },
    { name: 'inspect_native_api', description: 'Inspect a native API.', inputSchema: schema },
  ] });
  const matches = JSON.parse((await hub.invoke('dock_tools', { connection: 'Reverse Engineer Anything', query: 'inspect android' })).content[0].text);
  assert.deepEqual(matches.tools.map(item => item.name), ['rea/inspect_android_package']);
  assert.equal(matches.tools[0].inputSchema, undefined);
  const exact = JSON.parse((await hub.invoke('dock_tools', { tool: matches.tools[0].name })).content[0].text);
  assert.deepEqual(exact[0].inputSchema, schema);
  await assert.rejects(hub.invoke('dock_tools', { offset: 20 }), /Choose a connection or a search/);
});

test('large connection catalogs are paged and searchable without losing tool schemas', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-discovery-'));
  const hub = new SharedHub(root, { list: () => [] });
  t.after(async () => { await hub.close(); fs.rmSync(root, { recursive: true, force: true }); });
  hub.config.connections = [{ id: 'rea', name: 'REA', enabled: true }];
  const tools = Array.from({ length: 207 }, (_, i) => ({ name: `inspect_${i}`, description: `Inspect target ${i}.`, inputSchema: { type: 'object' } }));
  hub.connect = async () => ({ tools });
  const first = JSON.parse((await hub.invoke('dock_tools', { connection: 'rea' })).content[0].text);
  assert.equal(first.total, 207); assert.equal(first.tools.length, 20); assert.equal(first.nextOffset, 20);
  assert.ok(JSON.stringify(first).length < 4000);
  const second = JSON.parse((await hub.invoke('dock_tools', { connection: 'rea', offset: first.nextOffset })).content[0].text);
  assert.equal(second.tools[0].name, 'rea/inspect_20');
  const last = JSON.parse((await hub.invoke('dock_tools', { connection: 'rea', offset: 200 })).content[0].text);
  assert.equal(last.tools.length, 7); assert.equal(last.nextOffset, undefined);
  const search = JSON.parse((await hub.invoke('dock_tools', { connection: 'rea', query: 'target 206' })).content[0].text);
  assert.equal(search.total, 1); assert.equal(search.tools[0].name, 'rea/inspect_206');
});

const consoleTools = () => Object.assign(Object.create(Workbench.prototype), {
  getSessions: () => ({ items: new Map([['console', { id: 'console', alive: true }]]) }), knowledgeAccess: { enabled: () => false } });

test('everyday words find the tool that does it', () => {
  const tools = consoleTools().tools('console');
  const first = query => searchTools(tools, query).found.slice(0, 5).map(tool => tool.name);
  for (const query of ['recover', 'restore', 'undo', 'revert a file']) assert.equal(first(query)[0], 'dock/recover_task_file', query);
  assert.match(tools.find(tool => tool.name === 'dock/recover_task_file').description, /^Copy a file .+ into a separate local recovery folder/, 'the answer says that it copies');
  for (const [query, name] of [['upload a picture to the chat', 'show_preview'], ['cancel task', 'stop_task'], ['start a subagent', 'start_task'],
    ['how much quota is left', 'task_candidates'], ['open a new console', 'console_open']]) assert.equal(first(query)[0], `dock/${name}`, query);
  assert.ok(first('review a screenshot').includes('dock/screens_review'));
  assert.ok(first('save an api key').includes('dock/request_secret'));
  assert.deepEqual(searchTools(tools, 'quantum'), { found: [], partial: false });
  assert.equal(searchTools(tools, 'save an api key').partial, true);
  assert.deepEqual(searchTools(tools, '...').found, []);
});

test('a search without a connection goes through all of them and names those that fail', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-discovery-'));
  const integrations = { snapshot: () => [{ id: 'blender', available: true, ready: false }], resolve: item => item };
  const hub = new SharedHub(root, { list: () => [] }, { integrations });
  t.after(async () => { await hub.close(); fs.rmSync(root, { recursive: true, force: true }); });
  hub.config.connections = [{ id: 'upscayl-local', name: 'Upscayl', enabled: true }, { id: 'broken', name: 'Broken', enabled: true }, { id: 'off', name: 'Off', enabled: false }];
  let waiting = 0, together = 0;
  hub.connect = async connection => {
    together = Math.max(together, ++waiting); await new Promise(resolve => setImmediate(resolve)); waiting--;
    if (connection.id === 'broken') throw Error('Server did not start');
    return { tools: [{ name: 'models', description: 'List the installed models.' }, { name: 'upscale_image', description: 'Upscale one image.', inputSchema: { type: 'object' } }] };
  };
  hub.workbench = consoleTools();
  const search = async (args, owner = 'console') => JSON.parse((await hub.invoke('dock_tools', args, owner)).content[0].text);
  hub.isLaunchCurrent = () => true;
  const pictures = await search({ query: 'enlarge a picture' });
  assert.equal(pictures.connection, undefined); assert.equal(pictures.note, undefined);
  assert.equal(pictures.tools[0].name, 'upscayl-local/upscale_image'); assert.equal(pictures.tools[0].inputSchema, undefined);
  assert.deepEqual(pictures.tools.at(-1), { connection: 'broken', error: 'Server did not start' });
  assert.equal(together, 2, 'connections start at the same time');
  assert.equal((await search({ query: 'undo' })).tools[0].name, 'dock/recover_task_file');
  const offered = (await search({ query: 'blender' })).tools.find(item => item.connection === 'blender');
  assert.equal(offered.state, 'setup-required'); assert.match(offered.nextStep, /not a callable tool/);
  assert.ok(!(await search({ query: 'enlarge' })).tools.some(item => item.connection === 'blender'), 'unrelated tools are not advertised');
  assert.match((await search({ query: 'undo the last render' })).note, /closest/);
  hub.launchCurrent = () => true;
  const worker = await search({ query: 'undo' }, { sessionId: 'task', launchId: 'l', worker: { id: 'task' } });
  assert.ok(!worker.tools.some(tool => tool.name?.startsWith('dock/')), 'a task worker cannot call Paddock\'s own tools');
});

test('only an exact lookup returns the form of a tool', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-discovery-'));
  const hub = new SharedHub(root, { list: () => [] });
  t.after(async () => { await hub.close(); fs.rmSync(root, { recursive: true, force: true }); });
  hub.workbench = consoleTools(); hub.isLaunchCurrent = () => true;
  const ask = async args => (await hub.invoke('dock_tools', args, 'console')).content[0].text;
  for (const args of [{}, { connection: 'dock' }, { connection: 'dock', offset: 20 }, { connection: 'dock', query: 'start task' }, { query: 'start task' }]) assert.doesNotMatch(await ask(args), /inputSchema|implementer":/, JSON.stringify(args));
  assert.match(await ask({ connection: 'dock', query: 'start task' }), /dock\/start_task/);
  assert.equal(JSON.parse(await ask({ tool: 'dock/start_task' }))[0].inputSchema.properties.implementer.type, 'object');
});
