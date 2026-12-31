'use strict';
// Settings, Models and keys with a fake desktop bridge: choosing a local model
// by keyboard, its states, errors and focus, and its RAM there and in a new
// console. No model server or console starts.
// Run `npm run build` first. Screenshots go to artifacts/local-models.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openWorkspace, serve, PROFILES } = require('./busy-workspace-check.cjs');
const { memoryChoice } = require('../electron/local-memory.cjs');

const out = path.resolve(__dirname, '../artifacts/local-models');
const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const focused = page => page.evaluate(() => { const item = document.activeElement; return item === document.body ? 'body' : Object.keys(item.dataset)[0] || item.getAttribute('name') || item.tagName; });

async function check(name, url, engine, options) {
  const browser = await engine.launch(), errors = [];
  try {
    const { context, page, state, calls } = await openWorkspace(browser, options, url, errors); page.setDefaultTimeout(8000);
    const section = page.locator('#local-models'), step = label => `${name}: ${label}`;
    const publish = () => page.evaluate(() => window.fixturePublish());
    const shot = label => page.screenshot({ path: path.join(out, `${label}--${name}.png`), animations: 'disabled' });
    const accessible = async (label, place = '#local-models') => {
      await page.waitForTimeout(250);
      if (!await page.evaluate(() => !!window.axe)) await page.evaluate(axeSource);
      const found = await page.evaluate(async place => (await axe.run(document.querySelector(place), { runOnly: ['color-contrast', 'label', 'button-name', 'select-name', 'list', 'listitem'] })).violations.map(item => `${item.id}: ${item.nodes[0].target} ${item.nodes[0].failureSummary.split('\n')[1]}`), place);
      assert.deepEqual(found, [], step(`${label} is accessible`));
    };
    await page.locator('.sidebar-bottom [data-page=settings]').click();
    await page.locator('.settings-navigation [data-page="api-settings"]').click();
    await section.locator('[data-local-use]').first().waitFor();
    assert.equal(await section.locator('.local-model-title strong').innerText(), 'qwen3-coder:30b');
    assert.equal(await section.getByText('qwen3-coder:30b', { exact: true }).count(), 1, step('the chosen model is shown once'));
    assert.equal(await page.locator('.profile-list').getByText('qwen3-coder').count(), 0, step('it is not listed again as an API'));
    await accessible('a ready model');

    // Which tasks it takes keeps every other routing choice.
    await section.locator('[data-local-tasks]').selectOption('none');
    const saved = calls.filter(([method]) => method === 'settings').at(-1)[1].routing;
    assert.equal(saved.localTasks, 'none'); assert.deepEqual(saved.excludedModels, state.settings.routing.excludedModels, step('other routing settings stay'));

    // Each state says what to do next.
    for (const [readiness, context, label, help] of [['offline', null, 'Not running', 'Start Ollama'], ['small-context', 4096, '4K context', 'at least 64K'], ['unknown-context', null, 'Context unknown', 'in memory'], ['no-tools', 65536, 'Text only', 'cannot use tools'], ['missing', null, 'Not found', 'Choose another one']]) {
      state.localModel = { readiness, context }; await publish();
      await section.locator('.local-model-title').getByText(label, { exact: true }).waitFor();
      assert.match(await section.locator('.local-model-current .field-hint').first().innerText(), new RegExp(help), step(readiness));
      assert.equal(await section.locator('[data-local-load]').count(), ['small-context', 'unknown-context'].includes(readiness) ? 1 : 0);
    }
    // Paddock starts the model and stops it. The button that goes hands the focus to the next one.
    state.localModel = { readiness: 'offline', context: null, starts: 'can' }; await publish();
    const start = section.locator('[data-local-start]'), started = () => calls.filter(([method]) => method === 'models.local.start').length;
    await start.focus(); await shot('can-start'); await accessible('a model that can be started');
    state.localModel = { readiness: 'offline', context: null, starts: 'now' }; await page.keyboard.press('Enter'); await publish();
    await start.getByText('Starting…').waitFor(); assert.equal(await focused(page), 'localStart', step('the button stays while it starts'));
    assert.equal(await section.locator('.local-model-current').getByText('Starting…').count(), 1, step('the start is named once'));
    await page.keyboard.press('Enter'); await page.keyboard.press('Space'); assert.equal(started(), 1, step('more presses start nothing')); await shot('starting'); await accessible('a model that starts');
    const failure = 'The local model could not be started. Strata says: Not enough free memory for this model, 38 GB are needed and 21 GB are free.';
    state.localModel = { readiness: 'offline', context: null, starts: 'can', problem: failure }; await publish();
    await section.getByRole('alert').filter({ hasText: failure }).waitFor(); assert.equal(await focused(page), 'localStart', step('focus after a failure')); await shot('start-failed'); await accessible('a start that failed');
    state.localModel = { readiness: 'offline', context: null, starts: 'now' }; await publish(); state.localModel = { readiness: 'ready', context: 262144, stops: true }; await publish();
    await section.locator('[data-local-end]').waitFor(); assert.equal(await focused(page), 'localTasks', step('a held key cannot stop the model that just started'));
    await section.locator('[data-local-end]').focus(); await shot('can-stop'); await accessible('a model that can be stopped'); await page.keyboard.press('Space'); await page.locator('#toast').filter({ hasText: 'The model is stopped.' }).waitFor();
    state.localModel = { readiness: 'offline', context: null, starts: 'can' }; await publish(); await start.waitFor(); assert.equal(await focused(page), 'localTasks', step('focus after stopping'));
    state.localModel = { readiness: 'small-context', context: 4096 }; await publish();
    await section.locator('[data-local-load]').waitFor(); await shot('small-context'); await accessible('a small context');

    // The RAM for the next start. It is saved once, when the keys or the hand rest, and news does not take it out of the hand.
    const pc = (free, more = {}) => ({ readiness: 'offline', context: null, starts: 'can', memory: { ...memoryChoice({ weights: 33, card: 15.9, total: 61.6, free }), ...more } });
    const slider = page.locator('[data-local-memory]:visible'), words = page.locator('.memory-words:visible'), amounts = () => calls.filter(([method, payload]) => method === 'settings' && payload.localMemory).map(([, payload]) => payload.localMemory);
    const says = async (...texts) => { for (const text of texts) await words.getByText(text, { exact: true }).waitFor(); };
    state.localModel = pc(35.2); await publish(); await says('About 90 tokens a second', '9 GB stay free'); assert.equal(await slider.inputValue(), '26');
    await slider.focus(); for (const key of ['ArrowLeft', 'ArrowLeft', 'ArrowRight']) await page.keyboard.press(key);
    await says('About 80 tokens a second', '11 GB stay free'); assert.match(await slider.getAttribute('aria-valuetext'), /^24 GB, About 80 tokens a second, 11 GB stay free$/); await shot('ram'); await accessible('the RAM');
    await page.waitForTimeout(600); assert.deepEqual([amounts(), await focused(page), await slider.inputValue()], [[24], 'localMemory', '24'], step('quick presses are one change'));
    state.localModel = pc(28.4, { gb: 24 }); await publish(); await says('About 80 tokens a second', '4 GB stay free');
    await slider.scrollIntoViewIfNeeded(); await slider.evaluate(node => { node.dataset.same = 'yes'; }); const box = await slider.boundingBox(), at = part => [box.x + 10 + (box.width - 20) * part, box.y + box.height / 2];
    await page.mouse.move(...at(12 / 22)); await page.mouse.down(); await page.mouse.move(...at(18 / 22), { steps: 4 });
    state.localModel = { ...pc(31.7, { gb: 24 }), problem: 'Something else happened.' }; await publish(); await says('About 90 tokens a second', 'Only 26 GB fit now');
    assert.deepEqual([await slider.inputValue(), await slider.getAttribute('data-same')], ['30', 'yes'], step('the slider stays in the hand')); await shot('ram-too-much');
    await page.mouse.up(); await section.getByText('Something else happened.').waitFor(); await page.waitForTimeout(600); assert.deepEqual([amounts(), await slider.inputValue(), await slider.getAttribute('data-same')], [[24, 30], '30', null], step('the news shows when the slider is let go'));
    // A start right after a change gets the new amount.
    state.localModel = pc(35.2, { gb: 30 }); await publish(); await slider.focus(); await page.keyboard.press('ArrowLeft'); await start.click(); await page.waitForTimeout(600);
    assert.deepEqual(calls.filter(([method]) => ['settings', 'models.local.start'].includes(method)).slice(-2), [['settings', { localMemory: 28 }], ['models.local.start', undefined]], step('the amount is saved before the start'));
    state.localModel = pc(12.3, { gb: 30 }); await publish(); await says('Only 12 GB are free. Close other programs to start it.'); await shot('ram-none');
    const { free, fits, ...rest } = pc(35).memory; state.localModel = { readiness: 'ready', context: 262144, stops: true, memory: rest }; await slider.focus(); await publish(); await says('Counts from the next start'); assert.equal(await focused(page), 'localMemory'); await shot('ram-running');
    state.localModel = { readiness: 'ready', context: 262144 }; await publish(); await slider.waitFor({ state: 'detached' }); assert.equal(await focused(page), 'localTasks', step('focus when the RAM can no longer be chosen'));
    state.localModel = { readiness: 'small-context', context: 4096 }; await publish(); await section.locator('[data-local-load]').waitFor();

    // Keyboard: load, choose another model, stop. Focus moves to a sensible control each time.
    await section.locator('[data-local-load]').focus(); await page.keyboard.press('Enter');
    await page.locator('#toast').filter({ hasText: 'The model is loaded.' }).waitFor();
    assert.equal(await focused(page), 'localLoad', step('focus after loading'));
    const other = section.locator('[data-local-use="mistralai/devstral-small-2"]');
    await other.focus(); await page.keyboard.press('Space');
    await page.locator('#toast').filter({ hasText: 'is now your local model' }).waitFor();
    assert.deepEqual(calls.filter(([method]) => method === 'models.local.use').at(-1)[1], { url: 'http://127.0.0.1:1234', model: 'mistralai/devstral-small-2' });
    assert.equal(await focused(page), 'localUse', step('focus after choosing'));
    state.shared.profiles = state.shared.profiles.filter(item => item.id !== 'strata'); state.localModel = { readiness: 'unconfigured', context: null };
    await section.locator('[data-local-stop]').focus(); await page.keyboard.press('Enter');
    await page.locator('#toast').filter({ hasText: 'no longer uses' }).waitFor(); await publish();
    await section.locator('.local-model-current').waitFor({ state: 'detached' });
    assert.equal(await focused(page), 'localUse', step('focus after stopping'));
    assert.equal(await section.locator('[data-local-use]').count(), 4, step('every model can be chosen again'));
    const hint = section.getByText('Press Use beside a model'); assert.equal(await hint.count(), 1, step('says what to do with the models'));

    // Another address: a wrong one says so and keeps what was typed.
    const field = section.locator('[name=address]');
    await field.fill('http://127.0.0.1:8081'); await page.keyboard.press('Enter');
    await section.locator('.form-error').filter({ hasText: 'No model server answered there' }).waitFor();
    assert.equal(await field.inputValue(), 'http://127.0.0.1:8081'); assert.equal(await focused(page), 'address', step('focus stays on the address'));

    // Nothing installed at all.
    state.localModels.servers = []; state.agents = state.agents.map(agent => agent.id === 'opencode' ? { ...agent, installed: false } : agent); await publish();
    await field.fill(''); await section.locator('[data-local-find]').click();
    await section.getByText('No model server is running on this PC').waitFor(); assert.equal(await hint.count(), 0, step('no hint about models that are not there')); assert.equal(await section.locator('.form-error').innerText(), '', step('an old error leaves with its address')); await shot('nothing-found'); await accessible('nothing found');
    state.shared.profiles.push({ id: 'strata', name: 'x', protocol: 'chat', url: 'http://127.0.0.1:11434/v1/chat/completions', keyId: '', runtime: 'ollama', model: 'qwen3-coder:30b' }); state.localModel = { readiness: 'offline', context: null }; await publish();
    await section.getByRole('button', { name: 'Install OpenCode' }).waitFor(); await shot('needs-opencode'); await accessible('OpenCode is missing');
    const sideways = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('.settings-content, #local-models')].some(item => item.scrollWidth > item.clientWidth + 1));
    assert.equal(sideways, false, step('nothing scrolls sideways'));

    // The same slider in a new console. What is chosen there counts with Open console, not with Cancel.
    state.agents = state.agents.map(agent => agent.id === 'opencode' ? { ...agent, installed: true } : agent); state.localModel = pc(35.2); state.sessions = state.sessions.slice(0, 2); await publish();
    await page.locator('.settings-header button').click(); const chooser = page.locator('#console-chooser[open]'), before = amounts().length;
    const choose = async () => { await page.locator('#consoles-page [data-action="new"]:visible').first().click({ button: 'right' }); await chooser.locator('.shell-picker-trigger').click(); await chooser.locator('[data-choice]', { hasText: 'Local model' }).click(); await slider.waitFor(); };
    await choose(); await slider.focus(); await page.keyboard.press('ArrowLeft'); await says('About 80 tokens a second', '11 GB stay free'); await shot('new-console-ram'); await accessible('the RAM in a new console', '#console-chooser');
    assert.equal(await chooser.evaluate(node => node.scrollWidth > node.clientWidth), false, step('the new console does not scroll sideways'));
    // Another agent has no RAM to choose, and the choice is still there afterwards.
    await chooser.locator('.shell-picker-trigger').click(); await chooser.locator('[data-choice]', { hasText: 'PowerShell' }).first().click(); await slider.waitFor({ state: 'detached' });
    await chooser.locator('.shell-picker-trigger').click(); await chooser.locator('[data-choice]', { hasText: 'Local model' }).click(); await slider.waitFor(); assert.equal(await slider.inputValue(), '24', step('the chosen RAM stays'));
    await chooser.getByRole('button', { name: 'Cancel' }).click(); assert.equal(amounts().length, before, step('Cancel saves nothing'));
    await choose(); assert.equal(await slider.inputValue(), '26', step('a new window starts with the saved choice')); await slider.focus(); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter');
    await chooser.waitFor({ state: 'detached' }).catch(() => {}); await page.waitForTimeout(300); const last = calls.filter(([method]) => ['settings', 'session.create'].includes(method)).slice(-2);
    assert.deepEqual([last[0], last[1][0], last[1][1].accountId, 'localMemory' in last[1][1]], [['settings', { localMemory: 28 }], 'session.create', 'opencode:strata', false], step('Enter saves the RAM and opens the console'));
    assert.deepEqual(errors, []);
    await context.close();
  } finally { await browser.close(); }
}
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const server = await serve(), url = `http://127.0.0.1:${server.address().port}/`;
  const picked = process.argv.slice(2).filter(value => !value.startsWith('--')), names = picked.length ? picked : ['pc', 'mac', 'android', 'iphone'];
  try {
    const results = await Promise.allSettled(names.map(name => check(name, url, ...PROFILES[name])));
    results.forEach((result, index) => console.log(result.status === 'fulfilled' ? `PASS ${names[index]}` : `FAIL ${names[index]}: ${result.reason.message.split('\n').slice(0, 6).join('\n  ')}`));
    if (results.some(result => result.status === 'rejected')) process.exitCode = 1;
  } finally { server.close(); }
})();
