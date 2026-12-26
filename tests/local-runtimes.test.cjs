'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const http = require('node:http');
const { readServer, findServers, loadOllamaModel } = require('../electron/local-runtimes.cjs');
const { StrataReadiness, strataConfig, strataModels, strataTaskCandidates, localFields, localProblem, contextLabel } = require('../electron/local-models.cjs');

// Fake servers with the documented answers of Ollama and LM Studio. No model runs.
async function serve(t, routes) {
  const calls = [];
  const server = http.createServer((request, response) => {
    let body = ''; request.on('data', part => { body += part; });
    request.on('end', () => {
      const payload = body ? JSON.parse(body) : null; calls.push(`${request.method} ${request.url}${payload ? ` ${JSON.stringify(payload)}` : ''}`);
      const route = routes[request.url], answer = typeof route === 'function' ? route(payload) : route;
      if (answer === undefined) { response.writeHead(404); return response.end('not found'); }
      if (typeof answer === 'number') { response.writeHead(answer); return response.end(); }
      response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify(answer));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => new Promise(resolve => server.close(resolve)));
  return { origin: `http://127.0.0.1:${server.address().port}`, calls };
}
const details = (context, capabilities, parameters = '') => ({ model_info: { 'general.architecture': 'qwen3', 'qwen3.context_length': context }, capabilities, parameters });
const ollamaRoutes = (loaded = []) => ({
  '/api/tags': { models: [{ name: 'qwen3-coder:30b', size: 18e9 }, { name: 'tuned:latest', size: 9e9 }, { name: 'nomic-embed-text:latest', size: 2e8 }, { name: 'gpt-oss:120b-cloud', size: 384, remote_host: 'https://ollama.com:443', remote_model: 'gpt-oss:120b' }] },
  '/api/ps': { models: loaded },
  '/api/show': ({ model }) => ({ 'qwen3-coder:30b': details(262144, ['completion', 'tools']), 'tuned:latest': details(131072, ['completion'], 'num_ctx                        64000\nstop "<|im_end|>"'), 'nomic-embed-text:latest': details(2048, ['embedding']) })[model]
});

test('Ollama: cloud and embedding models are left out, and only a known context size is reported', async t => {
  const { origin, calls } = await serve(t, ollamaRoutes([{ name: 'qwen3-coder:30b', context_length: 4096 }]));
  const server = await readServer('ollama', origin);
  assert.deepEqual(server.models.map(model => [model.id, model.context, model.maxContext, model.tools, model.loaded]), [
    ['qwen3-coder:30b', 4096, 262144, true, true], ['tuned:latest', 64000, 131072, false, false]]);
  assert.ok(!calls.some(call => call.includes('cloud')), 'a cloud model is never asked about');
  // A background check reads the chosen model alone.
  calls.length = 0; assert.deepEqual((await readServer('ollama', origin, { only: 'tuned:latest' })).models.map(model => model.id), ['tuned:latest']);
  assert.equal(calls.filter(call => call.startsWith('POST /api/show')).length, 1);
});
test('LM Studio: loaded context and tool support, with the older list as fallback', async t => {
  const current = await serve(t, { '/api/v1/models': { models: [
    { type: 'llm', key: 'qwen/qwen3-coder', size_bytes: 17e9, loaded_instances: [{ id: 'x', config: { context_length: 65536 } }], max_context_length: 262144, capabilities: { vision: false, trained_for_tool_use: true } },
    { type: 'embedding', key: 'text-embedding', loaded_instances: [], max_context_length: 2048 }] } });
  assert.deepEqual((await readServer('lmstudio', current.origin)).models, [{ id: 'qwen/qwen3-coder', size: 17e9, loaded: true, tools: true, context: 65536, maxContext: 262144 }]);
  const older = await serve(t, { '/api/v0/models': { data: [{ id: 'devstral', type: 'llm', state: 'not-loaded', max_context_length: 131072 }, { id: 'embed', type: 'embeddings' }] } });
  assert.deepEqual((await readServer('lmstudio', older.origin)).models.map(model => [model.id, model.context, model.loaded]), [['devstral', null, false]]);
});
test('other servers: llama.cpp by name, Strata without its aliases and image model', async t => {
  const llama = await serve(t, { '/v1/models': { data: [{ id: '../models/Qwen3-Q4.gguf', owned_by: 'llamacpp', meta: { n_ctx_train: 262144, size: 18e9 } }] }, '/props': { default_generation_settings: { n_ctx: 32768 } } });
  const found = await readServer('server', llama.origin);
  assert.equal(found.name, 'llama.cpp'); assert.equal(found.models[0].context, 32768); assert.equal(found.models[0].maxContext, 262144);
  const strata = await serve(t, { '/v1/models': { data: [{ id: 'paddock-125b', meta: { n_ctx: 262144 }, architecture: { output_modalities: ['text'] } }, { id: 'local', alias_of: 'paddock-125b' }, { id: 'image', architecture: { output_modalities: ['image'] } }] } });
  assert.deepEqual((await readServer('server', strata.origin)).models.map(model => [model.id, model.context]), [['paddock-125b', 262144]]);
  assert.ok(!strata.calls.includes('GET /props'), 'a size in the list needs no second request');
});
test('a web page, a closed port and a locked server are not taken for models', async t => {
  const page = await serve(t, { '/v1/models': { hello: 'world' } }), locked = await serve(t, { '/v1/models': 401 });
  assert.equal(await readServer('server', page.origin), null);
  assert.equal(await readServer('server', 'http://127.0.0.1:9'), null);
  assert.deepEqual(await readServer('server', locked.origin), { runtime: 'server', name: 'Local server', url: locked.origin, models: [], locked: true });
});
test('the usual ports are asked once, together with other given addresses', async () => {
  const asked = new Set();
  await findServers({ places: [{ runtime: 'server', origin: 'http://localhost:8080' }, { runtime: 'server', origin: 'http://127.0.0.1:9001' }], fetcher: async url => { asked.add(new URL(url).origin); return { ok: false, status: 404 }; } });
  assert.deepEqual([...asked].sort(), ['http://127.0.0.1:11434', 'http://127.0.0.1:1234', 'http://127.0.0.1:8080', 'http://127.0.0.1:9001']);
});

function chooser(origin, options = {}) {
  let profiles = [];
  const service = new StrataReadiness({ getProfiles: () => profiles, saveProfile: profile => { profiles = [...profiles.filter(item => item.id !== profile.id), { ...profile, ...localFields(profile) }]; }, ...options });
  // Tests ask their own server alone, never the ports of this PC.
  service.fetcher = (url, init) => url.startsWith(origin) ? fetch(url, init) : Promise.reject(new Error('closed'));
  return { service, profile: () => profiles[0], set: value => { profiles = value; } };
}
test('choosing a model saves its server, name and context for OpenCode', async t => {
  const { origin } = await serve(t, { '/v1/models': { data: [{ id: 'qwen3', meta: { n_ctx: 65536 } }, { id: 'small', meta: { n_ctx: 8192 } }] } });
  const { service, profile } = chooser(origin);
  const state = await service.use({ url: origin, model: 'qwen3' });
  assert.equal(state.available, true); assert.equal(state.context, 65536);
  assert.deepEqual(profile(), { id: 'strata', name: 'qwen3 (Local server)', protocol: 'chat', url: `${origin}/v1/chat/completions`, keyId: '', runtime: 'server', model: 'qwen3', context: 65536 });
  const config = strataConfig([profile()]), { local } = config.provider.strata.models;
  assert.equal(local.id, 'qwen3', 'the server receives its own model name');
  assert.equal(local.limit.context, 65536); assert.ok(local.limit.input + local.limit.output <= 65536);
  assert.ok(config.compaction.buffer < 10000, 'a smaller context keeps room for the chat');
  assert.deepEqual(await service.models(), [{ id: 'strata/local', name: 'qwen3 (local, 64K)' }]);
  assert.equal(strataTaskCandidates('/fake/opencode', [profile()], service.snapshot())[0].label, 'qwen3 (local)');
  await assert.rejects(service.use({ url: origin, model: 'gone' }), /no longer there/);
  await assert.rejects(service.use({ url: 'http://example.com:8080', model: 'qwen3' }), /address on this PC/);
  assert.equal(profile().model, 'qwen3', 'a refused choice changes nothing');
});
test('tasks wait until the context is known and large enough, and follow the size the server really uses', async t => {
  let loaded = [];
  const routes = { ...ollamaRoutes(), '/api/ps': () => ({ models: loaded }), '/api/generate': payload => { loaded = [{ name: payload.model, context_length: 4096 }]; return { done: true }; } };
  const { origin, calls } = await serve(t, routes), { service, profile, set } = chooser(origin);
  set([{ id: 'strata', protocol: 'chat', url: `${origin}/v1/chat/completions`, keyId: '', runtime: 'ollama', model: 'qwen3-coder:30b' }]);
  assert.equal((await service.refresh()).readiness, 'unknown-context'); assert.equal(service.snapshot().available, false);
  assert.match(localProblem({ local: true, ...service.snapshot() }), /not known yet/);
  assert.equal((await service.load()).readiness, 'small-context');
  assert.ok(calls.includes('POST /api/generate {"model":"qwen3-coder:30b"}'), 'loading sends no prompt');
  assert.equal(profile().context, 4096); assert.match(localProblem({ local: true, ...service.snapshot() }), /at least 64K/);
  loaded = [{ name: 'qwen3-coder:30b', context_length: 65536 }];
  assert.equal((await service.refresh()).readiness, 'ready'); assert.equal(profile().context, 65536);
  set([{ ...profile(), model: 'tuned:latest' }]); assert.equal((await service.refresh()).readiness, 'no-tools');
  set([{ ...profile(), model: 'removed:1b' }]); assert.equal((await service.refresh()).readiness, 'missing');
});
test('a stopped server is named in the model list and never loses the chosen model', async () => {
  const { service, profile, set } = chooser('http://127.0.0.1:9');
  set([{ id: 'strata', protocol: 'chat', url: 'http://127.0.0.1:9/v1/chat/completions', runtime: 'server', model: 'qwen3', context: 65536 }]);
  assert.equal((await service.models())[0].name, 'qwen3 (local, 64K), not running');
  assert.equal(profile().context, 65536); assert.equal(service.summary().readiness, 'offline');
});
test('typed addresses stay on this PC', async () => {
  const asked = []; const service = new StrataReadiness({ getProfiles: () => [], fetcher: async url => { asked.push(new URL(url).origin); return { ok: false, status: 404 }; } });
  for (const [address, origin] of [['8081', 'http://127.0.0.1:8081'], ['localhost:9000', 'http://localhost:9000'], ['http://127.0.0.1:7000/v1', 'http://127.0.0.1:7000']]) {
    asked.length = 0; await service.find({ address }); assert.ok(asked.includes(origin), address);
  }
  asked.length = 0;
  for (const address of ['https://127.0.0.1:1', 'http://192.168.1.5:11434', 'http://user:x@localhost:1', 'localhost.evil.com:80', 'file:///c:/x']) await assert.rejects(service.find({ address }), /address on this PC/, address);
  assert.deepEqual(asked, [], 'a refused address is never contacted');
});
test('names, sizes and a failed load', async t => {
  assert.deepEqual([4096, 32768, 64000, 65536, 262144, 1048576].map(contextLabel), ['4K', '32K', '64K', '64K', '256K', '1M']);
  const local = { id: 'strata', protocol: 'chat', url: 'http://127.0.0.1:8080/v1/chat/completions', model: 'D:\\models\\Qwen3-Coder-Q4.gguf', context: 131072 };
  assert.equal(strataModels([local])[0].name, 'Qwen3-Coder-Q4 (local, 128K)');
  assert.deepEqual(localFields({ ...local, id: 'other' }), {}, 'only the local connection carries a model');
  assert.deepEqual(localFields({ id: 'strata', model: 'a\u0000b' }), {}); assert.equal(localFields({ id: 'strata', model: 'a', runtime: 'constructor', context: 'x' }).runtime, 'server');
  const { origin } = await serve(t, { '/api/generate': 500 });
  await assert.rejects(loadOllamaModel(origin, 'x'), /could not load this model/);
});
