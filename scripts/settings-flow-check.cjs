'use strict';
// Uses the settings headlessly with keyboard and mouse: choices that show or name other controls, closed parts and forms
// that open for editing. Every step also checks where the focus is. Build the renderer first.
// Usage: node scripts/settings-flow-check.cjs [--profiles=pc,mac,android,iphone] [--flows=appearance,tools] [--dist=<folder>]
const assert = require('node:assert/strict');
const { openWorkspace, serve, PROFILES } = require('./busy-workspace-check.cjs');
const { moveOn } = require('./fixtures/busy-state.cjs');
const argument = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3).split(',');
const chosen = argument('profiles') || ['pc', 'mac', 'android', 'iphone'], wanted = argument('flows');

const has = (locator, message) => locator.evaluate(node => node === document.activeElement).then(yes => assert.ok(yes, message));
const saved = (calls, key) => calls.findLast(([method, payload]) => method === 'settings' && Object.hasOwn(payload, key))?.[1][key];

async function appearance(page, calls) {
  const effect = page.locator('[data-setting=lighting]'), speed = page.locator('[data-setting=lightingSpeed]'), replay = page.locator('[data-settings-replay]');
  assert.equal(await speed.count(), 0, 'Static light has no speed');
  await effect.focus(); await effect.selectOption('reactive'); await speed.waitFor(); await has(effect, 'the effect keeps the focus');
  assert.equal(await page.getByText('Lights a console when you type').count(), 1);
  await effect.selectOption('wave'); await page.getByText('Lights a console when you type').waitFor({ state: 'detached' }); assert.equal(await speed.count(), 1);
  await effect.selectOption('static'); await speed.waitFor({ state: 'detached' }); await has(effect, 'the effect keeps the focus again');
  for (const [theme, name] of [['icy', 'Snow'], ['fiery', 'Embers'], ['classic', 'Stars']]) {
    const radio = page.locator(`[data-setting=trimStyle][value=${theme}]`);
    await radio.focus(); await page.keyboard.press('Space'); await page.locator('.star-scale', { hasText: name }).first().waitFor(); await has(radio, `${theme} keeps the focus`);
  }
  const animations = page.locator('[data-setting=launchEffect]');
  await animations.focus(); await page.keyboard.press('Space'); await replay.waitFor({ state: 'detached' }); await has(animations, 'the switch keeps the focus');
  await page.keyboard.press('Space'); await replay.waitFor(); assert.equal(saved(calls, 'launchEffect'), true);
  // The sample above the button comes back into view first, also when it was scrolled away.
  await replay.focus(); await replay.evaluate(node => node.scrollIntoView({ block: 'start', behavior: 'instant' })); await page.keyboard.press('Enter'); await page.locator('.console-theme-preview canvas.launch-burst').waitFor(); await has(replay, 'Replay opening keeps the focus');
  assert.ok(await page.locator('.settings-content .console-theme-preview').evaluate(node => { const box = node.getBoundingClientRect(); return document.elementFromPoint(box.left + box.width / 2, box.top + 6)?.closest('.settings-theme-preview')?.contains(node); }), 'the sample is in view while it plays');
}
async function consoles(page, calls) {
  const form = page.locator('#console-defaults-form'), save = form.locator('[type=submit]');
  await form.locator('[name=permissions]').selectOption('unrestricted'); await page.waitForTimeout(100);
  assert.equal(saved(calls, 'agentPermissions'), undefined, 'permissions wait for Save defaults');
  await save.focus(); await page.keyboard.press('Enter'); await page.waitForFunction(() => document.querySelector('#toast')?.textContent.includes('Defaults saved.'));
  assert.equal(saved(calls, 'agentPermissions'), 'unrestricted'); await has(save, 'Save defaults keeps the focus');
  const confirm = page.locator('[data-setting=confirmConsoleEnd]'); await confirm.focus(); await page.keyboard.press('Space'); await page.waitForTimeout(100);
  assert.equal(saved(calls, 'confirmConsoleEnd'), false); await has(confirm, 'the switch keeps the focus');
}
async function reviews(page, calls, state) {
  const stop = page.locator('[data-delegation-stop]');
  assert.ok(await stop.evaluate(node => { const words = document.createRange(); words.selectNodeContents(node); return words.getClientRects().length === 1; }), 'Stop stays on one line');
  await stop.focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(100); assert.ok(calls.some(([method, id]) => method === 'workbench.delegation.stop' && id === 'review'));
  state.delegations[0].state = 'stopped'; await page.evaluate(() => window.fixturePublish()); await stop.waitFor({ state: 'detached' });
  assert.notEqual(await page.evaluate(() => document.activeElement.tagName), 'BODY', 'the next control takes the focus');
  const allow = page.locator('[data-setting=delegationEnabled]'), rest = page.locator('.delegation-reviewers, [data-setting=delegationPanels]');
  assert.equal(await rest.count(), 2);
  await allow.focus(); await page.keyboard.press('Space'); await rest.first().waitFor({ state: 'detached' }); assert.equal(await rest.count(), 0, 'no choices for reviews that are off'); await has(allow, 'the switch keeps the focus');
  await page.keyboard.press('Space'); await page.locator('.delegation-reviewers').waitFor(); await has(allow, 'the switch keeps the focus again');
}
async function tasks(page, calls) {
  const last = () => calls.findLast(([method]) => method === 'settings')[1], form = page.locator('#routing-form'), planner = form.locator('[name=dispatcher]');
  // The choices at the top save alone. What is chosen below waits for its button.
  const chosenPlanner = await planner.locator('option').nth(1).getAttribute('value'); await planner.selectOption(chosenPlanner);
  for (const [key, value] of [['autoApproveSmallPlans', true], ['autoResolveTasks', false]]) {
    const item = page.locator(`[data-setting=${key}]`); await item.focus(); await page.keyboard.press('Space'); await page.waitForTimeout(150);
    assert.deepEqual(last(), { [key]: value }); await has(item, `${key} keeps the focus`);
  }
  const limit = page.locator('[data-setting=maxParallelTasks]'); await limit.focus(); await limit.selectOption('3'); await page.waitForTimeout(150); assert.deepEqual(last(), { maxParallelTasks: '3' }); await has(limit, 'the limit keeps the focus');
  assert.equal(await planner.inputValue(), chosenPlanner, 'a choice that is not saved yet stays');
  const save = form.locator('[type=submit]'); await save.focus(); await page.keyboard.press('Enter'); await page.waitForFunction(() => document.querySelector('#toast')?.textContent.includes('Task settings saved.'));
  const [accountId, model] = chosenPlanner.split(' '); assert.deepEqual(last().dispatcher, { accountId, model }); assert.equal(Object.hasOwn(last(), 'autoApproveSmallPlans'), false, 'the form leaves the switch alone'); await has(save, 'Save keeps the focus');
}
// Ways to the task settings: from a local model that gets no tasks, and by search.
async function ways(page) {
  const shown = () => page.locator('.settings-navigation [data-page="task-settings"].selected').waitFor();
  await page.getByRole('button', { name: 'Open task settings' }).focus(); await page.keyboard.press('Enter'); await shown();
  assert.notEqual(await page.evaluate(() => document.activeElement.tagName), 'BODY', 'the focus moves along');
  await page.locator('.settings-navigation [data-page="general-settings"]').click(); await page.keyboard.press('Control+k');
  await page.keyboard.type('delegated'); await page.keyboard.press('Enter'); await shown(); await page.locator('#routing-form').waitFor();
}
async function models(page, _calls, state) {
  const part = page.locator('#profile-editor'), title = part.locator('summary'), form = page.locator('#profile-form'), field = name => form.locator(`[name=${name}]`);
  assert.equal(await form.isVisible(), false, 'the form is closed');
  await title.focus(); await page.keyboard.press('Enter'); await form.waitFor(); await field('newKey').fill('typed-for-another-api');
  moveOn(state, 1); await page.evaluate(() => window.fixturePublish()); await page.waitForTimeout(150);
  assert.ok(await form.isVisible(), 'news leaves the form open'); assert.equal(await field('newKey').inputValue(), 'typed-for-another-api');
  await page.locator('[data-edit-profile]').first().click();
  assert.equal(await title.textContent(), 'Edit model API'); await has(field('name'), 'Edit goes to the name');
  assert.equal(await field('newKey').inputValue(), '', 'a key typed for another API is not saved with this one');
  assert.notEqual(await field('id').getAttribute('readonly'), null); assert.ok(await title.evaluate(node => node.getBoundingClientRect().top >= 0), 'the title is on screen');
  const clear = form.locator('[data-action=clear-form]'); await clear.focus(); await page.keyboard.press('Enter');
  assert.equal(await title.textContent(), 'Add a model API'); assert.equal(await field('id').getAttribute('readonly'), null); assert.equal(await field('id').inputValue(), ''); await has(clear, 'Clear keeps the focus');
}
async function tools(page, _calls, state) {
  const editor = page.locator('#tool-form'), apps = page.locator('.creative-tools'), folders = page.locator('[data-skill-details=folders]').first();
  for (const part of [editor, apps.locator('.integration-grid'), folders.locator('ul')]) assert.equal(await part.isVisible(), false, 'rarely used parts are closed');
  const empty = page.locator('.tool-status-pill:empty'); assert.ok(await empty.count()); assert.equal(await empty.first().evaluate(node => node.getBoundingClientRect().width), 0, 'no empty pill');
  await folders.locator('summary').focus(); await page.keyboard.press('Space'); await folders.locator('ul').waitFor();
  const again = page.locator('[data-skill-refresh]'); await again.focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(200);
  assert.ok(await folders.locator('ul').isVisible(), 'Check again leaves the folders open'); await has(again, 'Check again keeps the focus');
  await apps.locator('summary').first().click(); await page.locator('[data-creative-prepare]').first().click();
  await editor.waitFor(); await has(editor.locator('[name=command]'), 'preparing goes to the command'); assert.match(await page.locator('#tool-form-title').textContent(), /^Prepare /);
  await editor.locator('[data-action=clear-form]').click(); assert.equal(await page.locator('#tool-form-title').textContent(), 'Connect another tool');
  await page.locator('[data-edit-tool]').first().click(); await has(editor.locator('[name=name]'), 'Edit goes to the name');
  assert.ok(await page.locator('#tool-form-title').evaluate(node => node.textContent === 'Edit tool' && node.getBoundingClientRect().top >= 0), 'the title is on screen');
  moveOn(state, 2); await page.evaluate(() => window.fixturePublish()); await page.waitForTimeout(150);
  assert.ok(await editor.isVisible(), 'news leaves the form open'); assert.ok(await apps.locator('.integration-grid').isVisible(), 'news leaves the apps open');
}
async function instructions(page) {
  const text = page.locator('#shared-instructions'), guide = page.locator('.working-guide details').first(), all = page.locator('.summary-preview');
  assert.ok(await text.isVisible()); assert.equal(await guide.locator('pre').isVisible(), false); assert.equal(await all.locator('pre').first().isVisible(), false);
  await guide.locator('summary').focus(); await page.keyboard.press('Enter'); assert.ok(await guide.locator('pre').isVisible()); await has(guide.locator('summary'), 'the title keeps the focus');
  await page.keyboard.press('Space'); assert.equal(await guide.locator('pre').isVisible(), false);
}
async function previews(page) {
  const provider = page.locator('#image-generation-form [name=provider]'), meshy = page.locator('[data-image-auth=connect]');
  for (const [value, shown] of [['agent', true], ['gemini', false], ['openai', false], ['compatible', false], ['meshy', true]]) {
    await provider.selectOption(value); assert.equal(await meshy.isVisible(), shown, `Meshy sign-in with ${value}`);
    assert.match(await page.locator('[data-image-hint]').textContent(), /\.$/);
  }
}

(async () => {
  const server = await serve(), url = `http://127.0.0.1:${server.address().port}/`;
  const flows = { appearance: ['appearance', appearance, state => Object.assign(state.settings, { lighting: 'static', trimStyle: 'classic', launchEffect: true, festiveEffects: false })], consoles: ['console-settings', consoles],
    reviews: ['task-settings', reviews, state => { state.delegations = [{ id: 'review', state: 'running', reviewer: { label: 'Codex, Work account' }, why: 'A different vendor from Claude Code, 62% left, resets in 3 hours.', consoleName: 'Builder', startedAt: Date.now() }]; }], tasks: ['task-settings', tasks], ways: ['api-settings', ways, state => { state.settings.routing.discoverAccounts = false; }], models: ['api-settings', models], tools: ['tools', tools], instructions: ['instructions', instructions], previews: ['previews', previews] };
  const queue = [...chosen]; let failed = 0;
  // Two browsers at a time leave the PC usable.
  const work = async () => {
    for (let profile; (profile = queue.shift());) {
      const [engine, options] = PROFILES[profile], browser = await engine.launch();
      try {
        for (const [name, [category, flow, change]] of Object.entries(flows).filter(([name]) => !wanted || wanted.includes(name))) {
          const errors = [], { context, page, calls, state } = await openWorkspace(browser, options, url, errors, change);
          page.setDefaultTimeout(5000);
          try {
            await page.locator('.sidebar-bottom [data-page=settings]').click(); await page.locator(`.settings-navigation [data-page="${category}"]`).click();
            await flow(page, calls, state); assert.notEqual(await page.evaluate(() => document.activeElement.tagName), 'BODY', 'the focus is on a control'); assert.deepEqual(errors, [], 'no page errors'); console.log(`PASS ${profile} ${name}`);
          } catch (error) { failed++; console.log(`FAIL ${profile} ${name}: ${error.message.split('\n').slice(0, 6).join(' ')}`); }
          await context.close();
        }
      } finally { await browser.close(); }
    }
  };
  try { await Promise.all([work(), work()]); } finally { server.close(); }
  if (failed) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
