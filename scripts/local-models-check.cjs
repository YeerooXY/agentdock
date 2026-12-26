'use strict';
// Settings, Models and keys with a fake desktop bridge: choosing a local model
// by keyboard, its states, errors and focus. No model server or console starts.
// Run `npm run build` first. Screenshots go to artifacts/local-models.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openWorkspace, serve, PROFILES } = require('./busy-workspace-check.cjs');

const out = path.resolve(__dirname, '../artifacts/local-models');
const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const focused = page => page.evaluate(() => { const item = document.activeElement; return item === document.body ? 'body' : Object.keys(item.dataset)[0] || item.getAttribute('name') || item.tagName; });

async function check(name, url, engine, options) {
  const browser = await engine.launch(), errors = [];
  try {
    const { context, page, state, calls } = await openWorkspace(browser, options, url, errors);
    const section = page.locator('#local-models'), step = label => `${name}: ${label}`;
    const publish = () => page.evaluate(() => window.fixturePublish());
    const shot = label => page.screenshot({ path: path.join(out, `${label}--${name}.png`), animations: 'disabled' });
    const accessible = async label => {
      await page.waitForTimeout(250);
      if (!await page.evaluate(() => !!window.axe)) await page.evaluate(axeSource);
      const found = await page.evaluate(async () => (await axe.run(document.querySelector('#local-models'), { runOnly: ['color-contrast', 'label', 'button-name', 'select-name', 'list', 'listitem'] })).violations.map(item => `${item.id}: ${item.nodes[0].target} ${item.nodes[0].failureSummary.split('\n')[1]}`));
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
    state.localModel = { readiness: 'small-context', context: 4096 }; await publish();
    await section.locator('[data-local-load]').waitFor(); await shot('small-context'); await accessible('a small context');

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

    // Another address: a wrong one says so and keeps what was typed.
    const field = section.locator('[name=address]');
    await field.fill('http://127.0.0.1:8081'); await page.keyboard.press('Enter');
    await section.locator('.form-error').filter({ hasText: 'No model server answered there' }).waitFor();
    assert.equal(await field.inputValue(), 'http://127.0.0.1:8081'); assert.equal(await focused(page), 'address', step('focus stays on the address'));

    // Nothing installed at all.
    state.localModels.servers = []; state.agents = state.agents.map(agent => agent.id === 'opencode' ? { ...agent, installed: false } : agent); await publish();
    await field.fill(''); await section.locator('[data-local-find]').click();
    await section.getByText('No model server is running on this PC').waitFor(); assert.equal(await section.locator('.form-error').innerText(), '', step('an old error leaves with its address')); await shot('nothing-found'); await accessible('nothing found');
    state.shared.profiles.push({ id: 'strata', name: 'x', protocol: 'chat', url: 'http://127.0.0.1:11434/v1/chat/completions', keyId: '', runtime: 'ollama', model: 'qwen3-coder:30b' }); state.localModel = { readiness: 'offline', context: null }; await publish();
    await section.getByRole('button', { name: 'Install OpenCode' }).waitFor(); await shot('needs-opencode'); await accessible('OpenCode is missing');
    const sideways = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('.settings-content, #local-models')].some(item => item.scrollWidth > item.clientWidth + 1));
    assert.equal(sideways, false, step('nothing scrolls sideways')); assert.deepEqual(errors, []);
    await context.close();
  } finally { await browser.close(); }
}
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const server = await serve(), url = `http://127.0.0.1:${server.address().port}/`;
  const names = process.argv.slice(2).length ? process.argv.slice(2) : ['pc', 'mac', 'android', 'iphone'];
  try {
    const results = await Promise.allSettled(names.map(name => check(name, url, ...PROFILES[name])));
    results.forEach((result, index) => console.log(result.status === 'fulfilled' ? `PASS ${names[index]}` : `FAIL ${names[index]}: ${result.reason.message.split('\n').slice(0, 6).join('\n  ')}`));
    if (results.some(result => result.status === 'rejected')) process.exitCode = 1;
  } finally { server.close(); }
})();
