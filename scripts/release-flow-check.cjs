'use strict';
// Uses the first run, the project dialog, a project's documentation, the plan form, a running plan, the settings search, the
// More tools menu of a narrow console, the phone setup, the tool form and the accounts for delegated
// tasks headlessly, with keyboard and mouse. Build the renderer first.
// Usage: node scripts/release-flow-check.cjs [--profiles=pc,mac,android,iphone] [--flows=plan,search]
const assert = require('node:assert/strict'), path = require('node:path');
const { openWorkspace, serve, PROFILES } = require('./busy-workspace-check.cjs');
const { moveOn } = require('./fixtures/busy-state.cjs');
const { samplePlan } = require('./fixtures/sample-plans.cjs'), { documentOf } = require('./fixtures/sample-document.cjs');
const root = path.resolve(__dirname, '..');
const argument = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3).split(',');
const chosen = argument('profiles') || ['pc', 'mac', 'android', 'iphone'], wanted = argument('flows');

const focusOf = page => page.evaluate(() => {
  const element = document.activeElement;
  return element === document.body ? 'body' : element.id || element.getAttribute('aria-label') || element.textContent.trim().slice(0, 40) || element.name;
});

async function firstRun(page, calls) {
  const dialog = page.locator('#first-run'), submit = dialog.locator('[type=submit]');
  await dialog.waitFor();
  assert.equal(await dialog.locator('[data-setup-agent=codex] [data-install-agent]').isVisible(), false, 'an installed agent has no checkbox');
  assert.equal(await dialog.locator('[data-setup-agent=cursor] [data-install-agent]').isVisible(), true);
  const inside = await submit.evaluate(button => button.getBoundingClientRect().bottom <= innerHeight);
  assert.ok(inside, 'the main button is on screen without scrolling');
  await page.keyboard.press('Escape');
  assert.equal(await dialog.isVisible(), false, 'Escape skips the setup');
  assert.notEqual(await focusOf(page), 'body', 'skipping leaves focus on a control');
  assert.equal(calls.some(([method]) => method === 'quit' || method === 'setup.complete'), false, 'skipping neither quits nor completes');
}

async function projectDialog(page, calls) {
  await page.locator('.sidebar [data-page=projects]').click();
  await page.locator('.page-heading [data-project-new]').focus(); await page.keyboard.press('Enter');
  const dialog = page.locator('#project-editor');
  assert.equal(await dialog.locator('[name=name]').evaluate(field => field === document.activeElement), true, 'the name has focus');
  await dialog.locator('[name=name]').fill('Lighthouse');
  await dialog.locator('[data-project-picture-file]').setInputFiles(path.join(root, 'assets/icon.png'));
  await dialog.locator('[data-project-picture-preview] img').waitFor();
  await dialog.locator('[data-project-picture-remove]').focus(); await page.keyboard.press('Enter');
  assert.equal(await focusOf(page), 'Choose picture', 'removing the picture moves focus to Choose picture');
  await dialog.locator('[data-project-picture-file]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  await page.waitForFunction(() => document.querySelector('#project-editor .form-error').textContent.includes('PNG'));
  await dialog.locator('[data-project-picture-file]').setInputFiles(path.join(root, 'assets/icon.png'));
  await dialog.locator('[data-project-picture-preview] img').waitFor();
  await dialog.locator('[type=submit]').click();
  await page.waitForFunction(() => !document.querySelector('#project-editor').open);
  const saved = calls.find(([method]) => method === 'projects.save')[1];
  assert.equal(saved.name, 'Lighthouse'); assert.match(saved.picture, /^data:image\/png/);
}

// Documentation from "off" to a running agent, for a project where nothing is written.
async function writeDocument(page, calls, state) {
  const last = wanted => calls.findLast(([method]) => method === wanted)?.[1], action = name => page.locator(`[data-project-document="${name}"]`), form = page.locator('[data-project-document-form]');
  await page.locator('.sidebar [data-page=projects]').click(); await page.locator('[data-project-inspect="p-game"]').click();
  await page.locator('#project-workspace-title').waitFor(); assert.equal(await focusOf(page), 'project-workspace-title');
  // Nobody can write yet. A new usage reading shows the form, and so does coming back to the page.
  const sample = documentOf(state, 'p-game'), nobody = page.getByText('No agent can write now'); sample.writers = [];
  await action('on').focus(); await page.keyboard.press('Enter'); await nobody.waitFor();
  assert.deepEqual(last('settings'), { knowledgeMode: 'read' });
  assert.equal(await focusOf(page), 'project-workspace-title', 'the title takes the focus of the button that went away');
  delete sample.writers; state.lastRefresh = Date.now(); await page.evaluate(() => window.fixturePublish()); await form.waitFor();
  assert.equal(await focusOf(page), 'project-workspace-title');
  const open = async name => { await page.locator(`.sidebar [data-page=${name}]`).focus(); await page.keyboard.press('Enter'); }, away = async () => { await open('usage'); await page.evaluate(() => window.fixturePublish()); await open('projects'); };
  sample.writers = []; await away(); await nobody.waitFor(); delete sample.writers; await away(); await form.waitFor();
  await form.locator('[name=accountId]').selectOption('opencode:strata'); await form.getByText('up to 45 minutes').waitFor();
  assert.equal(await form.locator('[name=accountId]').evaluate(node => node === document.activeElement || document.activeElement !== document.body), true);
  await form.locator('[name=folderIndex]').selectOption('1');
  const wish = form.locator('[name=wish]'); await wish.click(); await page.keyboard.type('Short, please.'); await page.keyboard.press('ArrowLeft');
  await page.evaluate(() => window.fixturePublish()); await page.waitForTimeout(150); await page.keyboard.type('!');
  assert.equal(await wish.inputValue(), 'Short, please!.', 'news keeps the text and the place in it');
  await form.locator('[type=submit]').focus(); await page.keyboard.press('Enter'); await page.locator('.document-run').waitFor();
  assert.deepEqual(last('documents.write'), { id: 'p-game', update: false, folderIndex: 1, accountId: 'opencode:strata', wish: 'Short, please!.' });
  assert.equal(await page.evaluate(() => document.activeElement.matches('.document-run [tabindex]')), true, 'the running step has the focus, not Stop');
  await action('stop').focus(); await page.keyboard.press('Enter'); await page.getByText('You stopped the writing.').waitFor();
  assert.notEqual(await focusOf(page), 'body', 'stopping keeps focus on the page');
  await page.locator('[data-project-back]').focus(); await page.keyboard.press('Enter'); await page.locator('.project-cards').waitFor();
  assert.equal(await focusOf(page), 'Documentation of Harbour game', 'going back returns to the project');
}

// A finished documentation: reading, the PDF, a copy, an update and deleting it.
async function readDocument(page, calls) {
  const last = wanted => calls.findLast(([method]) => method === wanted)?.[1], action = name => page.locator(`[data-project-document="${name}"]`);
  await page.locator('.sidebar [data-page=projects]').click(); await page.locator('[data-project-inspect="p-shop"]').click();
  await action('open').focus(); await page.keyboard.press('Space'); await page.waitForTimeout(100);
  assert.deepEqual(last('documents.open'), { id: 'p-shop' }); assert.equal(await focusOf(page), 'Open PDF');
  await page.locator('[data-part=order]').focus(); await page.keyboard.press('Enter');
  const reader = page.locator('.document-reader'), title = reader.locator('h2'); await reader.waitFor();
  assert.equal(await focusOf(page), 'document-reader-title');
  await reader.locator('[data-reader=part]').first().press('Enter'); await reader.getByText('Back to From the basket').waitFor();
  assert.equal(await title.textContent(), 'The server'); assert.equal(await focusOf(page), 'document-reader-title');
  await reader.locator('[data-reader=pdf]').press('Enter'); await page.waitForTimeout(100);
  assert.deepEqual(last('documents.open'), { id: 'p-shop', ids: ['server'] });
  await reader.locator('[data-reader=back]').press('Enter'); await page.waitForTimeout(50); assert.equal(await title.textContent(), 'From the basket to the order');
  await page.evaluate(() => window.fixturePublish()); await page.waitForTimeout(100); await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  assert.equal(await reader.count(), 0); assert.equal(await page.evaluate(() => document.activeElement.dataset.part), 'order', 'closing returns to the part');
  await action('save').press('Enter');
  const copy = page.locator('.document-copy'), save = copy.locator('[type=submit]'); await copy.waitFor();
  await copy.locator('[name=all]').uncheck(); await save.press('Enter'); await copy.getByText('Choose at least one part.').waitFor();
  await copy.locator('[value=order]').check(); assert.equal(await copy.locator('[name=all]').evaluate(node => node.indeterminate), true);
  await copy.locator('[name=files]').uncheck(); await copy.locator('[name=format]').selectOption('tex'); await save.press('Enter');
  await page.waitForFunction(() => document.querySelector('#toast').textContent === 'Saved as Corner shop documentation.tex.');
  assert.deepEqual(last('documents.save'), { id: 'p-shop', ids: ['order'], files: false, format: 'tex' });
  assert.equal(await focusOf(page), 'Save a copy');
  await action('update').press('Enter'); await page.locator('.document-run').waitFor(); assert.equal(last('documents.write').update, true);
  await action('stop').press('Enter'); await page.getByText('You stopped the writing.').waitFor();
  await page.locator('[data-project-document-section=again] > summary').press('Enter'); await page.evaluate(() => window.fixturePublish()); await page.waitForTimeout(100);
  assert.equal(await page.locator('[data-project-document-section=again]').getAttribute('open'), '', 'news keeps an open section open');
  await action('delete').press('Enter'); await page.getByText('Confirm delete').waitFor(); assert.equal(last('documents.remove'), undefined, 'one press deletes nothing');
  assert.equal(await focusOf(page), 'Confirm delete'); await page.keyboard.press('Enter'); await page.getByText('Nothing is written yet').waitFor();
  assert.deepEqual(last('documents.remove'), { id: 'p-shop' }); assert.notEqual(await focusOf(page), 'body');
  await page.locator('[data-project-document-mode]').selectOption('off'); await page.getByText('Documentation is off for this project').waitFor();
  assert.deepEqual(last('projects.knowledgeMode'), { id: 'p-shop', mode: 'off' }); assert.notEqual(await focusOf(page), 'body');
  await action('on').press('Enter'); await page.getByText('Nothing is written yet').waitFor(); assert.deepEqual(last('projects.knowledgeMode'), { id: 'p-shop', mode: 'inherit' });
}

async function planForm(page) {
  await page.locator('.sidebar [data-page=projects]').click(); await page.locator('[data-tasks-button]').click();
  await page.locator('[data-message-composer] > summary').focus(); await page.keyboard.press('Enter');
  await page.locator('[data-message-more] > summary').focus(); await page.keyboard.press('Space');
  await page.locator('#message-plan-checks').fill('npm test');
  await page.evaluate(() => window.fixturePublish()); await page.waitForTimeout(150);
  assert.equal(await page.locator('#message-plan-checks').inputValue(), 'npm test', 'an update keeps the draft');
  assert.equal(await page.locator('#message-plan-checks').isVisible(), true, 'an update keeps the section open');
}

// A plan from its approval to a task that stops, with its details open while news arrives.
async function plan(page, calls, state) {
  await page.locator('.sidebar [data-page=projects]').click(); await page.locator('[data-tasks-button]').click();
  const action = (name, how) => page.locator(`#task-content [data-task-action="${name}"]${how ? `[data-how="${how}"]` : ''}`), sent = name => calls.findLast(([method]) => method === name)?.[1];
  const details = page.locator('#task-content details[open]'), focused = locator => locator.evaluate(node => node === document.activeElement);
  const news = async change => { change(state.tasks[0]); await page.evaluate(() => window.fixturePublish()); await page.waitForTimeout(150); };
  await page.locator('[data-task-details="item-switch"] > summary').focus(); await page.keyboard.press('Enter');
  assert.match(await details.innerText(), /saveCurrency\(select\.value\)/, 'the details show the steps');
  await page.locator('#message-plan-command').fill(''); assert.ok(await page.locator('#message-plan-command-hint').isVisible(), 'an empty command is explained');
  await page.locator('#message-plan-command').fill('npm run check');
  await news(task => { task.log = ['Reading']; task.parallelLimit = 5; });
  assert.equal(await details.count(), 1, 'an update opens no other details'); assert.equal(await page.locator('#message-plan-command').inputValue(), 'npm run check', 'an update keeps the command');
  await action('approveMessage').focus(); await page.keyboard.press('Enter'); await action('stop').waitFor();
  await page.waitForFunction(() => document.activeElement?.dataset.taskAction === 'stop');
  assert.deepEqual(sent('tasks.approveMessage'), { id: 'plan-ready', checks: 'npm run check' });
  assert.match(await page.locator('.task-list [aria-current=true]').innerText(), /0 of 3 tasks done[\s\S]*Now: Keep the chosen currency/);
  const { error, stopped, progress, state: held } = samplePlan('stopped');
  await news(task => Object.assign(task, { error, stopped, progress, state: held }));
  assert.ok(await focused(page.locator('#task-content button').first()) || await focusOf(page) !== 'body', 'a plan that stops keeps focus on a control');
  // The account in the offer took other work meanwhile. The buttons follow, and the focus stays on its choice.
  await action('continueMessage', 'skip').focus(); await news(task => { task.stopped = { ...stopped, other: null }; });
  assert.ok(await focused(action('continueMessage', 'skip')), 'the focus stays on Leave it out'); assert.equal(await action('continueMessage', 'other').count(), 0);
  assert.match(await page.locator('.message-plan').innerText(), /No other account is free for this task\./);
  await news(task => { task.stopped = stopped; });
  await action('continueMessage', 'other').focus(); await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.dataset.taskAction === 'stop');
  assert.deepEqual(sent('tasks.continueMessage'), { id: 'plan-ready', how: 'other' });
  // A stopped plan moves to the history. Continuing brings it back to the active ones.
  await page.keyboard.press('Enter'); await page.locator('[data-task-action=filter][data-id=history][aria-pressed=true]').waitFor();
  await news(task => { task.stopped = { kind: 'closed', itemId: 'switch' }; });
  assert.equal(await action('continueMessage').innerText(), 'Continue'); await action('continueMessage').focus(); await page.keyboard.press('Space');
  await page.locator('[data-task-action=filter][data-id=active][aria-pressed=true]').waitFor(); await action('stop').waitFor();
  assert.notEqual(await focusOf(page), 'body', 'continuing keeps focus on a control');
}

async function search(page) {
  for (const [words, label] of [['ollama', 'Models and keys'], ['phone', 'Devices'], ['updates', 'General'], ['text size', 'Appearance']]) {
    await page.locator('[data-action=open-search]').first().click();
    await page.locator('#command-search input').fill(words);
    assert.ok((await page.locator('#command-search [role=option]').allInnerTexts()).some(text => text.includes(label)), `"${words}" finds ${label}`);
    await page.keyboard.press('Escape');
    if (await page.locator('#command-search').isVisible()) await page.keyboard.press('Escape');
  }
}

async function moreTools(page) {
  const card = page.locator('[data-console-id="session-1"]'), toggle = card.locator('.console-more-tools > button'), items = card.locator('[data-header-tool]');
  const hidden = await card.evaluate(element => [...element.querySelectorAll('.console-tools button, [data-delegate-toggle]')].filter(tool => !tool.getClientRects().length).map(tool => tool.title));
  await toggle.focus(); await page.keyboard.press('Enter');
  assert.deepEqual(await items.evaluateAll(list => list.map(item => item.lastChild.textContent)), hidden, 'the menu lists exactly the hidden tools');
  const size = () => card.locator('.xterm-rows').evaluate(rows => parseFloat(getComputedStyle(rows).fontSize)), before = await size();
  while (await focusOf(page) !== 'Smaller text' && !(await page.evaluate(() => document.activeElement.textContent.includes('Smaller text')))) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter'); await page.keyboard.press('Space');
  await page.waitForFunction(value => parseFloat(getComputedStyle(document.querySelector('[data-console-id="session-1"] .xterm-rows')).fontSize) === value, before - 2);
  assert.ok(await page.evaluate(() => document.activeElement.textContent.includes('Smaller text')), 'the text size button keeps focus');
  await page.keyboard.press('Escape');
  assert.equal(await items.first().isVisible(), false, 'Escape closes the menu');
  assert.match(await focusOf(page), /^More tools/, 'Escape returns to the menu button');
  // The mouse, as in Safari: a click gives a button no focus there.
  for (const [title, dialog] of [['Console theme', '#console-color-dialog'], ['Skills and tools', 'dialog[open]'], ['New session', 'dialog[open]'], ['project', '#console-project-picker']]) {
    const name = hidden.find(value => value.toLowerCase().includes(title.toLowerCase())); if (!name) continue;
    await toggle.click(); await items.filter({ hasText: name }).click();
    await page.locator(dialog).first().waitFor();
    await page.keyboard.press('Escape'); await page.locator(dialog).first().waitFor({ state: 'hidden' });
    assert.match(await focusOf(page), /^More tools/, `closing ${name} returns to the menu button`);
  }
  await toggle.click(); await page.mouse.click(5, 300);
  assert.equal(await items.first().isVisible(), false, 'a click elsewhere closes the menu');
}

// Every step of the phone setup draws its page again; the keyboard must not lose its place.
async function phoneSetup(page, calls, state) {
  await page.locator('.sidebar [data-page=settings]').click(); await page.locator('[data-page=devices]').first().click();
  await page.locator('[data-mobile=open]').focus(); await page.keyboard.press('Enter');
  const dialog = page.locator('dialog.mobile-setup'), press = async action => { await dialog.locator(`[data-mobile=${action}]`).focus(); await page.keyboard.press('Enter'); await page.waitForFunction(() => !document.querySelector('dialog.mobile-setup').hasAttribute('aria-busy')); };
  await press('rename-pc'); assert.equal(await focusOf(page), 'Save name', 'saving the name stays on its button');
  await press('enable'); assert.match(await focusOf(page), /Firewall/, 'enabling moves to the firewall step');
  await dialog.locator('[data-step="2"]').focus(); await page.keyboard.press('Enter');
  await press('pair'); assert.equal(await focusOf(page), 'New code', 'the code button keeps its place');
  await dialog.locator('[data-step="0"]').focus(); await page.keyboard.press('Enter');
  await press('disable'); assert.equal(await focusOf(page), 'Connect your phone', 'turning off returns to the step’s heading');
  assert.deepEqual(calls.filter(([method]) => method === 'mobile.configure').map(([, value]) => value.enabled), [true, false]);
  await page.keyboard.press('Escape'); assert.equal(await dialog.isVisible(), false);
  assert.notEqual(await focusOf(page), 'body', 'closing returns to the page');
  Object.assign(state.mobile, { enabled: true, devices: [{ id: 'pixel', name: 'Pixel', connected: true, lastSeen: Date.now() }] });
  await page.evaluate(() => window.fixturePublish());
  await page.locator('[data-mobile=open]').focus(); await page.keyboard.press('Enter');
  assert.equal(await dialog.locator('h2').first().textContent(), 'Pair your phone', 'another phone starts at pairing');
  await page.keyboard.press('Escape');
}

// The Tools page is drawn again while someone types: the form, a pasted key and the focus stay.
async function toolForm(page, calls, state) {
  const open = category => page.locator(`.settings-navigation [data-page="${category}"]`).click();
  await page.locator('.sidebar [data-page=settings]').click(); await open('tools');
  const form = page.locator('#tool-form'), title = page.locator('#tool-form-title'), field = name => form.locator(`[name=${name}]`);
  await page.locator('[data-edit-tool="house-rules"]').click(); await field('name').fill('House rules 2'); await field('type').selectOption('http');
  const key = page.locator('[data-catalog] [name=newKey]').first(); await key.fill('typed-key');
  moveOn(state, 1); state.shared.connections[1].enabled = false; await page.evaluate(() => window.fixturePublish());
  await page.waitForFunction(() => [...document.querySelectorAll('[data-catalog-status]')].some(node => node.textContent === 'Downloading'));
  assert.equal(await title.textContent(), 'Edit tool'); assert.equal(await field('name').inputValue(), 'House rules 2');
  assert.notEqual(await field('id').getAttribute('readonly'), null, 'the ID stays locked');
  assert.ok(await form.locator('[data-tool-http]').first().isVisible(), 'the HTTP fields stay visible');
  assert.equal(await key.inputValue(), 'typed-key'); assert.ok(await key.evaluate(node => document.activeElement === node), 'the key field keeps focus');
  await field('type').selectOption('stdio'); await form.locator('[type=submit]').focus(); await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#tool-form-title').textContent === 'Connect another tool');
  assert.equal(await field('name').inputValue(), '', 'saving empties the form'); assert.ok(calls.some(([method]) => method === 'tools.save'));
  assert.ok(await form.locator('[type=submit]').evaluate(node => document.activeElement === node), 'Save keeps focus');
  await page.locator('[data-edit-tool="house-rules"]').click(); await open('devices'); await open('tools');
  assert.equal(await title.textContent(), 'Connect another tool', 'coming back starts with an empty form'); assert.equal(await field('id').getAttribute('readonly'), null);
  await open('api-settings');
  const api = page.locator('#profile-form'); await page.locator('#profile-editor > summary').click(); for (const [name, value] of [['id', 'demo'], ['name', 'Demo'], ['url', 'https://example.com/v1'], ['newKey', 'secret-key']]) await api.locator(`[name=${name}]`).fill(value);
  await api.locator('[type=submit]').click(); await page.waitForFunction(() => !document.querySelector('#profile-form [name=newKey]').value, null, { timeout: 3000 });
}

async function taskAccounts(page, calls, state) {
  await page.locator('.sidebar [data-page=settings]').click(); await page.locator('.settings-navigation [data-page="agent-settings"]').click();
  const form = page.locator('#routing-form'), small = form.locator('[data-size=small]'), choices = small.locator('select');
  const add = small.locator('[data-task-account-add]'), saved = await choices.count();
  await add.focus(); await page.keyboard.press('Enter');
  assert.equal(await choices.count(), saved + 1); assert.ok(await choices.last().evaluate(node => node === document.activeElement), 'the new choice has focus');
  await choices.last().selectOption('claude-work claude-sonnet-5-6');
  await form.locator('[name=payment][data-account-id="kiro:default"]').selectOption('metered');
  await form.locator('[name=excludedModel][value="gemini-4-pro"]').check();
  assert.equal(await form.locator('[name=planSteps]').inputValue(), 'auto'); await form.locator('[name=planSteps]').selectOption('always');
  moveOn(state, 1); await page.evaluate(() => window.fixturePublish()); await page.waitForTimeout(150);
  assert.equal(await choices.count(), saved + 1, 'news keeps the new row'); assert.equal(await choices.last().inputValue(), 'claude-work claude-sonnet-5-6');
  assert.equal(await form.locator('[name=payment][data-account-id="kiro:default"]').inputValue(), 'metered', 'news keeps a changed choice');
  await small.locator('[data-task-account-remove]').first().focus(); await page.keyboard.press('Enter');
  assert.equal(await choices.count(), saved); assert.ok(await choices.first().evaluate(node => node === document.activeElement), 'the next choice takes the focus');
  await form.locator('[type=submit]').focus(); await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#toast')?.textContent.includes('Task settings saved.'));
  const { routing } = calls.findLast(([method, payload]) => method === 'settings' && payload.routing)[1];
  assert.deepEqual(routing.small.at(-1), { accountId: 'claude-work', model: 'claude-sonnet-5-6' }); assert.equal(routing.small.length, saved);
  assert.deepEqual(routing.accountFunding, { 'kiro:default': 'metered' });
  assert.equal(calls.findLast(([method]) => method === 'settings')[1].planSteps, 'always');
  assert.ok(routing.excludedModels.includes('gemini-4-pro')); assert.ok(routing.excludedModels.some(id => id.startsWith('opencode')), 'models that are not listed now stay excluded');
  assert.ok(await form.locator('[type=submit]').evaluate(node => node === document.activeElement), 'Save keeps focus');
}

(async () => {
  const server = await serve(), url = `http://127.0.0.1:${server.address().port}/`;
  const flows = { firstRun: [firstRun, state => { state.settings.setupComplete = false; }], projectDialog: [projectDialog], writeDocument: [writeDocument], readDocument: [readDocument, state => { state.settings.knowledgeMode = 'read'; }], planForm: [planForm], plan: [plan, state => { state.tasks = [samplePlan('ready'), ...state.tasks]; }], search: [search], moreTools: [moreTools], toolForm: [toolForm], taskAccounts: [taskAccounts],
    phoneSetup: [phoneSetup, state => { state.mobile = { name: 'Studio PC', enabled: false, host: '', port: 47831, mode: 'tailscale', network: { firewall: 'allowed' }, devices: [], interfaces: [{ name: 'Tailscale', address: '100.64.0.5', tailscale: true }] }; }] };
  let failed = 0;
  try {
    await Promise.all(chosen.map(async profile => {
      const [engine, options] = PROFILES[profile], browser = await engine.launch();
      try {
        for (const [name, [flow, change]] of Object.entries(flows).filter(([name]) => !wanted || wanted.includes(name))) {
          const errors = [], { context, page, calls, state } = await openWorkspace(browser, options, url, errors, change);
          page.setDefaultTimeout(5000);
          try { await flow(page, calls, state); assert.deepEqual(errors, [], 'no page errors'); console.log(`PASS ${profile} ${name}`); }
          catch (error) { failed++; console.log(`FAIL ${profile} ${name}: ${error.message.split('\n').slice(0, 6).join(' ')}`); }
          await context.close();
        }
      } finally { await browser.close(); }
    }));
  } finally { server.close(); }
  if (failed) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
