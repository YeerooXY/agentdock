'use strict';
// The account menu of a console whose limit is nearly used up, in the built window: what it shows, how it is used
// with the mouse and the keyboard, and the change to another model. Runs in hidden browsers with made-up
// consoles and saves pictures to artifacts/limit-menu for a look.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { chromium, webkit } = require('playwright');
const { serve, openWindow } = require('./background-check-window.cjs');
const out = path.resolve(__dirname, '../artifacts/limit-menu'), HOUR = 3600000;
const GEMINI = 'gemini-models', OTHERS = 'claude-and-gpt-models', ARGON = 'gemini-4-argon';
const models = [['gemini-4-neon', 'Gemini Neon', GEMINI], ['gemini-4-helium', 'Gemini Helium', GEMINI], ['gemini-pro-orchestrator-neon', 'Orchestrator (Neon)', GEMINI], ['gemini-4-argon', 'Gemini 4 Argon', ARGON],
  ['claude-opus-5-5', 'Claude Opus 5.5', OTHERS], ['gpt-oss-120b', 'GPT-OSS 120B', OTHERS]].map(([id, name, limitGroup]) => ({ id, name, limitGroup, efforts: [] }));
const done = [];

const limit = (key, label, usedPercent, hours, modelGroup) => ({ key, label, usedPercent, minutes: /weekly/i.test(label) ? 10080 : 300, resetsAt: Date.now() + hours * HOUR, ...(modelGroup ? { modelGroup } : {}) });
const check = (accountId, windows, extra = {}) => ({ accountId, status: 'current', lastReadings: [{ accountId, windows }], ...extra });
const antigravity = argon => check('antigravity:default', [limit('g-w', 'Gemini weekly', 27, 90, GEMINI), limit('g-5', 'Gemini 5-hour', 4, 3, GEMINI),
  limit('o-w', 'Claude / GPT weekly', 49, 90, OTHERS), limit('o-5', 'Claude / GPT 5-hour', 100, 4.2, OTHERS), ...(argon ? [limit('a-w', 'Gemini 4 Argon weekly', 58, 60, ARGON)] : [])]);

/** Four consoles: Antigravity at its limit, Codex with little left and two more accounts, Kiro with little left, and Claude with plenty. */
function prepare(state) {
  const [smart, notes, phone, search] = state.sessions;
  Object.assign(smart, { name: 'Smart home', provider: 'antigravity', accountId: 'antigravity:default', switchMethod: 'model', purpose: 'agent', draftSupported: true, limitGroup: OTHERS, limitReached: true });
  Object.assign(notes, { provider: 'codex', accountId: 'codex:work', accountLabel: 'Work', switchMethod: 'resume', purpose: 'agent', draftSupported: true,
    switchTargets: [{ id: 'codex:spare', label: 'Spare', ready: true }, { id: 'codex:default', label: 'Default Codex', ready: true }] });
  Object.assign(phone, { provider: 'kiro', accountId: 'kiro:default', switchMethod: 'none', purpose: 'agent' });
  Object.assign(search, { provider: 'claude', accountId: 'claude:personal', accountLabel: 'Personal', switchMethod: 'resume', purpose: 'agent', draftSupported: true, switchTargets: [{ id: 'claude:default', label: 'Default Claude', ready: true }] });
  state.usageChecks = [antigravity(false), check('codex:work', [limit('5', '5-hour', 96, 1.5), limit('w', 'Weekly', 40, 70)]), check('codex:spare', [limit('5', '5-hour', 100, 2.7)]), check('codex:default', [limit('5', '5-hour', 12, 4), limit('w', 'Weekly', 33, 70)]),
    check('kiro:default', [limit('m', 'Monthly', 97, 200)]), check('claude:personal', [limit('5', '5-hour', 31, 3)]), { accountId: 'claude:default', status: 'sign-in', lastReadings: [] }];
}
const active = page => page.evaluate(() => { const at = document.activeElement; return at.dataset.key || (at.matches('.console-account-toggle') ? `toggle ${at.closest('[data-slot]').dataset.slot}` : at.matches('.xterm-helper-textarea') ? `terminal ${at.closest('[data-slot]').dataset.slot}` : at.tagName); });

async function review(name, engine, address) {
  const browser = await engine.launch();
  const step = async (title, work) => { await work(); done.push(title); console.log(`ok ${name}: ${title}`); };
  let answer = async () => models, waiting = null;
  const answers = { 'session.models': () => answer(), 'session.settings': () => {} };
  try {
    const window = await openWindow(browser, address, { options: { viewport: { width: 1440, height: 900 } }, settings: { trimStyle: 'classic' }, answers, prepare });
    const { page, state, publish, calls, errors } = window, picture = file => page.screenshot({ path: path.join(out, `${name}-${file}.png`) });
    const toggle = slot => page.locator(`[data-slot="${slot}"] .console-account-toggle`).first(), menu = page.locator('.account-menu-items:popover-open');
    const keys = async (...list) => { for (const key of list) await page.keyboard.press(key); };
    await page.waitForTimeout(500);
    await step('the header names the time or the amount, and only then', async () => {
      assert.deepEqual(await page.locator('.console-account-toggle').allInnerTexts(), ['4h 12m', '4% left', '3% left', 'Personal']);
      assert.match(await toggle(1).getAttribute('aria-label'), /^Account: Google Antigravity, Used up \(Claude \/ GPT 5-hour\), resets in 4h 12m$/);
      await picture('headers');
    });
    await step('the menu shows both limits and stays inside the window', async () => {
      for (const slot of [1, 2, 3, 4]) {
        await toggle(slot).click(); await page.waitForTimeout(700); await picture(`menu-${slot}`);
        const fits = await menu.evaluate(node => { const box = node.getBoundingClientRect(); return box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight && node.scrollWidth <= node.clientWidth && node.scrollHeight <= node.clientHeight; });
        assert.ok(fits, `menu ${slot}`);
        await page.keyboard.press('Escape'); assert.equal(await active(page), `toggle ${slot}`);
      }
    });
    await step('the list of models opens in place, by keyboard, and survives new readings', async () => {
      answer = () => new Promise(resolve => { waiting = resolve; });
      await toggle(1).focus(); await keys('Enter'); assert.equal(await active(page), 'show-models');
      await keys('Enter'); await menu.locator('[data-busy] .spinner').waitFor();
      assert.equal(await active(page), 'show-models'); await page.waitForTimeout(600); await picture('models-loading');
      state.usageChecks[0].lastReadings[0].windows[0].usedPercent = 30; await publish(); await page.waitForTimeout(150);
      assert.equal(await menu.locator('[data-busy] .spinner').count(), 1, 'a new reading keeps the spinner'); assert.match(await menu.innerText(), /70%/);
      await keys('Enter'); assert.equal(calls.filter(([method]) => method === 'session.models').length, 1, 'a second press asks nothing');
      waiting(models); await menu.locator('.limit-models').waitFor(); await page.waitForTimeout(350);
      assert.equal(await active(page), 'use-model gemini-4-neon');
      assert.deepEqual(await menu.locator('.limit-models button').allInnerTexts(), ['Neon', 'Helium', 'Orchestrator Neon']);
      await keys('ArrowRight'); assert.equal(await active(page), 'use-model gemini-4-helium'); await picture('models');
      await publish(); await page.waitForTimeout(100); assert.equal(await active(page), 'use-model gemini-4-helium');
      await keys('Home', 'End'); assert.equal(await active(page), 'manage-accounts'); await keys('ArrowDown'); assert.equal(await active(page), 'use-model gemini-4-neon');
    });
    await step('a chosen model is applied, and focus goes on to the terminal', async () => {
      await keys('Space'); await page.locator('#toast').filter({ hasText: 'Now using Gemini Neon.' }).waitFor();
      assert.deepEqual(calls.filter(([method]) => method === 'session.settings').map(([, payload]) => payload), [{ id: 'console-0', launchId: 'launch-0', model: 'gemini-4-neon', confirmConversationReload: true }]);
      assert.equal(await menu.count(), 0); assert.equal(await active(page), 'toggle 1');
      Object.assign(state.sessions[0], { limitGroup: GEMINI, limitReached: false }); await publish(); await page.waitForTimeout(200);
      assert.equal(await toggle(1).count(), 0, 'nothing is used up any more'); assert.equal(await active(page), 'terminal 1');
      Object.assign(state.sessions[0], { limitGroup: OTHERS, limitReached: true }); await publish(); await page.waitForTimeout(100);
    });
    await step('a list that cannot be read says so and can be asked for again', async () => {
      answer = async () => { throw new Error('Antigravity returned no readable model choices.'); };
      await toggle(1).click(); await menu.locator('[data-action=show-models]').click(); await page.locator('#toast').filter({ hasText: 'no readable model choices' }).waitFor();
      assert.equal(await menu.locator('[data-action=show-models]:not([data-busy])').count(), 1); assert.equal(await menu.locator('.spinner').count(), 0);
      answer = async () => models; await menu.locator('[data-action=show-models]').click(); await menu.locator('.limit-models').waitFor();
      await keys('Escape'); await toggle(1).click(); assert.equal(await menu.locator('.limit-models').count(), 0, 'a new look starts from the button'); await keys('Escape');
    });
    await step('three limits, and a console that is busy', async () => {
      state.usageChecks[0] = antigravity(true); await publish(); await toggle(1).click(); await menu.locator('[data-action=show-models]').click(); await menu.locator('.limit-models').first().waitFor(); await page.waitForTimeout(500);
      await picture('three-limits'); assert.deepEqual(await menu.locator('.limit-models').allInnerTexts().then(list => list.map(text => text.split(/\s*\n\s*/))), [['Neon', 'Helium', 'Orchestrator Neon'], ['Argon']]);
      state.sessions[0].switchBlock = 'Wait until the current reply is finished.'; await publish(); await page.waitForTimeout(150);
      assert.equal(await menu.locator('[data-action=use-model]:not(:disabled)').count(), 0); assert.equal(await active(page), 'continue-chat', 'focus moves on from a control that is off');
      await picture('busy'); delete state.sessions[0].switchBlock; await keys('Escape'); state.usageChecks[0] = antigravity(false); await publish();
    });
    await step('a used up chat goes on by itself, until the person stops that', async () => {
      const [smart] = state.sessions, at = Date.now() + 4.2 * HOUR, toast = text => page.locator('#toast').filter({ hasText: text }).waitFor(), row = menu.locator('[data-action=limit-wait]'), asked = method => calls.filter(([name]) => name === `workbench.waits.${method}`);
      Object.assign(smart, { keepGoing: true, said: true }); await publish(); await page.waitForTimeout(100);
      answers['workbench.waits.start'] = async () => { smart.goesOn = { at, reason: '' }; setTimeout(publish, 120); return { at }; }; answers['workbench.waits.stop'] = async () => { delete smart.goesOn; setTimeout(publish, 120); return true; };
      await toggle(1).focus(); await keys('Enter'); assert.equal(await active(page), 'limit-wait'); assert.equal(await row.innerText(), 'Go on when it is back'); await page.waitForTimeout(600); await picture('wait-offer');
      // A held Enter repeats, and the menu it closed would open again below it.
      await page.keyboard.down('Enter'); for (let i = 0; i < 6; i++) { await page.waitForTimeout(40); await page.keyboard.down('Enter'); } await page.keyboard.up('Enter');
      await toast(/^This chat goes on by itself (today|tomorrow) at /); await page.waitForTimeout(200); assert.deepEqual(asked('start').map(([, payload]) => payload), [{ id: 'console-0', launchId: 'launch-0' }]); assert.equal(asked('stop').length, 0); assert.equal(await menu.count(), 0); assert.equal(await active(page), 'toggle 1');
      assert.match(await toggle(1).getAttribute('aria-label'), /, resets in 4h 1\dm, This chat goes on by itself (today|tomorrow) at [^,]+\.$/); assert.equal(await toggle(1).locator('svg').count(), 2); await picture('wait-header');
      // The limit is back, and only the person can clear the way. The open menu says so, and the focus stays.
      await keys('Enter'); await page.waitForTimeout(500); await picture('waits'); assert.equal(await active(page), 'limit-wait'); assert.equal(await row.innerText(), 'Stop waiting');
      const reading = state.usageChecks[0].lastReadings[0].windows, spent = reading[3].usedPercent; reading[3].usedPercent = 2; smart.goesOn = { at: null, reason: 'Your unsent text stands in the chat. The message goes out once that is gone.' }; await publish(); await page.waitForTimeout(200);
      assert.equal(await active(page), 'limit-wait'); assert.match(await menu.innerText(), /Your unsent text stands in the chat/); assert.equal(await menu.locator('.limit-low').count(), 0); await picture('wait-text');
      await keys('Space'); await toast('This chat no longer goes on by itself.'); assert.equal(asked('stop').length, 1); await page.waitForTimeout(250); assert.equal(await toggle(1).count(), 0, 'nothing is left to choose'); assert.equal(await active(page), 'terminal 1');
      reading[3].usedPercent = spent; await publish(); answers['workbench.waits.start'] = async () => { throw new Error('This chat goes on by itself already.'); };
      // The second click of a pair hits the terminal below the closed menu.
      await toggle(1).click(); await row.dblclick({ delay: 5 }); await toast('This chat goes on by itself already.'); assert.equal(asked('start').length, 2); assert.equal(await active(page), 'terminal 1');
      delete smart.keepGoing; await publish(); await page.waitForTimeout(100);
    });
    await step('switching the account closes the menu', async () => {
      await toggle(2).click(); assert.equal(await active(page), 'account-switch codex:default'); await keys('Enter'); await page.waitForTimeout(150);
      assert.equal(await menu.count(), 0); assert.equal(await active(page), 'toggle 2'); assert.equal(calls.filter(([method]) => method === 'session.switch').length, 1);
    });
    assert.deepEqual(errors, []); await window.close();

    for (const trimStyle of ['void', 'redline', 'icy', 'christmas']) {
      const themed = await openWindow(browser, address, { options: { viewport: { width: 1000, height: 620 }, reducedMotion: 'reduce' }, settings: { trimStyle }, answers, prepare });
      await themed.page.waitForTimeout(400); await themed.page.locator('[data-slot="1"] .console-account-toggle').first().click();
      assert.equal(await themed.page.locator('.limit-cells i').first().evaluate(node => getComputedStyle(node).animationName), 'none', 'reduced motion');
      await themed.page.locator('[data-action=show-models]').click(); await themed.page.locator('.limit-models').first().waitFor();
      await themed.page.keyboard.press('Escape'); await themed.page.locator('[data-slot="1"] .console-account-toggle').first().click(); await themed.page.waitForTimeout(150);
      await themed.page.screenshot({ path: path.join(out, `${name}-theme-${trimStyle}.png`) }); await themed.close();
    }
    for (const [width, height] of [[720, 520], [2000, 1200]]) {
      const sized = await openWindow(browser, address, { options: { viewport: { width, height } }, settings: { trimStyle: 'classic' }, answers, prepare });
      await sized.page.waitForTimeout(400); await sized.page.locator('[data-slot="1"] .console-account-toggle').first().click(); await sized.page.locator('[data-action=show-models]').click(); await sized.page.locator('.limit-models').first().waitFor(); await sized.page.waitForTimeout(450);
      await sized.page.screenshot({ path: path.join(out, `${name}-size-${width}.png`) });
      assert.equal(await sized.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no sideways scroll');
      assert.ok(await sized.page.locator('.account-menu-items:popover-open').evaluate(node => { const box = node.getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight && node.scrollWidth <= node.clientWidth; }), `the menu fits ${width} x ${height}`);
      await sized.close();
    }
  } finally { await browser.close(); }
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const server = await serve();
  try {
    await Promise.all([['windows', chromium], ['mac', webkit]].map(([name, engine]) => review(name, engine, server.address)));
    console.log(`${done.length} steps passed. Pictures: ${path.relative(process.cwd(), out)}`);
  } finally { server.close(); }
})().catch(error => { console.error(error); process.exit(1); });
