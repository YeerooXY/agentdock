'use strict';
// Shows what still runs in a chat after its reply, with the installed Claude Code and Codex. A server on this PC answers
// instead of a model. It takes about a minute; pictures go to artifacts/background-work.
// Usage: python scripts/hidden-desktop.py 110 "node scripts/background-work-check.cjs <claude.exe> <codex.exe>"
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { AccountProfiles } = require('../electron/account-profiles.cjs');
const { testProfile, startApp, wait } = require('./fixtures/phone-emulator.cjs'), { OFFLINE, modelServer, testAccount } = require('./fixtures/model-server.cjs');
const [claude, codex] = process.argv.slice(2), out = path.resolve(__dirname, '../artifacts/background-work'); fs.mkdirSync(out, { recursive: true });
if (!claude || !codex) throw new Error('Name the programs: node scripts/background-work-check.cjs <claude.exe> <codex.exe>');
const { profile, repo, remove } = testProfile('background-work', { consoleDefaults: { provider: 'claude', name: 'Bakery' }, grid: { columns: 3, rows: 2 } });
const bash = (seconds, description) => ({ tool: 'Bash', input: { command: `sleep ${seconds}; echo finished`, description, run_in_background: true } });
const WAIT = process.platform === 'win32' ? 'Start-Sleep -Seconds 24' : 'sleep 24';
// Each chat gets one of these jobs, and is ready while the jobs go on.
const JOBS = {
  command: { asks: [bash(16, 'Read the food pages')], names: ['Read the food pages'] },
  two: { asks: [bash(24, 'Read the food pages'), bash(12, 'Publish 3.16.0')], names: ['Read the food pages', 'Publish 3.16.0'], then: ['Read the food pages'] },
  watcher: { asks: [{ tool: 'Monitor', input: { description: 'Watch the oven', command: 'sleep 16; echo hot', timeout_ms: 60000, persistent: false } }], names: ['Watch the oven'] },
  agent: { asks: [{ tool: 'Agent', input: { description: 'Look for bakeries', prompt: 'HELPER look for bakeries', subagent_type: 'general-purpose', run_in_background: true } }], names: ['Look for bakeries'] },
  codex: { asks: [{ tool: 'exec_command', input: { cmd: WAIT, yield_time_ms: 1000 } }], names: [WAIT] },
  nothing: { asks: [], names: [] }
};
const started = Date.now(), log = (...words) => console.log(((Date.now() - started) / 1000).toFixed(1).padStart(5), ...words);
let app, server; const seen = Object.fromEntries(Object.keys(JOBS).map(name => [name, []]));
(async () => {
  server = await modelServer(async ({ last, text, results }) => {
    if (/HELPER/.test(text) && !/start the job/.test(text)) { await wait(14000); return 'Found three bakeries.'; }
    const job = JOBS[/start the job (\w+)/.exec(text)?.[1]];
    if (/task-notification/.test(last)) return 'It is finished.';
    if (!job) return 'Hello from the test server.';
    return job.asks[results] || 'It goes on in the background.';
  });
  const accounts = new AccountProfiles(profile), ids = { claude: testAccount(accounts, 'claude', 'First', server.url, repo), codex: testAccount(accounts, 'codex', 'First', server.url, repo) };
  const change = (file, edit) => fs.writeFileSync(file, edit(fs.readFileSync(file, 'utf8')));
  change(path.join(accounts.getAccount(ids.claude, 'claude').configDir, 'settings.json'), text => JSON.stringify({ ...JSON.parse(text), permissions: { defaultMode: 'bypassPermissions' }, skipDangerousModePermissionPrompt: true }));
  change(path.join(accounts.getAccount(ids.codex, 'codex').configDir, 'config.toml'), text => `approval_policy = "never"\nsandbox_mode = "danger-full-access"\n${text}`);
  const opened = await startApp(profile, { ...process.env, ...OFFLINE, PATH: [path.dirname(claude), path.dirname(codex), process.env.PATH].join(path.delimiter) }); app = opened.app;
  const { page, call } = opened, all = async () => (await call('state')).sessions.filter(session => !session.dismissed);
  const until = async (test, what, seconds = 40) => { for (const end = Date.now() + seconds * 1000; Date.now() < end;) { const value = await test(); if (value) return value; await wait(200); } throw new Error(`${what} did not happen. ${JSON.stringify((await all()).map(({ name, state, background }) => [name, state, background]))}`); };
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1500, 900));
  const chats = {};
  for (const name of Object.keys(JOBS)) { const provider = name === 'codex' ? 'codex' : 'claude'; chats[name] = (await call('session.create', { provider, cwd: repo, name, accountId: ids[provider] })).id; }
  const type = async (id, text) => { await call('session.input', { id, data: text }); await wait(400); await call('session.input', { id, data: '\r' }); };
  const screen = async id => (await call('session.buffer', id)).data.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?>=]*[ -/]*[@-~]/g, ' ');
  // Every new Claude account first asks about its auto mode.
  await until(async () => { const open = await all(); return open.length === 6 && open.every(session => session.name === 'codex' || session.draftSupported); }, 'the start of every program'); await wait(3500);
  for (const [name, id] of Object.entries(chats)) if (name !== 'codex' && /No, keep/.test(await screen(id))) { await call('session.input', { id, data: '\x1b[B' }); await wait(300); await call('session.input', { id, data: '\r' }); }
  await wait(2000); log('every program is open');
  let done = false;
  const watch = (async () => { while (!done) { for (const { name, state, background = [] } of await all()) { const now = `${state}: ${background.join(', ')}`; if (seen[name].at(-1)?.now !== now) seen[name].push({ now, at: ((Date.now() - started) / 1000).toFixed(1) }); } await wait(100); } })().catch(() => {});
  const marked = async wanted => (await all()).every(({ name, state, background = [] }) => !wanted(name) || state === 'ready' && String(background) === String(JOBS[name].names));
  // Codex needs a while for its first reply.
  await type(chats.codex, 'start the job codex'); await until(() => marked(name => name === 'codex'), 'the mark of Codex');
  for (const [name, id] of Object.entries(chats)) if (name !== 'codex') await type(id, `start the job ${name}`);
  await until(() => marked(() => true), 'the mark of every chat', 14); log('every chat names its jobs');

  const mark = name => page.locator(`[data-console-id="${chats[name]}"] .panel-status`), focused = () => page.evaluate(() => document.activeElement.className || document.activeElement.tagName);
  assert.equal(await mark('nothing').innerText(), 'Ready'); assert.equal((await mark('two').locator('button').innerText()).trim(), 'Still running');
  // A narrow header keeps its buttons, and a wide one says it in words.
  for (const width of [1000, 1280, 2000]) {
    await app.evaluate(({ BrowserWindow }, value) => BrowserWindow.getAllWindows()[0].setSize(value, 900), width); await wait(500);
    const cut = await page.evaluate(() => [...document.querySelectorAll('.console-panel-header')].flatMap(header => { const edge = header.getBoundingClientRect(); return [...header.querySelectorAll('.panel-status,.console-expand,.console-close')].filter(node => { const box = node.getBoundingClientRect(); return !box.width || box.left < edge.left || box.right > edge.right + .5; }).map(node => node.className); }));
    assert.deepEqual(cut, [], `${width} px`); await page.screenshot({ path: path.join(out, `grid-${width}.png`) });
  }
  await mark('two').locator('button').focus(); await page.keyboard.press('Enter'); const list = mark('two').locator('[popover]');
  await list.waitFor(); assert.deepEqual(await list.locator('p').allInnerTexts(), JOBS.two.names); assert.match(await focused(), /running-list/);
  await wait(300); await page.screenshot({ path: path.join(out, 'list.png') });
  await page.keyboard.press('Escape'); assert.ok(!await list.isVisible()); assert.match(await focused(), /status running/);
  await page.keyboard.press('Space'); await list.waitFor(); await page.keyboard.press('Tab'); await until(async () => !await list.isVisible(), 'closing by Tab', 3); assert.notEqual(await focused(), 'BODY');
  await mark('two').locator('button').click(); await list.waitFor();
  // Claude Code answers each end, and a reply takes the place of the mark.
  await until(async () => !await list.count(), 'the reply to the first end'); assert.match(await focused(), /xterm-helper-textarea/, 'the button is gone, so the terminal has the focus');
  await until(async () => (await all()).every(({ background }) => !background?.length), 'the end of every job'); log('every job is done');
  await until(async () => (await all()).every(({ state }) => state === 'ready'), 'the last replies'); done = true; await watch;
  for (const [name, { names, then }] of Object.entries(JOBS)) {
    const shown = seen[name].map(entry => entry.now.split(': ')[1]).filter((entry, i, list_) => entry && entry !== list_[i - 1]);
    assert.deepEqual(shown, [names.join(', '), ...(then ? [then.join(', ')] : [])].filter(Boolean), `${name} shows only what runs`);
  }
  log('passed');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  for (const [name, entries] of Object.entries(seen)) console.log(name.padEnd(8), entries.map(({ now, at }) => `${at} ${now}`).join('  >  '));
  await app?.close().catch(() => {}); server?.close(); await wait(1500); try { remove(); } catch (error) { console.log(`Test folder left behind: ${error.message}`); } });
