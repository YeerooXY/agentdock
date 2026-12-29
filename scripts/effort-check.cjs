'use strict';
// The effort of an open chat, changed the way the phone does it, in the real app with the installed programs. A server on
// this PC answers instead of the models and keeps the level of every request. Each program changes it while it rests,
// while it works and beside a draft, and its next message has the new level. No model runs.
// Usage: python scripts/hidden-desktop.py 120 "node scripts/effort-check.cjs <paths of claude, codex and opencode>"
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { testProfile, startApp, wait } = require('./fixtures/phone-emulator.cjs'), { OFFLINE, modelServer, testAccount } = require('./fixtures/model-server.cjs');
const { AccountProfiles } = require('../electron/account-profiles.cjs'), { readScreen } = require('../electron/terminal-screen.cjs');
const programs = Object.fromEntries(process.argv.slice(2).map(file => [path.basename(file, path.extname(file)).toLowerCase(), path.resolve(file)])), out = path.resolve(__dirname, '../artifacts/effort'), source = path.join(__dirname, '../electron').replaceAll('\\', '/');
if (!Object.values(programs).some(fs.existsSync)) throw new Error('Name the installed programs: node scripts/effort-check.cjs <claude> <codex> <opencode>');
fs.mkdirSync(out, { recursive: true });
const { profile, repo, remove } = testProfile('effort', { consoleDefaults: { provider: 'claude', name: 'Bakery' }, grid: { columns: 2, rows: 2 } });
const LEVEL = { claude: asked => asked.output_config?.effort, codex: asked => asked.reasoning?.effort, opencode: asked => asked.reasoning_effort };
const STEP = { claude: n => ({ tool: 'Read', input: { file_path: path.join(repo, 'main.py'), offset: 1, limit: n + 1 } }), codex: n => ({ tool: 'exec_command', input: { cmd: `node -p ${n}` } }), opencode: n => ({ tool: 'bash', input: { command: `echo ${n}`, description: 'Step' } }) };

// These run inside the app, where the phone's request ends too.
const watch = (_electron, folder) => { const { Sessions } = process.mainModule.require(`${folder}/sessions.cjs`), { list } = Sessions.prototype; Sessions.prototype.list = function () { globalThis.sessionsOfCheck = this; return list.call(this); }; };
const show = (_electron, id) => { const all = globalThis.sessionsOfCheck, item = all.items.get(id); all.effort.show(item); const { efforts, effort, state, model } = all.list().find(x => x.id === id); return { efforts, effort, state, model }; };
const commandsOf = (_electron, [folder, id]) => new (process.mainModule.require(`${folder}/mobile-chat.cjs`).ChatTranscripts)().read(globalThis.sessionsOfCheck.items.get(id)).then(({ items = [] }) => items.map(item => item.text || '').filter(text => /effort|Cancelled/.test(text)));
const change = (_electron, [id, effort]) => { const all = globalThis.sessionsOfCheck; return all.changeEffort({ id, launchId: all.items.get(id).launchId, effort }).catch(error => ({ error: error.message })); };

const started = Date.now(), pass = (agent, text) => console.log(`${((Date.now() - started) / 1000).toFixed(0).padStart(4)} s  PASS ${agent.padEnd(8)} ${text}`);
let app, server; const levels = { claude: [], codex: [], opencode: [] };
(async () => {
  server = await modelServer(async ({ agent, text, results, asked }) => {
    levels[agent].push(LEVEL[agent](asked) || 'default');
    if (/LONGWORK/.test(text) && results < 4) { await wait(1200); return STEP[agent](results); }
    return 'Fine.';
  });
  const model = more => ({ tool_call: true, limit: { context: 100000, output: 8000 }, ...more });
  fs.writeFileSync(path.join(repo, 'opencode.json'), JSON.stringify({ provider: { oven: { npm: '@ai-sdk/openai-compatible', name: 'Test server', options: { baseURL: `${server.url}/v1`, apiKey: 'x' }, models: { thinker: model({ name: 'Thinker 2', reasoning: true }), plain: model({ name: 'Plain' }) } } } }));
  const accounts = new AccountProfiles(profile), ids = {};
  for (const agent of ['claude', 'codex']) if (programs[agent]) ids[agent] = testAccount(accounts, agent, 'Baker', server.url, repo);
  if (ids.codex) { const file = path.join(accounts.getAccount(ids.codex, 'codex').configDir, 'config.toml'); fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('gpt-5.2-codex', 'gpt-6.1-sol')); }
  const opened = await startApp(profile, { ...process.env, ...OFFLINE, PATH: `${Object.values(programs).map(file => path.dirname(file)).join(path.delimiter)}${path.delimiter}${process.env.PATH}` }); app = opened.app;
  const { page, call } = opened;
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1500, 950));
  await app.evaluate(watch, source); await call('state');

  async function open(agent, model) {
    const { id } = await call('session.create', { provider: agent, cwd: repo, name: agent, ...(ids[agent] ? { accountId: ids[agent] } : {}), ...(model ? { model } : {}), permissions: agent === 'codex' ? 'unrestricted' : 'default' });
    const known = () => app.evaluate(show, id), key = data => call('session.input', { id, data });
    const screen = async () => { const { cols, rows } = (await call('state')).sessions.find(item => item.id === id); return (await readScreen({ buffer: (await call('session.buffer', id)).data, cols, rows })).text; };
    const until = async (test, what, seconds = 25) => {
      for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(120)) if (await test()) return;
      await page.screenshot({ path: path.join(out, `${agent}-missing.png`) }); throw new Error(`${agent}: ${what} is missing. ${JSON.stringify(await known())} ${(await screen()).replace(/\s+/g, ' ').slice(-400)}`);
    };
    const type = async text => { await key(`\x1b[200~${text}\x1b[201~`); await until(async () => (await screen()).includes(text), `"${text}" in its box`); };
    const send = async text => { await type(text); await key('\r'); }, ready = () => until(async () => (await known()).state === 'ready', 'the end of the reply', 40);
    const ask = async text => { const { length } = levels[agent]; await send(text); await until(() => levels[agent].length > length, `the request for "${text}"`); await ready(); return levels[agent].at(-1); };
    const to = async level => { const began = Date.now(), value = await app.evaluate(change, [id, level]); if (!value.error && !value.asks) assert.equal((await known()).effort || 'default', level); return { ...value, ms: Date.now() - began }; };
    return { id, known, key, screen, until, type, send, ready, ask, to };
  }
  /** At rest, and while it works. The turn goes on and ends as always. */
  async function both(agent, c, [first, second]) {
    const at = await c.to(first); assert.equal(at.effort, first, `${agent}: ${JSON.stringify(at)}`); await wait(700);
    assert.equal((await c.known()).state, 'ready', `${agent}: a change is no turn`); assert.equal(await c.ask('hello again'), first, `${agent}: the next message`);
    pass(agent, `${first} at rest after ${at.ms} ms, and the next message has it`);
    const { length } = levels[agent]; await c.send('LONGWORK please'); await c.until(() => levels[agent].length > length + 1, 'the second step');
    const during = await c.to(second); assert.equal(during.effort, second, `${agent}: ${JSON.stringify(during)}`); assert.equal((await c.known()).state, 'active', `${agent}: its work goes on`); await page.screenshot({ path: path.join(out, `${agent}-working.png`) });
    const seen = new Set(); while ((await c.known()).state !== 'ready') { seen.add((await c.known()).effort); await wait(60); } assert.deepEqual([...seen], [second], `${agent}: its button stays there until the end`);
    assert.equal(levels[agent].length, length + 5, `${agent}: every step of its work`); assert.equal(await c.ask('and now'), second, `${agent}: the message after its work`);
    pass(agent, `${second} while it works after ${during.ms} ms, and the next message has it`);
  }
  const checks = {
    async claude() {
      // A question about its mode can come a moment after its box.
      const c = await open('claude'); await c.until(async () => /keep manual mode|for shortcuts/.test(await c.screen()), 'its start'); await wait(1500);
      if (/keep manual mode/.test(await c.screen())) { await c.key('\x1b'); await wait(1200); }
      await c.ask('hello'); await c.until(async () => (await c.known()).efforts?.length === 5, 'the list of levels');
      await both('claude', c, ['high', 'low']);
      await c.type('a half written thought'); const refused = await c.to('max'); assert.match(refused.error, /only change to Max from an empty message box/); assert.match(await c.screen(), /a half written thought/);
      await c.key('\x03'); await c.until(async () => !/a half written/.test(await c.screen()), 'the empty box'); await wait(300);
      for (const level of ['max', 'low', 'max']) { assert.equal((await c.to(level)).effort, level); assert.equal(await c.ask(`with ${level}`), level); }
      assert.deepEqual(await app.evaluate(commandsOf, [source, c.id]), [], 'the chat on the phone shows no commands');
      assert.doesNotMatch(fs.readFileSync(path.join(accounts.getAccount(ids.claude, 'claude').configDir, 'settings.json'), 'utf8'), /effortLevel/);
      pass('claude', 'Max needs an empty box, says so and keeps the draft, and new chats keep their level');
      await c.send('/model claude-opus-5'); await wait(1500); if (/enter to|esc to cancel/i.test(await c.screen())) { await c.key('\r'); await wait(1000); }
      await c.ask('hello older model'); await c.until(async () => !(await c.known()).efforts, 'the chat with an older model'); pass('claude', 'a model that its list does not name offers no levels');
    },
    async codex() {
      const c = await open('codex'); await c.until(async () => /GPT-6\.1 Sol|for shortcuts/i.test(await c.screen()), 'its start'); await wait(1500);
      await c.ask('hello'); await c.until(async () => (await c.known()).efforts?.length > 3, 'the list of levels');
      await both('codex', c, ['high', 'low']);
      await c.type('a half written thought'); assert.equal((await c.to('max')).effort, 'max'); assert.match(await c.screen(), /a half written thought/); await page.screenshot({ path: path.join(out, 'codex-draft.png') });
      const { length } = levels.codex; await c.key('\r'); await c.until(() => levels.codex.length > length, 'the request of the draft'); await c.ready(); assert.equal(levels.codex.at(-1), 'max');
      await c.until(async () => (await c.known()).effort === 'max', 'the level from its log'); pass('codex', 'Max beside a draft, which stays');
    },
    async opencode() {
      // A phone can open the console before the program has started.
      const c = await open('opencode', 'oven/thinker'); await c.known(); await c.until(async () => (await c.known()).efforts?.length, 'the list of levels');
      assert.deepEqual(await c.known(), { efforts: ['default', 'low', 'medium', 'high'], effort: null, state: (await c.known()).state, model: 'Thinker 2' });
      assert.equal(await c.ask('hello'), 'default'); await both('opencode', c, ['high', 'low']);
      await c.key('\x14'); await c.until(async () => (await c.known()).effort === 'medium', 'a change in its terminal'); pass('opencode', 'the phone sees what the person changes in the terminal');
      await c.type('a half written thought'); assert.equal((await c.to('default')).effort, 'default'); assert.match(await c.screen(), /a half written thought/); await page.screenshot({ path: path.join(out, 'opencode-draft.png') });
      const { length } = levels.opencode; await c.key('\r'); await c.until(() => levels.opencode.length > length, 'the request of the draft'); await c.ready(); assert.equal(levels.opencode.at(-1), 'default'); pass('opencode', 'back to the choice of the model, beside a draft');
      const plain = await open('opencode', 'oven/plain'); await plain.known(); await plain.until(async () => (await plain.known()).model === 'Plain', 'the second console'); assert.equal((await plain.known()).efforts, undefined); pass('opencode', 'a model without levels offers none');
    }
  };
  const results = await Promise.allSettled(Object.keys(programs).map(agent => checks[agent]()));
  for (const { reason } of results.filter(item => item.reason)) { console.error('FAIL', reason.message); process.exitCode = 1; }
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { await app?.close().catch(() => {}); server?.close(); await wait(800); remove(); });
