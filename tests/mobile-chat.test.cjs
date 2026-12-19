'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ChatTranscripts, chatAvailable } = require('../electron/mobile-chat.cjs');
const { UUID } = require('../electron/account-history.cjs');

const line = value => `${JSON.stringify(value)}\n`;
function fixture(t, provider, lines) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-chat-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'conversation.jsonl');
  fs.writeFileSync(file, lines.map(line).join(''));
  const session = { id: 'one', provider, accountConfigDir: dir, providerSessionId: 'conversation' };
  let finds = 0;
  const chat = new ChatTranscripts({
    find: async () => { finds++; return file; },
    redact: value => value.replaceAll('sk-secret', '[redacted]'),
  });
  return { file, session, chat, finds: () => finds };
}

test('Claude transcript becomes chat items and tools finish in place', async t => {
  const f = fixture(t, 'claude', [
    { type: 'mode', sessionId: 'conversation' },
    { type: 'user', isMeta: true, message: { content: '<local-command-caveat>x</local-command-caveat>' } },
    { type: 'user', message: { content: [{ type: 'text', text: 'Fix the reader' }, { type: 'image', source: {} }] } },
    { type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'hidden' }] } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Checking the file. key sk-secret' }] } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tool-1', name: 'Edit', input: { file_path: 'lib/a.dart', old_string: 'old', new_string: 'new' } }] } },
    { type: 'api-request-blob', message: { content: [{ type: 'text', text: 'never shown' }] } },
    { type: 'assistant', isSidechain: true, message: { content: [{ type: 'text', text: 'sub-agent text' }] } },
  ]);
  const first = await f.chat.read(f.session);
  assert.equal(first.available, true);
  assert.equal(first.reset, true);
  assert.deepEqual(first.items.map(x => [x.kind, x.text || x.summary]), [
    ['user', 'Fix the reader'], ['assistant', 'Checking the file. key [redacted]'], ['tool', 'lib/a.dart'],
  ]);
  assert.equal(first.items[0].images, 1);
  assert.equal(first.items[2].status, 'running');
  assert.equal(first.items[2].detail, '- old\n+ new');

  fs.appendFileSync(f.file, line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tool-1', content: 'Edited' }] } }) + '{"type":"assistant","mess');
  const next = await f.chat.read(f.session, { epoch: first.epoch, after: first.cursor });
  assert.equal(next.reset, false);
  assert.deepEqual(next.items.map(x => [x.id, x.status, x.output]), [[first.items[2].id, 'done', 'Edited']]);
  fs.appendFileSync(f.file, 'age":{"content":"Done."}}\n');
  const last = await f.chat.read(f.session, { epoch: next.epoch, after: next.cursor });
  assert.deepEqual(last.items.map(x => x.text), ['Done.']);
  assert.ok(last.items[0].n > first.items[2].n);
  assert.equal(f.finds(), 1);
});

test('a pending question is available in full until it is answered', async t => {
  const ask = { questions: [{ question: 'Which one? sk-secret', header: 'Parser', multiSelect: true, options: [{ label: 'Keep', description: 'Smallest change' }, { label: 'Replace' }] }] };
  const f = fixture(t, 'claude', [
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: ask }] } },
  ]);
  assert.deepEqual(await f.chat.question(f.session), [{ question: 'Which one? [redacted]', header: 'Parser', multiple: true,
    options: [{ label: 'Keep', description: 'Smallest change' }, { label: 'Replace', description: '' }] }]);
  assert.equal((await f.chat.read(f.session)).items[0].summary, 'Which one? sk-secret'.replace('sk-secret', '[redacted]'));
  fs.appendFileSync(f.file, line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'q1', content: 'Keep' }] } }));
  assert.equal(await f.chat.question(f.session), null);
  fs.appendFileSync(f.file, line({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'q2', name: 'AskUserQuestion', input: { questions: 'bad' } }] } }));
  assert.equal(await f.chat.question(f.session), null);
  assert.equal(await f.chat.question({ ...f.session, remote: { host: 'h' } }), null);
});

test('Codex rollout skips injected context and pairs tool output', async t => {
  const f = fixture(t, 'codex', [
    { type: 'session_meta', payload: { id: 'conversation' } },
    { type: 'response_item', payload: { type: 'message', role: 'developer', content: [{ type: 'input_text', text: 'system' }] } },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '# AGENTS.md instructions for C:\\x' }] } },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Run the tests' }] } },
    { type: 'response_item', payload: { type: 'function_call', name: 'shell', call_id: 'c1', arguments: JSON.stringify({ command: ['npm', 'test'] }) } },
    { type: 'response_item', payload: { type: 'function_call_output', call_id: 'c1', output: JSON.stringify({ output: 'failed', metadata: { exit_code: 1 } }) } },
    { type: 'response_item', payload: { type: 'custom_tool_call', name: 'apply_patch', call_id: 'c2', input: '*** Begin Patch\n*** Update File: src/a.js\n@@\n-a\n+b\n*** End Patch' } },
    { type: 'response_item', payload: { type: 'custom_tool_call_output', call_id: 'c2', output: [{ type: 'input_text', text: 'Success' }] } },
    { type: 'response_item', payload: { type: 'reasoning', summary: [] } },
    { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Tests fail in one file.' }] } },
  ]);
  const result = await f.chat.read(f.session);
  assert.deepEqual(result.items.map(x => [x.kind, x.text || x.summary, x.status]), [
    ['user', 'Run the tests', undefined], ['tool', 'npm test', 'error'], ['tool', 'src/a.js', 'done'], ['assistant', 'Tests fail in one file.', undefined],
  ]);
});

test('chat is offered only for local Claude and Codex consoles with a record', async t => {
  assert.equal(chatAvailable({ provider: 'claude', accountConfigDir: 'x' }), true);
  assert.equal(chatAvailable({ provider: 'claude', accountConfigDir: 'x', remote: { host: 'h' } }), false);
  assert.equal(chatAvailable({ provider: 'shell', accountConfigDir: 'x' }), false);
  const chat = new ChatTranscripts({ find: async () => { throw new Error('not yet'); } });
  assert.deepEqual(await chat.read({ id: 'a', provider: 'claude', accountConfigDir: 'x' }), { available: false, reason: 'waiting' });
  assert.deepEqual(await chat.read({ id: 'a', provider: 'claude', accountConfigDir: 'x', providerSessionId: 'p' }), { available: false, reason: 'waiting' });
  // A new conversation (after /clear or an account switch) starts a new epoch.
  const f = fixture(t, 'claude', [{ type: 'user', message: { content: 'Hello' } }]);
  const first = await f.chat.read(f.session);
  const switched = await f.chat.read({ ...f.session, providerSessionId: 'other' }, { epoch: first.epoch, after: first.cursor });
  assert.notEqual(switched.epoch, first.epoch);
  assert.equal(switched.reset, true);
});

test('long records start from a whole line near the end', async t => {
  const filler = { type: 'assistant', message: { content: [{ type: 'text', text: 'x'.repeat(100000) }] } };
  const f = fixture(t, 'claude', [
    { type: 'user', message: { content: 'Oldest question' } },
    ...Array(60).fill(filler),
    { type: 'user', message: { content: 'Newest question' } },
  ]);
  const result = await f.chat.read(f.session);
  assert.equal(result.items.at(-1).text, 'Newest question');
  assert.ok(!result.items.some(x => x.text === 'Oldest question'));
  assert.ok(result.items.every(x => x.kind));
});

test('the real finder locates a Claude record by its session ID', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-chat-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const id = '238a2d15-0717-4bca-b2e9-00cb647a8e02';
  assert.ok(UUID.test(id));
  fs.mkdirSync(path.join(dir, 'projects', 'C--repo'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'projects', 'C--repo', `${id}.jsonl`), line({ type: 'mode', sessionId: id }) + line({ type: 'user', message: { content: 'Hi from disk' } }));
  const chat = new ChatTranscripts();
  const result = await chat.read({ id: 'one', provider: 'claude', accountConfigDir: dir, providerSessionId: id });
  assert.deepEqual(result.items.map(x => x.text), ['Hi from disk']);
});
