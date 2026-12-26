'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ChatTranscripts, chatAvailable } = require('../electron/mobile-chat.cjs');
const { UUID } = require('../electron/account-history.cjs');
const { requestsFile, requestLine } = require('../electron/request-digest.cjs');
const { Sessions } = require('../electron/sessions.cjs');
const { phoneSession } = require('../electron/projections.cjs');

const line = value => `${JSON.stringify(value)}\n`;
function fixture(t, provider, lines) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-chat-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'conversation.jsonl');
  fs.writeFileSync(file, lines.map(line).join(''));
  const session = { id: 'one', launchId: 'first', provider, accountConfigDir: dir, providerSessionId: 'conversation' };
  let finds = 0;
  const chat = new ChatTranscripts({
    root: dir, find: async () => { finds++; return file; },
    redact: value => value.replaceAll('sk-secret', '[redacted]'),
  });
  /** The text for the question on this screen, after the hooks of these calls: [name, input, other agent]. */
  const asks = async (calls, buffer = '') => {
    const requests = requestsFile(dir, session.id, session.launchId); fs.mkdirSync(path.dirname(requests), { recursive: true });
    fs.writeFileSync(requests, calls.map(([tool_name, tool_input, agent_id]) => requestLine({ session_id: 'conversation', agent_id, tool_name, tool_input })).join(''));
    const shown = await chat.request({ ...session, request: 'shown', buffer: buffer.replaceAll('\n', '\r\n'), cols: 60, rows: 12 });
    if (shown) assert.equal(shown.id, 'shown');
    return shown?.text;
  };
  return { file, session, chat, asks, finds: () => finds };
}
const calls = (list, more) => list.map(([id, name, input]) => ({ type: 'assistant', ...more, message: { content: [{ type: 'tool_use', id, name, input }] } }));
const finished = (id, more) => ({ type: 'user', ...more, message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } });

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

test('a permission question leads to exactly the call it asks about', async t => {
  const long = `git push origin main && ${'echo sk-secret && '.repeat(400)}rm -rf build`;
  const list = [['a', 'Bash', { command: 'npm test', description: 'Test' }], ['b', 'Bash', { command: long }], ['c', 'Write', { file_path: 'C:/bakery/new.txt', content: 'one\ntwo' }],
    ['d', 'WebFetch', { url: 'https://example.com/a', prompt: 'What is it?' }], ['e', 'mcp__notes__add', { text: 'Buy flour', tags: ['one', 'two'] }]];
  const f = fixture(t, 'claude', calls(list)), one = i => f.asks([list[i].slice(1)]); f.session.cwd = 'C:/bakery';
  assert.equal(await f.asks([['Bash', { description: 'Test', command: 'npm test' }]]), 'npm test', 'the order of the fields does not matter');
  assert.equal(await one(1), long.replaceAll('sk-secret', '[redacted]'), 'the end of a long command is there');
  assert.equal(await one(2), 'new.txt\none\ntwo');
  assert.equal(await one(3), 'WebFetch\nurl: https://example.com/a\nprompt: What is it?');
  assert.equal(await one(4), 'mcp__notes__add\ntext: Buy flour\ntags: ["one","two"]');
  assert.equal(await f.asks([['Bash', { command: 'rm -rf /' }]]), undefined, 'the record has no such call');
  assert.equal(await f.chat.request(f.session), null, 'no question is open');
  fs.appendFileSync(f.file, line(finished('a')));
  assert.equal(await one(0), undefined, 'a finished call asks nothing');
});

test('with several open questions the text belongs to the one on the screen', async t => {
  const rule = '\u254c'.repeat(47), choices = ' Do you want to proceed?\n \u276f 1. Yes\n   2. No\n \u2191 2 more lines\n esc to cancel';
  const about = (command, top = rule) => ` Bash command\n${top}\n${command}\n${rule}\n${choices}`;
  const ends = ['node a.js', 'node build-the-pages.js', 'node check-the-pages.js'].join('\n');
  const list = [['a', 'Bash', { command: 'npm test' }], ['b', 'Bash', { command: 'npm run check' }], ['c', 'Edit', { file_path: 'C:/bakery/a.js', old_string: '1', new_string: '2' }], ['d', 'Bash', { command: ends }]];
  const f = fixture(t, 'claude', calls(list)), [test, check, edit, long] = list.map(x => x.slice(1)), mine = [test, check];
  assert.equal(await f.asks(mine, about(' npm test')), 'npm test'); assert.equal(await f.asks(mine, about(' npm run check')), 'npm run check');
  assert.equal(await f.asks(mine, ''), undefined, 'the question is not drawn yet');
  assert.equal(await f.asks(mine, about(' npm run')), undefined, 'neither of them');
  assert.equal(await f.asks([test, edit], ` Edit file\n${rule}\n 1 -1\n 1 +2\n${rule}\n Do you want to make this edit to a.js?\n \u276f 1. Yes`), 'C:/bakery/a.js\n- 1\n+ 2');
  // A low console shows only the end of a long command.
  const end = ` \u2502 node build-the-pages.js\n \u2502 node check-the-pages.js\n${rule}\n${choices}`;
  assert.equal(await f.asks([test, long], end), ends);
  assert.equal(await f.asks([test, long], ` ages.js\n${rule}\n${choices}`), undefined, 'too little to tell');

  // Other agents of the conversation ask in the same console. Their calls stand in records of their own.
  const folder = path.join(path.dirname(f.file), 'conversation', 'subagents'), other = { isSidechain: true }; fs.mkdirSync(folder, { recursive: true });
  const same = `node z.js\n${ends.split('\n').slice(1).join('\n')}`, theirs = ['Bash', { command: 'npm run other' }, 'a1'], alike = ['Bash', { command: same }, 'a1'];
  fs.writeFileSync(path.join(folder, 'agent-a1.jsonl'), calls([['x', ...theirs], ['y', ...alike]], other).map(line).join(''));
  assert.equal(await f.asks([theirs]), 'npm run other');
  assert.equal(await f.asks([theirs, test], about(' npm run other')), 'npm run other'); assert.equal(await f.asks([theirs, test], about(' npm test')), 'npm test');
  assert.equal(await f.asks([alike, long], end), undefined, 'both end in the same way');
  const missing = ['Bash', { command: 'npm run missing' }, 'a2'];
  assert.equal(await f.asks([missing, test], about(' npm run missing')), undefined, 'no record of that agent');
  assert.equal(await f.asks([missing, test], about(' npm test')), 'npm test');
  assert.doesNotMatch(JSON.stringify((await f.chat.read(f.session)).items), /npm run other/, 'the chat keeps to the main agent');
  // Answered ones are out of the way, also while the next one is not drawn yet.
  fs.appendFileSync(path.join(folder, 'agent-a1.jsonl'), line(finished('x', other)));
  assert.equal(await f.asks([theirs, test]), 'npm test');
  fs.appendFileSync(f.file, line(finished('a')));
  assert.equal(await f.asks(mine), 'npm run check');
});

test('a plan is a message to read, and so is the answer typed to it', async t => {
  const plan = '# Bakery pages\n\n1. Opening times at the top.', input = { plan: `${plan}\n`, planFilePath: 'C:/plans/a.md' };
  const no = "The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file).";
  const f = fixture(t, 'claude', [{ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'p', name: 'ExitPlanMode', input }, { type: 'tool_use', id: 'b', name: 'Bash', input: { command: 'npm test' } }] } }]);
  const shown = async () => (await f.chat.read(f.session)).items.map(x => [x.kind, x.text || x.summary, x.status]);
  assert.equal(await f.asks([['ExitPlanMode', input]]), plan);
  assert.deepEqual(await shown(), [['assistant', plan, undefined], ['tool', 'npm test', 'running']]);
  fs.appendFileSync(f.file, line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'p', is_error: true, content: `${no} To tell you how to proceed, the user said:\nPlease make it smaller.` },
    { type: 'tool_result', tool_use_id: 'b', is_error: true, content: `${no} STOP what you are doing and wait for the user to tell you how to proceed.` }] } }));
  assert.deepEqual(await shown(), [['assistant', plan, undefined], ['tool', 'npm test', 'stopped'], ['user', 'Please make it smaller.', undefined]]);
  const codex = fixture(t, 'codex', [['assistant', `Here it is.\n<proposed_plan>\n${plan}\n</proposed_plan>`], ['assistant', '<main> holds the page.'], ['user', '<environment_context>private</environment_context>']]
    .map(([role, text]) => ({ type: 'response_item', payload: { type: 'message', role, content: [{ type: `${role === 'user' ? 'in' : 'out'}put_text`, text }] } })));
  assert.deepEqual((await codex.chat.read(codex.session)).items.map(x => [x.kind, x.text]), [['assistant', `Here it is.\n\n${plan}`], ['assistant', '<main> holds the page.']]);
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

test('a shown preview becomes a row that leads to its pictures', async t => {
  const id = '0b6c4a52-6a0e-4b57-9f0b-0f6f3c7f9a11', call = { tool: 'dock/show_preview', arguments: { question: 'Which start page?', items: [] } };
  const claude = fixture(t, 'claude', [
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'p1', name: 'mcp__paddock__dock_call', input: call }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'p1', content: [{ type: 'text', text: JSON.stringify({ id, shown: true, pictures: ['C:/private/a.png'] }) }] }] } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'p2', name: 'mcp__paddock__dock_call', input: { ...call, arguments: JSON.stringify(call.arguments) } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'p2', is_error: true, content: '"a.png" was not found.' }] } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'p3', name: 'mcp__paddock__dock_call', input: { tool: 'dock/notify', arguments: {} } }] } },
  ]);
  const items = (await claude.chat.read(claude.session)).items;
  assert.deepEqual(items.slice(0, 2).map(x => [x.name, x.summary, x.status, x.preview, x.output]), [
    ['Preview', 'Which start page?', 'done', id, undefined], ['Preview', 'Which start page?', 'error', undefined, '"a.png" was not found.'],
  ]);
  assert.notEqual(items[2].name, 'Preview');
  const codex = fixture(t, 'codex', [
    { type: 'response_item', payload: { type: 'function_call', name: 'mcp__paddock__dock_call', call_id: 'c1', arguments: JSON.stringify(call) } },
    { type: 'response_item', payload: { type: 'function_call_output', call_id: 'c1', output: JSON.stringify({ id, shown: true }) } },
  ]);
  assert.deepEqual((await codex.chat.read(codex.session)).items.map(x => [x.name, x.summary, x.status, x.preview]), [['Preview', 'Which start page?', 'done', id]]);
});

test('chat is offered only for local Claude and Codex consoles with a record', async t => {
  assert.equal(chatAvailable({ provider: 'claude', accountConfigDir: 'x' }), true);
  assert.equal(chatAvailable({ provider: 'claude', accountConfigDir: 'x', remote: { host: 'h' } }), false);
  assert.equal(chatAvailable({ provider: 'shell', accountConfigDir: 'x' }), false);
  assert.equal(chatAvailable({ provider: 'claude', accountConfigDir: 'x', claudeTarget: { kind: 'wsl' } }), false);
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

test('the phone hears that a console has a chat, and what it asks about, without the folder of its account', () => {
  const console = { id: 'one', slot: 1, provider: 'claude', alive: true, state: 'attention', accountConfigDir: 'C:/accounts/baker', request: 'digest' };
  const sessions = Object.assign(Object.create(Sessions.prototype), { items: new Map([['one', console], ['two', { ...console, id: 'two', slot: 2, remote: { host: 'h' }, request: '' }]]), isBusy: () => false });
  const [local, remote] = sessions.list().map(phoneSession);
  assert.deepEqual([local.chat, local.request, remote.chat, remote.request], [true, 'digest', false, '']);
  assert.ok(!JSON.stringify([sessions.list(), local]).includes('accounts/baker'));
});

test('after an account switch the chat goes on in the folder of the other account', async t => {
  const f = fixture(t, 'claude', [{ type: 'user', message: { content: 'Hello' } }]), other = path.join(f.session.accountConfigDir, 'other.jsonl');
  fs.writeFileSync(other, line({ type: 'user', message: { content: 'Hello' } }) + line({ type: 'assistant', message: { content: 'From the other account.' } }));
  const chat = new ChatTranscripts({ find: async folder => folder === 'other' ? other : f.file });
  const before = await chat.read(f.session), after = await chat.read({ ...f.session, accountConfigDir: 'other' }, { epoch: before.epoch, after: before.cursor });
  assert.equal(after.reset, true);
  assert.deepEqual(after.items.map(x => x.text), ['Hello', 'From the other account.']);
});

test('after a restart the chat is read again, and the old open question is over', async t => {
  const ask = { type: 'assistant', timestamp: '2026-12-26T09:59:00Z', message: { content: [{ type: 'tool_use', id: 'q', name: 'AskUserQuestion', input: { questions: [{ question: 'Which one?', options: [{ label: 'Keep' }] }] } }] } };
  const f = fixture(t, 'claude', [ask]), first = { ...f.session, launchId: 'a', createdAt: Date.parse('2026-12-26T09:00:00Z') }, second = { ...first, launchId: 'b', createdAt: Date.parse('2026-12-26T10:00:00Z') };
  const before = await f.chat.read(first);
  assert.equal(before.items[0].status, 'running');
  assert.equal((await f.chat.question(first))[0].question, 'Which one?');
  const after = await f.chat.read(second, { epoch: before.epoch, after: before.cursor });
  assert.deepEqual([after.reset, after.items[0].status, await f.chat.question(second)], [true, 'stopped', null]);
});

test('long records start from a whole line near the end', async t => {
  const filler = { type: 'assistant', message: { content: [{ type: 'text', text: 'x'.repeat(100000) }] } };
  const f = fixture(t, 'claude', [
    { type: 'user', message: { content: 'Oldest question' } },
    ...Array(170).fill(filler),
    { type: 'user', message: { content: 'Newest question' } },
  ]);
  const result = await f.chat.read(f.session);
  assert.equal(result.items.at(-1).text, 'Newest question');
  assert.ok(!result.items.some(x => x.text === 'Oldest question'));
  assert.ok(result.items.every(x => x.kind));
  assert.equal(result.earlier, true, 'the phone says that there is more');
  const short = fixture(t, 'claude', [{ type: 'user', message: { content: 'Hello' } }]);
  assert.equal((await short.chat.read(short.session)).earlier, undefined);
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
