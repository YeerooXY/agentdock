'use strict';
// The list that opens from "Continue in another agent" on the PC, in a real browser with the app's styles.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { reviewRuntime } = require('../electron/review-browser.cjs');
const root = path.join(__dirname, '..'), origin = 'http://continue.test';

const script = `
  import { continueChatDialog, continueChoices } from './src/console/continue-chat.js';
  import { providerNames } from './src/ui/providers.js';
  import { ignoreBusyPresses } from './src/ui/busy.js';
  const now = Date.now(), check = (accountId, usedPercent, extra) => ({ accountId, status: 'current', lastReadings: usedPercent === null ? [] : [{ windows: [{ key: 'week', label: 'Weekly', minutes: 10080, usedPercent, resetsAt: now + 86400000 }] }], ...extra });
  const agent = (id, name, installed = true) => ({ id, name, installed });
  const state = { platform: 'win32', limits: [],
    agents: [agent('codex', 'Codex'), agent('claude', 'Claude Code'), agent('kiro', 'Kiro'), agent('grok', 'Grok CLI'), agent('cursor', 'Cursor'), agent('qwen', 'Qwen Code', false), agent('kimi', 'Kimi Code')],
    accounts: [['codex:default', 'codex', 'Codex'], ['claude:default', 'claude', 'Claude Code'], ['work', 'claude', 'Work', { profile: true, loginCompletedAt: now }], ['half', 'claude', 'Never signed in', { profile: true }], ['kiro:default', 'kiro', 'Kiro'], ['grok:default', 'grok', 'Grok CLI'], ['cursor:default', 'cursor', 'Cursor'], ['kimi:default', 'kimi', 'Kimi Code']].map(([id, provider, label, extra]) => ({ id, provider, label, ...extra })),
    usageChecks: [check('codex:default', 100), check('claude:default', 94), check('work', 20), check('kiro:default', 45), check('grok:default', null, { status: 'unsupported' }), check('cursor:default', null, { status: 'sign-in' })] };
  const { startChoices } = providerNames(() => state);
  window.withLocal = () => { state.agents.push(agent('opencode', 'OpenCode')); state.shared = { profiles: [{ id: 'strata' }] }; state.localModel = { readiness: 'ready' }; };
  window.list = (session, more) => continueChoices(session, { ...state, ...more }, startChoices()).map(choice => choice.label + ': ' + choice.text);
  window.asked = []; window.opened = []; ignoreBusyPresses();
  window.show = (session, choices) => continueChatDialog(session, document.querySelector('#start'), { toast: text => window.asked.push('toast ' + text), choices: choices || continueChoices(session, state, startChoices()),
    setUp: () => window.opened.push('setup'), opened: (next, label) => { window.opened.push(label + ' ' + next.id); document.querySelector('#next').focus(); },
    call: (method, payload) => new Promise((resolve, reject) => { window.asked.push(method + ' ' + JSON.stringify(payload)); window.answer = resolve; window.refuse = text => reject(Error(text)); }) });
`;

test('the chat goes on in the agent that is pressed, by mouse and keyboard', async t => {
  const browser = await reviewRuntime().chromium.launch({ headless: true, chromiumSandbox: true });
  t.after(() => browser.close());
  const bundle = await require('esbuild').build({ stdin: { contents: script, resolveDir: root }, bundle: true, write: false, format: 'esm', loader: { '.png': 'dataurl', '.svg': 'dataurl' } });
  const page = await browser.newPage({ viewport: { width: 900, height: 620 } });
  await page.route(`${origin}/**`, route => {
    const name = new URL(route.request().url()).pathname, file = path.join(root, name);
    if (name === '/') return route.fulfill({ contentType: 'text/html', body: `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/src/styles.css"><button id="start">Start</button><button id="next">Next</button><script type="module">${bundle.outputFiles[0].text}</script>` });
    return path.extname(name) === '.css' && fs.existsSync(file) ? route.fulfill({ contentType: 'text/css', path: file }) : route.abort();
  });
  await page.goto(origin); await page.waitForFunction(() => window.show);
  const claude = { id: 'c', launchId: 'l', provider: 'claude', accountId: 'claude:default', switchMethod: 'resume', draftSupported: true, state: 'ready' };
  const list = (session, more) => page.evaluate(([a, b]) => window.list(a, b), [session, more]), focused = () => page.evaluate(() => (document.activeElement.querySelector('strong') || document.activeElement).textContent || document.activeElement.tagName);
  // The most left first, then unknown limits, then a sign-in, and a used-up account last. Switching stays the way inside one agent.
  assert.deepEqual(await list(claude), ['Kiro: 55% left (Weekly), resets in 1d', 'Grok CLI: Limits unknown', 'Kimi Code: Limits not checked yet', 'Cursor: Sign in needed', 'Codex: Used up (Weekly), resets in 1d']);
  assert.deepEqual((await list({ ...claude, draftSupported: false })).slice(0, 2), ['Claude Code, Work: 80% left (Weekly), resets in 1d', 'Kiro: 55% left (Weekly), resets in 1d']);
  assert.deepEqual(await list({ ...claude, provider: 'kiro', accountId: null, switchMethod: 'none' }).then(rows => rows.map(row => row.split(':')[0])), ['Claude Code, Work', 'Claude Code, Claude Code', 'Grok CLI', 'Kimi Code', 'Cursor', 'Codex']);

  const dialog = page.locator('dialog.continue-chat'), open = async (...args) => { await page.focus('#start'); await page.evaluate(values => window.show(...values), args); await dialog.waitFor(); };
  await open(claude);
  assert.match(await focused(), /^Kiro/);
  assert.doesNotMatch(await dialog.innerText(), /still working/);
  await page.keyboard.press('ArrowUp'); assert.match(await focused(), /^Kiro/);
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); assert.match(await focused(), /^Kimi/);
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
  const row = dialog.locator('.skills-row.opening');
  assert.deepEqual([await row.locator('.spinner').isVisible(), await dialog.locator('[aria-disabled=true]').count(), await dialog.locator('[role=status]').textContent()], [true, 5, 'Opening Kimi Code…']);
  assert.deepEqual(await page.evaluate(() => window.asked), ['session.continue {"id":"c","launchId":"l","provider":"kimi","accountId":"kimi:default"}'], 'a second press does nothing');
  await page.evaluate(() => window.refuse('Nothing was said in this chat yet. Open a new console instead.'));
  await dialog.getByText('Nothing was said in this chat yet.').waitFor();
  assert.deepEqual([await focused().then(text => text.startsWith('Kimi')), await dialog.locator('[aria-disabled=true], .spinner').count()], [true, 0]);
  await page.keyboard.press('Space'); await page.evaluate(() => window.answer({ id: 'new' }));
  await dialog.waitFor({ state: 'detached' });
  assert.deepEqual([await page.evaluate(() => window.opened), await focused()], [['Kimi Code new'], 'Next']);

  // Closing gives the focus back. An answer that comes later opens nothing over what the person does now.
  await open({ ...claude, state: 'active' });
  assert.match(await dialog.innerText(), /This console is still working\. Stop it first/);
  await dialog.locator('.skills-row').first().click(); await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' }); assert.equal(await focused(), 'Start');
  await page.evaluate(() => window.answer({ id: 'late' }));
  assert.deepEqual([await page.evaluate(() => window.opened.length), await focused()], [1, 'Start']);
  await open(claude, []);
  assert.match(await dialog.innerText(), /No other agent is installed on this PC\./);
  await page.keyboard.press('Enter'); await dialog.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => window.opened.at(-1)), 'setup');

  // The local model is an agent of its own here, although it runs in OpenCode.
  await page.evaluate(() => window.withLocal());
  const opencode = { ...claude, provider: 'opencode', accountId: 'opencode:default', switchMethod: 'none' }, names = async session => (await list(session)).filter(row => /OpenCode|Local/.test(row));
  assert.deepEqual([await names(claude), await names(opencode), await names({ ...opencode, launchModel: 'strata/local' })], [['OpenCode: Limits not checked yet', 'Local model: Strata, ready'], ['Local model: Strata, ready'], ['OpenCode: Limits not checked yet']]);
  await open(claude); await dialog.locator('.skills-row', { hasText: 'Local model' }).click();
  assert.equal(await page.evaluate(() => window.asked.at(-1)), 'session.continue {"id":"c","launchId":"l","provider":"opencode","accountId":"opencode:strata"}');
  await page.evaluate(() => window.answer({ id: 'free' })); await dialog.waitFor({ state: 'detached' }); assert.equal(await page.evaluate(() => window.opened.at(-1)), 'Local model free');
});
