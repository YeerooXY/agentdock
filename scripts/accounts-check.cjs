'use strict';
// Settings, Accounts in the real window: hide and show an account, add one, and remove one whose chat is open. The
// installed Claude Code works with an invented account, and a server on this PC answers instead of Claude.
// How to start it: docs/release-check.md. Usage: node scripts/accounts-check.cjs <path of claude>
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { AccountProfiles } = require('../electron/account-profiles.cjs');
const { testProfile, startApp, wait } = require('./fixtures/phone-emulator.cjs'), { OFFLINE, modelServer, testAccount } = require('./fixtures/model-server.cjs');
const claude = process.argv[2], out = path.join(__dirname, '../artifacts/accounts');
if (!claude || !fs.existsSync(claude)) throw new Error('Name the installed Claude Code program: node scripts/accounts-check.cjs <path of claude>');
fs.mkdirSync(out, { recursive: true });
const { profile, repo, remove } = testProfile('accounts', { consoleDefaults: { provider: 'claude' } });
// The own account of Claude Code is an empty folder here, so the check never touches a real one.
const bin = path.join(profile, 'bin'), ownHome = path.join(profile, 'claude-own'), own = path.join(ownHome, 'projects');
// Stands in for a program that signs in. It opens no browser. With n the sign-in fails, with y it works.
fs.mkdirSync(bin); fs.writeFileSync(path.join(bin, process.platform === 'win32' ? 'grok.cmd' : 'grok'), process.platform === 'win32'
  ? '@echo off\r\necho Open the sign-in page\r\nchoice /c yn /n >nul\r\nif errorlevel 2 (echo The page was closed& exit /b 1)\r\necho {"me":{"key":"not-a-real-key"}}> "%GROK_HOME%\\auth.json"\r\n'
  : '#!/bin/sh\necho Open the sign-in page\nread -r line\n[ "$line" = n ] && echo The page was closed && exit 1\necho \'{"me":{"key":"not-a-real-key"}}\' > "$GROK_HOME/auth.json"\n', { mode: 0o755 });

const started = Date.now(), pass = text => console.log(`${((Date.now() - started) / 1000).toFixed(0).padStart(4)} s  PASS ${text}`);
let app, server;
(async () => {
  server = await modelServer(() => 'The bread is done.');
  const work = testAccount(new AccountProfiles(profile), 'claude', 'Work', server.url, repo);
  const opened = await startApp(profile, { ...process.env, ...OFFLINE, CLAUDE_CONFIG_DIR: ownHome, PATH: [bin, path.dirname(claude), process.env.PATH].join(path.delimiter) }), { page, call } = opened; app = opened.app;
  await app.evaluate(({ BrowserWindow, dialog }) => {
    const [window] = BrowserWindow.getAllWindows(); window.unmaximize(); window.setContentSize(1366, 768);
    globalThis.answers = []; globalThis.asked = []; dialog.showMessageBox = async (_window, options) => { globalThis.asked.push(options); return { response: globalThis.answers.shift() }; };
  });
  const answer = value => app.evaluate((_electron, next) => { globalThis.answers.push(next); }, value), asked = () => app.evaluate(() => globalThis.asked.at(-1));
  const row = name => page.locator('.account-profile-row').filter({ hasText: name }), focused = () => page.evaluate(() => document.activeElement.getAttribute('aria-label') || document.activeElement.textContent.trim());
  const until = async (test, what, seconds = 30) => { for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(200)) { const value = await test(); if (value) return value; } throw new Error(`${what} did not happen.`); };
  const picture = name => page.screenshot({ path: path.join(out, `${name}.png`) });

  const session = await call('session.create', { provider: 'claude', accountId: work, cwd: repo, name: 'Bakery' });
  const state = async () => (await call('state')).sessions.find(item => item.id === session.id && !item.dismissed);
  await until(async () => (await state())?.draftSupported, 'the start of Claude Code'); await wait(1500);
  await call('session.input', { id: session.id, data: 'bake the bread' }); await wait(600); await call('session.input', { id: session.id, data: '\r' });
  const chat = await until(async () => { const item = await state(); return item?.state === 'ready' && item.providerSessionId; }, 'the reply'); await wait(1000);

  // The way a person goes: the settings, then the page with this name.
  await page.getByRole('button', { name: /^Settings/ }).click(); await page.getByRole('button', { name: 'Accounts', exact: true }).click(); await row('Work').waitFor(); await picture('1-accounts');
  assert.match(await row('Work').innerText(), /Claude Code, signed in/); assert.equal(await row('Claude Code').count(), 2);
  pass('Settings has a page with every account');

  await page.getByRole('button', { name: 'Hide Claude Code' }).focus(); await page.keyboard.press('Enter');
  await page.getByText('Hidden accounts (1)').waitFor(); await until(async () => /Work$/.test(await focused()), 'the focus on the next account'); await picture('2-hidden');
  const targets = async () => (await state()).switchTargets.map(target => target.id);
  assert.deepEqual(await targets(), [], 'a console offers no switch to it');
  await page.getByText('Hidden accounts (1)').click(); await page.getByRole('button', { name: 'Show Claude Code' }).click();
  await page.getByRole('button', { name: 'Hide Claude Code' }).waitFor(); assert.deepEqual(await targets(), ['claude:default']);
  pass('a hidden account leaves the lists, keeps the focus on the page, and comes back');

  await answer(0); await page.getByRole('button', { name: 'Remove Work' }).click(); await until(() => asked(), 'the question'); await wait(400);
  const question = await asked(); assert.equal(question.message, 'Remove Work?'); assert.match(question.detail, /This console ends: Bakery\.[\s\S]*Its chat moves to Default Claude, where \/resume opens it\./);
  assert.ok(await state()); assert.equal(await focused(), 'Remove Work'); pass('the question names the console and the chat, and Keep account changes nothing');

  await answer(1); await page.keyboard.press('Enter'); await until(async () => !await row('Work').count(), 'the removal'); await wait(600); await picture('3-removed');
  assert.equal(await state(), undefined, 'its console has ended'); assert.equal(await focused(), 'Rename Grok Build', 'the focus goes on to the next account');
  assert.deepEqual(fs.readdirSync(own, { recursive: true }).filter(name => name.endsWith('.jsonl')).map(name => path.basename(name, '.jsonl')), [chat], 'the chat is with Claude Code\'s own account');
  assert.equal(fs.existsSync(path.join(profile, 'agent-accounts', work)), false);
  pass('Remove account ends the console, keeps the chat and deletes the rest');

  await page.locator('#account-profile-form [name=provider]').selectOption('grok'); await page.locator('#account-profile-form [name=label]').fill('Spare'); await page.keyboard.press('Enter');
  const signingIn = () => until(async () => (await call('state')).sessions.find(item => item.purpose === 'login' && item.alive), 'the sign-in console');
  const focusIn = id => until(() => page.evaluate(id => document.activeElement.closest('.session-card')?.dataset.consoleId === id && document.activeElement.matches('textarea'), id), 'the focus in the sign-in console');
  const signIn = await signingIn(); await focusIn(signIn.id); await wait(900); await picture('4-sign-in');
  assert.equal(await page.locator('#project-suggestion').isVisible(), false, 'a sign-in belongs to no project');
  pass('a new account opens its sign-in console, ready to type');

  const bar = page.locator('.stopped-bar'); await page.keyboard.type('n'); await page.keyboard.press('Enter'); await bar.waitFor(); await wait(400); await picture('5-failed');
  assert.match(await bar.innerText(), /The sign-in was not completed\./); assert.match(await page.locator(`[data-console-id="${signIn.id}"] .xterm-rows`).innerText(), /The page was closed/, 'its last words stay');
  await page.keyboard.press('Tab'); assert.match(await focused(), /^Try again, console \d+$/); await page.keyboard.press('Enter');
  const second = await signingIn(); assert.notEqual(second.id, signIn.id); await focusIn(second.id); await until(async () => !await bar.count(), 'the line goes away', 3); await wait(700);
  pass('a sign-in that fails keeps its last words, and Tab and Enter start it again');

  await page.keyboard.type('y'); await page.keyboard.press('Enter'); await until(async () => !(await call('state')).sessions.some(item => item.id === second.id && (item.alive || item.restoreError)), 'the end of the sign-in');
  await page.evaluate(() => dispatchEvent(new Event('focus'))); await until(async () => /^Spare is signed in\.$/.test(await page.locator('#toast').innerText()), 'the message', 5); await picture('6-signed-in');
  assert.match(await focused(), /^Open console \d+$/, 'the focus stays in its place');
  await page.getByRole('button', { name: /^Settings/ }).click(); await page.getByRole('button', { name: 'Accounts', exact: true }).click(); assert.match(await row('Spare').innerText(), /Grok Build, signed in/);
  pass('a sign-in that works says so, and the account is ready');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await app?.close().catch(() => {}); server?.close(); await wait(1000);
  remove();
});
