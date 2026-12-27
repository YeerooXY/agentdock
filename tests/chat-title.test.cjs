'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { Projects } = require('../electron/projects.cjs');
const { Sessions } = require('../electron/sessions.cjs');
const { SharedHub } = require('../electron/shared.cjs');
const { DOCK_TOOLS, NO_QUESTION } = require('../electron/tool-contract.cjs');
const { NO_QUESTION_TOOLS } = require('../electron/providers/strategies/claude.cjs');
const { clean } = require('../electron/chat-title.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dock-chat-title-')), folder = path.join(root, 'work'); fs.mkdirSync(folder);
  const projects = new Projects(root); let sessions;
  const hub = new SharedHub(root, { list: () => [] }, { workbench: { getSessions: () => sessions, tools: () => [] } });
  sessions = new Sessions(root, { projects, hub, findProgram: () => process.execPath, pty: { spawn: () => ({ onData() {}, onExit() {}, write() {}, kill() {} }) } });
  t.after(async () => { await hub.close(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); });
  const say = async (id, title) => { const result = await hub.invoke('name_chat', { title }, id); return { text: result.content[0].text, isError: !!result.isError }; };
  const shown = id => sessions.list().find(item => item.id === id).name;
  return { root, folder, projects, sessions, say, shown };
}

test('an agent names its chat, and the name follows the next task', async t => {
  const f = fixture(t), project = f.projects.save({ name: 'Shop', folders: [{ path: f.folder }] });
  const chat = await f.sessions.create({ provider: 'shell', cwd: f.folder, projectId: project.id });
  let changes = 0; f.sessions.on('changed', () => changes++);
  assert.equal(f.shown(chat.id), 'Shop');
  assert.match((await f.say(chat.id, 'Fix the login page')).text, /now called "Fix the login page"/); assert.equal(f.shown(chat.id), 'Fix the login page');
  await f.say(chat.id, 'Fix the login page'); assert.equal(changes, 1, 'the same title changes nothing');
  await f.say(chat.id, 'Write the release notes'); assert.equal(f.shown(chat.id), 'Write the release notes');
  f.projects.save({ ...project, name: 'Web shop' }); assert.equal(f.shown(chat.id), 'Write the release notes');
  assert.equal(f.sessions.items.get(chat.id).name, 'Web shop', 'the name underneath still follows the project');
});

test('a name from the person stays, and an empty one gives the choice back to the agent', async t => {
  const f = fixture(t), chat = await f.sessions.create({ provider: 'shell', cwd: f.folder });
  await f.say(chat.id, 'Fix the login page');
  f.sessions.rename(chat.id, 'My chat'); assert.equal(f.shown(chat.id), 'My chat');
  const kept = await f.say(chat.id, 'Another task'); assert.match(kept.text, /keeps that name/); assert.equal(kept.isError, false); assert.equal(f.shown(chat.id), 'My chat');
  f.sessions.rename(chat.id, ''); assert.equal(f.shown(chat.id), 'work');
  await f.say(chat.id, 'Another task'); assert.equal(f.shown(chat.id), 'Another task');
});

test('the title comes back with a saved console', async t => {
  const f = fixture(t), chat = await f.sessions.create({ provider: 'shell', cwd: f.folder });
  await f.say(chat.id, 'Fix the login page');
  const [saved] = f.sessions.savedConsoles(); assert.equal(saved.title, 'Fix the login page'); assert.equal(saved.name, 'work');
  const again = await f.sessions.create({ ...saved, permissions: 'default', slot: 2, consoleKey: undefined }); assert.equal(f.shown(again.id), 'Fix the login page');
  assert.equal(f.sessions.items.get(again.id).nameMode, 'folder');
});

test('titles are short single lines, and other callers cannot rename a chat', async t => {
  assert.equal(clean('  "Fix\n the\tlogin\u001b page."  '), 'Fix the login page'); assert.ok(clean('word '.repeat(40)).length <= 48);
  const f = fixture(t), chat = await f.sessions.create({ provider: 'shell', cwd: f.folder });
  assert.equal((await f.say(chat.id, '  ')).isError, true);
  assert.match((await f.say(null, 'Task')).text, /no name to change/); assert.match((await f.say('unknown', 'Task')).text, /no name to change/);
  f.sessions.items.get(chat.id).taskId = 'task'; assert.match((await f.say(chat.id, 'Task')).text, /no name to change/);
});

test('every agent sees the tool directly', () => {
  const tool = DOCK_TOOLS.find(item => item.name === 'name_chat');
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['title']); assert.equal(tool._meta['anthropic/alwaysLoad'], true);
  assert.deepEqual(NO_QUESTION_TOOLS, NO_QUESTION.map(name => `mcp__paddock__${name}`));
  assert.deepEqual([tool.annotations.destructiveHint, tool.annotations.openWorldHint], [false, false]);
});
