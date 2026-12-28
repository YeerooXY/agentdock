'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { AccountProfiles } = require('../electron/account-profiles.cjs');
const { DraftBridge } = require('../electron/draft-bridge.cjs');
const { Sessions } = require('../electron/sessions.cjs');
const { groupAntigravityModels } = require('../electron/antigravity-usage.cjs');
const { shownModel } = require('../electron/providers/strategies/antigravity.cjs');
const { settingsAdapter } = require('../electron/provider-settings.cjs');
const { desktopSessionCommands } = require('../electron/desktop-session-commands.cjs');

// As Antigravity CLI 1.6.4 lists and shows them.
const listed = ['gemini-4-neon-high\tGemini Neon (High)', 'gemini-4-neon-xhigh\tGemini Neon (XHigh)', 'gemini-4-neon-low\tGemini Neon (Low)', 'gemini-pro-orchestrator-neon\tOrchestrator (Neon)', 'claude-opus-5-5-high\tClaude Opus 5.5 (High)']
  .map(line => { const [id, name] = line.split('\t'); return { id, name }; });
const models = groupAntigravityModels(listed);
const footer = text => `> \r\n${'─'.repeat(80)}\r\n? for shortcuts${' '.repeat(20)}accept-edits · ${text}\r\n`;
const conversation = '59aab49f-c2c9-454f-9726-86ac7d032f9e';

test('each model is listed once with its effort levels, and the screen names the current one', () => {
  assert.deepEqual(models.map(({ id, name, efforts }) => [id, name, efforts]), [
    ['gemini-4-neon', 'Gemini Neon', ['low', 'high', 'xhigh']], ['gemini-pro-orchestrator-neon', 'Orchestrator (Neon)', []], ['claude-opus-5-5', 'Claude Opus 5.5', ['high']]]);
  assert.deepEqual(shownModel(footer('Gemini Neon · xhigh')), { name: 'Gemini Neon', effort: 'xhigh' });
  const { currentModel } = settingsAdapter('antigravity');
  assert.deepEqual(currentModel(footer('Gemini Neon · high'), models), { model: 'gemini-4-neon', effort: 'high' });
  assert.equal(currentModel(footer('Another model · high'), models), null);
  assert.equal(currentModel('esc to cancel    plan · Gemini Neon · low · ⚑ 1 needs you', models), null);
});

async function fixture(t, { opening = '' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-agy-model-')), home = path.join(root, 'home'), workspace = path.join(root, 'project');
  const store = path.join(home, '.gemini/antigravity-cli/conversations'); fs.mkdirSync(workspace); fs.mkdirSync(store, { recursive: true });
  fs.writeFileSync(path.join(store, `${conversation}.db`), 'fixture');
  const bridge = new DraftBridge({ timeout: 8000 }); await bridge.start();
  const launches = [];
  const spawnFake = (executable, args, options) => {
    const handlers = [], exits = [], terminal = { args, draft: '', killed: false,
      onData: handler => handlers.push(handler), onExit: handler => exits.push(handler), resize() {},
      kill() { if (terminal.killed) return; terminal.killed = true; for (const handler of exits) handler({ exitCode: 0 }); },
      write(data) {
        if (data === '\r') return;
        if (data === '\x1b') { assert.ok(terminal.menu, 'Escape only closes the menu of a limit'); terminal.menu = false; setImmediate(() => say(`\x1b[2J\x1b[H${footer('Claude Opus 5.5 · high')}`)); return; }
        if (/^\x7f+$/.test(data)) { terminal.draft = terminal.draft.slice(0, -data.length); setImmediate(() => say(' ')); return; }
        assert.equal(data, '\x07', 'only the draft shortcut and Backspace are typed');
        const file = path.join(os.tmpdir(), `antigravity-prompt-${crypto.randomUUID()}.txt`); fs.writeFileSync(file, terminal.draft);
        spawn(process.execPath, [path.join(__dirname, '../electron/draft-editor.cjs'), file], { env: options.env, windowsHide: true, stdio: 'ignore' })
          .once('exit', () => { terminal.draft = fs.readFileSync(file, 'utf8'); fs.rmSync(file); setImmediate(() => say(terminal.draft || ' ')); });
      } };
    const say = terminal.say = data => { if (!terminal.killed) for (const handler of handlers) handler(data); };
    launches.push(terminal); setImmediate(() => say((args.includes('--conversation') ? opening : '') + footer('Gemini Neon · low'))); return terminal;
  };
  const sessions = new Sessions(root, { agentHome: home, accounts: new AccountProfiles(root, { env: process.env, home }), draftBridge: bridge, draftQuietMs: 2,
    findProgram: () => process.execPath, runtime: { node: process.execPath, draftEditor: path.join(__dirname, '../electron/draft-editor.cjs') },
    getModels: async () => models, isBusy: () => false, pty: { spawn: spawnFake } });
  t.after(async () => { try { await sessions.stop(); } finally { await bridge.close(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); } });
  const opened = await sessions.create({ provider: 'antigravity', cwd: workspace });
  const source = sessions.items.get(opened.id);
  Object.assign(source, { state: 'ready', said: true, providerSessionId: conversation }); source.terminal.draft = 'half a\nthought';
  const change = (more = {}) => sessions.switchSettings({ id: opened.id, launchId: source.launchId, model: 'gemini-4-neon', effort: 'high', confirmConversationReload: true, ...more });
  return { sessions, launches, source, change, id: opened.id, home };
}

test('a chat goes on with another model and keeps its draft; the account cannot be changed', async t => {
  const f = await fixture(t);
  assert.equal(f.sessions.list()[0].switchMethod, 'model');
  assert.equal(f.sessions.list()[0].switchTargets, undefined);
  await assert.rejects(f.sessions.switchAccount({ id: f.id, launchId: f.source.launchId, targetAccountId: 'antigravity:default' }), /unavailable/);
  await assert.rejects(f.change({ effort: 'medium' }), /effort level/);
  const result = await f.change(), now = f.sessions.items.get(f.id);
  assert.deepEqual(f.launches.at(-1).args.slice(-6), ['--conversation', conversation, '--model', 'gemini-4-neon', '--effort', 'high']);
  assert.equal(now.terminal.draft, 'half a\nthought');
  assert.equal(f.source.terminal.killed, true);
  assert.deepEqual([result.providerSessionId, result.requestedSettings.model, result.requestedSettings.effort], [conversation, 'gemini-4-neon', 'high']);
  const saved = f.sessions.savedConsoles()[0];
  assert.deepEqual([saved.selection.model, saved.effort], ['gemini-4-neon', 'high']);
});

test('the account menu of the window changes the model and keeps the effort that the screen shows', async t => {
  const f = await fixture(t), { source, sessions } = f, at = { id: f.id, launchId: source.launchId };
  const { 'session.models': read, 'session.settings': change } = desktopSessionCommands({ sessions });
  await new Promise(resolve => setTimeout(resolve, 20)); source.terminal.say(`\x1b[2J\x1b[H${footer('Claude Opus 5.5 · high')}`);
  assert.deepEqual((await read(at)).map(model => model.limitGroup), ['gemini-models', 'gemini-models', 'claude-and-gpt-models']);
  assert.deepEqual([source.modelId, source.effort], ['claude-opus-5-5', 'high']);
  await change({ ...at, model: 'gemini-4-neon', confirmConversationReload: true });
  assert.deepEqual(f.launches.at(-1).args.slice(-4), ['--model', 'gemini-4-neon', '--effort', 'high']);
});

const report = state => `\x1b]7501;state=${state}:app=antigravity\x07`;
const menu = '\x1b[2J\x1b[H Quota limit reached\r\n\r\n > 1. Switch model\r\n   2. Not now\r\n\r\n esc dismiss\r\n';
/** A console with a Claude model whose next turn runs into the limit of the Claude and GPT models. */
async function limited(t, end) {
  // It happened a while ago, so the real clock can go on from there.
  t.mock.timers.enable({ apis: ['Date'], now: Math.floor(Date.now() / 1000) * 1000 - 600000 });
  const f = await fixture(t), { source, sessions } = f, told = [], alerts = [];
  sessions.on('limit-reached', value => told.push([value.limit.group, value.own])); sessions.on('attention', value => alerts.push(value.state));
  const two = value => String(value).padStart(2, '0'), day = d => `${two(d.getMonth() + 1)}${two(d.getDate())}`, start = new Date(source.createdAt);
  const folder = path.join(f.home, '.gemini/antigravity-cli/log'); fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `cli-${start.getFullYear()}${day(start)}_${two(start.getHours())}${two(start.getMinutes())}${two(start.getSeconds())}.log`);
  fs.writeFileSync(file, `I conversation ${conversation}\n`);
  const line = text => { const d = new Date(); fs.appendFileSync(file, `E${day(d)} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.1 1 errorreport.go:271] agent executor error: ${text}\n`); };
  const later = async seconds => { t.mock.timers.tick(seconds * 1000); await sessions.pollEvents(); return source.state; };
  const say = data => source.terminal.say(data), reached = async () => { for (let i = 0; i < 200 && !f.now().limitReached; i++) await new Promise(resolve => setTimeout(resolve, 5)); return f.now(); };
  Object.assign(f, { later, say, line, reached, told, alerts, now: () => sessions.list()[0] });
  await new Promise(resolve => setTimeout(resolve, 20));
  say(`${footer('Claude Opus 5.5 · high')}${report('idle')}`); t.mock.timers.tick(60000);
  sessions.write(f.id, '\r'); say(report('working')); t.mock.timers.tick(5000);
  line('ResourceExhausted: 5-hour third-party usage limit reached. Switch to Gemini models or wait for your limit to reset. Resets in 4h13m19s.');
  source.terminal.menu = true; say(menu); say(report(end));
  return f;
}

test('at a used-up limit the console says so, never hangs in "working", and a Gemini model can take over', async t => {
  const f = await limited(t, 'error'), { source, sessions } = f;
  const { state, limitReached, limitGroup, switchBlock } = await f.reached();
  assert.deepEqual([state, limitReached, limitGroup, switchBlock], ['error', true, 'claude-and-gpt-models', null]);
  assert.deepEqual(f.told, [['claude-and-gpt-models', true]]);
  // The program names only changes of its state, so this Enter brings no report at all.
  t.mock.timers.tick(60000); sessions.write(f.id, '\r'); assert.match(f.now().switchBlock, /^Wait until/);
  assert.equal(await f.later(2), 'active'); assert.equal(await f.later(2), 'error');
  assert.deepEqual([f.now().limitReached, f.now().switchBlock, source.unsent, f.alerts], [true, null, source.lastInputAt, []]);
  t.mock.timers.reset(); await f.change();
  assert.deepEqual(f.launches.at(-1).args.slice(-4), ['--model', 'gemini-4-neon', '--effort', 'high']);
  assert.deepEqual([f.now().limitReached, f.now().limitGroup, sessions.items.get(f.id).terminal.draft], [false, 'gemini-models', 'half a\nthought']);
});

test('the menu of a used-up limit does not lock the model, a question of the agent does', async t => {
  const f = await limited(t, 'blocked'), { source, sessions } = f;
  assert.deepEqual([(await f.reached()).state, f.now().switchBlock], ['attention', null]);
  // An Enter in it that changes nothing: it still waits for the person, who needs no second alert.
  sessions.write(f.id, '\r'); assert.equal(await f.later(4), 'attention'); assert.deepEqual(f.alerts, ['attention']);
  // The person chose another model in the program itself.
  source.terminal.menu = false; f.say(`\x1b[2J\x1b[H${footer('Gemini Neon · high')}${report('idle')}`);
  for (let i = 0; i < 200 && f.now().limitGroup !== 'gemini-models'; i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.deepEqual([f.now().state, f.now().limitGroup, f.now().limitReached], ['open', 'gemini-models', false]);
  sessions.write(f.id, '\r'); f.say(report('working')); f.say(report('blocked'));
  assert.deepEqual([f.now().state, f.now().switchBlock], ['attention', 'Answer the question in this console first.']);
  await assert.rejects(f.change(), /Answer the question/);
});

for (const [name, opening, message] of [
  ['the conversation is not found', `warning: conversation "${conversation}" not found\r\n`, /did not find this conversation/],
  ['the model is gone', '⚠ Warning\r\n  ⎿  model gemini-4-neon is not recognized as a known\r\n     model or custom model in settings.\r\n', /does not offer this model/]
]) test(`the chat stays as it was when ${name}`, async t => {
  const f = await fixture(t, { opening });
  await assert.rejects(f.change(), message);
  assert.equal(f.sessions.items.get(f.id), f.source);
  assert.deepEqual([f.source.terminal.killed, f.source.terminal.draft, f.source.switching, f.launches.at(-1).killed], [false, 'half a\nthought', false, true]);
});
