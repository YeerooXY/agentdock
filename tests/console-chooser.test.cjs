'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { reviewRuntime } = require('../electron/review-browser.cjs');

const root = path.join(__dirname, '..');
const evidence = path.join(root, 'docs', 'verification', 'console-chooser');
const origin = 'http://chooser.test';
const fixture = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/src/styles.css"><div id="app"></div>
<script type="module">
  import { mountShell } from './src/ui/shell.js';
  import { consoleChooser } from './src/console/chooser.js';
  import { applyTheme } from './src/ui/theme-sync.js';
  import { formSubmitter } from './src/ui/form-submit.js';
  import { providerNames } from './src/ui/providers.js';
  import { consoleMarks } from './src/console/marks.js';
  const project = { id: 'notes', name: 'Notes', folders: [{ path: 'C:/Projects/Notes', label: 'Notes' }, { path: 'C:/Projects/Notes/site', label: 'Website' }] };
  const state = {
    settings: { trimStyle: new URL(location.href).searchParams.get('theme'), panelStars: false, agentPermissions: 'unrestricted',
      consoleDefaults: { provider: 'codex', cwd: 'C:/Users/Yeeroo/Projects', name: 'Stored name' } },
    agents: [{ id: 'codex', installed: true, consoleFeatures: { model: true, permissions: true, modelChoices: true } }],
    sessions: [], projects: [], limits: [], sshHosts: [{ id: 'server', name: 'Server', folder: '/work', agents: ['codex'] }]
  };
  if (new URL(location.href).searchParams.has('local')) {
    state.agents.push({ id: 'opencode', name: 'OpenCode', installed: true, consoleFeatures: { model: true, permissions: true, modelChoices: true } });
    state.shared = { profiles: [{ id: 'strata', name: 'Strata (local)', url: 'http://127.0.0.1:8080/v1/chat/completions' }] }; state.localModel = { readiness: 'unchecked' };
    state.accounts = [{ id: 'opencode:default', provider: 'opencode', label: 'OpenCode' }]; state.limits = [{ provider: 'opencode', accountId: 'opencode:default', observedAt: Date.now(), windows: [{ usedPercent: 20 }] }];
  }
  const { providerName, consoleProviders, startChoices } = providerNames(() => state), { shellMark } = consoleMarks(providerName);
  mountShell(document.querySelector('#app'), { consoleProviders, providerName });
  applyTheme(state, { appearance: { syncSettings() {} }, wallpaper: { apply() {} }, lightingChanged() {} });
  document.querySelector('#consoles-page').hidden = false;
  document.querySelector('.session-grid').innerHTML = '<button type="button" data-action="new" data-slot="1">New console</button>';
  const form = document.querySelector('#one-off-console-form');
  const chooser = consoleChooser({ getState: () => state, view: {}, consoleProviders, providerName, startChoices,
    shellMark: state.shared ? shellMark : id => '<span class="fixture-mark">' + (id === 'codex' ? 'C' : '&gt;') + '</span>',
    call: async method => method === 'models.local.check' ? new Promise(resolve => { window.answer = resolve; }) : [{ id: 'fixture-mini', name: 'Fixture Mini' }],
    projects: () => ({ edit: (_id, done) => { state.projects = [project]; setTimeout(() => done(project), 50); } }),
    openNew: async (_slot, data) => {
      if (data.cwd === 'missing') throw Error('Choose an existing project folder.');
      if (data.cwd === 'off') throw Error('The local model is not running. Start its server, then try again.');
      window.launched = data; chooser.close();
    }
  });
  const submitForm = formSubmitter(() => {});
  form.addEventListener('submit', event => { event.preventDefault(); submitForm(form, () => chooser.submit(form, Object.fromEntries(new FormData(form)))); });
  form.addEventListener('click', event => {
    const action = event.target.closest('button')?.dataset.action;
    if (action === 'cancel-console') chooser.close();
    if (action === 'pick-folder') form.elements.cwd.value = 'C:/Chosen';
  });
</script>
<style>.fixture-mark { display:grid;place-items:center;width:25px;height:25px;border-radius:8px;color:white;background:#0b8d72 }</style>`;

async function open(page, theme) {
  const script = fixture.split('<script type="module">')[1].split('</script>')[0];
  const bundle = await require('esbuild').build({
    stdin: { contents: script, resolveDir: root }, bundle: true, write: false, format: 'esm',
    loader: { '.png': 'dataurl', '.svg': 'dataurl' }
  });
  await page.route(`${origin}/**`, async route => {
    const name = new URL(route.request().url()).pathname;
    if (name === '/') return route.fulfill({ contentType: 'text/html', body: fixture.replace(script, () => bundle.outputFiles[0].text) });
    const type = { '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' }[path.extname(name)];
    const file = path.join(root, name);
    if (!type || !file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.abort();
    await route.fulfill({ contentType: type, path: file });
  });
  await page.goto(`${origin}/?theme=${theme}`);
  const opener = page.locator('.session-grid button');
  await opener.press('Shift+Enter');
  const chooser = page.locator('#console-chooser[open]');
  await chooser.waitFor();
  return { chooser, opener };
}

test('chooser uses the active theme and centers its header at 100% and 150% display scaling', async () => {
  const browser = await reviewRuntime().chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    for (const [theme, color, file] of [['void', '#7b6cff', 'void'], ['classic', '#89b4ff', 'paddock'], ['hot-pink', '#ff6ad5', 'hot-pink']]) {
      for (const scale of [1, 1.5]) {
        const page = await browser.newPage({ viewport: { width: Math.round(1152 / scale), height: Math.round(900 / scale) }, deviceScaleFactor: scale });
        const { chooser } = await open(page, theme);
        const styles = await chooser.evaluate(async dialog => {
          await Promise.all(dialog.getAnimations({ subtree: true }).map(animation => animation.finished));
          const centers = [...dialog.querySelector('.chooser-heading').children].map(node => {
            const box = node.getBoundingClientRect();
            return (box.top + box.bottom) / 2;
          });
          const footer = dialog.querySelector('.dialog-footer').getBoundingClientRect();
          return { color: getComputedStyle(dialog).getPropertyValue('--frame-a').trim(), centers,
            backdrop: getComputedStyle(dialog, '::backdrop').backgroundImage, footerFits: footer.bottom <= dialog.getBoundingClientRect().bottom };
        });
        assert.equal(styles.color, color);
        assert.match(styles.backdrop, /radial-gradient/);
        assert.ok(Math.max(...styles.centers) - Math.min(...styles.centers) < .5, `${theme} at ${scale}: header centers`);
        assert.ok(styles.footerFits, `${theme} at ${scale}: footer fits`);
        assert.equal(await chooser.locator('[name=remoteHostId]').evaluate(node => node === document.activeElement), true);
        const screenshot = path.join(evidence, `${file}-${scale * 100}.png`);
        if (!fs.existsSync(screenshot)) {
          fs.mkdirSync(evidence, { recursive: true });
          await page.screenshot({ path: screenshot });
        }
        await page.close();
      }
    }
  } finally { await browser.close(); }
});

test('chooser preserves keyboard, folder and agent behavior with reduced motion', async () => {
  const browser = await reviewRuntime().chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const { chooser, opener } = await open(page, 'classic');
    const focus = selector => chooser.locator(selector).evaluate(node => node === document.activeElement);
    assert.equal(await chooser.evaluate(node => node.getAnimations({ subtree: true }).length), 0);
    for (const selector of ['[name=projectId]', '#chooser-new-project', '[name=cwd]', '[data-action=pick-folder]', '.shell-picker-trigger', '[name=model]', '[value=unrestricted]']) {
      await page.keyboard.press('Tab');
      assert.equal(await focus(selector), true, selector);
    }
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Space');
    assert.equal(await chooser.locator('[value=default]').isChecked(), true);
    assert.equal(await focus('[value=default]'), true);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await focus('[name=model]'), true);
    await page.keyboard.press('Escape');
    await chooser.waitFor({ state: 'hidden' });
    assert.equal(await opener.evaluate(node => node === document.activeElement), true);

    await opener.press('Shift+Enter');
    await chooser.getByRole('button', { name: 'New project' }).press('Enter');
    await chooser.locator('[name=projectFolder]').waitFor();
    await chooser.locator('[name=projectFolder]').selectOption({ label: 'Website' });
    assert.equal(await chooser.locator('[name=cwd]').inputValue(), 'C:/Projects/Notes/site');
    await chooser.getByRole('button', { name: 'Choose project folder for this console' }).click();
    assert.equal(await chooser.locator('[name=cwd]').inputValue(), 'C:/Chosen');
    await chooser.locator('[name=remoteHostId]').selectOption('server');
    assert.equal(await chooser.locator('[name=remoteFolder]').inputValue(), '/work');
    assert.equal(await chooser.locator('[name=cwd]').isHidden(), true);
    await chooser.locator('[name=remoteHostId]').selectOption('');
    await chooser.locator('[name=projectId]').selectOption('');
    await chooser.locator('.shell-picker-trigger').click();
    await chooser.locator('.shell-picker-options [data-choice]').filter({ hasText: 'Custom' }).click();
    assert.equal(await focus('.shell-picker-trigger'), true);
    await chooser.locator('[name=command]').fill('run-local');
    assert.equal(await chooser.locator('#one-off-permissions').isVisible(), true);
    assert.equal(await chooser.locator('[value=default]').isDisabled(), true);
    await chooser.locator('.shell-picker-trigger').click();
    await chooser.locator('.shell-picker-options [data-choice]').filter({ hasText: 'Codex' }).click();
    await chooser.locator('[name=model]').selectOption('__custom__');
    await chooser.locator('[name=customModel]').fill('custom-model');
    await chooser.locator('[name=cwd]').fill('missing');
    await chooser.getByRole('button', { name: 'Open console' }).click();
    await chooser.getByText('Choose an existing project folder.').waitFor();
    await chooser.locator('[name=cwd]').fill('C:/Chosen');
    await chooser.getByRole('button', { name: 'Open console' }).click();
    await chooser.waitFor({ state: 'hidden' });
    assert.deepEqual(await page.evaluate(() => [window.launched.name, window.launched.model, window.launched.cwd]), ['', 'custom-model', 'C:/Chosen']);
  } finally { await browser.close(); }
});

test('the local model is a choice of its own, with what it does now', async () => {
  const browser = await reviewRuntime().chromium.launch({ headless: true, chromiumSandbox: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
    const { chooser } = await open(page, 'classic&local'), trigger = chooser.locator('.shell-picker-trigger'), list = chooser.locator('.shell-picker-options');
    const rows = async () => (await list.locator('[data-choice]').allInnerTexts()).map(text => text.replace(/\s+/g, ' ')), focused = () => page.evaluate(() => document.activeElement.innerText.replace(/\s+/g, ' '));
    const openList = async () => { await trigger.press('ArrowDown'); await page.waitForFunction(() => document.activeElement.matches('[data-choice]')); };
    await openList();
    assert.deepEqual(await rows(), ['Codex', 'OpenCode 80% left', 'Local model Strata, checking…', 'PowerShell', 'Custom']);
    // The answer of its server changes no list that a person reads right now.
    for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowDown');
    await page.evaluate(() => window.answer({ readiness: 'offline', busy: false, starts: 'can' })); await page.waitForTimeout(50);
    assert.equal(await focused(), 'Local model Strata, checking…');
    await page.keyboard.press('Escape'); await openList();
    assert.equal((await rows())[2], 'Local model Strata, starts when opened');
    if (process.env.CAPTURE_CHOICE) await page.screenshot({ path: `${process.env.CAPTURE_CHOICE}-starts.png` });
    await page.keyboard.press('Escape'); await page.evaluate(() => document.querySelector('#console-chooser').close());
    await page.locator('.session-grid button').press('Shift+Enter'); await page.evaluate(() => window.answer({ readiness: 'ready', busy: true })); await openList();
    assert.equal((await rows())[2], 'Local model Strata, busy');
    for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowDown');
    if (process.env.CAPTURE_CHOICE) await page.screenshot({ path: `${process.env.CAPTURE_CHOICE}-list.png` });
    await page.keyboard.press('Enter');
    assert.deepEqual([await trigger.evaluate(node => node === document.activeElement), await focused(), await chooser.locator('[name=model]').isVisible()], [true, 'Local model Busy', false], 'its model is chosen already');
    if (process.env.CAPTURE_CHOICE) await page.screenshot({ path: `${process.env.CAPTURE_CHOICE}-chosen.png` });
    await chooser.locator('[name=cwd]').fill('off'); await chooser.getByRole('button', { name: 'Open console' }).click();
    await chooser.getByText('The local model is not running. Start its server, then try again.').waitFor();
    await chooser.locator('[name=cwd]').fill('C:/work'); await chooser.getByRole('button', { name: 'Open console' }).click();
    await chooser.waitFor({ state: 'hidden' });
    assert.deepEqual(await page.evaluate(() => [window.launched.provider, window.launched.accountId, window.launched.model]), ['opencode', 'opencode:strata', undefined]);
    await page.locator('.session-grid button').press('Shift+Enter'); await openList();
    assert.equal((await rows())[0], 'Local model Strata, checking…', 'chosen last, so it comes first, and it is asked again');
    await list.locator('[data-choice]').filter({ hasText: 'OpenCode' }).click(); assert.equal(await chooser.locator('[name=model]').isVisible(), true);
  } finally { await browser.close(); }
});
