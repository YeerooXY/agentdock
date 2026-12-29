'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { AccountProfiles } = require('../electron/account-profiles.cjs');
const { Sessions } = require('../electron/sessions.cjs');
const { groupAntigravityModels } = require('../electron/antigravity-usage.cjs');
const codex = require('../electron/providers/strategies/codex.cjs');
const { shownModel } = require('../electron/providers/strategies/opencode.cjs');
const { settingsAdapter } = require('../electron/provider-settings.cjs');

const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'], LINE = '─'.repeat(60);
const MODELS = {
  claude: [{ id: 'opus', name: 'Opus 5.6', resolvedModel: 'claude-opus-5-6', efforts: [...LEVELS].reverse() }, { id: 'haiku', name: 'Haiku 5.5', resolvedModel: 'claude-haiku-5-5', efforts: [] }],
  codex: [{ id: 'gpt-6.1-sol', name: 'GPT-6.1-Sol', efforts: [...LEVELS, 'ultra'], defaultEffort: 'medium' }],
  opencode: [{ id: 'opencode-go/gpt-6-luna', name: 'GPT-6 Luna', provider: 'OpenCode Go', efforts: ['default', 'low', 'medium', 'high', 'fast'] }, { id: 'strata/local', name: 'Qwen', provider: 'Strata', efforts: ['default'] }],
  antigravity: groupAntigravityModels([{ id: 'gemini-4-neon-high', name: 'Gemini Neon (High)' }, { id: 'gemini-4-neon-low', name: 'Gemini Neon (Low)' }])
};

/** The screens of the installed programs, and what their keys did there: Claude Code 2.1.358, Codex 0.180.0, OpenCode 1.19.6. */
class Program {
  constructor(kind, options) {
    Object.assign(this, { kind, level: { antigravity: 'low', opencode: 'default' }[kind] || 'medium', model: 'GPT-6 Luna OpenCode Go', keys: true, asksFirst: false, line: true, draft: '', typed: [], question: null, slow: 0, slider: null, version: 2.1358, saved: null, narrow: false, low: 0, told: '', late: false, old: '' }, options);
    this.handlers = []; setImmediate(() => this.draw());
  }
  onData(handler) { this.handlers.push(handler); }
  onExit(handler) { this.ended = handler; }
  resize() {}
  kill() { this.ended?.({ exitCode: 0 }); }
  draw() {
    const at = LEVELS.indexOf(this.slider), top = this.slider === 'max', footer = this.version < 2.1257 ? '  ←/→ to adjust · enter to save · esc to cancel' : top ? '  ←/→ to adjust · enter to use this session only · esc\r\n  to cancel' : '  ←/→ to adjust · s to use this session only · enter\r\n  to save · esc to cancel';
    const text = this.slider ? `❯ hello\r\n● Fine.\r\n${'▔'.repeat(60)}\r\n  Effort\r\n${this.narrow ? `             ‹ ${this.slider} ›` : `       Faster                             Smarter\r\n       ${'─'.repeat(10 * at)}▲${'─'.repeat(40 - 10 * at)}\r\n       low     medium     high     xhigh      max`}\r\n                     Ultracode  off\r\n                     tab to toggle\r\n${top ? '\r\n      May use excessive tokens\r\n      resulting in long response\r\n      times or overthinking. Use\r\n      sparingly for the hardest\r\n      tasks.\r\n\r\n' : ''}${footer}`
      : this.question ? `Change effort level?\r\nSwitching to ${this.question} means the full history gets re-read.\r\n❯ 1. Yes, switch to ${this.question}\r\n  2. No, go back\r\nenter to confirm · esc to cancel`
      : this.kind === 'claude' ? `● Fine.\r\n${this.told}${LINE}\r\n❯ ${this.draft || '\x1b[7mT\x1b[27m\x1b[2mry "fix the tests"\x1b[22m'}\r\n${LINE}\r\n${this.line ? `  Paddock | Opus 5.6, ${this.old || this.level} | context 6%\r\n` : ''}  ⏵⏵ auto mode on (shift+tab to cycle)`
      : this.kind === 'codex' ? `› ${this.draft || '\x1b[2mAsk Codex to do anything\x1b[22m'}\r\n\r\n${this.line ? `  GPT-6.1 Sol ${this.level} · ~\\Projects\\bakery\r\n` : ''}  ← for agents · ? for shortcuts`
      : this.kind === 'opencode' ? `  ┃  An older message\r\n\r\n  Fine.\r\n\r\n${this.line ? `  ┃\r\n  ┃  ${this.draft}\r\n  ┃\r\n  ┃  Build · ${this.model}${this.level === 'default' ? '' : ` · ${this.level}`}\r\n  ╹${'▀'.repeat(40)}\r\n  ctrl+p commands` : '  Commands      esc'}`
      : `> ${this.draft}\r\n${LINE}\r\n? for shortcuts      accept-edits · Gemini Neon · ${this.level}`;
    // In a low console only what still shows is drawn again, so the rows above stay as they were at first.
    const rows = text.split('\r\n'), again = this.low && this.slider && this.drawn; this.drawn = !!this.slider;
    for (const handler of this.handlers) handler(`\x1b[2J\x1b[H${(again ? rows.slice(-this.low) : rows).join('\r\n')}`);
  }
  set(level, saved = false) {
    // While it works its line changes late, and only its answer tells.
    if (this.late) { this.old ||= this.level; this.told = `❯ /effort\r\n  ⎿  Set effort level to ${level} (this session\r\n     only): Like this\r\n`; }
    if (this.asksFirst) this.question = level; else this.level = level;
    if (saved) this.saved = level;
  }
  write(data) {
    this.typed.push(data);
    const [up, down, top] = this.kind === 'claude' ? ['\x1b[1;2A', '\x1b[1;2B', 'xhigh'] : ['\x1b.', '\x1b,', 'max'];
    const scale = LEVELS.slice(0, LEVELS.indexOf(top) + 1), command = /^\/effort (\w+)\r$/.exec(data)?.[1];
    if (this.kind === 'opencode') { const all = MODELS.opencode[0].efforts; for (const key of data) if (key === '\x14' && this.line) this.level = all[(all.indexOf(this.level) + 1) % all.length]; }
    else if (this.slider) {
      const by = data.split('\x1b[C').length - data.split('\x1b[D').length;
      if (by) this.slider = LEVELS[LEVELS.indexOf(this.slider) + by];
      else if (data === 's' && this.version >= 2.1257 && this.slider !== 'max') { this.set(this.slider); this.slider = null; }
      else if (data.includes('\r')) { this.set(this.slider, this.slider !== 'max'); this.slider = null; }
      else if (data === '\x1b') this.slider = null;
    }
    else if (data === '/effort\r' && this.kind === 'claude') this.slider = this.level;
    else if (data === '\x1b') this.question = null;
    else if (command) { if (this.command !== false) this.set(command, command !== 'max'); }
    else if (this.keys && this.kind !== 'antigravity') for (const key of data.split(/(?=\x1b)/)) {
      if (this.question) break;
      const at = this.level === 'max' && top !== 'max' ? scale.length : this.level === 'default' ? 0 : scale.indexOf(this.level);
      if (key === up && at < scale.length - 1) this.set(scale[at + 1]); else if (key === down && at > 0) this.set(scale[at - 1]);
    }
    setTimeout(() => this.draw(), this.slow);
  }
}

async function fixture(t, provider, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-effort-')), workspace = path.join(root, 'bakery'); fs.mkdirSync(workspace);
  const programs = [], reads = [];
  const sessions = new Sessions(root, { agentHome: path.join(root, 'home'), accounts: new AccountProfiles(root, { env: process.env, home: path.join(root, 'home') }),
    findProgram: () => process.execPath, nativeCodex: () => process.execPath, prepareCodexSession: async () => [], claude: { kind: 'native', path: process.execPath }, runtime: { node: process.execPath },
    getModels: async (name, account) => { reads.push(`${name} ${account}`); return MODELS[name]; }, isBusy: () => false,
    pty: { spawn: () => { const program = new Program(provider, options); programs.push(program); return program; } } });
  let pauses = 0; sessions.effort.pause = () => { pauses++; return new Promise(resolve => setTimeout(resolve, 0)); };
  t.after(async () => { await sessions.stop(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); });
  const { id } = await sessions.create({ provider, cwd: workspace }), session = sessions.items.get(id);
  Object.assign(session, { state: 'ready', said: true, modelId: { claude: 'claude-opus-5-6[1m]', codex: 'gpt-6.1-sol', antigravity: 'gemini-4-neon' }[provider], settingsAt: 5 }, options.session);
  if (provider === 'opencode') session.link = { models: async () => { reads.push('its own list'); return MODELS.opencode; } };
  sessions.effort.show(session); if (provider === 'antigravity') sessions.effort.keep(session, MODELS.antigravity);
  for (let i = 0; !session.sequence && i < 200; i++) await new Promise(resolve => setTimeout(resolve, 10));
  for (let i = 0; provider === 'opencode' && !session.model && i < 200; i++) await new Promise(resolve => setTimeout(resolve, 10));
  const program = programs[0]; program.typed.length = 0;
  return { sessions, session, program, programs, reads, id, pauses: () => pauses, shown: () => sessions.list().find(item => item.id === id),
    change: (effort, more) => sessions.changeEffort({ id, launchId: session.launchId, effort, ...more }) };
}

test('Claude Code changes the effort in the open chat with its keys, also while it works and beside a draft', async t => {
  const f = await fixture(t, 'claude', { draft: 'a half written thought', session: { state: 'active' } });
  assert.deepEqual(f.shown().efforts, LEVELS, 'from the lowest to the highest');
  assert.deepEqual(await f.change('xhigh'), { effort: 'xhigh' });
  assert.deepEqual(f.program.typed, ['\x1b[1;2A\x1b[1;2A']);
  assert.equal(f.shown().effort, 'xhigh'); assert.equal(f.programs.length, 1, 'nothing starts again'); assert.equal(f.session.state, 'active');
  assert.equal(f.sessions.savedConsoles()[0].effort, 'xhigh', 'the next start of this chat has it too');
  assert.deepEqual([await f.change('low'), f.program.typed.at(-1), f.program.draft], [{ effort: 'low' }, '\x1b[1;2B'.repeat(3), 'a half written thought']);
});

test('the highest level of Claude Code is only on its slider, which needs an empty message box', async t => {
  const f = await fixture(t, 'claude', { draft: 'half a thought' });
  await assert.rejects(f.change('max'), /Claude Code can only change to Max from an empty message box\. Send or clear the text/);
  assert.deepEqual([f.program.typed, f.shown().effort], [[], null]);
  f.program.draft = ''; f.program.draw();
  assert.deepEqual([await f.change('max'), f.program.typed], [{ effort: 'max' }, ['/effort\r', '\x1b[C'.repeat(3), '\r']]);
  assert.deepEqual([await f.change('high'), f.program.typed.at(-1)], [{ effort: 'high' }, '\x1b[1;2B\x1b[1;2B']);
  assert.equal(f.session.state, 'ready', 'the command is no message, so nothing works now');
});

test('a Claude Code without these keys gets its slider, and new chats keep their level', async t => {
  const f = await fixture(t, 'claude', { keys: false });
  assert.deepEqual([await f.change('high'), f.program.typed.splice(0)], [{ effort: 'high' }, ['\x1b[1;2A', '/effort\r', '\x1b[C', 's']]);
  // Its console is narrow now, and the keys are not tried again.
  f.program.narrow = true;
  assert.deepEqual([await f.change('low'), f.program.typed.splice(0), f.program.saved], [{ effort: 'low' }, ['/effort\r', '\x1b[D\x1b[D', 's'], null]);
  // At the highest level the slider names another key, and in a low console its scale is above the visible rows.
  for (const [narrow, rows, more] of [[true, 30], [false, 30], [false, 8], [true, 6], [false, 9, { low: 9 }], [true, 9, { low: 9, late: true }]]) {
    Object.assign(f.program, { narrow, low: 0, late: false, old: '', told: '' }, more); f.session.rows = rows; f.program.draw();
    assert.deepEqual([await f.change('max'), f.program.typed.splice(0)], [{ effort: 'max' }, ['/effort\r', '\x1b[C'.repeat(4), '\r']]);
    assert.deepEqual([await f.change('low'), f.program.typed.splice(0), f.program.saved], [{ effort: 'low' }, ['/effort\r', '\x1b[D'.repeat(4), 's'], null]);
  }
});

test('an old Claude Code, whose slider only knows new chats too, gets the command', async t => {
  const f = await fixture(t, 'claude', { keys: false, version: 2.12 });
  assert.deepEqual([await f.change('high'), f.program.typed], [{ effort: 'high' }, ['\x1b[1;2A', '/effort\r', '\x1b', '/effort high\r']]);
  const none = await fixture(t, 'claude', { keys: false, session: { state: 'active' } }); none.program.write = function (data) { this.typed.push(data); };
  await assert.rejects(none.change('high'), /did not take High/); assert.ok(!none.program.typed.includes('\x1b'), 'Escape would stop its work');
});

test('an older model asks first, and the person answers the question about the level they chose', async t => {
  const one = await fixture(t, 'claude', { asksFirst: true });
  assert.deepEqual([await one.change('high'), one.program.question, one.shown().effort], [{ asks: true }, 'high', null]);
  await assert.rejects(one.change('low'), /Answer the open question/);
  const two = await fixture(t, 'claude', { asksFirst: true });
  assert.deepEqual([await two.change('xhigh'), two.program.question, two.program.typed], [{ asks: true }, 'xhigh', ['\x1b[1;2A\x1b[1;2A', '\x1b', '/effort\r', '\x1b[C\x1b[C', 's']]);
});

test('without a line that names the level, the report of Claude Code counts', async t => {
  const f = await fixture(t, 'claude', { line: false, session: { effort: 'medium' } });
  f.program.draw = () => { f.session.effort = f.program.level; };
  assert.deepEqual([await f.change('high'), f.program.typed], [{ effort: 'high' }, ['\x1b[1;2A']]);
});

test('nothing is typed into a question, another start of the chat, a closed one or a level that is not offered', async t => {
  const f = await fixture(t, 'claude');
  await assert.rejects(f.change('ultra'), /cannot change to that effort while it is open/);
  await assert.rejects(f.change('high', { launchId: 'another' }), /This chat changed/);
  f.session.switching = true; await assert.rejects(f.change('high'), /account change in this chat/); f.session.switching = false;
  f.session.ask = 'que_1'; await assert.rejects(f.change('high'), /Answer the open question/); delete f.session.ask;
  f.program.question = 'low'; f.program.draw(); await assert.rejects(f.change('high'), /Answer the open question/);
  f.session.modelId = 'claude-haiku-5-5'; assert.equal(f.shown().efforts, undefined, 'a model without levels'); await assert.rejects(f.change('high'), /cannot change/);
  assert.deepEqual(f.program.typed, []);
});

test('Codex goes up and down one level with each key, and its log names the new one only later', async t => {
  const f = await fixture(t, 'codex', { level: 'default' });
  assert.deepEqual([f.shown().efforts, f.shown().effort], [LEVELS, 'medium'], 'Ultra is only in its own list, and without a choice the model has its standard');
  assert.deepEqual([await f.change('xhigh'), f.program.typed], [{ effort: 'xhigh' }, ['\x1b.', '\x1b.\x1b.']]);
  assert.deepEqual([f.session.requestedSettings.effort, f.session.requestedSettings.model, f.session.requestedSettings.status], ['xhigh', 'gpt-6.1-sol', 'awaiting-provider']);
  const saved = f.sessions.savedConsoles()[0]; assert.equal(saved.effort, 'xhigh');
  assert.deepEqual([await f.change('low'), f.program.typed.at(-1), f.session.requestedSettings.effort], [{ effort: 'low' }, '\x1b,\x1b,\x1b,', 'low']);
  await assert.rejects(f.change('ultra'), /model list has all choices/);
});

test('a Codex console without its status line counts from the level in its log', async t => {
  const f = await fixture(t, 'codex', { line: false, session: { effort: 'medium' } });
  assert.deepEqual([await f.change('xhigh'), f.program.typed, f.program.level], [{ effort: 'xhigh' }, ['\x1b.\x1b.'], 'xhigh']);
});

test('the status line of Codex names the model where its log is not read', async t => {
  const f = await fixture(t, 'codex', { level: 'default', session: { modelId: undefined, settingsAt: undefined } });
  for (let i = 0; !f.session.modelId && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(f.session.modelId, 'gpt-6.1-sol'); assert.equal(f.shown().effort, 'medium', 'the level that its model has by itself');
  assert.deepEqual(await f.change('high'), { effort: 'high' });
  assert.deepEqual([f.session.effort, f.session.requestedSettings?.effort], ['medium', 'high'], 'the log of the main account confirms it with the next message');
});
test('the log of another Codex account is not read, so its status line has the last word', async t => {
  const f = await fixture(t, 'codex', { level: 'default', session: { modelId: undefined, settingsAt: undefined, accountId: 'codex:other' } });
  for (let i = 0; !f.session.modelId && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual([await f.change('high'), f.session.effort, f.session.requestedSettings], [{ effort: 'high' }, 'high', undefined]);
  f.program.write('\x1b.'); await new Promise(resolve => setTimeout(resolve, 30)); f.shown();
  for (let i = 0; f.session.effort === 'high' && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(f.session.effort, 'xhigh', 'a change in its terminal');
  // The ID of its conversation arrives with the first reply, and clears the model.
  delete f.session.modelId; delete f.session.model; f.shown();
  for (let i = 0; !f.session.modelId && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual([f.session.modelId, f.shown().effort, f.shown().efforts.length], ['gpt-6.1-sol', 'xhigh', 5]);
});
test('a command that Paddock types is no turn, although Claude Code marks its title for a moment', async t => {
  const f = await fixture(t, 'claude', { keys: false }), title = text => { for (const handler of f.program.handlers) handler(`\x1b]0;${text}\x07`); }, alerts = [];
  f.session.lastInputAt = 1; f.sessions.on('attention', item => alerts.push(item)); title('✳ Bakery');
  await f.change('high'); title('◐ Bakery'); assert.equal(f.session.state, 'ready'); title('✳ Bakery'); assert.equal(f.session.state, 'ready'); assert.deepEqual(alerts, []);
  // A message afterwards counts, and so does a command into a chat that works.
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 5000 }); title('◐ Bakery'); assert.equal(f.session.state, 'active');
});
test('a program that does not take the change says so', async t => {
  const f = await fixture(t, 'codex', { keys: false });
  await assert.rejects(f.change('high'), /Codex did not take High\. Look at its terminal/);
  assert.equal(f.session.requestedSettings, undefined);
});

test('the line of Codex names the level, also in moving letters and below a draft', () => {
  const shownEffort = screen => codex.shownModel(screen)?.effort || null;
  const screen = (...lines) => ['• Fine.', '', '› Ask Codex to do anything', '', ...lines].join('\n');
  assert.equal(shownEffort(screen('  GPT-6.1 Sol medium · ~\\Projects\\bakery', '  ← for agents · ? for shortcuts')), 'medium');
  assert.equal(shownEffort(screen('  GPT-6.1 Sol xhigh fast · ~\\Projects')), 'xhigh');
  assert.equal(shownEffort(screen('  GPT-6.1 Sol default · ~\\Projects', '  bakery')), 'default');
  assert.equal(shownEffort(screen('  M        A        X', '  ← for agents · ? for shortcuts')), 'max');
  assert.equal(shownEffort('› please think high · today\n\n  ? for shortcuts'), null, 'the words of a draft are no level');
});

test('Antigravity takes the command only while it rests, and its list waits for the person', async t => {
  const f = await fixture(t, 'antigravity', { session: { state: 'active' } });
  assert.deepEqual(f.reads, [], 'its list needs the sign-in');
  await assert.rejects(f.change('high'), /Antigravity can change its effort when it is done/);
  f.session.state = 'ready';
  assert.deepEqual([await f.change('high'), f.program.typed, f.shown().effort], [{ effort: 'high' }, ['/effort high\r'], 'high']);
  f.program.command = false; await assert.rejects(f.change('low'), /did not take Low/);
});

test('one change waits for the other, and a list is read once for each account', async t => {
  const f = await fixture(t, 'claude', { slow: 5 });
  assert.deepEqual(await Promise.all([f.change('high'), f.change('max'), f.change('medium')]), [{ effort: 'high' }, { effort: 'max' }, { effort: 'medium' }]);
  assert.deepEqual([f.program.level, f.shown().effort], ['medium', 'medium']);
  f.sessions.effort.show(f.session); f.shown();
  assert.deepEqual(f.reads, ['claude claude:default']);
});

test('OpenCode has its own list and one key that goes through the levels of the model in use', async t => {
  const f = await fixture(t, 'opencode', { draft: 'a half written thought', session: { state: 'active' } });
  assert.deepEqual(f.reads, ['its own list']);
  // A level that Paddock has no name for is counted, but not offered.
  assert.deepEqual(f.shown().efforts, ['default', 'low', 'medium', 'high']); assert.equal(f.shown().effort, null);
  assert.equal(f.session.modelId, 'opencode-go/gpt-6-luna'); assert.equal(f.session.model, 'GPT-6 Luna');
  assert.deepEqual(await f.change('high'), { effort: 'high' }); assert.deepEqual(f.program.typed.splice(0), ['\x14\x14\x14']);
  assert.equal(f.shown().effort, 'high'); assert.equal(f.session.state, 'active');
  // Past the end of its list and round again.
  await f.change('low'); assert.deepEqual(f.program.typed.splice(0), ['\x14\x14\x14']);
  await f.change('default'); assert.deepEqual(f.program.typed.splice(0), ['\x14\x14\x14\x14']); assert.equal(f.shown().effort, null);
  assert.equal(f.sessions.savedConsoles()[0].effort, null, 'OpenCode keeps the level itself');
});
test('the phone follows what the person changes in the terminal of OpenCode', async t => {
  const f = await fixture(t, 'opencode'), settled = () => new Promise(resolve => setTimeout(resolve, 20));
  Object.assign(f.program, { level: 'medium' }).draw(); f.shown(); await settled();
  assert.equal(f.shown().effort, 'medium');
  Object.assign(f.program, { model: 'Qwen Strata', level: 'default' }).draw(); f.shown(); await settled();
  assert.equal(f.shown().efforts, undefined, 'this model has no levels');
  await assert.rejects(f.change('high'), /does not have that effort/);
  // Its command list covers the row, so nobody knows where the key would lead.
  Object.assign(f.program, { model: 'GPT-6 Luna OpenCode Go' }).draw(); f.shown(); await settled(); f.program.typed.length = 0;
  Object.assign(f.program, { line: false }).draw();
  await assert.rejects(f.change('high'), /OpenCode did not take High\. Look at its terminal/); assert.deepEqual(f.program.typed, []);
});
test('the row of OpenCode names the model and the level, also in a narrow console', () => {
  const seen = shownModel;
  assert.deepEqual(seen('  ┃\n  ┃  Build · GPT-6 Luna OpenCode Go · medium\n  ╹▀▀▀▀'), { name: 'GPT6LunaOpenCodeGo', effort: 'medium' });
  assert.deepEqual(seen('  ┃  a draft · with a dot\n  ┃\n  ┃  Build ·GPT-6 Luna OpenCode Go · medium\n  ┃\n  ╹▀▀▀▀'), { name: 'GPT6LunaOpenCodeGo', effort: 'medium' });
  // Measured at 36 columns, where a letter is hidden.
  const narrow = '     ┃\n     ┃  Buil·GPT-6 Luna OpenC· medi\n     ┃  d               de Go  um\n     ┃\n     ╹▀▀▀', { currentModel } = settingsAdapter('opencode');
  assert.deepEqual(seen(narrow), { name: 'GPT6LunaOpenCdeGo', effort: 'medium' });
  assert.equal(currentModel(narrow, [{ id: 'fast', name: 'GPT-6 Luna Fast', provider: 'OpenCode Go' }, ...MODELS.opencode]).model, 'opencode-go/gpt-6-luna');
  assert.equal(currentModel(narrow, [MODELS.opencode[1]]), null);
  assert.deepEqual(seen('     ┃\n     ┃  Build·GPT-6 Luna OpenCode\n     ┃                    Go\n     ╹▀▀▀'), { name: 'GPT6LunaOpenCodeGo', effort: 'default' });
  assert.equal(seen('  ┃  an older message\n\n  Commands      esc'), null); assert.equal(seen(''), null);
});
