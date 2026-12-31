'use strict';
// The way from OpenCode to a model that Paddock can start. The model is a small server that can be off.
const test = require('node:test'), assert = require('node:assert/strict'), http = require('node:http');
const { LocalModelRelay } = require('../electron/local-model-relay.cjs');

const settled = (time = 20) => new Promise(resolve => setTimeout(resolve, time));
async function setup(t, { start } = {}) {
  const pc = { heard: [], starts: 0, had: 0, stopping: false, answer: null }, words = { model: 'local', stream: true, messages: [{ role: 'user', content: 'Guten Morgen, Grüße' }] };
  const server = http.createServer(async (request, response) => { let body = ''; for await (const part of request) body += part; pc.heard.push({ url: request.url, headers: request.headers, body: JSON.parse(body) }); pc.answer = response; pc.reply?.(response); });
  const on = port => new Promise(resolve => server.listen(port, '127.0.0.1', resolve)), off = () => { const done = new Promise(resolve => server.close(resolve)); server.closeAllConnections(); return done; };
  await on(0); const { port } = server.address(); await off();
  const relay = new LocalModelRelay({ origin: `http://127.0.0.1:${port}`, start: () => { pc.starts++; return start({ pc, on: () => on(port) }); }, had: () => { pc.had++; }, stopping: () => pc.stopping, again: 5 }), place = `${await relay.address()}/v1/chat/completions`;
  t.after(() => { relay.server.close(); relay.server.closeAllConnections(); server.close(); server.closeAllConnections(); });
  const say = (options = {}) => fetch(place, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Session': 'c1' }, body: JSON.stringify(words), ...options });
  return { pc, relay, place, port, words, say, on: () => on(port), off };
}

test('a message waits until the model answers, and the answer comes word by word', { timeout: 10_000 }, async t => {
  const f = await setup(t, { start: async ({ pc, on }) => { if (pc.starts === 3) await on(); } }); f.pc.reply = response => { response.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-Model': 'big' }); response.flushHeaders(); };
  const response = await f.say(); assert.deepEqual([f.pc.starts, response.status, response.headers.get('x-model'), response.headers.get('content-type')], [3, 200, 'big', 'text/event-stream'], 'before the first word');
  const [{ url, headers, body }] = f.pc.heard; assert.deepEqual([url, headers['x-session'], headers.host, body], ['/v1/chat/completions', 'c1', `127.0.0.1:${f.port}`, f.words]);
  const reader = response.body.getReader(), next = async () => { const { value, done } = await reader.read(); return done ? null : new TextDecoder().decode(value); };
  f.pc.answer.write('data: Guten\n\n'); assert.equal(await next(), 'data: Guten\n\n', 'nothing is held back'); f.pc.answer.end('data: Tag\n\n'); assert.deepEqual([await next(), await next()], ['data: Tag\n\n', null]);
  f.pc.reply = response => response.writeHead(503, { 'Content-Type': 'application/json' }).end('{"error":"busy"}'); const busy = await f.say(); assert.deepEqual([busy.status, await busy.json(), f.pc.starts, f.pc.had], [503, { error: 'busy' }, 3, 2], 'its own answers stay as they are');
});

test('the reason comes back when the model cannot be started, and the next message tries again', { timeout: 10_000 }, async t => {
  const f = await setup(t, { start: async () => { throw new Error('Close the game “X”, then try again.'); } });
  for (const count of [1, 2]) { const response = await f.say(); assert.deepEqual([response.status, (await response.json()).error.message, f.pc.starts], [400, 'Close the game “X”, then try again.', count]); }
});

test('only the messages of OpenCode get through, and nothing else starts a model', { timeout: 10_000 }, async t => {
  const f = await setup(t, { start: async () => { throw new Error('no'); } }), other = (options, body = '{}') => new Promise((resolve, reject) => { http.request(f.place, { method: 'POST', ...options }, response => { response.resume(); resolve(response.statusCode); }).on('error', reject).end(body); });
  assert.deepEqual([(await fetch(f.place)).status, (await f.say({ headers: { Origin: 'https://example.com' } })).status, (await f.say({ headers: { Origin: 'null' } })).status, await other({ headers: { Host: 'example.com' } }), await other({ path: '/v1/models' }), await other({ path: 'http://example.com/v1/chat/completions' })], Array(6).fill(403)); assert.equal(f.pc.starts, 0);
});

test('a connection that breaks on one side breaks on the other, and nobody asks for what nobody waits for', { timeout: 10_000 }, async t => {
  const f = await setup(t, { start: async () => {} }); await f.on(); f.pc.reply = response => { response.writeHead(200); response.write('one'); };
  const stop = new AbortController(), response = await f.say({ signal: stop.signal }), ended = new Promise(resolve => f.pc.answer.once('close', resolve)); stop.abort(); await assert.rejects(response.text(), { name: 'AbortError' }); await ended;
  const cut = await f.say(); f.pc.answer.destroy(); await assert.rejects(cut.text()); f.pc.reply = response => response.destroy(); await assert.rejects(f.say()); assert.deepEqual([f.pc.had, f.pc.starts], [3, 0]);
  await f.off(); const left = new AbortController(), late = f.say({ signal: left.signal }); await settled(40); left.abort(); await assert.rejects(late, { name: 'AbortError' }); await settled(40);
  const { starts } = f.pc; assert.ok(starts > 1 && starts < 20, `${starts} tries, with a pause between them`); await settled(60); assert.deepEqual([f.pc.starts, f.pc.had], [starts, 3]);
});

test('a server that is told to stop ends its answers at once and gets no new message', { timeout: 10_000 }, async t => {
  const f = await setup(t, { start: async ({ pc }) => { if (pc.starts === 1) throw new Error('It was stopped.'); pc.stopping = false; } }), stops = () => { f.pc.stopping = true; f.relay.cut(); };
  await f.on(); f.pc.reply = response => { response.writeHead(200); response.write('one'); }; const cut = await f.say(), ended = new Promise(resolve => f.pc.answer.once('close', resolve)); stops(); await assert.rejects(cut.text()); await ended;
  f.pc.stopping = false; f.pc.reply = null; const waits = f.say(); while (f.pc.heard.length < 2) await settled(5); stops(); const told = await waits; assert.deepEqual([told.status, (await told.json()).error.message, f.pc.had], [400, 'It was stopped.', 2], 'no answer had begun');
  f.pc.reply = response => { assert.equal(f.pc.stopping, false); response.end('again'); }; assert.equal(await (await f.say()).text(), 'again'); assert.deepEqual([f.pc.starts, f.pc.heard.length], [2, 3], 'the next message waits for the end of the stop');
});
