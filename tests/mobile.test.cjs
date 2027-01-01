'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const https = require('node:https');
const net = require('node:net');
const crypto = require('node:crypto');
const { EventEmitter, once } = require('node:events');
const { gunzipSync } = require('node:zlib');
const { WebSocket } = require('ws');
const { MobileCompanion } = require('../electron/mobile.cjs');
const { AccountProfiles } = require('../electron/account-profiles.cjs');
const { Results } = require('../electron/results.cjs');
const { AlertEvents } = require('../electron/alerts.cjs');
const { PromptLibrary } = require('../electron/prompt-library.cjs');
const { isTailscale } = require('../electron/mobile-address.cjs');
const { TerminalStream } = require('../electron/mobile-stream.cjs');
const safe = (() => { const key = crypto.randomBytes(32); return { isEncryptionAvailable: () => true, encryptString(value) { const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key, iv); const encrypted = Buffer.concat([cipher.update(value), cipher.final()]); return Buffer.concat([iv, cipher.getAuthTag(), encrypted]); }, decryptString(buffer) { const d = crypto.createDecipheriv('aes-256-gcm', key, buffer.subarray(0, 12)); d.setAuthTag(buffer.subarray(12, 28)); return Buffer.concat([d.update(buffer.subarray(28)), d.final()]).toString(); } }; })();
// CI machines have no Tailscale adapter; loopback stands in for this PC's 100.x address.
const loopbackTailnet = ip => ip === '127.0.0.1' || isTailscale(ip);
async function fixture(t, { withPrompts = false } = {}) {
  // These clients connect only to loopback. Keep the fixture independent of
  // physical adapters and environments that cannot enumerate host networks.
  t.mock.method(os, 'networkInterfaces', () => ({ loopback: [{ address: '127.0.0.1', family: 'IPv4', internal: true }] }));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dock-mobile-'));
  const sessions = new EventEmitter(); sessions.items = new Map(); sessions.list = () => [...sessions.items.values()]; sessions.writes = []; sessions.write = (id, data) => sessions.writes.push({ id, data }); sessions.acknowledge = id => { sessions.items.get(id).state = 'open'; sessions.emit('changed'); };
  for (let i = 1; i <= 9; i++) sessions.items.set('console-' + i, { id: 'console-' + i, name: 'Console ' + i, alive: true, state: 'ready', cols: 80, rows: 24, slot: i, sequence: 0, buffer: 'Hello ' + i, provider: 'shell' });
  const results = new Results(root, { trash: file => fs.promises.rm(file, { recursive: true, force: true }) }), alerts = new AlertEvents();
  const prompts = withPrompts ? new PromptLibrary(root) : undefined;
  const m = new MobileCompanion(root, safe, { sessions, results, alerts, prompts, getDefaults: () => ({}), getUsage: () => ({ limits: [], summary: {} }), testMode: true, isTailnet: loopbackTailnet });
  const reserve = net.createServer(); await new Promise(r => reserve.listen(0, '127.0.0.1', r)); const port = reserve.address().port; await new Promise(r => reserve.close(r));
  await m.configure({ enabled: true, host: '127.0.0.1', port });
  t.after(async () => { await m.stop(); fs.rmSync(root, { recursive: true, force: true }); });
  const request = (route, auth, body = {}, headers = {}) => new Promise((resolve, reject) => { const req = https.request({ hostname: '127.0.0.1', port, path: route, method: 'POST', agent: false, rejectUnauthorized: false, headers: { Authorization: 'Bearer ' + auth, ...headers } }, res => { let text = ''; res.on('data', x => text += x); res.on('end', () => resolve({ status: res.statusCode, data: JSON.parse(text) })); }); req.on('error', reject); req.end(JSON.stringify(body)); });
  const code = (await m.invite()).code, invite = JSON.parse(Buffer.from(code.slice(10), 'base64url'));
  const begin = (secret = invite.secret, key = crypto.randomBytes(32).toString('base64url'), name = 'Test phone') => request('/v1/pair', secret, { name, approval: true, requestKey: key }).then(r => ({ ...r, key }));
  const pair = async () => { const pending = await begin(); assert.equal(pending.status, 202); m.decidePairing({ id: pending.data.id, allow: true }); return request('/v1/pair/status', pending.key, { id: pending.data.id }); };
  return { m, sessions, results, alerts, root, port, invite, request, begin, pair };
}
function client(f, auth) {
  const ws = new WebSocket(`wss://127.0.0.1:${f.port}/v1/events`, { rejectUnauthorized: false, headers: { Authorization: 'Bearer ' + auth } });
  const messages = [], signal = new EventEmitter();
  ws.on('message', (data, binary) => { const m = JSON.parse(binary ? gunzipSync(data).toString() : data.toString()); messages.push(m); signal.emit('message', m); });
  async function wait(filter) {
    const found = messages.find(filter); if (found) return found;
    return new Promise((resolve, reject) => { const timer = setTimeout(() => { signal.off('message', check); reject(Error('Mobile message timeout')); }, 3000); function check(m) { if (filter(m)) { clearTimeout(timer); signal.off('message', check); resolve(m); } } signal.on('message', check); });
  }
  const call = async (method, payload) => { const id = crypto.randomUUID(); ws.send(JSON.stringify({ id, method, payload })); const message = await wait(m => m.type === 'reply' && m.id === id); if (message.error) throw Error(message.error); return message.value; };
  return { ws, wait, messages, call };
}

test('turn usage is capability gated', async t => {
  const f = await fixture(t), paired = await f.pair(), c = client(f, paired.data.token);
  t.after(() => c.ws.terminate()); await once(c.ws, 'open');
  assert.ok(!(await c.call('state')).capabilities.includes('usage.turns'));
  await assert.rejects(c.call('usage.turns'), /unavailable/);
  f.m.getUsageTurns = () => [];
  assert.ok((await c.call('state')).capabilities.includes('usage.turns'));
  assert.deepEqual(await c.call('usage.turns'), { turns: [], before: null, projects: [] });
});

test('main turn callback merges log and API records and resolves API project names through the RPC', async t => {
  const f = await fixture(t), paired = await f.pair(), c = client(f, paired.data.token);
  t.after(() => c.ws.terminate()); await once(c.ws, 'open');
  const { apiMessages } = require('../electron/message-usage.cjs');
  const messageUsage = { items: [{ id: 'log-turn', at: 100, projectId: 'p', model: '', provider: 'codex', source: 'Codex log' }] };
  const ledger = [
    { id: 'request-1', messageId: 'api-turn', at: 200, projectId: 'p', model: 'API model', provider: 'openai', usage: { input: 15, output: 2, cached: 3 }, status: 'completed' },
    { id: 'request-2', messageId: 'api-turn', at: 201, projectId: 'p', model: 'API model', provider: 'openai', usage: { input: 5, output: 4, cached: 1 }, status: 'completed' },
  ];
  assert.equal(apiMessages(ledger)[0].projectName, undefined);
  // Evaluate the actual injected callback without launching Electron or accounts.
  const main = fs.readFileSync(path.join(__dirname, '../electron/main.cjs'), 'utf8');
  const callback = main.match(/getUsageTurns:\s*(\(\)\s*=>[\s\S]*?), refreshUsage:/);
  assert.ok(callback, 'Main must provide the turn records callback');
  f.m.getUsageTurns = require('node:vm').runInNewContext(`(${callback[1]})`, { messageUsage, ledger, apiMessages });
  f.sessions.projects = { list: () => [{ id: 'p', name: 'Project', color: '#89b4ff' }] };
  const page = await c.call('usage.turns', { projectId: 'p' });
  assert.deepEqual(page.projects, [{ id: 'p', name: 'Project', color: '#89b4ff' }]);
  assert.deepEqual(page.turns.map(row => row.id), ['api-turn', 'log-turn']);
  assert.equal(page.turns[0].projectName, 'Project');
  assert.equal(page.turns[0].source, 'Dock API');
  assert.deepEqual(page.turns[0].usage, { input: 20, output: 6, cached: 4 });
  assert.equal(page.turns[1].model, null);
  messageUsage.items.push({ id: 'later-log', at: 300, projectId: 'p' });
  assert.equal((await c.call('usage.turns')).turns[0].id, 'later-log');
});

test('turn reasons are bounded display strings and blank model labels are missing', () => {
  const { turnPage } = require('../electron/mobile-usage.cjs');
  const page = turnPage([{ id: 'turn', at: 1, model: '  ', quota: [
    { minutes: 300, reason: 'x'.repeat(100) },
    { minutes: 10080, reason: { prompt: 'SECRET' } },
  ] }], []);
  assert.equal(page.turns[0].model, null);
  assert.equal(page.turns[0].quota[0].reason, 'x'.repeat(80));
  assert.equal(page.turns[0].quota[1].reason, '');
  assert.doesNotMatch(JSON.stringify(page), /SECRET|prompt/);
});

test('turn usage filters projects, paginates tied timestamps and bounds page size', async t => {
  const f = await fixture(t), paired = await f.pair(), c = client(f, paired.data.token);
  t.after(() => c.ws.terminate()); await once(c.ws, 'open');
  const records = Array.from({ length: 205 }, (_, index) => ({
    id: String(index).padStart(3, '0'), at: 1000 + Math.floor(index / 2),
    projectId: index % 3 === 0 ? null : index % 3 === 1 ? 'a' : 'b',
    projectName: index % 3 === 1 ? 'Alpha' : 'Beta',
  }));
  f.m.getUsageTurns = () => records;
  assert.equal((await c.call('usage.turns')).turns.length, 50);
  assert.equal((await c.call('usage.turns', { limit: 999 })).turns.length, 200);
  const all = [], payload = { limit: 7, projectId: 'a' };
  do {
    const page = await c.call('usage.turns', payload);
    all.push(...page.turns); payload.before = page.before;
  } while (payload.before);
  assert.deepEqual(all.map(r => r.id), records.filter(r => r.projectId === 'a').reverse().map(r => r.id));
  assert.equal(new Set(all.map(r => r.id)).size, all.length);
  assert.ok((await c.call('usage.turns', { projectId: 'unassigned' })).turns.every(r => r.projectId === null));
  assert.deepEqual((await c.call('usage.turns', { projectId: 'missing' })).turns, []);
  for (const invalid of [{ limit: 0 }, { limit: 1.5 }, { projectId: {} }, { before: 'bad' }]) {
    await assert.rejects(c.call('usage.turns', invalid), /Invalid/);
  }
  assert.deepEqual(f.sessions.writes, []);
});

test('turn usage copies only display fields including nested tokens and quota', async t => {
  const f = await fixture(t), paired = await f.pair(), c = client(f, paired.data.token);
  t.after(() => c.ws.terminate()); await once(c.ws, 'open');
  f.sessions.projects = { list: () => [{ id: 'p', name: 'Project', folders: ['/private'], credentials: 'SECRET' }] };
  f.m.getUsageTurns = () => [{
    id: 'turn', at: 123, consoleName: 'Console', projectId: 'p', projectName: 'Old name', provider: 'codex', model: 'model', source: 'Codex log',
    prompt: 'PRIVATE PROMPT', path: '/private', credentials: 'SECRET',
    usage: { input: 12000, output: null, cached: 0, prompt: 'PRIVATE PROMPT' },
    quota: [{ minutes: 300, changePercent: 3, prompt: 'PRIVATE PROMPT' }, { minutes: 10080, changePercent: null, reason: 'Window reset' }],
  }, { id: 'api', at: 122, source: 'Dock API', quota: [], usage: null }];
  const page = await c.call('usage.turns');
  assert.deepEqual(Object.keys(page.turns[0]).sort(), ['id', 'at', 'consoleName', 'projectId', 'projectName', 'provider', 'model', 'source', 'usage', 'quota'].sort());
  assert.deepEqual(page.turns[0].usage, { input: 12000, output: null, cached: 0 });
  assert.deepEqual(page.turns[0].quota, [
    { minutes: 300, changePercent: 3, reason: '', scope: 'account', attribution: 'estimate' },
    { minutes: 10080, changePercent: null, reason: 'Window reset', scope: 'account', attribution: 'estimate' },
  ]);
  assert.equal(page.turns[0].projectName, 'Project');
  assert.equal(page.turns[1].source, 'Dock API');
  assert.deepEqual(page.turns[1].usage, { input: null, output: null, cached: null });
  assert.deepEqual(page.projects, [{ id: 'p', name: 'Project' }]);
  assert.doesNotMatch(JSON.stringify(page), /PRIVATE|SECRET|private|prompt|credentials|folders/);
});

test('projects read RPCs advertise support, exclude archives and expose only summary fields', async t => {
  const f = await fixture(t), paired = await f.pair(), c = client(f, paired.data.token);
  t.after(() => c.ws.terminate()); await once(c.ws, 'open');
  const { Projects } = require('../electron/projects.cjs');
  const store = new Projects(f.root);
  store.items = [
    { id: 'project', name: 'Phone', color: '#89b4ff', status: 'active', goals: 'g'.repeat(2100), nextStep: 'Read plans', lastActiveAt: 123,
      milestones: [{ text: 'Overview', acceptance: 'Cards visible', done: true }, { text: 'Detail', done: false }],
      folders: [{ path: f.root }], credentials: 'SECRET', vault: { key: 'PRIVATE' }, files: '/outside/private' },
    { id: 'archive', name: 'Archived', status: 'archived', milestones: [] },
  ];
  f.sessions.projects = store;
  Object.assign(f.sessions.items.get('console-1'), { projectId: 'project' });
  Object.assign(f.sessions.items.get('console-2'), { projectId: 'project', alive: false });
  Object.assign(f.sessions.items.get('console-3'), { projectId: 'project', dismissed: true });
  assert.ok((await c.call('state')).capabilities.includes('projects.read'));
  assert.deepEqual(await c.call('projects.list'), [{
    id: 'project', name: 'Phone', color: '#89b4ff', status: 'active', consoles: [{ id: 'console-1', name: 'Console 1' }],
  }]);
  // A store without normalized colors exercises the mobile fallback as well.
  t.mock.method(store, 'list', () => store.items);
  delete store.items[0].color;
  const detail = await c.call('projects.detail', { id: 'project' });
  assert.equal(detail.color, '#89b4ff');
  assert.deepEqual(detail.consoles, [{ id: 'console-1', name: 'Console 1' }]);
  assert.equal(store.get('project').lastOpenedAt, undefined);
  await c.call('projects.detail', { id: 'project', opened: true });
  assert.ok(Number.isFinite(store.get('project').lastOpenedAt));
  assert.deepEqual(f.sessions.writes, []);
});

test('project detail hides legacy planning, progress and private stored fields', async t => {
  const f=await fixture(t),paired=await f.pair(),c=client(f,paired.data.token);t.after(()=>c.ws.terminate());await once(c.ws,'open');
  const {Projects}=require('../electron/projects.cjs'),store=new Projects(f.root);
  store.items=[{id:'project',name:'Phone',status:'active',folders:[{path:f.root}],notes:'PRIVATE_NOTES',goals:'PRIVATE_GOALS',nextStep:'PRIVATE_NEXT',lastProgress:{summary:'PRIVATE_PROGRESS'},plan:{references:[{value:'/outside/private'}]},milestones:[]}];f.sessions.projects=store;
  const before=JSON.stringify(store.items),detail=await c.call('projects.detail',{id:'project'});
  assert.equal(detail.name,'Phone');assert.doesNotMatch(JSON.stringify(detail),/PRIVATE|outside|goals|nextStep|notes|milestones|decisions|lastProgress|plan/);assert.equal(JSON.stringify(store.items),before);
});

test('projects read rejects unknown, archived and invalid ids and gates unsupported stores', async t => {
  const f = await fixture(t), paired = await f.pair(), c = client(f, paired.data.token);
  t.after(() => c.ws.terminate()); await once(c.ws, 'open');
  for (const store of [undefined, { list: () => [] }]) {
    f.sessions.projects = store;
    assert.ok(!(await c.call('state')).capabilities.includes('projects.read'));
    await assert.rejects(c.call('projects.list'), /does not support Projects/);
    await assert.rejects(c.call('projects.detail', { id: 'unknown' }), /does not support Projects/);
  }
  const { Projects } = require('../electron/projects.cjs');
  f.sessions.projects = new Projects(f.root);
  f.sessions.projects.items = [{ id: 'archive', status: 'archived', milestones: [] }];
  for (const id of ['unknown', 'archive', null, {}, 42]) {
    await assert.rejects(c.call('projects.detail', { id }), /Project not found or archived/);
  }
  await assert.rejects(c.call('projects.detail'), /Project not found or archived/);
  assert.deepEqual(f.sessions.writes, []);
});

test('code reader is read-only, bounded, local and restricted to console roots', async t => {
  const f = await fixture(t), paired = await f.pair(), c = client(f, paired.data.token);
  t.after(() => c.ws.terminate()); await once(c.ws, 'open');
  const folder = path.join(f.root, 'project');
  fs.mkdirSync(path.join(folder, 'src'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'src', 'hello.js'), 'first\nsecond\n');
  fs.writeFileSync(path.join(folder, '.env'), 'PRIVATE=hidden');
  fs.writeFileSync(path.join(folder, 'large.txt'), Buffer.alloc(256 * 1024 + 1, 'x'));
  fs.writeFileSync(path.join(folder, 'binary.dat'), Buffer.from([65, 0, 66]));
  fs.writeFileSync(path.join(folder, 'private.txt'), '-----BEGIN RSA PRIVATE KEY-----');
  const session = f.sessions.items.get('console-1'); session.cwd = folder;
  assert.ok((await c.call('state')).capabilities.includes('code.read'));
  await c.call('subscribe', { id: session.id });
  const call = (method, file) => c.call(method, { consoleId: session.id, path: file });
  const listing = await call('code.list', '');
  assert.equal(listing.entries[0].name, 'src');
  assert.equal(listing.entries[0].directory, true);
  assert.ok(!listing.entries.some(x => x.name === '.env'));
  const nested = await call('code.list', listing.entries[0].path);
  const read = await call('code.read', nested.entries[0].path);
  assert.equal(read.path, 'src/hello.js');
  assert.equal(read.folder, folder);
  assert.equal(read.text, 'first\nsecond\n');
  assert.equal(read.lines, 3);
  assert.equal(read.size, 13);
  for (const method of ['code.list', 'code.read']) {
    for (const traversal of ['../outside', 'src/../hello.js', '..\\outside', path.join(f.root, 'outside')]) {
      await assert.rejects(call(method, traversal), /inside this project/);
    }
  }
  for (const [file, reason] of [['.env', /excluded/], ['private.txt', /no code preview/], ['binary.dat', /no code preview/], ['large.txt', /256 KB/]]) {
    const value = await call('code.read', file);
    assert.equal(value.text, null); assert.equal(value.lines, 0); assert.match(value.omitted, reason);
  }
  assert.equal((await call('code.read', 'large.txt')).size, 256 * 1024 + 1);
  session.remote = true;
  for (const method of ['code.list', 'code.read']) await assert.rejects(call(method, ''), /local console/);
  session.remote = false; session.remoteHostId = 'ssh';
  await assert.rejects(call('code.read', 'src/hello.js'), /local console/);
  assert.deepEqual(f.sessions.writes, []);
  assert.equal(fs.readFileSync(path.join(folder, '.env'), 'utf8'), 'PRIVATE=hidden');
});

test('code reader lists only its project folders and retains the explorer entry cap', async t => {
  const f = await fixture(t), paired = await f.pair(), c = client(f, paired.data.token);
  t.after(() => c.ws.terminate()); await once(c.ws, 'open');
  const folders = ['a', 'b', 'other'].map(name => path.join(f.root, name));
  for (const folder of folders) fs.mkdirSync(folder);
  for (let i = 0; i < 501; i++) fs.writeFileSync(path.join(folders[0], `${i}.txt`), 'x');
  const session = f.sessions.items.get('console-1');
  session.cwd = folders[0]; session.projectId = 'project';
  f.sessions.projects = { list: () => [{ id: 'project', folders: folders.slice(0, 2).map(path => ({ path })) }] };
  f.sessions.items.get('console-2').cwd = folders[2];
  await c.call('subscribe', { id: session.id });
  const call = value => c.call('code.list', { consoleId: session.id, path: value });
  assert.deepEqual((await call('')).entries.map(x => x.path), folders.slice(0, 2));
  const list = await call(folders[0]);
  assert.equal(list.entries.length, 500); assert.equal(list.truncated, true);
  await assert.rejects(call(folders[2]), /inside this project/);
});

test('phone refresh starts the common account refresh and polling reads its progress', async t => {
  const f = await fixture(t), paired = await f.pair(), c = client(f, paired.data.token);
  t.after(() => c.ws.terminate()); await once(c.ws, 'open');
  let calls = 0, refreshing = false, finish;
  f.m.refreshUsage = () => { calls++; refreshing = true; return new Promise(resolve => { finish = () => { refreshing = false; resolve(); }; }); };
  f.m.getUsage = () => ({ refreshing, usageChecks: [{ accountId: 'claude:default', status: refreshing ? 'refreshing' : 'current' }] });
  assert.equal((await c.call('usage', { refresh: true })).refreshing, true);
  assert.equal((await c.call('usage', {})).usageChecks[0].status, 'refreshing');
  assert.equal(calls, 1); finish();
  assert.equal((await c.call('usage', {})).usageChecks[0].status, 'current');
});

test('live completion alerts reach paired phones without a stored inbox', async t => {
  const f = await fixture(t), paired = await f.pair(), c = client(f, paired.data.token);
  t.after(() => c.ws.terminate());
  await once(c.ws, 'open');
  await c.wait(x => x.type === 'state');
  const alert = f.alerts.send({ title: 'Review ready', kind: 'ready', sessionId: 'console-1', key: 'completed-turn' });
  f.alerts.send({ title: 'Duplicate', key: 'completed-turn' });
  const delivered = await c.wait(x => x.type === 'state' && x.state.alerts.some(a => a.id === alert.id));
  assert.deepEqual(delivered.state.alerts, [{ id: alert.id, title: 'Review ready', message: '', kind: 'ready', at: alert.at, sessionId: 'console-1' }]);
  assert.equal(fs.existsSync(path.join(f.root, 'inbox.json')), false);
  await c.call('acknowledge', { id: 'console-1' });
  assert.equal(f.sessions.items.get('console-1').state, 'open');
  for (let i = 0; i < 60; i++) f.alerts.send({ title: 'Completion ' + i });
  assert.equal(f.m.publicState().alerts.length, 50);
  assert.equal(f.m.publicState().alerts.at(-1).title, 'Completion 59');
});

test('paired phones receive confirmed agent settings and configuration names without credentials', async t => {
  const f = await fixture(t), paired = (await f.pair()).data, c = client(f, paired.token);
  t.after(() => c.ws.terminate()); await once(c.ws, 'open');
  const session = f.sessions.items.get('console-1');
  Object.assign(session, { provider: 'codex', providerSessionId: 'chat-one', model: '6.1 Sol', modelId: 'gpt-6.1-sol', effort: 'medium', settingsAt: 1234 });
  f.m.getModels = async () => [{ id: 'gpt-6.1-sol', name: '6.1 Sol', efforts: ['medium', 'max'], defaultEffort: 'medium' }];
  f.m.getSettings = () => ({ shared: { profiles: [{ id: 'api', name: 'API', url: 'private endpoint', keyId: 'key' }], connections: [{ id: 'tool', name: 'Tool', command: 'private command', envKeys: { TOKEN: 'key' }, enabled: true }], instructions: 'Shared instructions' }, keys: [{ id: 'key', label: 'Key name', value: 'PRIVATE_VALUE', encrypted: 'PRIVATE_ENCRYPTED' }] });
  const snapshot = await c.call('state');
  assert.deepEqual(Object.fromEntries(['providerSessionId', 'model', 'effort', 'settingsAt'].map(key => [key, snapshot.sessions[0][key]])), { providerSessionId: 'chat-one', model: 'gpt-6.1-sol', effort: 'medium', settingsAt: 1234 });
  assert.deepEqual((await c.call('console.models', { provider: 'codex' })).models[0].efforts, ['medium', 'max']);
  const settings = await c.call('settings.summary');
  assert.deepEqual(settings.keys, [{ name: 'Saved keys: 1', protocol: '' }]);
  assert.equal(settings.instructions, 'Shared instructions');
  assert.ok(!/PRIVATE|private endpoint|private command|envKeys/.test(JSON.stringify(settings)));
  assert.deepEqual(f.sessions.writes, [], 'Reading choices never sends console input');
});

test('tools.status advertises and exposes read-only status only when enabled', async t => {
  const f = await fixture(t), paired = await f.pair(), c = client(f, paired.data.token);
  t.after(() => c.ws.terminate()); await once(c.ws, 'open');
  f.m.getSettings = () => ({ shared: { connections: [{ name: 'Tool', enabled: true, status: { ok: true } }] },
    setupRequests: [{ kind: 'tool', consoleName: 'Agent Ada', config: { name: 'Requested tool', command: 'private-command' } }],
    keys: [{ id: 'private-key-id', label: 'Private vault entry' }] });
  assert.ok(!(await c.call('state')).capabilities.includes('tools.status'));
  assert.equal((await c.call('settings.summary')).tools[0].status, undefined);
  f.m.toolsStatus = true;
  assert.ok((await c.call('state')).capabilities.includes('tools.status'));
  const value = await c.call('settings.summary');
  assert.equal(value.tools[0].status, 'Connected');
  assert.equal(value.setupRequests[0].agent, 'Agent Ada');
  assert.deepEqual(value.keys, [{ name: 'Saved keys: 1', protocol: '' }]);
  assert.doesNotMatch(JSON.stringify(value), /private-command|private-key-id|Private vault entry/);
  assert.deepEqual(f.sessions.writes, []);
});

test('saved phone names are independent; remote rename cannot target another phone', async t => {
  const f = await fixture(t);
  f.m.rename({ name: 'Studio PC' });
  const a = (await f.pair()).data;
  assert.equal(a.name, 'Studio PC');
  const invite = JSON.parse(Buffer.from((await f.m.invite()).code.slice(10), 'base64url'));
  const pending = await f.begin(invite.secret, undefined, 'Travel phone');
  f.m.decidePairing({ id: pending.data.id, allow: true });
  const b = (await f.request('/v1/pair/status', pending.key, { id: pending.data.id })).data;
  const first = client(f, a.token), second = client(f, b.token);
  await Promise.all([once(first.ws, 'open'), once(second.ws, 'open')]);
  const identity = f.m.private.identity.cert;
  f.m.rename({ name: 'Work PC' });
  f.m.rename({ id: a.id, name: 'Personal phone' });
  assert.equal(await first.call('ping'), true);
  assert.equal((await second.call('state')).connection.name, 'Work PC');
  assert.equal(f.m.private.identity.cert, identity);
  assert.equal(f.m.private.devices.find(x => x.id === a.id).token, a.token);
  await first.call('device.rename', { id: b.id, name: 'My Pixel' });
  assert.equal(f.m.snapshot().devices.find(x => x.id === a.id).name, 'My Pixel');
  assert.equal(f.m.snapshot().devices.find(x => x.id === b.id).name, 'Travel phone');
  assert.throws(() => f.m.rename({ name: ' ' }), /1 to 64/);
  await assert.rejects(first.call('device.rename', { name: 'x'.repeat(65) }), /1 to 64/);
  await assert.rejects(first.call('device.rename', { name: { toString: 'bad' } }), /name/);
  const persisted = JSON.parse(fs.readFileSync(f.m.file, 'utf8'));
  assert.equal(persisted.name, 'Work PC');
  assert.equal(JSON.parse(safe.decryptString(Buffer.from(persisted.encrypted, 'base64'))).devices.length, 2);
  const close = once(first.ws, 'close'); f.m.revoke(a.id); await close;
  assert.equal(await second.call('ping'), true);
  assert.equal(f.m.snapshot().devices.length, 1);
  second.ws.close();
});

test('mobile launch chooses an installed agent once without changing PC defaults', async t => {
  const f = await fixture(t), paired = (await f.pair()).data;
  const c = client(f, paired.token); await once(c.ws, 'open');
  t.after(() => c.ws.close());
  const defaults = { provider: 'codex', model: 'codex-only-model', cwd: f.root, permissions: 'default' };
  f.m.getDefaults = () => defaults;
  f.sessions.cliSetup = { snapshot: () => [{ id: 'claude', installed: true }] };
  const created = [];
  f.sessions.create = raw => { created.push(raw); return { id: 'new' }; };
  assert.ok((await c.call('state')).capabilities.includes('console.agents'));
  assert.equal((await c.call('console.agents')).agents.find(x => x.id === 'claude').installed, true);
  await c.call('console.create', { name: 'Claude project', agent: 'claude', permissions: 'unrestricted', cwd: 'C:\\Windows', command: 'must not execute' });
  assert.deepEqual(created[0], { ...defaults, provider: 'claude', model: '', command: '', name: 'Claude project' });
  assert.equal(defaults.provider, 'codex');
  assert.equal(defaults.model, 'codex-only-model');
  for (const agent of ['custom', 'missing', '__proto__', { id: 'claude' }]) {
    await assert.rejects(c.call('console.create', { agent }), /installed/);
  }
  assert.equal(created.length, 1);
  await c.call('console.create', { agent: 'shell', command: 'must not execute' });
  assert.deepEqual(created[1], { ...defaults, provider: 'shell', model: '', command: '', name: undefined });
});

test('phone keeps favourites and a new console moves its project to the front', async t => {
  const f = await fixture(t), paired = (await f.pair()).data;
  const c = client(f, paired.token); await once(c.ws, 'open');
  t.after(() => c.ws.close());
  const { Projects } = require('../electron/projects.cjs'), store = new Projects(f.root);
  const picture = 'data:image/png;base64,AAAA';
  store.items = [
    { id: 'new', name: 'New', color: '#89b4ff', status: 'active', folders: [{ path: f.root }], updatedAt: 20 },
    { id: 'old', name: 'Old', color: '#f19cda', status: 'active', folders: [{ path: f.root }], updatedAt: 10, picture },
    { id: 'gone', name: 'Gone', color: '#8bd6b0', status: 'archived', folders: [{ path: f.root }], updatedAt: 5 },
  ];
  f.sessions.projects = store;
  f.sessions.cliSetup = { snapshot: () => [{ id: 'claude', installed: true }] };
  f.m.getDefaults = () => ({ provider: 'claude', cwd: f.root });
  f.sessions.create = () => ({ id: 'made' });
  const listed = async () => (await c.call('console.agents')).projects.map(({ id, starred, openedAt }) => ({ id, starred, openedAt }));
  assert.ok((await c.call('state')).capabilities.includes('projects.star'));
  assert.deepEqual(await listed(), [{ id: 'new', starred: false, openedAt: 20 }, { id: 'old', starred: false, openedAt: 10 }]);
  assert.equal((await c.call('console.agents')).projects[1].picture, picture);
  await c.call('projects.star', { id: 'old', starred: true });
  assert.deepEqual((await listed()).map(x => [x.id, x.starred]), [['new', false], ['old', true]], 'a favourite keeps its date and place');
  assert.equal(new Projects(f.root).get('old').starred, true, 'saved on disk');
  await c.call('projects.star', { id: 'old', starred: false });
  assert.equal((await listed())[1].starred, false);
  for (const payload of [{ id: 'gone', starred: true }, { id: 'missing', starred: true }, { id: 'old', starred: 'yes' }]) await assert.rejects(c.call('projects.star', payload));
  await c.call('console.create', { agent: 'claude', projectId: 'old' });
  assert.equal((await listed())[0].id, 'old');
  await c.call('console.create', { agent: 'claude' });
});

test('phone changes a project picture and row image without moving the project', async t => {
  const f = await fixture(t), paired = (await f.pair()).data;
  const c = client(f, paired.token); await once(c.ws, 'open');
  t.after(() => c.ws.close());
  const { Projects } = require('../electron/projects.cjs'), store = new Projects(f.root);
  store.items = [
    { id: 'new', name: 'New', color: '#89b4ff', status: 'active', folders: [{ path: f.root }], updatedAt: 20 },
    { id: 'old', name: 'Old', color: '#f19cda', status: 'active', folders: [{ path: f.root }], updatedAt: 10 },
  ];
  f.sessions.projects = store;
  f.m.getDefaults = () => ({ provider: 'claude', cwd: f.root });
  const jpeg = (width, height) => {
    const bytes = Buffer.from('ffd8ffe000040000ffc0000b080000000001011100ffd9', 'hex');
    bytes.writeUInt16BE(height, 13); bytes.writeUInt16BE(width, 15);
    return 'data:image/jpeg;base64,' + bytes.toString('base64');
  };
  const png = Buffer.alloc(33); Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(png); png.writeUInt32BE(128, 16); png.writeUInt32BE(128, 20);
  const picture = 'data:image/png;base64,' + png.toString('base64'), banner = jpeg(960, 180);
  assert.ok((await c.call('state')).capabilities.includes('projects.look'));
  await c.call('projects.look', { id: 'old', banner });
  await c.call('projects.look', { id: 'old', picture });
  const listed = (await c.call('console.agents')).projects;
  assert.deepEqual(listed.map(x => x.id), ['new', 'old']);
  assert.equal(listed[1].banner, banner); assert.equal(listed[1].picture, picture);
  assert.equal((await c.call('projects.detail', { id: 'old' })).banner, banner);
  assert.equal(store.list({ pictures: true })[1].banner, undefined, 'the desktop state stays small');
  assert.doesNotMatch(store.summary('old'), /base64/);
  for (const bad of [jpeg(961, 180), jpeg(180, 960), 'data:image/svg+xml;base64,AAAA', 'data:image/jpeg;base64,AAAA', banner + ' ', 7]) await assert.rejects(c.call('projects.look', { id: 'old', banner: bad }), /row image/);
  await assert.rejects(c.call('projects.look', { id: 'missing', banner }));
  await c.call('projects.look', { id: 'old', banner: '' });
  assert.equal(new Projects(f.root).get('old').banner, undefined);
  assert.equal(new Projects(f.root).get('old').picture, picture);
});

test('mobile launch starts an agent with a chosen signed-in account', async t => {
  const f = await fixture(t), paired = (await f.pair()).data;
  const c = client(f, paired.token); await once(c.ws, 'open');
  t.after(() => c.ws.close());
  f.m.getDefaults = () => ({ provider: 'claude', cwd: f.root, permissions: 'default' });
  f.sessions.cliSetup = { snapshot: () => [{ id: 'claude', installed: true }] };
  f.sessions.accounts = { ready: AccountProfiles.prototype.ready, isHidden: () => false, choices: provider => provider !== 'claude' ? [] : [
    { id: 'claude:default', label: 'Main', profile: false },
    { id: 'work', label: 'Work', profile: true, loginCompletedAt: 1 },
    { id: 'pending', label: 'Pending', profile: true },
  ] };
  const created = [];
  f.sessions.create = (raw, options) => { created.push([raw, options]); return { id: 'new' }; };
  const claude = (await c.call('console.agents')).agents.find(x => x.id === 'claude');
  assert.deepEqual(claude.accounts, [{ id: 'claude:default', label: 'Main' }, { id: 'work', label: 'Work' }]);
  await c.call('console.create', { agent: 'claude', accountId: 'work' });
  assert.deepEqual(created[0][1], { accountId: 'work' });
  assert.equal(created[0][0].accountId, undefined);
  await c.call('console.create', { agent: 'claude' });
  assert.equal(created[1][1], undefined);
  for (const accountId of ['pending', 'missing', 7]) await assert.rejects(c.call('console.create', { agent: 'claude', accountId }), /signed-in account/);
  assert.equal(created.length, 2);
});

test('phone manages live console metadata with pinned launch identity', async t => {
  const f = await fixture(t), paired = (await f.pair()).data;
  const c = client(f, paired.token); await once(c.ws, 'open');
  t.after(() => c.ws.terminate());
  const session = f.sessions.items.get('console-1');
  Object.assign(session, { consoleKey: 'stable-console', launchId: 'launch-one', projectId: null });
  const projects = [
    { id: 'game', name: 'Game', color: '#ff0000', status: 'active', folders: [{ path: 'private' }] },
    { id: 'other', name: 'Other', status: 'active' },
    { id: 'old', name: 'Old', status: 'archived' },
  ];
  f.sessions.projects = { list: () => projects, get: id => projects.find(x => x.id === id) };
  const changes = [];
  f.sessions.rename = (id, name) => { changes.push(['rename', id, name]); session.name = name; f.sessions.emit('changed'); };
  f.sessions.assignProject = (id, projectId) => { changes.push(['project', id, projectId]); session.projectId = projectId; f.sessions.emit('changed'); return { ...session }; };
  const snapshot = await c.call('state');
  assert.ok(snapshot.capabilities.includes('console.manage'));
  assert.equal(snapshot.sessions[0].projectId, null);
  assert.deepEqual(snapshot.projects, [{ id: 'game', name: 'Game', color: '#ff0000' }, { id: 'other', name: 'Other' }]);
  const target = { id: session.id, consoleKey: session.consoleKey, launchId: session.launchId };
  await c.call('subscribe', { id: session.id });
  await c.call('console.rename', { ...target, name: ' Review ' });
  assert.equal(session.name, 'Review');
  const renameSession = f.sessions.rename;
  f.sessions.rename = () => { throw new Error('Rename failed.'); };
  await assert.rejects(c.call('console.rename', { ...target, name: 'Must not reach results' }), /Rename failed/);
  f.sessions.rename = renameSession;
  for (const name of ['', '   ', 'x'.repeat(65), 'two\nlines', null, 42]) {
    await assert.rejects(c.call('console.rename', { ...target, name }), /name/);
  }
  await c.call('console.project', { ...target, projectId: 'game' });
  assert.equal((await c.call('state')).sessions[0].projectId, 'game');
  await c.call('console.project', { ...target, projectId: 'other' });
  assert.equal(session.projectId, 'other');
  await c.call('console.project', { ...target, projectId: null });
  assert.equal(session.projectId, null);
  for (const projectId of ['old', 'missing', {}, 1, undefined]) {
    await assert.rejects(c.call('console.project', { ...target, projectId }), /project/);
  }
  const count = changes.length;
  for (const method of ['console.rename', 'console.project']) {
    const payload = { ...target, name: 'Changed', projectId: 'game' };
    for (const stale of [{ consoleKey: 'old' }, { launchId: 'old' }, { consoleKey: null }, { launchId: null }, { id: 'missing' }]) {
      await assert.rejects(c.call(method, { ...payload, ...stale }), /This console changed\. Open its menu again\./);
    }
    for (const changed of [{ alive: false }, { dismissed: true }]) {
      Object.assign(session, changed);
      await assert.rejects(c.call(method, payload), /This console changed/);
      Object.assign(session, { alive: true, dismissed: false });
    }
    await c.call('subscribe', { id: 'console-2' });
    await assert.rejects(c.call(method, payload), /This console changed/);
    await c.call('subscribe', { id: session.id });
  }
  assert.equal(changes.length, count);
  session.remote = { hostId: 'vm' };
  // SSH consoles have a unique process id and console key, with no launch id.
  delete session.launchId;
  const remoteTarget = { ...target, launchId: null };
  await assert.rejects(c.call('console.rename', { ...target, name: 'Stale' }), /This console changed/);
  await c.call('console.rename', { ...remoteTarget, name: 'Remote review' });
  await c.call('console.project', { ...remoteTarget, projectId: 'game' });
  assert.equal(session.name, 'Remote review');
  assert.equal(session.projectId, 'game');
  assert.equal(session.launchId, undefined);
  assert.equal(session.alive, true);
  assert.deepEqual(f.sessions.writes, []);
});

test('closing a mobile console requires the selected target and confirmation', async t => {
  const f = await fixture(t), paired = (await f.pair()).data;
  const c = client(f, paired.token); await once(c.ws, 'open');
  t.after(() => c.ws.close());
  const ended = [];
  f.sessions.end = id => { ended.push(id); f.sessions.items.get(id).dismissed = true; };
  await c.call('subscribe', { id: 'console-1' });
  await assert.rejects(c.call('console.close', { id: 'console-1' }), /Confirm/);
  await assert.rejects(c.call('console.close', { id: 'console-2', confirm: true }), /Confirm/);
  assert.deepEqual(ended, []);
  await c.call('console.close', { id: 'console-1', confirm: true });
  assert.deepEqual(ended, ['console-1']);
  assert.equal((await c.call('state')).sessions.some(x => x.id === 'console-1'), false);
  assert.equal((await c.call('state')).sessions.length, 8);
  await assert.rejects(c.call('console.close', { id: 'console-1', confirm: true }), /Confirm/);
});

test('mobile projects, current models and trusted SSH hosts use saved settings only', async t => {
  const f = await fixture(t), paired = (await f.pair()).data;
  const c = client(f, paired.token); await once(c.ws, 'open'); t.after(() => c.ws.close());
  const project = { id: 'project', name: 'Game', status: 'active', folders: [{ label: 'Source', path: f.root }] };
  const host = { id: 'vm', name: 'Linux', folder: '/home/dev/work', agents: ['claude'] };
  f.sessions.projects = { list: () => [project], get: id => id === project.id ? project : null };
  f.sessions.ssh = { get: id => id === host.id ? host : null, listMobile: () => [host] };
  f.sessions.cliSetup = { snapshot: () => [{ id: 'codex', installed: true }] };
  f.m.getDefaults = () => ({ provider: 'codex', cwd: f.root });
  f.m.getModels = async () => [{ id: 'current-model', name: 'Current model' }];
  const created = []; f.sessions.create = raw => { created.push(raw); return { id: 'new' }; };
  const choices = await c.call('console.agents');
  assert.equal(choices.projects[0].name, 'Game');
  assert.equal(choices.hosts[0].id, 'vm');
  await assert.rejects(c.call('console.create', { projectId: 'unknown' }), /project/);
  await assert.rejects(c.call('console.create', { projectId: 'project', folderIndex: -1 }), /project/);
  await assert.rejects(c.call('console.create', { model: 'arbitrary' }), /Refresh/);
  assert.equal((await c.call('console.models', { provider: 'codex' })).models[0].id, 'current-model');
  await c.call('console.create', { projectId: 'project', model: 'current-model', cwd: '/not-saved' });
  assert.equal(created[0].cwd, f.root); assert.equal(created[0].name, 'Game'); assert.equal(created[0].model, 'current-model');
  await assert.rejects(c.call('console.create', { hostId: 'untrusted' }), /approved/);
  await assert.rejects(c.call('console.create', { hostId: 'vm', agent: 'codex' }), /installed/);
  await c.call('console.create', { hostId: 'vm', agent: 'claude', remoteFolder: '/unapproved', permissions: 'unrestricted' });
  assert.equal(created[1].remoteFolder, host.folder); assert.equal(created[1].permissions, 'default');
  assert.equal(created.length, 2);
});

test('direct alerts and chunked images stay bound to the authenticated phone and console', async t => {
  const f = await fixture(t), paired = (await f.pair()).data;
  const c = client(f, paired.token); await once(c.ws, 'open'); t.after(() => c.ws.close());
  const device = f.m.private.devices.find(x => x.id === paired.id);
  await c.call('alerts.mode', { direct: true, id: 'another-device' });
  assert.equal(device.directAlerts, true);
  await assert.rejects(c.call('alerts.mode', { direct: 'true' }), /mode/);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
  f.sessions.items.get('console-1').cwd = f.root;
  await assert.rejects(c.call('attachment.begin', { id: 'console-1', size: png.length }), /Select/);
  await c.call('subscribe', { id: 'console-1' });
  const upload = await c.call('attachment.begin', { id: 'console-1', size: png.length });
  await c.call('attachment.chunk', { ...upload, offset: 0, data: png.toString('base64') });
  const saved = await c.call('attachment.finish', upload);
  assert.deepEqual(fs.readFileSync(saved.path), png); assert.deepEqual(f.sessions.writes, []);
  const second = await c.call('attachment.begin', { id: 'console-1', size: png.length });
  await c.call('attachment.chunk', { ...second, offset: 0, data: png.toString('base64') });
  await c.call('subscribe', { id: 'console-2' });
  await assert.rejects(c.call('attachment.finish', second), /changed/);
  assert.equal(fs.readdirSync(path.dirname(saved.path)).length, 1);
  await c.call('subscribe', { id: '' });
  assert.equal([...f.m.clients][0].selected, '');
  assert.equal(await c.call('ping'), true);
});

test('mobile file suggestions are bounded to the selected console folder', async t => {
  const f = await fixture(t), paired = (await f.pair()).data;
  const c = client(f, paired.token); await once(c.ws, 'open');
  t.after(() => c.ws.close());
  const work = path.join(f.root, 'work');
  fs.mkdirSync(path.join(work, 'src'), { recursive: true });
  for (const file of ['index.js', 'other.ts', '.env', '.env.local']) fs.writeFileSync(path.join(work, file), 'private content must never be returned');
  fs.writeFileSync(path.join(work, 'src', 'app.js'), 'private content');
  fs.mkdirSync(path.join(work, '.git'));
  fs.symlinkSync(f.root, path.join(work, 'outside'), 'junction');
  f.sessions.items.get('console-1').cwd = work;
  await assert.rejects(c.call('console.files', { id: 'console-1' }), /Select/);
  await c.call('subscribe', { id: 'console-1' });
  const listing = await c.call('console.files', { id: 'console-1' });
  assert.deepEqual(listing.entries.map(x => x.name), ['src', 'index.js', 'other.ts']);
  assert.ok(!JSON.stringify(listing).includes('private content'));
  assert.ok(!JSON.stringify(listing).includes(f.root));
  assert.equal((await c.call('console.files', { id: 'console-1', query: 'index' })).entries.length, 1);
  assert.deepEqual((await c.call('console.files', { id: 'console-1', directory: 'src' })).entries.map(x => x.path), ['src/app.js']);
  for (const directory of ['..', 'src/../..', '/etc', 'C:/Windows', '..\\', '.git', '.env', 'outside']) {
    await assert.rejects(c.call('console.files', { id: 'console-1', directory }), /folder/i);
  }
  await assert.rejects(c.call('console.files', { id: 'console-2' }), /Select/);
});

test('a phone lists the phones of the PC, removes another one and ends its own access', async t => {
  const f = await fixture(t), a = (await f.pair()).data;
  const invite = JSON.parse(Buffer.from((await f.m.invite()).code.slice(10), 'base64url')), pending = await f.begin(invite.secret, undefined, 'Old phone');
  f.m.decidePairing({ id: pending.data.id, allow: true });
  const b = (await f.request('/v1/pair/status', pending.key, { id: pending.data.id })).data;
  const first = client(f, a.token), second = client(f, b.token);
  await Promise.all([once(first.ws, 'open'), once(second.ws, 'open')]);
  const list = await first.call('devices.list');
  assert.deepEqual(list.map(x => [x.id, x.connected, x.own]), [[a.id, true, true], [b.id, true, false]]);
  assert.ok(!JSON.stringify(list).includes(b.token));
  const gone = once(second.ws, 'close'); assert.equal(await first.call('devices.remove', { device: b.id }), true); await gone;
  await assert.rejects(first.call('devices.remove', { device: b.id }), /already removed/);
  await assert.rejects(first.call('devices.remove', {}), /already removed/);
  const closed = once(first.ws, 'close'); assert.equal(await first.call('devices.remove', { device: a.id }), true, 'the answer arrives before the connection ends'); await closed;
  assert.equal(f.m.snapshot().devices.length, 0);
  const saved = JSON.parse(fs.readFileSync(f.m.file, 'utf8')); assert.equal(JSON.parse(safe.decryptString(Buffer.from(saved.encrypted, 'base64'))).devices.length, 0);
});
test('revoking a phone blocks input already queued behind its close handshake', async t => {
  const f = await fixture(t), paired = (await f.pair()).data;
  const c = client(f, paired.token); await once(c.ws, 'open');
  await c.call('subscribe', { id: 'console-1' });
  const closed = once(c.ws, 'close');
  c.ws.send(JSON.stringify({ id: 'queued-before-revoke', method: 'input', payload: { id: 'console-1', data: 'should-not-run\r' } }));
  f.m.revoke(paired.id);
  await closed;
  assert.deepEqual(f.sessions.writes, [], 'revoked device must not execute buffered input');
});

test('hostile mobile requests cannot replay input, change defaults or reach desktop administration', async t => {
  const f = await fixture(t), paired = (await f.pair()).data;
  const browser = new WebSocket(`wss://127.0.0.1:${f.port}/v1/events`, { rejectUnauthorized: false, headers: { Authorization: 'Bearer ' + paired.token, Origin: 'https://attacker.invalid' } });
  await assert.rejects(once(browser, 'open'), /401/);
  const c = client(f, paired.token); await once(c.ws, 'open');
  for (const method of ['mobile.rename', 'mobile.revoke', 'vault.get', 'settings', 'session.create', '__proto__', 'constructor']) {
    await assert.rejects(c.call(method, { command: 'must not execute', provider: 'shell' }), /unavailable/);
  }
  for (const payload of [null, [], 'input']) await assert.rejects(c.call('input', payload), /Invalid mobile request/);
  f.sessions.create = defaults => { assert.deepEqual(defaults, { name: 'Test' }); return { id: 'created' }; };
  assert.equal((await c.call('console.create', { name: 'Test', provider: 'shell', command: 'must not execute', cwd: 'C:\\Windows' })).id, 'created');
  await c.call('subscribe', { id: 'console-1' });
  const packet = JSON.stringify({ id: 'same-request', method: 'input', payload: { id: 'console-1', data: 'once' } });
  c.ws.send(packet); await c.wait(x => x.id === 'same-request' && !x.error);
  c.ws.send(packet); await c.wait(x => x.id === 'same-request' && x.error);
  assert.equal(f.sessions.writes.length, 1);
  c.ws.send('{invalid'); await c.wait(x => x.type === 'reply' && x.id === '' && x.error);
  assert.equal(await c.call('ping'), true);
  const closed = once(c.ws, 'close'); c.ws.send(Buffer.from('binary request')); await closed;
  assert.equal(f.sessions.writes.length, 1);
});
test('mobile pairing is private, single-use, encrypted at rest, and revocable', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('/v1/pair', 'wrong')).status, 401);
  assert.equal((await f.request('/v1/pair', 'é'.repeat(f.invite.secret.length))).status, 401);
  assert.equal((await f.request('/v1/pair', f.invite.secret, {}, { Origin: 'https://evil.example' })).status, 404);
  assert.equal(f.invite.approval, true);
  assert.equal((await f.request('/v1/pair', f.invite.secret, { name: 'Old app' })).status, 426);
  const paired = await f.pair(); assert.equal(paired.status, 200);
  assert.equal((await f.begin(f.invite.secret)).status, 401);
  const saved = fs.readFileSync(f.m.file, 'utf8'); assert.ok(!saved.includes(paired.data.token)); assert.ok(!saved.includes('PRIVATE KEY'));
  assert.equal(crypto.createHash('sha256').update(new crypto.X509Certificate(f.m.private.identity.cert).raw).digest('hex'), f.invite.pin);
  const c = client(f, paired.data.token); await once(c.ws, 'open');
  const firstState = await c.wait(x => x.type === 'state');
  assert.deepEqual(firstState.state.connection, { url: `https://127.0.0.1:${f.port}`, name: f.m.name });
  Object.assign(f.m.config, { mode: 'tailscale' });
  const nextState = await c.call('state');
  assert.deepEqual(nextState.connection, { url: `https://127.0.0.1:${f.port}`, name: f.m.name });
  assert.ok(!JSON.stringify(nextState).includes(paired.data.token));
  assert.ok(!JSON.stringify(nextState).includes('PRIVATE KEY'));
  await assert.rejects(c.call('vault.get', { id: 'openai' }), /unavailable/);
  await assert.rejects(c.call('input', { id: 'console-1', data: 'pwd\r' }), /Select/);
  await c.call('subscribe', { id: 'console-1' });
  await c.call('input', { id: 'console-1', data: 'pwd\r' }); assert.deepEqual(f.sessions.writes, [{ id: 'console-1', data: 'pwd\r' }]);
  const closed = once(c.ws, 'close'); f.m.revoke(paired.data.id); await closed;
  const denied = client(f, paired.data.token); await assert.rejects(once(denied.ws, 'open'), /401/);
});
test('QR possession only requests approval; only the requesting phone can claim it', async t => {
  const f = await fixture(t), pending = await f.begin(), id = pending.data.id;
  assert.equal(pending.status, 202); assert.match(pending.data.code, /^\d{6}$/);
  assert.equal(pending.data.token, undefined); assert.equal(f.m.private.devices.length, 0);
  const snapshot = JSON.stringify(f.m.snapshot());
  assert.ok(!snapshot.includes(pending.key)); assert.ok(!snapshot.includes(f.invite.secret)); assert.ok(!snapshot.includes('keyHash'));
  assert.equal(f.m.snapshot().pendingPairing.code, pending.data.code);
  for (const auth of [pending.key, f.invite.secret, pending.data.code]) {
    const denied = client(f, auth); await assert.rejects(once(denied.ws, 'open'), /401/);
  }
  assert.equal((await f.request('/v1/pair/status', pending.key, { id })).status, 202);
  assert.equal((await f.request('/v1/pair/status', f.invite.secret, { id })).status, 401);
  assert.equal((await f.request('/v1/pair/status', pending.key, { id: 'other' })).status, 401);
  assert.equal((await f.request('/v1/pair/status', pending.key, { id }, { Origin: 'https://example.org' })).status, 404);
  assert.equal((await f.request('/v1/pair/approve', pending.key, { id })).status, 404);
  const retry = await f.begin(f.invite.secret, pending.key); assert.equal(retry.data.id, id); assert.equal(retry.data.code, pending.data.code);
  assert.equal((await f.begin(f.invite.secret)).status, 401, 'a second scanner cannot replace the waiting phone');
  assert.throws(() => f.m.decidePairing({ id: 'stale', allow: true }), /no longer/);
  assert.throws(() => f.m.decidePairing({ id, allow: 'true' }), /Allow or Deny/);
  f.m.decidePairing({ id, allow: true });
  assert.equal(f.m.private.devices.length, 0, 'credentials are persisted only when the approved phone claims them');
  assert.equal((await f.request('/v1/pair/status', 'wrong', { id })).status, 401);
  const claimed = await f.request('/v1/pair/status', pending.key, { id }); assert.equal(claimed.status, 200);
  const again = await f.request('/v1/pair/status', pending.key, { id }); assert.deepEqual(again.data, claimed.data); assert.equal(f.m.private.devices.length, 1);
  assert.equal(f.m.snapshot().pendingPairing, null);
  const c = client(f, claimed.data.token); await once(c.ws, 'open');
  await assert.rejects(c.call('mobile.decide-pairing', { id, allow: true }), /unavailable/);
  c.ws.close();
  assert.equal((await f.request('/v1/pair/cancel', pending.key, { id })).status, 200);
  assert.equal(f.m.private.devices.length, 0, 'cancel after a response race revokes the newly issued token');
});

test('denial, expiration, cancellation, a new QR and shutdown cannot grant pending access', async t => {
  const f = await fixture(t);
  for (const action of ['deny', 'expire', 'cancel', 'new-code', 'stop']) {
    if (!f.m.server) await f.m.start();
    const invite = JSON.parse(Buffer.from((await f.m.invite()).code.slice(10), 'base64url'));
    const pending = await f.begin(invite.secret); assert.equal(pending.status, 202);
    const id = pending.data.id;
    if (action === 'deny') f.m.decidePairing({ id, allow: false });
    if (action === 'expire') f.m.pendingPairing.expires = Date.now() - 1;
    if (action === 'cancel') f.m.cancelPairing();
    if (action === 'new-code') await f.m.invite();
    if (action === 'stop') { await f.m.stop(); await f.m.start(); }
    assert.throws(() => f.m.decidePairing({ id, allow: true }), /no longer/);
    assert.equal((await f.request('/v1/pair/status', pending.key, { id })).status, action === 'deny' ? 403 : 401);
    assert.equal(f.m.private.devices.length, 0);
  }
});

test('failed credential storage rolls back approval and a retry can finish safely', async t => {
  const f = await fixture(t), pending = await f.begin(), id = pending.data.id;
  f.m.decidePairing({ id, allow: true });
  const persist = f.m.persist.bind(f.m); f.m.persist = () => { throw Error('Storage unavailable'); };
  assert.equal((await f.request('/v1/pair/status', pending.key, { id })).status, 400);
  assert.equal(f.m.private.devices.length, 0); assert.equal(f.m.pendingPairing.device, undefined);
  f.m.persist = persist;
  assert.equal((await f.request('/v1/pair/status', pending.key, { id })).status, 200);
  assert.equal(f.m.private.devices.length, 1);
});

test('one selected terminal streams and resumes without replaying commands', async t => {
  const f = await fixture(t), paired = await f.pair(), c = client(f, paired.data.token); await once(c.ws, 'open');
  await c.call('subscribe', { id: 'console-2', sequence: -1, epoch: 0 }); const first = await c.wait(x => x.type === 'terminal'); assert.equal(first.id, 'console-2'); assert.ok(first.reset);
  for (let i = 1; i <= 9; i++) { const s = f.sessions.items.get('console-' + i); s.sequence++; f.sessions.emit('output', { id: s.id, sequence: s.sequence, data: '\r\nUpdate ' + i }); }
  const next = await c.wait(x => x.type === 'terminal' && x.sequence === 1); assert.equal(next.id, 'console-2'); assert.equal(next.reset, false); assert.equal(next.data, '\r\nUpdate 2');
  assert.ok(c.messages.filter(x => x.type === 'terminal').every(x => x.id === 'console-2'));
  const closed = once(c.ws, 'close'); c.ws.close(); await closed;
  const s = f.sessions.items.get('console-2'); f.sessions.emit('output', { id: s.id, sequence: ++s.sequence, data: '\r\nOffline change' });
  const d = client(f, paired.data.token); await once(d.ws, 'open');
  await d.call('subscribe', { id: 'console-2', sequence: next.sequence, epoch: next.epoch });
  const resumed = await d.wait(x => x.type === 'terminal'); assert.equal(resumed.data, '\r\nOffline change'); assert.equal(resumed.reset, false); assert.equal(f.sessions.writes.length, 0);
  f.sessions.items.delete('console-2'); f.sessions.emit('changed'); assert.equal(f.m.streams.has('console-2'), false);
  d.ws.close();
});

test('only Tailscale peers are accepted; pairing and revocation still work', async t => {
  const f = await fixture(t);
  const paired = await f.pair();
  const request = address => ({ headers: { authorization: 'Bearer ' + paired.data.token }, socket: { remoteAddress: address } });
  assert.equal(f.m.authenticate(request('8.8.8.8')), null, 'public peers are refused even with a valid token');
  assert.equal(f.m.authenticate(request('100.101.102.103')).id, paired.data.id);
  assert.equal(f.m.authenticate(request('::ffff:100.64.0.9')).id, paired.data.id);
  for (const address of ['8.8.8.8', '192.168.1.20', '169.254.1.1']) assert.equal(f.m.authenticate(request(address)), null, address);
  assert.equal(f.m.authenticate({ ...request('100.64.0.9'), headers: { authorization: 'Bearer wrong' } }), null);
  assert.equal(f.m.authenticate({ ...request('100.64.0.9'), headers: { ...request('').headers, origin: 'https://evil.example' } }), null);
  const invite = JSON.parse(Buffer.from((await f.m.invite()).code.slice(10), 'base64url'));
  assert.equal(invite.v, 1); assert.equal(invite.url, `https://127.0.0.1:${f.port}`); assert.equal(invite.pin, f.invite.pin); assert.equal(invite.localUrl, undefined);
  await assert.rejects(f.m.configure({ enabled: true, host: '127.0.0.1', mode: 'internet' }), /replaced by Tailscale/);
  await assert.rejects(f.m.configure({ enabled: true, host: '127.0.0.1', mode: 'local' }), /Same Wi-Fi connections were removed/);
  // The app itself accepts only 100.64.0.0/10: no loopback, LAN or Wi-Fi peers or addresses.
  f.m.tailnet = isTailscale;
  for (const address of ['127.0.0.1', '192.168.1.20', '10.0.0.4']) assert.equal(f.m.authenticate(request(address)), null, address);
  await assert.rejects(f.m.configure({ enabled: true, host: '127.0.0.1' }), /Tailscale address/);
  f.m.revoke(paired.data.id); assert.equal(f.m.authenticate(request('100.101.102.103')), null);
});
test('saved Wi-Fi and direct-internet connections turn off and ask for Tailscale, keeping paired phones', async t => {
  const f = await fixture(t);
  await f.pair(); await f.m.stop();
  const saved = JSON.parse(fs.readFileSync(f.m.file, 'utf8'));
  const sessions = new EventEmitter(); sessions.items = new Map(); sessions.list = () => [];
  const reopen = () => new MobileCompanion(path.dirname(f.m.file), safe, { sessions, results: new EventEmitter(), alerts: new AlertEvents(), getDefaults: () => ({}), getUsage: () => ({ limits: [], summary: {} }), testMode: true });
  for (const [old, router] of [[{ mode: 'local', host: '192.168.1.5' }, false], [{ mode: 'internet', host: '192.168.1.5', publicHost: 'old.duckdns.org', externalPort: 49000, duckKeyId: 'ddns', routerMode: 'automatic' }, true], [{ mode: undefined, host: '10.0.0.4' }, false]]) {
    fs.writeFileSync(f.m.file, JSON.stringify({ ...saved, ...old, enabled: true }));
    const m = reopen(), state = m.snapshot();
    assert.equal(state.mode, 'tailscale'); assert.equal(state.host, '');
    assert.equal(m.config.enabled, false);
    assert.match(state.notice, /only through Tailscale/); assert.equal(/port forward/.test(state.notice), router);
    assert.equal(state.devices.length, 1, 'paired phones stay paired');
    await m.start(); assert.equal(m.server, undefined, 'nothing listens on the old address');
    assert.match(reopen().snapshot().notice, /only through Tailscale/, 'the notice stays until Tailscale is set up');
  }
  // A Wi-Fi-era save that already used the Tailscale address keeps working.
  fs.writeFileSync(f.m.file, JSON.stringify({ ...saved, mode: 'local', host: '100.101.102.103', enabled: true }));
  const kept = reopen();
  assert.equal(kept.config.enabled, true); assert.equal(kept.config.host, '100.101.102.103'); assert.equal(kept.snapshot().notice, '');
});
test('terminal checkpoint carries a long answer, not only the last screens', async () => {
  const s = new TerminalStream({ buffer: '', sequence: 0, cols: 80, rows: 24 });
  try {
    s.write({ sequence: 1, data: Array.from({ length: 1500 }, (_, i) => 'answer line ' + i).join('\r\n') });
    const snapshot = await s.read(-1, 0);
    assert.ok(/answer line 0\s/.test(snapshot.data),'start of a 1500-line answer reaches the phone');
    assert.ok(snapshot.data.includes('answer line 1499'));
  } finally { s.dispose(); }
});

test('terminal checkpoint retains screen modes and resynchronizes after history eviction', async () => {
  const s = new TerminalStream({ buffer: '', sequence: 0, cols: 80, rows: 24 });
  s.write({ sequence: 1, data: '\x1b[?1049h\x1b[31mHello\x1b[0m' });
  const snapshot = await s.read(-1, 0); assert.ok(snapshot.data.includes('Hello')); assert.ok(snapshot.data.includes('\x1b[?1049h')); assert.equal(snapshot.sequence, 1);
  s.history = []; const gap = await s.read(0, snapshot.epoch); assert.equal(gap.reset, true);
  s.resize(40, 15); const resized = await s.read(1, snapshot.epoch); assert.equal(resized.cols, 40); assert.equal(resized.reset, true); s.dispose();
});

test('rapid terminal resizes keep the last requested size and ordered checkpoint dimensions', async () => {
  const s = new TerminalStream({ buffer: '', sequence: 0, cols: 80, rows: 24 });
  try {
    const initial = await s.read(-1, 0);
    const beforeResize = s.read(initial.sequence, initial.epoch);
    s.resize(40, 12);
    s.resize(80, 24);
    const before = await beforeResize;
    assert.equal(before.epoch, initial.epoch, 'a queued resize must not relabel an earlier screen');
    assert.equal(before.cols, 80);
    const after = await s.read(initial.sequence, initial.epoch);
    assert.equal(after.cols, 80);
    assert.equal(after.rows, 24);
    assert.equal(after.reset, true);
  } finally { s.dispose(); }
});

test('mobile parses a resized console redraw at its new width before the next flush', async t => {
  const f = await fixture(t), session = f.sessions.items.get('console-1');
  const stream = f.m.ensureStream(session.id);
  await stream.read(-1, 0);
  session.cols = 120; session.rows = 30;
  f.sessions.emit('output', { id: session.id, sequence: ++session.sequence, data: '\x1b[?1049h\x1b[H\x1b[2J' + 'x'.repeat(110) + 'RIGHT' });
  f.m.ensureStream(session.id);
  const frame = await stream.read(-1, 0);
  assert.equal(frame.cols, 120);
  assert.equal(stream.term.buffer.active.getLine(0).translateToString(true), 'x'.repeat(110) + 'RIGHT');
});
test('a saved Firebase sender key and phone registrations are erased on load', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dock-mobile-'));
  try {
    const saved = { devices: [{ id: 'phone', name: 'Phone', token: 't', pushToken: 'TEST_ONLY_PUSH' }], firebase: { public: { projectId: 'dock-test-123' }, credential: { private_key: 'TEST_ONLY_KEY' } } };
    fs.writeFileSync(path.join(root, 'mobile.json'), JSON.stringify({ enabled: false, host: '', port: 47831, encrypted: safe.encryptString(JSON.stringify(saved)).toString('base64') }));
    const m = new MobileCompanion(root, safe, { sessions: new EventEmitter(), results: new EventEmitter(), alerts: new AlertEvents(), testMode: true });
    assert.equal(m.private.firebase, undefined); assert.equal('pushToken' in m.private.devices[0], false);
    const stored = safe.decryptString(Buffer.from(JSON.parse(fs.readFileSync(path.join(root, 'mobile.json'), 'utf8')).encrypted, 'base64'));
    assert.doesNotMatch(stored, /TEST_ONLY_KEY|TEST_ONLY_PUSH|firebase/); assert.equal(JSON.parse(stored).devices[0].id, 'phone');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('removed queue methods cannot send messages from a phone', async t => {
  const f = await fixture(t), paired = await f.pair(), c = client(f, paired.data.token);
  t.after(() => c.ws.terminate()); await once(c.ws, 'open');
  await c.call('subscribe', { id: 'console-1' });
  assert.ok(!f.m.publicState().capabilities.includes('console.queue'));
  for (const method of ['queue.add','queue.edit','queue.move','queue.remove','queue.pause','queue.send']) {
    await assert.rejects(c.call(method, { id: 'console-1', text: 'must not send' }));
  }
  assert.deepEqual(f.sessions.writes, []);
});

test('phone prompt editing requires a prompt library', async t => {
  const f = await fixture(t), paired = await f.pair(), c = client(f, paired.data.token);
  t.after(() => c.ws.terminate()); await once(c.ws, 'open');
  assert.ok(!f.m.publicState().capabilities.includes('prompts.edit'));
  await assert.rejects(c.call('prompts.save', { name: 'Tests', text: 'Run tests', scope: 'global' }), /Update Paddock/);
  await assert.rejects(c.call('prompts.remove', { id: 'missing' }), /Update Paddock/);
});

test('phone prompt management validates scope, projects and library limits', async t => {
  const f = await fixture(t, { withPrompts: true }), paired = await f.pair(), c = client(f, paired.data.token);
  t.after(() => c.ws.terminate()); await once(c.ws, 'open');
  f.sessions.projects = { get: id => id === 'project-one' ? { id } : id === 'archived' ? { id, status: 'archived' } : null };
  assert.ok(f.m.publicState().capabilities.includes('prompts.edit'));
  const global = await c.call('prompts.save', { name: ' Tests ', text: 'Run tests\r\nReport failures', scope: 'global' });
  await c.wait(x => x.type === 'state' && x.state.prompts.some(p => p.id === global.id));
  assert.equal(global.name, 'Tests'); assert.equal(global.text, 'Run tests\nReport failures'); assert.equal(global.projectId, null);
  const project = await c.call('prompts.save', { name: 'Review', text: 'Review changes', scope: 'project', projectId: 'project-one' });
  assert.equal(project.projectId, 'project-one');
  const created = await c.call('prompts.save', { id: project.id, name: 'New prompt', text: 'New text', scope: 'global' });
  assert.notEqual(created.id, project.id, 'phone-supplied IDs cannot overwrite existing prompts');
  assert.deepEqual(f.m.prompts.list().find(x => x.id === project.id), project);
  await c.call('prompts.remove', { id: created.id });
  for (const payload of [{ scope: 'bad' }, { scope: null }, { scope: 'global', projectId: 'project-one' }]) {
    await assert.rejects(c.call('prompts.save', { name: 'Bad', text: 'Text', ...payload }), /Choose This PC or a project/);
  }
  for (const projectId of ['missing', 'archived', '', null, {}, '../project-one']) {
    await assert.rejects(c.call('prompts.save', { name: 'Bad', text: 'Text', scope: 'project', projectId }), /existing project/);
  }
  for (const [payload, error] of [
    [{ name: '' }, /Name the prompt/],
    [{ name: 'x'.repeat(61) }, /60 characters/],
    [{ text: ' ' }, /Type the prompt text/],
    [{ text: 'x'.repeat(16001) }, /16000 characters/],
  ]) {
    await assert.rejects(c.call('prompts.save', { name: 'Bad', text: 'Text', scope: 'global', ...payload }), error);
  }
  assert.equal(f.m.prompts.list().length, 2, 'rejected prompts do not change the library');
  assert.equal(await c.call('prompts.remove', { id: global.id }), true);
  await c.wait(x => x.type === 'state' && x.state.prompts.some(p => p.id === project.id) && !x.state.prompts.some(p => p.id === global.id));
  assert.deepEqual(new PromptLibrary(f.root).list().map(x => x.id), [project.id]);
  await assert.rejects(c.call('prompts.remove', { id: global.id }), /already removed/);
  assert.deepEqual(f.sessions.writes, [], 'saving and deleting prompts never sends input');
});

test('the phone server retries until the Tailscale address appears after startup', async t => {
  const { m } = await fixture(t);
  await m.stop();
  let up = false;
  t.mock.method(os, 'networkInterfaces', () => ({ loopback: up ? [{ address: '127.0.0.1', family: 'IPv4', internal: true }] : [] }));
  const delays = [];
  m.retryStart = (original => function (delay) { delays.push(delay ?? 15000); return original.call(this, 5); })(m.retryStart);
  await m.start();
  assert.equal(m.snapshot().enabled, false);
  assert.match(m.snapshot().error, /keeps trying/);
  assert.equal(delays.length, 1);
  up = true;
  for (let i = 0; i < 50 && !m.server; i++) await new Promise(r => setTimeout(r, 10));
  assert.equal(m.snapshot().enabled, true);
  assert.equal(m.snapshot().error, '');
  await m.stop();
  up = false; await m.start(); await m.stop();
  assert.equal(m.retryTimer, null);
});


test('mobile idle settings and model choices stay pinned to the selected launch and account', async t => {
  const f = await fixture(t), paired = await f.pair(), c = client(f, paired.data.token);
  await once(c.ws, 'open'); t.after(() => c.ws.terminate());
  const source = f.sessions.items.get('console-1'); Object.assign(source, { provider: 'claude', launchId: 'launch-a', consoleKey: 'console-a', accountId: 'claude:named' });
  await c.call('subscribe', { id: source.id });
  const reads = [], switches = [];
  f.m.getModels = async (provider, accountId) => { reads.push({ provider, accountId }); return [{ id: 'opus', efforts: ['low'] }]; };
  f.sessions.switchSettings = async payload => { switches.push(payload); return { launchId: 'replacement', requestedSettings: { model: payload.model } }; };
  const pin = { id: source.id, launchId: source.launchId, consoleKey: source.consoleKey, accountId: source.accountId };
  const choices = await c.call('console.models', { ...pin, provider: 'claude' });
  assert.equal(choices.settingsSupported, true); assert.deepEqual(reads, [{ provider: 'claude', accountId: 'claude:named' }]);
  await assert.rejects(c.call('console.models', { ...pin, provider: 'claude', accountId: 'claude:default' }), /changed/);
  await assert.rejects(c.call('console.settings', { ...pin, launchId: 'stale', model: 'opus' }), /changed/);
  await c.call('console.settings', { ...pin, model: 'opus', effort: 'low', confirmConversationReload: true });
  assert.deepEqual(switches, [{ id: source.id, launchId: 'launch-a', model: 'opus', effort: 'low', confirmConversationReload: true }]);
  assert.deepEqual(f.sessions.writes, []);
});

test('the phone changes the effort only in the chat it shows, and that chat stays open', async t => {
  const f = await fixture(t), paired = await f.pair(), c = client(f, paired.data.token);
  await once(c.ws, 'open'); t.after(() => c.ws.terminate());
  const source = f.sessions.items.get('console-1'); Object.assign(source, { provider: 'claude', launchId: 'launch-a', consoleKey: 'console-a', accountId: 'claude:named' });
  const shown = [], changes = [];
  f.sessions.effort = { show: item => shown.push(item?.id), keep() {} };
  f.sessions.changeEffort = async payload => { changes.push(payload); return { effort: payload.effort }; };
  const pin = { id: source.id, launchId: source.launchId, consoleKey: source.consoleKey, accountId: source.accountId, effort: 'high' };
  await assert.rejects(c.call('console.effort', pin), /This chat changed/);
  await c.call('subscribe', { id: source.id }); assert.deepEqual(shown, [source.id], 'its levels are read when the phone opens it');
  assert.deepEqual(await c.call('console.effort', pin), { effort: 'high' });
  for (const old of [{ launchId: 'stale' }, { accountId: 'claude:default' }, { consoleKey: 'another' }]) await assert.rejects(c.call('console.effort', { ...pin, ...old }), /This chat changed/);
  source.alive = false; await assert.rejects(c.call('console.effort', pin), /This chat changed/);
  assert.deepEqual(changes, [{ id: source.id, launchId: 'launch-a', effort: 'high' }]);
});

test('the model list says which limit of the account each model uses', async t => {
  const f = await fixture(t), paired = await f.pair(), c = client(f, paired.data.token);
  await once(c.ws, 'open'); t.after(() => c.ws.terminate());
  f.m.getModels = async () => [{ id: 'gemini-4-neon', efforts: [] }, { id: 'claude-sonnet-5-5', efforts: [] }];
  const groups = async provider => (await c.call('console.models', { provider })).models.map(model => model.limitGroup);
  assert.deepEqual(await groups('antigravity'), ['gemini-models', 'claude-and-gpt-models']);
  assert.deepEqual(await groups('claude'), [undefined, undefined]);
});

test('phones plan a message from the selected console and approve ready plans', async t => {
  const f = await fixture(t), paired = await f.pair(), c = client(f, paired.data.token);
  t.after(() => c.ws.terminate()); await once(c.ws, 'open');
  const session = f.sessions.items.get('console-1'); session.cwd = f.root; session.accountId = 'claude:default';
  const created = [], approved = [], continued = [];
  const jobs = new Map([['split-1', { split: true, state: 'plan-ready' }], ['msg-1', { kind: 'owner-message', state: 'plan-ready' }], ['done', { state: 'passed' }]]);
  const tasks = { jobs,
    dispatcher: { create: async (args, { onStarted }) => { created.push(args); jobs.set('new', { kind: 'owner-message', state: 'planning' }); onStarted('new'); return new Promise(() => {}); },
      approve: async ({ id }) => { approved.push(['message', id]); },
      continue: async args => { if (args.id !== 'msg-1') throw Error('This plan has no task to continue.'); continued.push(args); } },
    approvePlan: async ({ id }) => { approved.push(['split', id]); } };
  f.m.getTasks = () => tasks;
  const { capabilities } = await c.call('state');
  assert.ok(capabilities.includes('tasks.plan')); assert.ok(capabilities.includes('tasks.continue'));
  await assert.rejects(c.call('tasks.plan', { consoleId: session.id, text: 'Do it' }), /Select an open console/);
  await c.call('subscribe', { id: session.id });
  await assert.rejects(c.call('tasks.plan', { consoleId: session.id, text: '  ' }), /Enter what/);
  assert.deepEqual(await c.call('tasks.plan', { consoleId: session.id, text: 'Split this work' }), { id: 'new' }, 'returns while planning continues');
  assert.deepEqual(created, [{ text: 'Split this work', repo: f.root, executionMode: 'serial', accountId: 'claude:default' }]);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0uUAAAAASUVORK5CYII=', 'base64');
  const upload = await c.call('attachment.begin', { id: session.id, size: png.length });
  await c.call('attachment.chunk', { ...upload, offset: 0, data: png.toString('base64') });
  const image = (await c.call('attachment.finish', upload)).path;
  const text = `Read this screenshot\nInspect the attached image file: ${image}\nInspect the attached image file: ${path.join(f.root, 'private.png')}`;
  assert.deepEqual(await c.call('tasks.plan', { consoleId: session.id, text }), { id: 'new' });
  assert.deepEqual(created[1].images, [image]);
  assert.equal(await c.call('tasks.approve', { id: 'msg-1' }), true);
  assert.equal(await c.call('tasks.approve', { id: 'split-1' }), true);
  assert.deepEqual(approved, [['message', 'msg-1'], ['split', 'split-1']]);
  await assert.rejects(c.call('tasks.approve', { id: 'done' }), /no longer waiting/);
  assert.equal(await c.call('tasks.continue', { id: 'msg-1', how: 'other', implementer: 'ignored' }), true);
  assert.deepEqual(continued, [{ id: 'msg-1', how: 'other' }]);
  await assert.rejects(c.call('tasks.continue', { id: 'done', how: 'same' }), /no task to continue/);
  tasks.dispatcher.create = async () => { throw Error('No eligible Small dispatcher route.'); };
  await assert.rejects(c.call('tasks.plan', { consoleId: session.id, text: 'Again' }), /No eligible/);
});

test('heartbeat pings phones and terminates a socket after about two minutes of missed pongs', () => {
  const companion = Object.create(MobileCompanion.prototype);
  const socket = () => { const ws = new EventEmitter(); ws.pings = 0; ws.terminated = false; ws.ping = () => { ws.pings++; }; ws.terminate = () => { ws.terminated = true; }; return ws; };
  const live = { ws: socket(), missedPongs: 0 }, silent = { ws: socket(), missedPongs: 0 };
  companion.clients = new Set([live, silent]);
  for (let tick = 0; tick < 8; tick++) { companion.heartbeat(); live.missedPongs = 0; }
  assert.equal(silent.ws.terminated, false, 'a backgrounded phone gets about two minutes before it is dropped');
  companion.heartbeat(); live.missedPongs = 0;
  assert.equal(live.ws.terminated, false, 'a phone that answers stays connected');
  assert.equal(live.ws.pings, 9);
  assert.equal(silent.ws.pings, 8, 'eight pings go unanswered');
  assert.equal(silent.ws.terminated, true, 'the next tick drops the half-open socket');
});

test('phones mark tasks as seen and close stopped tasks with a reason, and only known tasks', async t => {
  const f = await fixture(t), paired = await f.pair(), c = client(f, paired.data.token);
  t.after(() => c.ws.terminate()); await once(c.ws, 'open');
  const done = [];
  f.m.getTasks = () => ({ jobs: new Map([['t1', {}]]), acknowledge: id => { done.push(['seen', id]); }, dismiss: (id, options) => { done.push(['close', id, options]); return true; } });
  assert.equal(await c.call('tasks.seen', { id: 't1' }), true);
  await assert.rejects(c.call('tasks.seen', { id: 'missing' }), /Task not found/);
  await assert.rejects(c.call('tasks.close', { id: 't1', reason: '  ' }), /reason/);
  assert.equal(await c.call('tasks.close', { id: 't1', reason: 'Replaced by a newer task' }), true);
  assert.deepEqual(done, [['seen', 't1'], ['close', 't1', { reason: 'Replaced by a newer task', by: 'owner' }]]);
  f.m.getTasks = () => ({ jobs: new Map([['running', {}], ['ended', { finishedAt: 5 }]]), stop: async id => { done.push(['stop', id]); } });
  await assert.rejects(c.call('tasks.stop', { id: 'running' }), /Confirm/);
  await assert.rejects(c.call('tasks.stop', { id: 'ended', confirm: true }), /no longer running/);
  await assert.rejects(c.call('tasks.stop', { id: 'missing', confirm: true }), /no longer running/);
  assert.equal(await c.call('tasks.stop', { id: 'running', confirm: true }), true);
  assert.deepEqual(done.at(-1), ['stop', 'running']);
  const over = { id: 'over', state: 'accepted', finishedAt: 5 }, closed = [];
  f.m.getTasks = () => ({ now: Date.now, jobs: new Map([['over', over]]), pending: new Map(), applying: new Set(), cancelling: new Set(), listed: () => [over], dismiss: id => closed.push(id), emit() {} });
  assert.deepEqual(await c.call('tasks.closeFinished', {}), { finished: 1, waiting: 0 }); assert.deepEqual(closed, []);
  assert.deepEqual(await c.call('tasks.closeFinished', { confirm: true }), { closed: 1 }); assert.deepEqual(closed, ['over']);
  f.m.getTasks = null;
  await assert.rejects(c.call('tasks.seen', { id: 't1' }), /unavailable/);
});
