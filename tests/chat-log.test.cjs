'use strict';
// The records of Claude Code 2.1.358 and Codex 0.166 to 0.179, in the shapes these programs write.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ChatLog } = require('../electron/chat-log.cjs');
const { shortPath, requestText } = require('../electron/chat-steps.cjs');

function read(provider, entries, log = new ChatLog('key', 'C:\\Projects\\bakery')) {
  const buffer = Buffer.from(entries.map(entry => `${JSON.stringify(entry)}\n`).join(''));
  log.base = (log.base || 0) + log.parse(buffer, provider, log.base || 0);
  return log;
}
const items = log => log.order.map(id => log.items.get(id));
const lines = log => items(log).map(x => x.kind === 'tool' ? `${x.name} | ${x.summary} | ${x.status}` : `${x.kind}: ${x.text}`);
const says = text => ({ type: 'user', message: { role: 'user', content: text } });
const calls = (id, name, input) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } });
const returns = (id, content, is_error = false) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] } });

test('Claude: the chat has what the person sent and saw, and nothing the program keeps for itself', () => {
  assert.deepEqual(lines(read('claude', [
    says('Bake a page'),
    { type: 'assistant', thinkingDisplay: 'updates', message: { content: [{ type: 'thinking', thinking: '' }] } },
    { type: 'assistant', thinkingDisplay: 'updates', message: { content: [{ type: 'thinking', thinking: 'I look at the start page first.\n\n' }] } },
    { type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'private' }] } },
    { type: 'attachment', attachment: { type: 'queued_command', commandMode: 'prompt', prompt: 'and make it blue' } },
    { type: 'attachment', attachment: { type: 'queued_command', commandMode: 'prompt', prompt: [{ type: 'text', text: 'like this' }, { type: 'image', source: {} }] } },
    { type: 'attachment', attachment: { type: 'queued_command', commandMode: 'task-notification', prompt: '<task-notification>done</task-notification>' } },
    { type: 'system', subtype: 'local_command', content: '<command-name>/effort</command-name>\n<command-message>effort</command-message>\n<command-args>max</command-args>' },
    { type: 'system', subtype: 'local_command', content: '<local-command-stdout>Set effort level to \x1b[1mmax\x1b[22m</local-command-stdout>' },
    { type: 'system', subtype: 'informational', level: 'notice', content: 'Usage limit reached. Continues at 3am' },
    { type: 'system', subtype: 'informational', level: 'info', content: 'internal' },
    { type: 'system', subtype: 'compact_boundary', content: 'Conversation compacted' },
    { ...says('This session is being continued from a previous conversation'), isCompactSummary: true },
    { ...says('<command-message>review</command-message>\n<command-name>/review</command-name>\n<command-args>the page</command-args>') },
    { ...says('[Image: original 100x100]'), isMeta: true },
    { type: 'api-request', message: { content: 'sent to the provider' } }
  ])), ['user: Bake a page', 'assistant: I look at the start page first.', 'user: and make it blue', 'user: like this', 'user: /effort max', 'assistant: Set effort level to max',
    'assistant: Usage limit reached. Continues at 3am', 'user: /review the page']);
});

test('the program says who wrote a message, and marks around a pasted text are not part of it', () => {
  const human = { origin: { kind: 'human' } }, mark = end => `<${end}pasted_content id="4bb5">`, paste = `Look at this: \n\n${mark('')}\nRow 1\nRow 2\n${mark('/')}\n\n and make it blue`;
  const claude = read('claude', [{ ...says('<button> looks off'), ...human }, { ...says(paste), ...human }, { ...says(`\n\n${mark('')}\nRow 1\nRow 2\n${mark('/')}\n`), ...human },
    { type: 'attachment', attachment: { type: 'queued_command', commandMode: 'prompt', prompt: '<b> too', ...human } }, { ...says('<command-name>/review</command-name>\n<command-args>the page</command-args>'), ...human },
    { ...says('A note of the program'), origin: { kind: 'task-notification' } }, { ...says('[Request interrupted by user]'), ...human }]);
  assert.deepEqual(lines(claude), ['user: <button> looks off', 'user: Look at this: \nRow 1\nRow 2\n and make it blue', 'user: Row 1\nRow 2', 'user: <b> too', 'user: /review the page']);
  const message = (text, ...kinds) => ({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }], ...(kinds.length ? { internal_chat_message_metadata_passthrough: { content_item_kinds: kinds } } : {}) } });
  assert.deepEqual(lines(read('codex', [message('Say little.', 'agents_md.instructions'), message('<button> looks off', 'user.text'), message('<environment_context>private</environment_context>'), message('Hello')])),
    ['user: <button> looks off', 'user: Hello']);
});

test('a command that the person ran reads like a message, with what it printed below it', () => {
  const local = content => ({ type: 'system', subtype: 'local_command', content }), shell = (command, exit_code, aggregated_output) =>
    event({ type: 'CommandExecution', id: command, command: ['powershell.exe', '-Command', command], source: 'user_shell', status: exit_code ? 'failed' : 'completed', exit_code, aggregated_output });
  const claude = read('claude', [says('<bash-input>npm test</bash-input>'), says('<bash-stdout>12 tests\n12 passed</bash-stdout><bash-stderr></bash-stderr>'),
    says('<bash-input>ls /none</bash-input>'), says('<bash-stdout></bash-stdout><bash-stderr>ls: cannot access</bash-stderr>'),
    local('<command-name>/context</command-name>\n<command-args></command-args>'), local('<local-command-stdout>\x1b[1mContext usage\x1b[22m\n* 5%</local-command-stdout>'),
    { type: 'system', subtype: 'informational', level: 'warning', content: 'Unknown command: /bake' }]);
  assert.deepEqual(lines(claude), ['user: !npm test', 'Output | 12 tests | done', 'user: !ls /none', 'Output | ls: cannot access | done', 'user: /context',
    'assistant: ````\nContext usage\n* 5%\n````', 'user: /bake', 'assistant: Unknown command: /bake']);
  // The slider of the effort shows its level beside the message box. What else it says stays.
  const slider = '<command-name>/effort</command-name>\n<command-args></command-args>', answer = text => local(`<local-command-stdout>${text}</local-command-stdout>`), notice = { type: 'system', subtype: 'informational', level: 'notice', content: 'Usage limit reached' };
  assert.deepEqual(lines(read('claude', [local(slider), answer('Set effort level to \x1b[1mhigh\x1b[22m (this session only): Comprehensive'), local(slider), notice, answer('Cancelled'), answer('Cancelled'), local(slider), answer('This model has no effort')])),
    ['assistant: Usage limit reached', 'assistant: Cancelled', 'assistant: This model has no effort']);
  assert.deepEqual(lines(read('claude', [says('Bake'), says(slider), says('<local-command-stdout>Set effort level to high (this session only)</local-command-stdout>'), says('/effort')])), ['user: Bake', 'user: /effort'], 'newer versions write it as a message');
  assert.equal(items(claude)[1].output, '12 tests\n12 passed');
  const codex = read('codex', [shell('npm test', 0, '12 tests\r\n12 passed\r\n'), { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<user_shell_command>\nnpm test\n</user_shell_command>' }] } },
    shell('mkdir a', 0, ''), shell('exit 3', 3, '')]);
  assert.deepEqual(lines(codex), ['user: !npm test', 'Output | 12 tests | done', 'user: !mkdir a', 'Output | None | done', 'user: !exit 3', 'Output | Exit code 3 | error']);
});

test('what an earlier launch of the program left open ended with it', () => {
  const at = (timestamp, entry) => ({ ...entry, timestamp }), started = Date.parse('2026-12-26T10:00:00Z'), before = '2026-12-26T09:59:00Z', after = '2026-12-26T10:00:01Z';
  const ask = id => calls(id, 'AskUserQuestion', { questions: [{ question: `Which ${id}?`, options: [{ label: 'Blue' }] }] });
  const log = read('claude', [at(before, ask('colour')), at(after, ask('size'))], new ChatLog('key', '', started));
  assert.deepEqual(lines(log), ['Question | Which colour? | stopped', 'Question | Which size? | running']);
  assert.deepEqual([...log.calls.keys()], ['size'], 'the program does not ask the old question any more');
  const codex = read('codex', [at(before, script('c1', 'await tools.exec_command({cmd:"npm start"})')), at(after, script('c2', 'await tools.exec_command({cmd:"npm test"})'))], new ChatLog('key', '', started));
  assert.deepEqual(lines(codex), ['Shell | npm start | stopped', 'Shell | npm test | running']);
});

test('Claude: a step says what it does in one line, and the details keep the rest', () => {
  const log = read('claude', [
    calls('a', 'Bash', { command: 'cd /c/Projects/bakery && npm test', description: 'Run the tests' }), calls('b', 'Bash', { command: 'npm test' }),
    calls('c', 'Read', { file_path: 'C:\\Projects\\bakery\\src\\page.js' }), calls('d', 'Edit', { file_path: 'D:\\somewhere\\else\\with\\a\\long\\path\\to\\page.css', old_string: 'red', new_string: 'blue' }),
    calls('e', 'Grep', { pattern: 'bread', path: 'C:\\Projects\\bakery\\src' }), calls('f', 'mcp__paddock__dock_call', { tool: 'dock/tasks', arguments: {} }),
    calls('g', 'AskUserQuestion', { questions: [{ question: 'Which colour?', options: [{ label: 'Blue' }] }] }), returns('a', `${'.'.repeat(3000)}\n2 failed`, true),
    calls('h', 'PowerShell', { command: "@'\nimport os\n'@ | python -" })
  ]);
  assert.deepEqual(lines(log), ['Bash | Run the tests | error', 'Bash | npm test | running', 'Read | src/page.js | running', 'Edit | …/with/a/long/path/to/page.css | running',
    'Grep | bread | running', 'paddock | dock_call dock/tasks | running', 'Question | Which colour? | running', 'PowerShell | import os | running']);
  const [tests, , , edit] = items(log);
  assert.equal(tests.detail, 'cd /c/Projects/bakery && npm test');
  assert.ok(tests.output.startsWith('…\n') && tests.output.endsWith('2 failed'), 'a command says at its end whether it worked');
  assert.equal(edit.detail, 'D:\\somewhere\\else\\with\\a\\long\\path\\to\\page.css\n- red\n+ blue');
});

test('Claude: a new turn stops what was left open, a message in between does not', () => {
  const log = read('claude', [says('Go'), calls('a', 'Bash', { command: 'npm test' }), { type: 'attachment', attachment: { type: 'queued_command', commandMode: 'prompt', prompt: 'quickly' } }]);
  assert.equal(items(log)[1].status, 'running');
  read('claude', [says('[Request interrupted by user]')], log);
  assert.equal(items(log)[1].status, 'stopped');
  read('claude', [returns('a', 'ok')], log);
  assert.deepEqual(lines(log), ['user: Go', 'Bash | npm test | done', 'user: quickly']);
});

test('Claude: what the person refused or stopped did not fail, and own words are a message', () => {
  const refused = 'The user doesn\'t want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file).', stop = ' STOP what you are doing and wait for the user to tell you how to proceed.';
  assert.deepEqual(lines(read('claude', [
    calls('a', 'Bash', { command: 'npm publish' }), returns('a', refused + stop, true),
    calls('b', 'Bash', { command: 'npm test' }), returns('b', `${refused}${stop} Correction to the text above: this call was stopped while running, not refused before it ran.`, true),
    calls('c', 'Write', { file_path: 'a.txt', content: 'a' }), returns('c', `${refused} To tell you how to proceed, the user said:\nrather b.txt`, true),
    calls('d', 'Bash', { command: 'ls /none' }), returns('d', 'Exit code 2\nls: cannot access', true)
  ])), ['Bash | npm publish | stopped', 'Bash | npm test | stopped', 'Write | a.txt | stopped', 'user: rather b.txt', 'Bash | ls /none | error']);
});

const event = item => ({ type: 'event_msg', payload: { type: 'item_completed', item } });
const script = (call_id, input) => ({ type: 'response_item', payload: { type: 'custom_tool_call', status: 'completed', name: 'exec', call_id, input } });
const ended = (call_id, ...text) => ({ type: 'response_item', payload: { type: 'custom_tool_call_output', call_id, output: text.map(x => ({ type: 'input_text', text: x })) } });
const ran = (command, exit_code = 0, id = 'exec-1') => event({ type: 'CommandExecution', id, command: ['powershell.exe', '-Command', command], status: exit_code ? 'failed' : 'completed', exit_code, aggregated_output: `out of ${command}` });

test('Codex: the finished steps of a script take the place of the script', () => {
  const log = read('codex', [script('c1', 'const r = await tools.exec_command({cmd:"npm test"}); text(r.output)')]);
  assert.deepEqual(lines(log), ['Shell | npm test | running']);
  read('codex', [ran('npm test', 1), ended('c1', 'Script completed\nWall time 0.4 seconds\nOutput:\n', '{"exit_code":1}')], log);
  assert.deepEqual(lines(log), ['Shell | npm test | error']);
  assert.equal(items(log)[0].output, 'out of npm test');
  read('codex', [script('c2', 'await Promise.allSettled([tools.exec_command({cmd:`git status`}),tools.exec_command({cmd:`git log`})])'), ran('git log'), ran('git status'), ended('c2', 'Script completed\nWall time 0.1 seconds\nOutput:\n')], log);
  assert.deepEqual(lines(log).slice(1), ['Shell | git log | done', 'Shell | git status | done']);
});

test('Codex: changed files, tools, pictures and searches read like steps', () => {
  const preview = '0b6c4a52-6a0e-4b57-9f0b-0f6f3c7f9a11', log = read('codex', [
    script('c1', 'text(await tools.apply_patch("*** Begin Patch\\n*** Update File: src/page.js\\n@@\\n-a\\n+b\\n*** End Patch"))')]);
  assert.deepEqual(lines(log), ['Edit | src/page.js | running']);
  read('codex', [event({ type: 'FileChange', id: 'x', status: 'completed', changes: { 'C:\\Projects\\bakery\\src\\page.js': { type: 'update', unified_diff: '@@ -1 +1 @@\n-a\n+b' }, 'C:\\Projects\\bakery\\new.txt': { type: 'add', content: 'one\ntwo\n' } } }), ended('c1', 'Script completed\nOutput:\n', '{}'),
    script('c2', 'await tools.mcp__paddock__dock_call({tool:"dock/show_preview"})'),
    event({ type: 'McpToolCall', id: 'y', server: 'paddock', tool: 'dock_call', arguments: { tool: 'dock/show_preview', arguments: { question: 'Which page?' } }, status: 'completed', result: { content: [{ type: 'text', text: JSON.stringify({ id: preview }) }] } }),
    event({ type: 'ImageView', id: 'z', path: 'C:\\Projects\\bakery\\shot.png' }), event({ type: 'Extension', kind: 'web.search', query: 'bread', action: { type: 'search' } }),
    event({ type: 'Extension', kind: 'web.search', action: { type: 'open_page' }, results: [{ title: 'Baking times' }] }),
    event({ type: 'Extension', kind: 'clock.sleep', durationMs: 5 }), event({ type: 'Reasoning', summary_text: ['private'] })], log);
  assert.deepEqual(lines(log), ['Edit | src/page.js, new.txt | done', 'Preview | Which page? | done', 'Image | shot.png | done', 'Web | bread | done', 'Web | Baking times | done']);
  assert.equal(items(log)[0].detail, 'src/page.js\n@@ -1 +1 @@\n-a\n+b\nnew.txt\n+ one\n+ two');
  assert.equal(items(log)[1].preview, preview);
});

test('Codex: waiting for a long script goes on in its row', () => {
  const wait = { type: 'response_item', payload: { type: 'function_call', name: 'wait', call_id: 'c2', arguments: '{"cell_id":"7","yield_time_ms":1000}' } };
  const log = read('codex', [script('c1', 'await tools.exec_command({cmd:"npm run build"})'), ended('c1', 'Script running with cell ID 7\nWall time 10.0 seconds\nOutput:\n'), wait]);
  assert.deepEqual(lines(log), ['Shell | npm run build | running']);
  read('codex', [ran('npm run build'), ended('c2', 'Script completed\nOutput:\n'), script('c3', 'await tools.write_stdin({session_id:4,chars:"",yield_time_ms:500})'), ended('c3', 'Script completed\nOutput:\n')], log);
  assert.deepEqual(lines(log), ['Shell | npm run build | done'], 'a script that only waits has no row');
  read('codex', [script('c4', 'await tools.exec_command({cmd:"npm start"})'), { type: 'event_msg', payload: { type: 'turn_aborted' } }], log);
  assert.equal(items(log).at(-1).status, 'stopped');
});

test('Codex: calls without finished steps keep their own result', () => {
  const call = (call_id, name, args, extra = {}) => ({ type: 'response_item', payload: { type: 'function_call', name, call_id, arguments: JSON.stringify(args), ...extra } });
  const output = (call_id, text) => ({ type: 'response_item', payload: { type: 'function_call_output', call_id, output: text } });
  const log = read('codex', [
    call('a', 'exec_command', { cmd: 'npm test' }), output('a', 'Chunk ID: 1f2e\nWall time: 0.5 seconds\nProcess exited with code 1\nOriginal token count: 4\nOutput:\n1 failed'),
    call('b', 'exec_command', { cmd: 'ls' }), output('b', 'Chunk ID: 1f2e\nWall time: 0.5 seconds\nProcess exited with code 0\nOriginal token count: 4\nOutput:\npage.js'),
    call('c', 'add_note', { text: 'Buy flour' }, { namespace: 'mcp__notes' }), output('c', 'added'),
  ]);
  assert.deepEqual(items(log).map(x => [x.name, x.summary, x.status, x.output]), [['Shell', 'npm test', 'error', '1 failed'], ['Shell', 'ls', 'done', 'page.js'], ['notes', 'add_note Buy flour', 'done', 'added']]);
});

test('Codex: what the person refused or stopped did not fail', () => {
  const call = (call_id, name, args) => ({ type: 'response_item', payload: { type: 'function_call', name, call_id, arguments: JSON.stringify(args) } });
  const output = (call_id, value) => ({ type: 'response_item', payload: { type: 'function_call_output', call_id, output: value } });
  const tool = (id, message) => event({ type: 'McpToolCall', id, server: 'notes', tool: 'add_note', arguments: { text: 'Buy flour' }, status: 'failed', error: { message } });
  const log = read('codex', [
    call('a', 'exec_command', { cmd: 'npm publish' }), event({ type: 'CommandExecution', id: 'a', command: ['powershell.exe', '-Command', 'npm publish'], status: 'declined' }), output('a', 'Wall time: 3.9 seconds\naborted by user'),
    call('b', 'exec_command', { cmd: 'npm test' }), output('b', 'Wall time: 4.2 seconds\naborted by user'),
    call('c', 'request_user_input', { questions: [{ id: 'colour', question: 'Which colour?', options: [{ label: 'Blue' }] }] }), output('c', 'aborted by user after 2.7s'),
    tool('d', 'user cancelled MCP tool call'), tool('e', 'the server is gone')
  ]);
  assert.deepEqual(items(log).map(x => [x.summary, x.status, x.output]), [['npm publish', 'stopped', ''], ['npm test', 'stopped', ''], ['Which colour?', 'stopped', ''],
    ['add_note Buy flour', 'stopped', ''], ['add_note Buy flour', 'error', 'the server is gone']]);
});

test('a question shows its choices, and the answer is what the person said', () => {
  const questions = [{ id: 'colour', header: 'Colour', question: 'Which colour?', options: [{ label: 'Blue', description: 'Like the sky' }, { label: 'Green', description: '' }] }];
  const claude = read('claude', [calls('q', 'AskUserQuestion', { questions }),
    { ...returns('q', 'User has answered your questions: "Which colour?"="Green". You can now continue.'), toolUseResult: { questions, answers: { 'Which colour?': 'Green' } } }]);
  const codex = read('codex', [{ type: 'response_item', payload: { type: 'function_call', name: 'request_user_input', call_id: 'q', arguments: JSON.stringify({ questions }) } },
    { type: 'response_item', payload: { type: 'function_call_output', call_id: 'q', output: '{"answers":{"colour":{"answers":["None of the above","user_note: rather red"]},"size":{"answers":["Large"]}}}' } }]);
  assert.deepEqual(lines(claude), ['Question | Which colour? | done', 'user: Green']);
  assert.deepEqual(lines(codex), ['Question | Which colour? | done', 'user: rather red\nLarge']);
  assert.equal(items(claude)[0].detail, 'Which colour?\n- Blue: Like the sky\n- Green');
});

test('a path keeps its file name in one line of a phone', () => {
  const folder = 'C:\\Projects\\bakery';
  assert.equal(shortPath('C:\\Projects\\bakery\\src\\page.js', folder), 'src/page.js');
  assert.equal(shortPath('c:/projects/bakery/clients/app/src/components/Page.js', folder), '…/app/src/components/Page.js');
  assert.equal(shortPath('/home/me/x.js', ''), '/home/me/x.js');
  assert.equal(shortPath('C:\\Projects\\bakery\\src\\a-file-with-a-name-longer-than-a-line.js', folder), '…/a-file-with-a-name-longer-than-a-line.js');
  assert.equal(shortPath('', folder), '');
  // Before a change is allowed, the whole path stands there unless the file is in the folder of the console.
  const asked = (file_path, cwd = folder) => requestText('Edit', { file_path, old_string: '1', new_string: '2' }, cwd).split('\n')[0];
  assert.equal(asked('C:\\Projects\\bakery\\src\\components\\a-file-with-a-long-name.js'), 'src/components/a-file-with-a-long-name.js');
  assert.equal(asked('C:\\Projects\\bakery-old\\page.js'), 'C:\\Projects\\bakery-old\\page.js');
  assert.equal(asked('C:\\Projects\\bakery\\..\\keys.txt'), '../keys.txt');
  assert.equal(asked('/home/me/App/page.js', '/home/me/app'), '/home/me/App/page.js', 'two folders on Linux');
});
