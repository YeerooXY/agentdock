'use strict';
// Uses the Schedules page and its window like a person: by mouse and keyboard, with slow answers, errors and news in between.
// Usage: node scripts/schedule-window-check.cjs [--dist=<folder>]. Build the renderer first. It runs headless in Chromium and WebKit.
const assert = require('node:assert/strict');
const { chromium, webkit } = require('playwright');
const { openWorkspace, serve, PROFILES } = require('./busy-workspace-check.cjs');
const { showSchedules } = require('./fixtures/sample-schedules.cjs');

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
/** What has the focus, in the words of this page. */
const focused = page => page.evaluate(() => {
  const { activeElement: item } = document, { action, id, run, scheduleTurn, page: place } = item.dataset || {};
  return item === document.body ? 'body' : scheduleTurn ? `switch ${scheduleTurn}` : action ? [action, run || id].filter(Boolean).join(' ') : item.name || place || item.id || item.className;
});
async function run(browser, options, url, name, { delay = 0, change = showSchedules, use }) {
  const errors = [], { page, state, calls, context } = await openWorkspace(browser, options, url, errors, change, delay); page.setDefaultTimeout(8000);
  const sent = method => calls.filter(([entry]) => entry === `workbench.schedules.${method}`).map(([, payload]) => payload);
  const until = async (test, what) => { for (let i = 0; i < 100; i++) { if (await test()) return; await wait(30); } assert.fail(`${name}: ${what}. The focus is on ${await focused(page)}.`); };
  const focus = (expected, what = `the focus goes to ${expected}`) => until(async () => await focused(page) === expected, what);
  const button = (action, id, more = '') => page.locator(`[data-action="schedule-${action}"][data-id="${id}"]${more}`), card = id => page.locator(`[data-key="schedule:${id}"]`), find = id => state.workbench.schedules.find(item => item.id === id);
  const press = async (target, key = 'Enter') => { await target.focus(); await page.keyboard.press(key); };
  try {
    await page.locator('.sidebar [data-page="projects"]').click(); await page.locator('[data-schedules-button]').click(); await page.locator('.schedule-page').waitFor();
    await use({ page, state, calls, sent, until, focus, button, card, find, press, news: () => page.evaluate(() => window.fixturePublish()), editor: page.locator('#schedule-editor'), form: page.locator('#schedule-form') });
    assert.notEqual(await focused(page), 'body', `${name}: the focus is somewhere at the end`); assert.deepEqual(errors, []);
  } finally { await context.close(); }
}

const checks = {
  'a yes and a no to what an agent suggests': { async use({ page, state, sent, until, focus, button, card, press }) {
    assert.match(await page.locator('.schedule-message').textContent(), /Do not change any files\.$/, 'the whole message shows');
    await press(button('accept', 's-links')); await focus('switch s-links'); assert.deepEqual(sent('turn'), [{ id: 's-links', on: true }]);
    assert.equal(await page.locator('#schedule-suggested').count(), 0, 'the heading goes with the last suggestion'); assert.match(await card('s-links').textContent(), /Mondays at 08:00\s*Next run/);
    // The same again with a no.
    const [links] = state.workbench.schedules; links.proposed = true; links.on = false; await page.evaluate(() => window.fixturePublish()); await button('refuse', 's-links').waitFor();
    await press(button('refuse', 's-links')); await until(async () => await button('refuse', 's-links').count() === 0, 'it is gone'); assert.deepEqual(sent('remove'), [{ id: 's-links' }]);
  } },
  'switch, run now and stop, with slow answers': { delay: 350, async use({ page, sent, until, focus, button, card, find, press }) {
    const turn = card('s-morning').getByRole('switch'); await turn.focus(); await page.keyboard.press('Space'); await page.keyboard.press('Space');
    await until(() => find('s-morning').on === false, 'it is off'); await wait(150); assert.equal(sent('turn').length, 1, 'the second press waits for nothing'); assert.equal(await turn.isChecked(), false); await focus('switch s-morning');
    assert.doesNotMatch(await card('s-morning').textContent(), /Next run/); await turn.click(); await until(() => find('s-morning').on === true, 'and on again');
    const now = button('run', 's-morning'); await now.dblclick({ delay: 5 }); await until(async () => (await card('s-morning').locator('.task-status').first().textContent()) === 'Starting', 'a run begins'); await wait(450); assert.equal(sent('run').length, 1, 'two presses start one run');
    await press(button('run', 's-tests')); await until(async () => (await card('s-tests').getByRole('alert').textContent()) === 'It is running already.', 'the reason stands in the card'); await focus('schedule-run s-tests');
    await press(button('cancel', 's-notes')); await until(async () => (await card('s-notes').locator('.task-status').first().textContent()) === 'Stopped', 'the run stops'); await wait(80); assert.match(await page.evaluate(() => document.activeElement.closest('[data-key]')?.dataset.key || 'nothing'), /s-notes|r-n1/, 'the focus stays in this card');
  } },
  'the chat of a run': { async use({ page, state, calls, until, button }) {
    await button('open', 's-notes', '[data-run="r-n1"]').click(); const { id } = state.sessions.find(session => session.consoleKey === 'key-4');
    await until(async () => await page.locator(`[data-console-id="${id}"]`).isVisible(), 'its console shows'); assert.ok(calls.some(([method]) => method === 'workbench.schedules.open'));
    await until(() => page.evaluate(wanted => document.activeElement.closest('[data-console-id]')?.dataset.consoleId === wanted, id), 'and takes the keys');
  } },
  'a new schedule': { delay: 120, async use({ page, state, sent, until, focus, editor, form, press, news }) {
    const next = page.locator('.schedule-next'), says = text => until(async () => text.test(await next.textContent()), `the line beside When says ${text}`), start = page.locator('.page-heading [data-action="schedule-new"]');
    await press(start); await focus('text'); await says(/^Next run /);
    // An empty message does not leave the window.
    await form.locator('[type=submit]').click(); await wait(250); assert.equal(sent('put').length, 0); await focus('text');
    await page.keyboard.type('Look at the open questions.\nAnswer the easy ones.'); await news(); await wait(80); await page.keyboard.type(' Thanks.'); assert.equal(await form.locator('[name=text]').inputValue(), 'Look at the open questions.\nAnswer the easy ones. Thanks.', 'news leave the text alone');
    // Escape closes the window and keeps what was written.
    await page.keyboard.press('Escape'); await focus('schedule-new'); await page.keyboard.press('Enter'); await focus('text'); assert.match(await form.locator('[name=text]').inputValue(), /Thanks\.$/);
    for (const day of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']) await press(form.getByRole('checkbox', { name: day }), 'Space'); await says(/Choose at least one day/); assert.equal(await next.getAttribute('data-wrong'), '');
    await form.locator('[type=submit]').click(); await until(async () => /Choose at least one day/.test(await form.locator('.form-error').textContent()), 'the error stands above the buttons');
    for (const day of ['Saturday', 'Sunday']) await press(form.getByRole('checkbox', { name: day }), 'Space'); await says(/^Next run /);
    await form.locator('[name=hours]').selectOption('2'); await form.locator('[name=time]').fill('08:15'); await form.locator('[name=to]').fill('12:20'); await says(/^Next run .* at (08|10|12):15$/);
    // Once, by the arrow key.
    await form.locator('[name=kind][value=days]').focus(); await page.keyboard.press('ArrowRight'); await until(() => form.locator('[name=date]').isVisible(), 'the date shows'); assert.equal(await form.locator('.schedule-days').isVisible(), false); await focus('kind');
    await form.locator('[name=date]').fill('2020-02-03'); await says(/This time is over\./); await page.keyboard.press('ArrowLeft'); await form.locator('[name=kind][value=days]').check({ force: true }); await says(/^Next run /);
    // Agents that cannot say when they are done are left out, and Escape in the list closes the list only.
    await form.locator('.shell-picker-trigger').focus(); await page.keyboard.press('Enter'); const list = page.locator('.shell-picker-options:popover-open'); await list.waitFor(); const names = await list.locator('[data-choice]').allTextContents();
    assert.ok(names.some(text => text.includes('Claude Code, Work')) && names.some(text => text.startsWith('Local model')) && !names.some(text => /PowerShell|Shell|Kiro/.test(text)), names.join(' | '));
    await page.keyboard.press('Escape'); await until(async () => await list.count() === 0, 'the list closes'); assert.equal(await editor.evaluate(element => element.open), true, 'and the window stays'); await focus('shell-picker-trigger');
    // The mouse goes straight from a field that was just filled in to the agent.
    const named = form.locator('[name=name]'), old = await named.inputValue(); for (const words of ['Questions', old]) { await named.fill(words); await form.locator('.shell-picker-trigger .shell-picker-name').click(); await list.waitFor({ timeout: 2000 }); await page.keyboard.press('Escape'); await until(async () => await list.count() === 0, 'the list closes again'); await focus('shell-picker-trigger'); }
    await page.keyboard.press('Enter'); await list.getByRole('button', { name: /Claude Code, Work/ }).click(); await until(async () => await form.locator('[name=model] option').count() > 1, 'its models come'); await form.locator('label', { hasText: 'Always the same' }).click(); assert.match(await form.locator('[data-hint=chat]').textContent(), /still knows/);
    const before = state.workbench.schedules.length; await form.locator('[type=submit]').dblclick({ delay: 5 }); await until(async () => !await editor.evaluate(element => element.open), 'it saves'); await wait(200);
    assert.equal(sent('put').length, 2, 'the one with the error and one more'); assert.equal(state.workbench.schedules.length, before + 1); const item = state.workbench.schedules.find(({ name }) => name === 'Look at the open questions.'), put = sent('put').at(-1);
    assert.equal(item.says, 'Weekends every 2 hours from 08:15 to 12:20'); assert.deepEqual([put.launch.provider, put.launch.accountId, put.chat, put.on], ['claude', 'claude-work', 'same', true]); await focus(`switch ${item.id}`);
    await press(start); await focus('text'); assert.equal(await form.locator('[name=text]').inputValue(), '', 'the next one begins empty'); await page.keyboard.press('Escape'); await focus('schedule-new');
  } },
  'edit and delete': { delay: 120, async use({ page, sent, until, focus, editor, form, button, find, press, state }) {
    await press(button('edit', 's-local')); await focus('text'); assert.equal(await page.locator('.schedule-next').textContent(), 'Off until you turn it on'); assert.match(await form.locator('.shell-picker-trigger').textContent(), /^Local model/); assert.equal(await form.locator('[name=model]').isVisible(), false); assert.match(await form.locator('[name=cwd]').inputValue(), /harbour-game/);
    await form.locator('[name=name]').fill('Names for the levels'); await page.keyboard.press('Enter'); await until(() => find('s-local').name === 'Names for the levels', 'Enter in a field saves'); await focus('switch s-local'); assert.equal(find('s-local').on, false, 'it stays off');
    const ask = form.locator('[data-action="schedule-remove"]'); await press(button('edit', 's-local')); await focus('text'); await press(ask); assert.equal(await ask.textContent(), 'Confirm delete'); await page.keyboard.press('Escape'); await focus('schedule-edit s-local'); assert.equal(sent('remove').length, 0);
    await page.keyboard.press('Enter'); await focus('text'); assert.equal(await ask.textContent(), 'Delete schedule', 'it asks again'); const before = state.workbench.schedules.length; await ask.focus(); await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
    await until(async () => !await editor.evaluate(element => element.open), 'the window closes'); await wait(150); assert.equal(sent('remove').length, 1); assert.equal(state.workbench.schedules.length, before - 1); await focus('schedule-edit s-notes');
  } },
  'starting with Windows is offered until it is on': { delay: 150, async use({ page, state, calls, until, focus, press }) {
    const offer = page.locator('[data-action="schedule-start"]'), asked = () => calls.filter(([method, payload]) => method === 'settings' && payload.startWithWindows).length;
    state.windowsRefuses = true; await press(offer); await until(async () => await page.locator('.schedule-note [role=alert]').textContent() === 'Windows did not change this.', 'the reason stands beside the button'); await focus('schedule-start'); assert.equal(asked(), 1);
    state.windowsRefuses = false; await offer.dblclick({ delay: 5 }); await until(async () => await offer.count() === 0, 'the offer goes'); await page.locator('#toast').filter({ hasText: 'Paddock starts with Windows now.' }).waitFor(); assert.equal(asked(), 2); await focus('schedule-edit s-local');
    assert.equal(await page.locator('.schedule-note [role=alert]').textContent(), '');
    // Without a schedule that is on nothing is missing.
    state.startsWithWindows = false; await page.evaluate(() => window.fixturePublish()); await offer.waitFor(); for (const item of state.workbench.schedules) item.on = false; await page.evaluate(() => window.fixturePublish()); await until(async () => await offer.count() === 0, 'it is not offered');
  } },
  'an example in an empty list': { change: null, async use({ page, state, focus, form, press }) {
    await press(page.locator('.schedule-examples button').nth(1)); await focus('text'); assert.match(await form.locator('[name=text]').inputValue(), /^Run all tests\./); assert.equal(await form.locator('[name=time]').inputValue(), '02:00'); assert.equal(await form.locator('[name=day]:checked').count(), 7);
    await form.locator('[type=submit]').click(); await page.locator('.schedule-card').waitFor(); const [item] = state.workbench.schedules; assert.equal(item.says, 'Every day at 02:00'); await focus(`switch ${item.id}`);
  } }
};

async function main() {
  const server = await serve(), url = `http://127.0.0.1:${server.address().port}/`;
  try {
    await Promise.all([['Chromium', chromium, PROFILES.pc[1]], ['WebKit', webkit, PROFILES.mac[1]]].map(async ([name, engine, options]) => {
      const browser = await engine.launch();
      try { await Promise.all(Object.entries(checks).map(async ([what, check]) => { try { await run(browser, options, url, what, check); console.log(`PASS ${name}: ${what}`); } catch (error) { console.log(`FAIL ${name}: ${what}\n${error.stack.split('\n').slice(0, 8).join('\n')}`); process.exitCode = 1; } })); }
      finally { await browser.close(); }
    }));
  } finally { server.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
