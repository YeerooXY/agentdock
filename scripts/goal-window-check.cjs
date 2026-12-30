'use strict';
// Uses the dialog of "Keep going" like a person: the time, the news of a run while it is open, and its changed files.
// Usage: node scripts/goal-window-check.cjs. Build the renderer first. It runs headless in Chromium and WebKit.
const assert = require('node:assert/strict');
const { chromium, webkit } = require('playwright');
const { openWorkspace, serve, PROFILES, CHANGES } = require('./busy-workspace-check.cjs');
const { runNow } = require('./fixtures/goal-run.cjs');

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const focused = page => page.evaluate(() => { const { activeElement: item } = document; return item === document.body ? 'body' : item.dataset.goal || item.dataset.file || item.name || item.id || item.className; });
async function run(browser, options, url, screen, use) {
  const errors = [], shop = await openWorkspace(browser, options, url, errors, CHANGES[screen]); const { page, state, calls, context } = shop;
  const news = async change => { const [goal] = state.workbench.goals; Object.assign(goal, change); await page.evaluate(() => window.fixturePublish()); await wait(80); };
  const sent = name => calls.filter(([method]) => method === `workbench.goals.${name}`).map(([, payload]) => payload);
  try { await page.locator('[data-goal-open]').first().click(); await page.locator('.goal-dialog[open]').waitFor(); await use({ page, state, calls, news, sent, until: async (test, what) => { for (let i = 0; i < 100; i++) { if (await test()) return; await wait(30); } assert.fail(`${screen}: ${what}`); } }); assert.deepEqual(errors, []); }
  finally { await context.close(); }
}

const checks = {
  'goal-list': async ({ page, sent, calls, until }) => {
    const slider = page.locator('[name=goal-minutes]'), words = page.locator('.goal-length output');
    await slider.focus(); for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    assert.match(await words.textContent(), /^7 hours, until \d\d:\d\d$/, 'the words follow at once'); await until(() => sent('time').length, 'the choice is saved'); await wait(700);
    assert.deepEqual(sent('time').map(item => item.minutes), [420], 'and only once'); assert.equal(await focused(page), 'goal-minutes'); assert.match(await words.textContent(), /^7 hours/);
    const box = await slider.boundingBox(); await page.mouse.move(box.x + box.width / 2, box.y + 22); await page.mouse.down(); await page.mouse.move(box.x + box.width - 2, box.y + 22, { steps: 6 }); assert.equal(await words.textContent(), 'No limit'); await page.mouse.up();
    // Start right after it takes the time along.
    await page.locator('[data-goal=begin]').click(); await until(() => sent('begin').length, 'it starts'); assert.equal(sent('time').at(-1).minutes, 0);
    assert.ok(calls.findLastIndex(([method]) => method.endsWith('goals.time')) < calls.findIndex(([method]) => method.endsWith('goals.begin')));
  },
  'goal-notes': async ({ page, news, sent, state, until }) => {
    // News of the run leave everything in place that they do not change.
    await page.locator('.goal-shown img[src]').first().waitFor(); await page.locator('[name=goal-checker]').focus();
    await page.evaluate(() => { for (const name of ['[name=goal-checker]', '[name=goal-minutes]', '[data-goal=pause]', '.goal-shown img', 'button.goal-files']) document.querySelector(name).mark = name; });
    await news(runNow(state.workbench.goals[0], 'quiet')); await until(async () => (await page.locator('.goal-pulse').textContent()).startsWith('Nothing new since'), 'the silence shows');
    assert.deepEqual(await page.evaluate(() => ['[name=goal-checker]', '[name=goal-minutes]', '[data-goal=pause]', '.goal-shown img', 'button.goal-files'].filter(name => document.querySelector(name).mark !== name)), []); assert.equal(await focused(page), 'goal-checker');
    await page.locator('[data-goal=notes]').first().focus(); await page.keyboard.press('Enter'); assert.equal(await page.locator('[data-goal=notes]').first().getAttribute('aria-expanded'), 'true'); assert.equal(await focused(page), 'notes');
    // Two quick presses pause it once, and the button that took the place of the first one is not pressed.
    await page.locator('[data-goal=pause]').dblclick({ delay: 5 }); await until(() => sent('pause').length, 'it pauses'); await wait(200); assert.deepEqual([sent('pause').length, sent('close').length, sent('resume').length], [1, 0, 0]);
    await page.locator('[data-goal=resume]').focus(); await page.keyboard.press('Space'); await until(async () => await focused(page) === 'pause', 'the focus goes to Pause'); await wait(150); await page.keyboard.press('Enter'); await until(async () => await focused(page) === 'resume', 'and back to Go on');
    assert.match(await page.locator('.goal-length output').textContent(), /^(\d+h( \d+m)?|\d+ hours)$/, 'nothing ends while it is paused');
  },
  'goal-files': async ({ page, news, state, until }) => {
    await page.locator('button.goal-files').focus(); await page.keyboard.press('Enter'); const rows = page.locator('[data-file]'), path = page.locator('.goal-file header strong');
    await until(async () => await rows.count() === 11 && await path.textContent().catch(() => '') === 'src/favourites.js', 'the first file shows'); assert.equal(await focused(page), 'goal-title');
    await rows.first().focus(); await page.keyboard.press('ArrowDown'); await until(async () => await path.textContent() === 'src/recipe-list.js' && await page.locator('.cm-collapsedLines').count() === 1, 'the arrows walk through the files'); assert.equal(await focused(page), 'src/recipe-list.js');
    assert.deepEqual(await page.evaluate(() => [document.querySelectorAll('.cm-changedLine').length, document.querySelectorAll('.cm-deletedLine').length]), [9, 2], 'as many lines as the list says');
    await page.locator('.cm-content').focus(); await page.keyboard.press('Enter'); await until(async () => await page.locator('.cm-collapsedLines').count() === 0, 'Enter unfolds'); await rows.nth(1).focus();
    // A file that is the same again leaves the list. The next one takes its place.
    await page.evaluate(() => { document.querySelector('[data-file="package.json"]').mark = true; }); await page.locator('[name=goal-round]').selectOption('1'); await until(async () => await rows.count() === 1, 'one round'); await page.locator('[name=goal-round]').selectOption('2'); await until(async () => await page.locator('[data-files=empty]').isVisible(), 'a round without changes says so');
    assert.equal(await page.locator('[data-files=empty]').textContent(), 'This round changed no files.'); await page.locator('[name=goal-round]').selectOption(''); await until(async () => await rows.count() === 11, 'all again');
    for (const [name, text] of [['.env', 'does not show it'], ['data/recipes-of-the-last-ten-years.csv', 'no older version'], ['examples/kitchen/', 'removed with everything']]) { await page.locator(`[data-file="${name}"]`).click(); await until(async () => (await page.locator('[data-files=text]').textContent()).includes(text), name); }
    await page.locator('[data-file="public/star.svg"]').click(); await until(async () => await page.locator('.goal-sides img').count() === 2, 'both pictures');
    await news({ state: 'done' }); assert.equal(await page.locator('.goal-split').isVisible(), true, 'the end of the run leaves the files open');
    await page.keyboard.press('Escape'); await until(async () => await page.locator('.goal-points').isVisible(), 'one step back'); assert.equal(await focused(page), 'files');
    await page.keyboard.press('Escape'); await until(async () => !await page.locator('.goal-dialog').isVisible(), 'and out'); assert.notEqual(await focused(page), 'body'); assert.equal(state.workbench.goals.length, 1);
  }
};

async function main() {
  const server = await serve(), url = `http://127.0.0.1:${server.address().port}/`;
  try {
    await Promise.all([['Chromium', chromium, PROFILES.pc[1]], ['WebKit', webkit, PROFILES.mac[1]]].map(async ([name, engine, options]) => {
      const browser = await engine.launch();
      try { await Promise.all(Object.entries(checks).map(async ([screen, use]) => { try { await run(browser, options, url, screen, use); console.log(`PASS ${name}: ${screen}`); } catch (error) { console.log(`FAIL ${name}: ${screen}\n${error.stack.split('\n').slice(0, 12).join('\n')}`); process.exitCode = 1; } })); }
      finally { await browser.close(); }
    }));
  } finally { server.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
