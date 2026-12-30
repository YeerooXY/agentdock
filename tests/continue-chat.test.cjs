'use strict';
// A chat goes on in another agent: what the new one can read, how it starts and what stays where it was.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { Sessions } = require('../electron/sessions.cjs');
const { SharedHub } = require('../electron/shared.cjs');
const { ChatTranscripts } = require('../electron/mobile-chat.cjs');
const { ContinuedChats, chatPart } = require('../electron/chat-text.cjs');
const { continueChat, freshSession, firstMessage, typeFirstMessage } = require('../electron/console-handoff.cjs');
const { mobileConsoleCommands } = require('../electron/mobile-console-commands.cjs');
const { catalog } = require('../electron/cli-catalog.cjs');

const said = (type, text) => ({ type, message: { content: text } });
const step = (id, name, input, result, error) => [{ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } },
  { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: result, is_error: error }] } }];

function fixture(t, record = []) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-continue-'))), folder = path.join(root, 'work'), launches = [];
  fs.mkdirSync(folder); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'conversation.jsonl');
  const write = lines => fs.writeFileSync(file, lines.map(line => `${JSON.stringify(line)}\n`).join(''));
  write(record);
  const hub = new SharedHub(root, { list: () => [] }), executable = 'C:\\Agent Tools\\agent.exe';
  const sessions = new Sessions(root, { hub, runtime: { node: process.execPath, tools: path.join(root, 'agent-tools.cjs'), event: path.join(root, 'agent-event.cjs') }, agentHome: root, grid: { columns: 5, rows: 4 },
    claude: { kind: 'native', path: executable }, nativeCodex: () => executable, prepareCodexSession: async () => ['-c', 'hooks=1'], cliSetup: { executable: () => executable, snapshot: () => catalog.map(({ id }) => ({ id, installed: true })) },
    accounts: { choices: provider => [{ id: `${provider}:default`, label: 'Default' }, { id: `${provider}:other`, label: 'Other', profile: true }],
      getAccount: (id, provider) => ({ id: id || `${provider}:default`, provider, configDir: root }), environment: (id, provider, { baseEnv }) => ({ ...baseEnv }) },
    pty: { spawn: (command, args, options) => { const terminal = { args, options, written: [], onData(take) { this.show = take; }, onExit() {}, kill() {}, write(text) { this.written.push(text); } }; launches.push(terminal); return terminal; } } });
  hub.workbench = { turns: { session: id => sessions.items.get(id) } };
  const chats = new ContinuedChats({ redact: text => text.replaceAll('sk-secret', '[hidden]'), transcripts: new ChatTranscripts({ root, find: async () => file }) });
  hub.earlierChat = (session, part) => chats.part(session, part);
  const open = async (provider = 'claude', more = {}) => {
    const { id } = await sessions.create({ provider, cwd: folder, name: 'Reader', permissions: 'unrestricted', ...more }), item = sessions.items.get(id);
    return Object.assign(item, provider === 'claude' || provider === 'codex' ? { providerSessionId: 'conversation' } : {});
  };
  const context = async (id, args) => (await hub.invokeForOwner('dock_context', args, id)).content[0].text;
  return { root, folder, file, write, sessions, chats, hub, launches, open, context, go: (item, provider, accountId) => continueChat(sessions, chats, { id: item.id, launchId: item.launchId, provider, accountId }) };
}

test('another agent gets the chat to read, in the same place, and the first console stays as it was', async t => {
  const f = fixture(t, [said('user', 'Fix the reader. Key sk-secret'), said('assistant', 'I look at the file.'), ...step('a', 'Edit', { file_path: 'lib/a.dart', old_string: 'x', new_string: 'y' }, 'Edited'),
    ...step('b', 'Bash', { command: 'npm test' }, 'SECRET OUTPUT OF THE COMMAND', true), said('assistant', 'One test fails. Next: repair the parser.')]);
  const worktree = { path: f.folder, repository: f.root, branch: 'paddock/reader', base: 'a'.repeat(40) };
  const from = await f.open('claude', { worktree }), before = { state: from.state, alive: from.alive, launchId: from.launchId };
  const next = f.sessions.items.get((await f.go(from, 'codex', 'codex:default')).id);
  assert.deepEqual({ state: from.state, alive: from.alive, launchId: from.launchId }, before);
  assert.deepEqual([next.provider, next.accountId, next.cwd, next.name, next.permissions, next.worktree?.branch], ['codex', 'codex:default', f.folder, 'Reader', 'unrestricted', 'paddock/reader']);
  const text = await f.context(next.id, { detail: 'chat' });
  assert.match(text, /chat that the person had with Claude Code in /);
  assert.ok(text.includes('## The chat\nPerson:\nFix the reader. Key [hidden]\n\nClaude Code:\nI look at the file.\n\n- Edit: lib/a.dart\n- Bash: npm test (failed)\n\nClaude Code:\nOne test fails. Next: repair the parser.'), text);
  assert.doesNotMatch(text, /SECRET OUTPUT/, 'what a step printed stays out');
  // The chat is in no file, and only the console that goes on with it can read it.
  const files = fs.readdirSync(f.root, { recursive: true }).map(name => path.join(f.root, name)).filter(name => name !== f.file && fs.statSync(name).isFile());
  assert.ok(files.length && files.every(name => !fs.readFileSync(name, 'utf8').includes('repair the parser')));
  assert.match(fs.readFileSync(path.join(f.root, 'sessions', next.id, 'PADDOCK.md'), 'utf8'), /goes on with a chat that the person had with Claude Code\. .* detail "chat"/);
  assert.match(await f.context(next.id, {}), /goes on with a chat that the person had with Claude Code/, 'agents without the file read it here');
  assert.match(await f.context(from.id, { detail: 'chat' }), /no earlier chat/);
  assert.equal(JSON.stringify(f.sessions.list()).includes('repair the parser'), false);
  // After a restart of Paddock the text is gone, so the console no longer mentions it.
  assert.equal(JSON.stringify(f.sessions.savedConsoles()).includes('Claude Code'), false);
});

test('every agent starts with the first message, and Kimi gets it typed without sending it', async t => {
  const f = fixture(t, [said('user', 'Fix the reader'), said('assistant', 'Done so far.')]), from = await f.open();
  const message = firstMessage('Claude Code');
  assert.doesNotMatch(message, /["'`$%&|<>^!\\;*?~#@{}[\]\n]/, 'no character that a shell reads');
  for (const agent of catalog.filter(item => item.id !== 'claude')) {
    const { waits } = await f.go(from, agent.id), { args } = f.launches.at(-1);
    assert.equal(waits, agent.id === 'kimi', agent.id);
    if (agent.message) assert.ok(args.join('\n').includes([...agent.message, message].join('\n')), agent.id);
    else assert.deepEqual([agent.id, args.includes(message)], ['kimi', false]);
  }
  f.hub.config.profiles = [{ id: 'strata', protocol: 'chat', url: 'http://127.0.0.1:8080/v1/chat/completions', keyId: '' }];
  const { localLaunch } = require('../electron/local-models.cjs'), onLocal = await continueChat(f.sessions, f.chats, localLaunch({ id: from.id, launchId: from.launchId, provider: 'opencode', accountId: 'opencode:strata' }));
  assert.equal(f.sessions.items.get(onLocal.id).launchModel, 'strata/local');
  const back = await f.open('kiro', { permissions: 'default' }); back.lastInputAt = Date.now(); back.buffer = '\x1b[?2004hHello from Kiro\r\n';
  await f.go(back, 'claude');
  assert.deepEqual(f.launches.at(-1).args.slice(-2), ['--', firstMessage('Kiro')]);

  const written = [], pause = async () => {}, kimi = { alive: true, cols: 80, rows: 10, lastOutputAt: Date.now() - 5000, buffer: 'Trust this folder?\r\n❯ 1. Yes\r\n  2. No\r\nEnter to confirm, Esc to cancel\x1b[?2004h' };
  const type = tries => typeFirstMessage(kimi, message, { write: text => written.push(text), pause, tries });
  assert.equal(await type(3), false, 'an open question is not answered');
  const box = 'Welcome to Kimi\r\n\r\n> \x1b[?2004h'; let turns = 0;
  kimi.buffer = box; kimi.lastInputAt = Date.now() - 60000;
  assert.equal(await type(3), true, 'the keys that answered the question do not count as a message');
  assert.deepEqual(written, [`\x1b[200~${message}\x1b[201~`], 'the person sends it');
  kimi.lastOutputAt = Date.now() + 60000;
  assert.equal(await typeFirstMessage(kimi, message, { write: text => written.push(text), tries: 5, pause: async () => { if (++turns === 3) kimi.lastInputAt = Date.now() + 1000; } }), false, 'the person is already writing');
  assert.deepEqual([turns, written.length], [3, 1]);
});

test('a long chat keeps its first message, the notes, what the person wrote and the newest part', async t => {
  const long = 'x'.repeat(900), lines = [said('user', 'FIRST: build the importer'), ...Array.from({ length: 30 }, (_, i) => [said('user', `Old wish ${i}`), said('assistant', `Old answer ${i} ${long}`)]).flat()];
  const f = fixture(t, lines), from = await f.open();
  let text = await f.chats.read(from, 'Claude Code');
  assert.ok(text.includes('## First message of the person\nFIRST: build the importer'), text.slice(0, 600));
  assert.match(text, /## Earlier messages of the person, shortened\n- Old wish 0\n- Old wish 1\n/);
  assert.match(text, /Person:\nOld wish 29\n\nClaude Code:\nOld answer 29 /);
  assert.ok(text.length < 26000 && !text.includes('Old answer 3 '), String(text.length));
  // What came before the notes of the agent is in them.
  f.write([...lines, { ...said('user', '<system-reminder>HIDDEN</system-reminder>\nNOTES: importer half done\n\nIf you need specific details from before compaction, read the file'), isCompactSummary: true }, said('user', 'Go on'), said('assistant', 'The importer reads files now.')]);
  text = await f.chats.read(from, 'Claude Code');
  assert.ok(text.includes('## First message of the person\nFIRST: build the importer\n\n## Notes that Claude Code made of the older part\nNOTES: importer half done\n\n## The newest part\nPerson:\nGo on'), text);
  assert.doesNotMatch(text, /Old wish|HIDDEN|read the file/);
});

test('an agent that cuts long answers reads the chat in parts, and nothing is lost', async t => {
  const lines = Array.from({ length: 24 }, (_, i) => [said('user', `Wish ${i}: árvíztűrő`), said('assistant', `Answer ${i} ${'ő word'.repeat(140)}\nEnd ${i}`)]).flat();
  const f = fixture(t, lines), from = await f.open(), whole = await f.chats.read(from, 'Claude Code'), counts = {};
  for (const [provider, limit] of [['cline', 8000], ['codex', 10000], ['opencode', 20000]]) {
    const { id } = await f.go(from, provider), parts = [];
    for (let part = 1, text = ''; part === 1 || text.includes('Read on before you answer'); part++) parts.push(text = await f.context(id, { detail: 'chat', ...(part > 1 ? { part } : {}) }));
    assert.ok(parts.every(text => Buffer.byteLength(text) < limit), provider);
    assert.equal(parts.map(text => text.replace(/\n\nThis was part \d of \d\. Read on before you answer: dock_context with detail "chat" and part \d\.$/, '')).join('').replace(/\n/g, ''), whole.replace(/\n/g, ''));
    assert.equal(await f.context(id, { detail: 'chat', part: parts.length + 1 }), `The chat ends with part ${parts.length}.`);
    counts[provider] = parts.length;
  }
  assert.deepEqual(counts, { cline: 3, codex: 2, opencode: 1 });
  assert.equal(chatPart('x'.repeat(30), { bytes: 20 }).split('\n')[0].length <= 20, true, 'a line that is longer than a part goes over in pieces');
  await assert.rejects(f.hub.invokeForOwner('dock_context', { part: 1 }, from.id), /Use part/);
});

test('an agent without a record hands on what its console shows, and an empty chat is not continued', async t => {
  const f = fixture(t), kiro = await f.open('kiro', { cols: 60 });
  await assert.rejects(f.go(kiro, 'codex'), /Nothing was said in this chat yet/);
  assert.equal(f.sessions.items.size, 1, 'no console opens');
  Object.assign(kiro, { rows: 5, lastInputAt: Date.now(), buffer: Array.from({ length: 40 }, (_, i) => `Line ${i} key sk-secret\r\n`).join('') + `${'─'.repeat(60)}\r\n> ` });
  const text = await f.context((await f.go(kiro, 'claude')).id, { detail: 'chat' });
  assert.match(text, /## What its console showed last\nLine 0 key \[hidden\]\n[^]*Line 39 key \[hidden\]\n────\n>$/);
  const claude = await f.open();
  await assert.rejects(f.go(claude, 'kiro'), /Nothing was said/);
  await assert.rejects(f.go({ ...kiro, launchId: 'old' }, 'claude'), /open local/);
  await assert.rejects(f.go(kiro, 'shell'), /Choose an agent/);
  await assert.rejects(f.go(kiro, 'claude', 'claude:other'), /signed-in account/);
  await assert.rejects(f.go(Object.assign(await f.open('codex'), { taskId: 'task' }), 'claude'), /open local/);
});

test('the phone continues only the chat it has open', async t => {
  const f = fixture(t, [said('user', 'Fix the reader')]), from = await f.open(), client = { selected: from.id };
  const commands = mobileConsoleCommands({ sessions: f.sessions, continuedChats: f.chats });
  const ask = more => commands['console.continue'](client, { id: from.id, launchId: from.launchId, consoleKey: from.consoleKey, agent: 'opencode', accountId: '', ...more });
  assert.equal((await ask()).provider, 'opencode');
  await assert.rejects(ask({ agent: 'nothing' }), /installed on this PC/);
  await assert.rejects(ask({ launchId: 'old' }), /changed/);
  client.selected = 'another'; await assert.rejects(ask(), /changed/);
});

test('a fresh session works for an agent that has no choice of permissions', async t => {
  const f = fixture(t), pi = await f.open('pi', { permissions: 'default' });
  assert.equal(pi.permissions, 'system');
  assert.equal((await freshSession(f.sessions, { id: pi.id, launchId: pi.launchId, handoff: 'Next: run the checks.' })).provider, 'pi');
  assert.match(await f.context([...f.sessions.items.keys()].at(-1), {}), /Previous session handoff[^]*run the checks/);
});
