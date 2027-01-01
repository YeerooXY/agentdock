'use strict';
// The packed program in the folder of a user whose name has an umlaut, an apostrophe and spaces, with an ampersand in the
// name of the project: a shell, a chat of the installed Claude Code and Codex with an invented account, and an account
// switch with an unsent message. A server on this PC answers instead of the providers. Needs release/win-unpacked.
// How to start it: docs/release-check.md. Usage: node scripts/unusual-folder-check.cjs <path of claude> <path of codex>
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { _electron: electron } = require('playwright');
const { AccountProfiles } = require('../electron/account-profiles.cjs');
const { OFFLINE, modelServer, testAccount } = require('./fixtures/model-server.cjs');
const [claude, codex] = process.argv.slice(2), root = path.resolve(__dirname, '..'), parent = path.join(root, 'test-data'), out = path.join(root, 'artifacts/unusual-folder');
if (!fs.existsSync(claude || '') || !fs.existsSync(codex || '')) throw new Error('Name both programs: node scripts/unusual-folder-check.cjs <path of claude> <path of codex>');
fs.mkdirSync(parent, { recursive: true }); fs.mkdirSync(out, { recursive: true });
const user = fs.mkdtempSync(path.join(parent, "Jörg O'Neil "));
const install = path.join(user, 'AppData', 'Local', 'Programs', 'Paddock'), profile = path.join(user, 'AppData', 'Roaming', 'Paddock'), repo = path.join(user, "Köch & Co's page");
const wait = ms => new Promise(resolve => setTimeout(resolve, ms)), started = Date.now();
const pass = text => console.log(`${((Date.now() - started) / 1000).toFixed(0).padStart(4)} s  PASS ${text}`);
let app, server;
(async () => {
  for (const folder of [profile, repo]) fs.mkdirSync(folder, { recursive: true });
  fs.cpSync(path.join(root, 'release', 'win-unpacked'), install, { recursive: true }); pass('copied the packed program');
  fs.writeFileSync(path.join(repo, 'main.py'), 'def launch(): pass\n');
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ setupComplete: true, restoreConsoles: false, suggestProjects: false, grid: { columns: 2, rows: 2 }, consoleDefaults: { cwd: repo, provider: 'shell' } }));
  server = await modelServer(({ last }) => { const turn = /turn \d/.exec(last); return turn ? `Answer to ${turn[0]}.` : 'The bread is done.'; });
  const accounts = new AccountProfiles(profile), [first, second] = ['Jörg', 'Söhne & Co'].map(label => testAccount(accounts, 'claude', label, server.url, repo)), other = testAccount(accounts, 'codex', "O'Neil", server.url, repo);
  const env = { ...process.env, ...OFFLINE, USERPROFILE: user, HOME: user, APPDATA: path.dirname(profile), LOCALAPPDATA: path.dirname(path.dirname(install)), PATH: [path.dirname(claude), path.dirname(codex), process.env.PATH].join(path.delimiter) };
  for (const name of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME']) delete env[name];
  app = await electron.launch({ executablePath: path.join(install, 'Paddock.exe'), args: ['--smoke-test', `--data-dir=${profile}`], env, timeout: 40000 });
  const page = await app.firstWindow(); await page.waitForSelector('.session-grid');
  const call = (method, payload) => page.evaluate(async ([name, value]) => { const answer = await window.dock.call(name, value); if (!answer.ok) throw Error(answer.error); return answer.value; }, [method, payload]);
  const state = async id => (await call('state')).sessions.find(item => item.id === id), text = async id => (await call('session.buffer', id)).data.replace(/\x1b\[\d*C/g, ' ').replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '');
  const until = async (test, what, seconds = 40) => { for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(250)) { const value = await test(); if (value) return value; } await page.screenshot({ path: path.join(out, 'failed.png') }); throw new Error(`${what} did not happen.`); };
  const say = async (id, words) => { await call('session.input', { id, data: words }); await wait(700); await call('session.input', { id, data: '\r' }); };

  const shell = await call('session.create', { provider: 'shell', cwd: repo, name: 'Shell' });
  await until(async () => /PS |>/.test(await text(shell.id)), 'the prompt of the shell');
  await say(shell.id, 'node -p "process.cwd()"; (Get-Location).Path; (Get-ChildItem).Name');
  await until(async () => { const seen = (await text(shell.id)).replace(/\s+/g, ''); return seen.includes("Köch&Co'spage") && seen.includes('main.py'); }, 'the folder in the shell');
  pass('a shell works in the folder');

  const chat = await call('session.create', { provider: 'claude', accountId: first, cwd: repo, name: 'Claude' });
  await until(async () => (await state(chat.id))?.draftSupported, 'the start of Claude Code'); await wait(1500);
  await say(chat.id, 'bake the bread');
  await until(async () => { const item = await state(chat.id); return item?.state === 'ready' && item.providerSessionId; }, 'the reply of Claude Code, reported by its hooks');
  assert.match(await text(chat.id), /The bread is done/); pass('Claude Code reports its work');

  const codexChat = await call('session.create', { provider: 'codex', accountId: other, cwd: repo, name: 'Codex' });
  await until(async () => (await state(codexChat.id))?.draftSupported, 'the start of Codex'); await wait(2500);
  await page.screenshot({ path: path.join(out, 'codex.png') });
  await say(codexChat.id, 'bake the bread');
  await until(async () => { const item = await state(codexChat.id); return item?.state === 'ready' && item.providerSessionId; }, 'the reply of Codex, reported by its hooks');
  pass('Codex reports its work');

  const tools = server.requests.map(item => `${item.agent}: ${item.tools.filter(name => /paddock|dock_/.test(name)).length}`);
  assert.ok(tools.some(line => /^claude: [1-9]/.test(line)), `Claude Code has the shared tools (${[...new Set(tools)].join(', ')})`); pass(`the shared tools start (${[...new Set(tools)].join(', ')})`);

  // Claude Code asks every account once whether it may work by itself. The switch leaves such a question to the user.
  const setup = await call('session.create', { provider: 'claude', accountId: second, cwd: repo, name: 'Second' });
  await until(async () => (await state(setup.id))?.draftSupported, 'the start of the second account'); await wait(2500);
  if (/auto mode/i.test(await text(setup.id))) { await call('session.input', { id: setup.id, data: '\x1b' }); await wait(1200); }
  await call('session.end', setup.id); await until(async () => !(await state(setup.id))?.alive, 'the end of the second account\'s console');

  await call('session.input', { id: chat.id, data: 'Zwölf Brötchen für O\'Neil & Söhne' }); await wait(1200);
  await call('session.switch', { id: chat.id, launchId: (await state(chat.id)).launchId, targetAccountId: second }).catch(error => { throw new Error(`The switch failed: ${error.message}`); });
  const moved = await until(async () => { const item = (await call('state')).sessions.find(entry => entry.accountId === second && entry.alive); return item && !item.switching && item; }, 'the switch to the other account', 90);
  await until(async () => (await text(moved.id)).includes('Zwölf Brötchen'), 'the unsent message on the other account'); await say(moved.id, ' turn 2');
  const drawn = () => page.locator(`.session-card[data-console-id="${moved.id}"] .xterm-rows`).innerText().then(rows => rows.replace(/\s+/g, ' '));
  await until(async () => /Answer to turn 2/.test(await drawn()), 'the answer on the other account, drawn in the window');
  pass('an account switch keeps the chat and the unsent message'); await page.screenshot({ path: path.join(out, 'end.png') });
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await app?.close().catch(() => {}); server?.close(); await wait(1500);
  assert.equal(path.dirname(fs.realpathSync(user)), fs.realpathSync(parent)); fs.rmSync(user, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 });
});
