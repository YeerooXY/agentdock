'use strict';
// A day with Paddock in the real window, with the mouse and the keyboard: open a chat, write, switch the account, go on
// in another agent, start fresh with a handoff, fill the window, start Paddock again, end a console. Every step looks at
// what the window draws. The installed Claude Code and Codex work with invented accounts, and a server on this PC
// answers instead of the providers.
// How to start it: docs/release-check.md. Usage: node scripts/everyday-check.cjs <path of claude> <path of codex>
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { AccountProfiles } = require('../electron/account-profiles.cjs');
const { testProfile, startApp, wait } = require('./fixtures/phone-emulator.cjs'), { OFFLINE, modelServer, testAccount } = require('./fixtures/model-server.cjs');
const [claude, codex] = process.argv.slice(2), out = path.join(__dirname, '../artifacts/everyday');
if (!fs.existsSync(claude || '') || !fs.existsSync(codex || '')) throw new Error('Name both programs: node scripts/everyday-check.cjs <path of claude> <path of codex>');
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const { profile, repo, remove } = testProfile('everyday', { restoreConsoles: true, suggestProjects: false, grid: { columns: 2, rows: 2 }, consoleDefaults: { provider: 'claude' } });
const started = Date.now(), pass = text => console.log(`${((Date.now() - started) / 1000).toFixed(0).padStart(4)} s  PASS ${text}`);
// The own accounts of both programs are empty folders here, so the check never touches a real one.
const env = { ...process.env, ...OFFLINE, CLAUDE_CONFIG_DIR: path.join(profile, 'claude-own'), CODEX_HOME: path.join(profile, 'codex-own'), PATH: [path.dirname(claude), path.dirname(codex), process.env.PATH].join(path.delimiter) };
fs.mkdirSync(env.CODEX_HOME);
let app, page, call, server;
const open = async () => {
  ({ app, page, call } = await startApp(profile, env));
  await app.evaluate(({ BrowserWindow, dialog }) => {
    const [window] = BrowserWindow.getAllWindows(); window.unmaximize(); window.setContentSize(1366, 768);
    globalThis.asked = []; dialog.showMessageBox = async (_window, options) => { globalThis.asked.push(options.message); return { response: 1 }; };
  });
};
const sessions = async () => (await call('state')).sessions.filter(item => !item.dismissed), state = async id => (await sessions()).find(item => item.id === id);
const card = id => page.locator(`.session-card[data-console-id="${id}"]`), drawn = id => card(id).locator('.xterm-rows').innerText().then(text => text.replace(/\s+/g, ' '), () => '');
const until = async (test, what, seconds = 40) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(200)) { const value = await test(); if (value) return value; }
  await page.screenshot({ path: path.join(out, 'failed.png') }); throw new Error(`${what} did not happen.`);
};
const focused = () => page.evaluate(() => { const at = document.activeElement; return at === document.body ? '' : at.getAttribute('aria-label') || at.textContent.trim().slice(0, 60) || at.tagName; });
/** Clicks into the console and types like a person. The answer has to stand in the window afterwards. */
async function write(id, words, answer) {
  await card(id).locator('.xterm-screen').click(); await page.keyboard.type(words, { delay: 15 });
  await until(async () => (await drawn(id)).includes(words), `the text “${words}” in the console`, 12); await page.keyboard.press('Enter');
  await until(async () => (await drawn(id)).includes(answer), `the answer “${answer}” in the console`);
  await until(async () => ['ready', 'open'].includes((await state(id)).state), 'the end of the reply', 20); await wait(900);
}
const ready = id => until(async () => { const item = await state(id); return item?.draftSupported && !item.switching && item; }, 'the start of the console', 50).then(async item => { await wait(1800); return item; });
/** A tool of the header, which a narrow console keeps under More tools. */
async function tool(id, name) {
  const own = card(id).locator(`.console-panel-header button[aria-label^="${name}"], .console-panel-header button[title^="${name}"]`).first();
  if (await own.isVisible()) return own.click();
  await card(id).locator('.console-more-tools > button').click(); await page.getByRole('menuitem', { name: new RegExp(`^${name}`) }).click();
}
(async () => {
  server = await modelServer(({ last }) => { const turn = [...last.matchAll(/turn (\d+)/g)].at(-1); return turn ? `Answer to turn ${turn[1]}.` : 'The bread is done.'; });
  const accounts = new AccountProfiles(profile), [anna, berta] = ['Anna', 'Berta'].map(label => testAccount(accounts, 'claude', label, server.url, repo)), cora = testAccount(accounts, 'codex', 'Cora', server.url, repo);
  await open();

  await page.locator('.session-card.empty [data-action=new]').first().click({ button: 'right' }); await page.locator('.shell-picker-trigger').click(); await wait(300);
  await page.screenshot({ path: path.join(out, '1-choose.png') });
  await page.locator('.shell-picker-options [data-choice]').filter({ hasText: 'Anna' }).click(); await page.getByRole('button', { name: 'Open console', exact: true }).last().click();
  const chat = (await until(async () => (await sessions())[0], 'the console')).id; assert.equal((await state(chat)).accountId, anna); await ready(chat);
  await write(chat, 'turn 1', 'Answer to turn 1.'); pass('a console opens with the chosen account, and the chat works');

  await card(chat).locator('.console-name').click(); await page.keyboard.type('Sunday bread'); await page.keyboard.press('Enter');
  await until(async () => (await state(chat)).name === 'Sunday bread', 'the new name'); assert.equal(await focused(), 'Terminal input'); pass('Enter in its name goes on in the console');

  await card(chat).locator('.console-account-toggle').click(); await page.getByRole('menuitem', { name: 'Switch to Berta' }).click();
  await until(async () => { const item = await state(chat); return item.accountId === berta && !item.switching; }, 'the switch to Berta', 70); await wait(600);
  if (/auto mode/i.test(await drawn(chat))) { await card(chat).locator('.xterm-screen').click(); await page.keyboard.press('Escape'); await wait(1200); }
  await page.screenshot({ path: path.join(out, '2-switched.png') });
  await write(chat, 'turn 2', 'Answer to turn 2.'); assert.match(server.requests.at(-1).text, /turn 1/, 'the chat went along'); pass('after an account switch the same chat goes on in the window');

  await card(chat).locator('.console-account-toggle').click(); await page.getByRole('menuitem', { name: 'Continue in another agent' }).click(); await wait(400);
  await page.screenshot({ path: path.join(out, '3-another-agent.png') });
  await page.locator('dialog.continue-chat [data-choice]').filter({ hasText: 'Cora' }).click();
  const other = (await until(async () => (await sessions()).find(item => item.provider === 'codex'), 'the console of Codex', 60)).id; assert.equal((await state(other)).accountId, cora);
  await until(async () => /The bread is done|Answer to turn/.test(await drawn(other)), 'the first answer of Codex', 60); await until(async () => (await state(other)).state !== 'active', 'the end of its reply', 30); await wait(900);
  await write(other, 'turn 3', 'Answer to turn 3.'); assert.ok(await state(chat), 'the first console stays'); pass('the chat goes on in Codex');

  await tool(other, 'New session'); await page.locator('dialog [name=handoff]').fill('Bake the bread, then turn 4'); await page.keyboard.press('Tab');
  await page.locator('dialog[open] button[type=submit]').click();
  const fresh = (await until(async () => (await sessions()).find(item => item.provider === 'codex' && item.id !== other), 'the new session', 60)).id; await ready(fresh);
  await page.screenshot({ path: path.join(out, '4-new-session.png') }); await write(fresh, 'turn 5', 'Answer to turn 5.');
  assert.doesNotMatch(server.requests.at(-1).text, /turn 3/, 'a new session starts without the old chat'); assert.match(server.requests.at(-1).text, /Bake the bread, then turn 4/, 'the handoff is there'); pass('a new session starts fresh with the handoff');

  await card(chat).locator('[data-action="toggle-console"]').click(); await card(chat).locator('[data-action="toggle-console"][aria-expanded=true]').waitFor(); await wait(700);
  await write(chat, 'turn 6', 'Answer to turn 6.'); await page.screenshot({ path: path.join(out, '5-filled.png') });
  await page.keyboard.press('Control+Shift+Enter'); await card(fresh).locator('.xterm-screen').waitFor(); await wait(500);
  assert.match(await drawn(fresh), /Answer to turn 5/, 'the other console shows its chat again'); pass('one console fills the window and goes back');

  const before = (await sessions()).filter(item => item.alive).map(item => `${item.provider} ${item.slot}`).sort(); await wait(1200);
  await app.close(); await open();
  const restored = await until(async () => { const all = (await sessions()).filter(item => item.alive && item.draftSupported); return all.length === before.length && all; }, 'the consoles after a restart', 60); await wait(2500);
  assert.deepEqual(restored.map(item => `${item.provider} ${item.slot}`).sort(), before); await page.screenshot({ path: path.join(out, '6-restarted.png') });
  const back = restored.find(item => item.provider === 'claude').id, codexBack = restored.find(item => item.id !== back && item.provider === 'codex' && !/old/.test(item.name)).id;
  await write(back, 'turn 7', 'Answer to turn 7.'); assert.match(server.requests.at(-1).text, /turn 1[\s\S]*turn 6/, 'Claude Code remembers the chat');
  await write(codexBack, 'turn 8', 'Answer to turn 8.'); assert.match(server.requests.at(-1).text, /turn 5|turn 3/, 'Codex remembers the chat'); pass('after a restart every console is back with its chat');

  await tool(back, 'End'); await until(async () => !(await state(back))?.alive, 'the end of the console'); await wait(500);
  assert.notEqual(await focused(), '', 'the focus stays on a control'); pass(`a console ends, and the focus goes to “${await focused()}”`);
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { await app?.close().catch(() => {}); server?.close(); await wait(1200); remove(); });
