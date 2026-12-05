'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { MessageUsage } = require('../electron/message-usage.cjs');
const { RecentCodex } = require('../electron/adapters.cjs');
const { SessionEventRuntime } = require('../electron/session-runtime.cjs');
const { atomicJson } = require('../electron/storage.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-polling-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test('2,500 usage rows keep their values and unchanged input leaves the file alone', async t => {
  const root = fixture(t);
  const session = { id: 's', provider: 'codex', name: 'Console', projectName: 'Benchmark' };
  const quota = Array.from({ length: 4 }, (_, index) => ({
    minutes: 300 * (index + 1), resetsAt: 1800000000000, before: 12, after: 13, changePercent: 1
  }));
  const messages = Array.from({ length: 2500 }, (_, at) => ({
    id: String(at), at, usage: { input: 10, output: 5, total: 15 }, status: 'completed', quota
  }));
  const initial = new MessageUsage(root);
  initial.record(session, messages);
  await initial.flush();
  const store = new MessageUsage(root);
  const target = { ...messages.at(-1), status: 'failed' };
  const timings = {};
  for (const name of ['writeFileSync', 'fsyncSync', 'renameSync']) {
    const original = fs[name];
    t.mock.method(fs, name, (...args) => {
      const start = performance.now();
      try { return original(...args); }
      finally { timings[name] = (timings[name] || 0) + performance.now() - start; }
    });
  }
  // Measure the previous full-map rebuild and synchronous atomic save against the same rows.
  const baselineAt = performance.now();
  const map = new Map(initial.items.map(row => [row.id, row]));
  const prior = initial.items[0];
  const updatedRow = { ...prior, status: target.status };
  assert.notEqual(JSON.stringify(prior), JSON.stringify(updatedRow));
  map.set(prior.id, updatedRow);
  const expected = [...map.values()].sort((a, b) => b.at - a.at);
  const baselineCpuMs = performance.now() - baselineAt;
  atomicJson(path.join(root, 'baseline.json'), expected);
  const baselineMs = performance.now() - baselineAt;
  t.mock.restoreAll();

  const start = performance.now();
  assert.equal(store.record(session, [target]), true);
  const saving = store.flush();
  const handlingMs = performance.now() - start;
  await saving;
  const asyncSaveMs = performance.now() - start;
  assert.deepEqual(store.items, expected);
  assert.deepEqual(new MessageUsage(root).items, store.items);

  const past = new Date(Date.now() - 60000);
  fs.utimesSync(store.file, past, past);
  const before = fs.statSync(store.file);
  const unchangedAt = performance.now();
  assert.equal(store.record(session, [target]), false);
  const unchangedMs = performance.now() - unchangedAt;
  await store.flush();
  assert.equal(fs.statSync(store.file).mtimeMs, before.mtimeMs);
  t.diagnostic(JSON.stringify({ bytes: before.size, baselineCpuMs, baselineMs, handlingMs, asyncSaveMs, unchangedMs, ...timings }));

  store.record(session, [{ ...target, status: 'completed' }]);
  const pending = store.flush();
  store.record(session, [{ ...messages.at(-2), status: 'interrupted' }]);
  assert.equal(store.flush(), pending);
  await pending;
  assert.deepEqual(new MessageUsage(root).items, store.items);
});

test('a failed usage save keeps the last saved rows and can be retried', async t => {
  const root = fixture(t);
  const store = new MessageUsage(root);
  const session = { id: 's', provider: 'codex', name: 'Console' };
  store.record(session, [{ id: 'a', at: 1 }]);
  await store.flush();
  const before = fs.readFileSync(store.file, 'utf8');

  const replace = t.mock.method(fs.promises, 'rename', async () => { throw new Error('write blocked'); });
  store.record(session, [{ id: 'b', at: 2 }]);
  await assert.rejects(store.flush(), /write blocked/);
  assert.equal(fs.readFileSync(store.file, 'utf8'), before);
  replace.mock.restore();
  await store.flush();
  assert.deepEqual(new MessageUsage(root).items, JSON.parse(JSON.stringify(store.items)));
});

test('recent chats keep the latest Codex summary on a synthetic 33 MB history', async t => {
  const root = fixture(t);
  const now = new Date();
  const dir = path.join(root, String(now.getFullYear()), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0'));
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'rollout.jsonl');
  const line = value => JSON.stringify(value) + '\n';
  fs.writeFileSync(file, line({ type: 'session_meta', payload: { id: 'chat', cwd: root } }));
  const filler = line({ type: 'response_item', payload: 'a'.repeat(1024 - 40) });
  for (let index = 0; index < 33; index++) fs.appendFileSync(file, filler.repeat(1024));
  fs.appendFileSync(file, line({ type: 'turn_context', timestamp: now.toISOString(), payload: { model: 'test', effort: 'high' } }));
  const baseline = new RecentCodex(root);
  const baselineAt = performance.now();
  const expected = baseline.scan();
  const baselineMs = performance.now() - baselineAt;
  const open = t.mock.method(fs, 'openSync');
  assert.equal(baseline.scan(), expected);
  assert.equal(open.mock.callCount(), 0, 'unchanged histories must not be opened');
  t.mock.restoreAll();

  const store = new RecentCodex(root);
  t.after(() => store.worker?.terminate());
  const start = performance.now();
  const pending = store.scanAsync();
  const dispatchMs = performance.now() - start;
  assert.equal(store.scanAsync(), pending);
  const yieldMs = await new Promise(resolve => setImmediate(() => resolve(performance.now() - start)));
  const chats = await pending;
  const wallMs = performance.now() - start;
  const cachedAt = performance.now();
  assert.equal(await store.scanAsync(), chats);
  const cachedMs = performance.now() - cachedAt;
  assert.deepEqual(chats, expected);
  assert.equal(chats.length, 1);
  assert.equal(chats[0].id, 'chat');
  assert.equal(chats[0].model, 'test');
  assert.equal(chats[0].effort, 'high');
  t.diagnostic(JSON.stringify({ bytes: fs.statSync(file).size, baselineMs, dispatchMs, yieldMs, wallMs, cachedMs }));

  fs.appendFileSync(file, line({ type: 'event_msg', timestamp: now.toISOString(), payload: { type: 'task_complete' } }));
  assert.deepEqual(await store.scanAsync(), baseline.scan());
  assert.equal(store.results[0].state, 'ready');
  fs.unlinkSync(file);
  assert.deepEqual(await store.scanAsync(), []);
});

test('the event poll emits history for usage-only files and keeps the existing session state flow', async t => {
  const root = fixture(t);
  const dir = path.join(root, 'events');
  fs.mkdirSync(dir);
  const item = { id: 's', launchId: 'launch', provider: 'claude', alive: true };
  const messages = [];
  let changed = 0;
  const runtime = new SessionEventRuntime({
    root, items: new Map([[item.id, item]]), eventTimes: new Map(), codexIdentities: new Map(),
    emit(name, payload) {
      if (name === 'message-usage') messages.push(...payload.messages);
      if (name === 'changed') changed++;
    }
  });
  const event = { session: item.id, launchId: item.launchId, at: 100, messageUsage: { id: 'turn', at: 10 } };
  fs.writeFileSync(path.join(dir, 's.launch.usage.json'), JSON.stringify(event));
  const syncStat = t.mock.method(fs, 'statSync');
  await runtime.pollEvents();
  await runtime.pollEvents();
  assert.equal(syncStat.mock.callCount(), 0);
  t.mock.restoreAll();
  assert.deepEqual(messages, [event.messageUsage]);
  assert.equal(changed, 0);

  fs.writeFileSync(path.join(dir, 's.launch.state.json'), JSON.stringify({ ...event, messageUsage: undefined, state: 'active' }));
  await runtime.pollEvents();
  assert.equal(item.state, 'active');
  assert.equal(item.updatedAt, 100);
  assert.equal(changed, 1);
});

test('cached recent chats still update a session that learns its chat ID later', () => {
  const item = { id: 's', provider: 'codex' };
  const runtime = new SessionEventRuntime({ items: new Map([[item.id, item]]) });
  const recent = [{ id: 'chat', model: 'test', effort: 'high', settingsAt: 10, usage: { total: 15 } }];
  assert.equal(runtime.updateUsage(recent), false);

  item.providerSessionId = 'chat';
  assert.equal(runtime.updateUsage(recent), true);
  assert.equal(item.usage.total, 15);
  assert.equal(item.modelId, 'test');
  assert.equal(runtime.updateUsage(recent), false);
});
