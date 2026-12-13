'use strict';
// Renders Settings â†’ Agents with CLI update states in four browser profiles and
// checks the update controls: mode menu, lock version, update button focus.
// Synthetic bridge only: no CLI is installed or updated.
const { installStateTransport } = require('./state-test-transport.cjs');
const { chromium, webkit, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { initialSettings } = require('../electron/settings.cjs');
const { catalog } = require('../electron/cli-catalog.cjs');
const { openPage } = require('./ui-navigation.cjs');

const root = path.resolve(__dirname, '..'), dist = path.join(root, 'dist');
const out = path.join(root, 'artifacts', 'cli-updates', 'visual'); fs.mkdirSync(out, { recursive: true });
const baseFixture = JSON.parse(fs.readFileSync(path.join(root, 'artifacts', 'console-layout', 'fixture.json'), 'utf8'));
const profiles = [
  ['windows-chromium', chromium, { viewport: { width: 1440, height: 900 } }],
  ['desktop-webkit-mac-emulation', webkit, { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } }],
  ['android-chromium-pixel7-emulation', chromium, devices['Pixel 7']],
  ['iphone-webkit-iphone13-emulation', webkit, devices['iPhone 13']]
];
const updateFor = {
  codex: { mode: 'notify', lockable: true, checkable: true, kind: 'npm', version: '0.166.0', latest: '0.174.0', target: '0.174.0' },
  claude: { mode: 'lock', locked: '2.1.330', lockable: true, checkable: true, kind: 'vendor', version: '2.1.337', latest: '2.1.337', target: '2.1.330' },
  cline: { mode: 'auto', lockable: true, checkable: true, kind: 'npm', version: '3.0.76', latest: '3.0.76', target: null },
  kiro: { mode: 'notify', lockable: false, checkable: false, kind: 'vendor', version: '3.8.1', latest: null, target: null }
};
const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const file = path.resolve(dist, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!file.startsWith(dist + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
  res.setHeader('Content-Type', { '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' }[path.extname(file)] || 'text/html');
  fs.createReadStream(file).pipe(res);
});

let browser; const results = [];
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  for (const [name, engine, options] of profiles) {
    browser = await engine.launch();
    const state = structuredClone(baseFixture);
    const settings = initialSettings({ ...state.settings, setupComplete: true, suggestProjects: false }, root, state.capabilities);
    const agents = catalog.map(agent => ({ id: agent.id, name: agent.name, command: agent.command, installed: !!updateFor[agent.id], installable: true, job: null, update: updateFor[agent.id] ? { ...updateFor[agent.id], updating: false } : null }));
    Object.assign(state, { mode: 'dashboard', agents, projects: [], settings, version: 'fixture' });
    const context = await browser.newContext(options), errors = [], calls = [];
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await context.exposeFunction('fixtureCall', async (method, payload) => {
      calls.push([method, payload]);
      if (method === 'state') return { ok: true, value: state };
      if (method === 'agents.update') { const agent = state.agents.find(a => a.id === payload.id); agent.update = { ...agent.update, version: agent.update.target, target: null }; return { ok: true, value: state.agents }; }
      if (method === 'agents.updateAll') { const results = state.agents.filter(a => a.update?.target).map(a => { a.update = { ...a.update, version: a.update.target, target: null }; return { id: a.id, ok: true }; }); return { ok: true, value: { results, agents: state.agents } }; }
      if (method === 'agents.updateMode') { const agent = state.agents.find(a => a.id === payload.id); agent.update = { ...agent.update, mode: payload.mode, locked: payload.mode === 'lock' ? payload.version || agent.update.version : null }; return { ok: true, value: state.agents }; }
      return { ok: true, value: true };
    });
    await context.exposeFunction('fixtureGetState', () => state);
    await installStateTransport(context);
    await context.addInitScript(() => { window.dock = { call: async (method, payload) => {
      const result = await window.fixtureCall(method, payload);
      if (method.startsWith('agents.')) window.fixtureStateListener?.(await window.fixtureGetState());
      return result;
    }, get state() { return window.fixtureStateTransport; }, onOutput: () => {}, onSelect: () => {}, onNotice: () => {} }; });
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message)); page.on('console', m => { if (m.type() === 'error' && !/Content Security Policy directive 'frame-src'/.test(m.text())) errors.push(m.text()); }); // existing IPv6 frame-src warning
    await page.goto(origin); await page.waitForTimeout(1000);
    // The update notice and the Settings count name the CLIs waiting.
    const notice = page.locator('.cli-update-notice');
    assert.equal(await notice.locator('span').first().textContent(), 'Updates are available for Codex and Claude Code.');
    assert.equal(await page.locator('#update-count').textContent(), '2');
    await page.screenshot({ path: path.join(out, `${name}-notice.png`), clip: { x: 0, y: 0, width: page.viewportSize().width, height: 220 } });
    // Dismiss hides it for these versions and hands focus to Settings.
    await notice.locator('[data-action=dismiss-cli-updates]').click();
    await notice.waitFor({ state: 'detached' });
    const dismissFocus = await page.evaluate(() => document.activeElement?.getAttribute('data-page'));
    await page.reload(); await page.waitForTimeout(800);
    assert.equal(await notice.count(), 0, `${name}: dismissed versions stay dismissed`);
    await openPage(page, 'agent-settings');
    await page.locator('[data-agent-row=codex]').waitFor();
    assert.match(await page.locator('[data-agent-row=codex] .agent-row-sub').textContent(), /Version 0\.166\.0\. 0\.174\.0 available/);
    assert.equal(await page.locator('[data-agent-update=codex]').textContent(), 'Update to 0.174.0');
    assert.equal(await page.locator('[data-agent-update=claude]').textContent(), 'Install 2.1.330');
    assert.equal(await page.locator('[data-agent-lock-version=claude]').inputValue(), '2.1.330');
    assert.equal(await page.locator('[data-agent-update-mode=kiro]').count(), 0, 'vendor-only CLIs have no mode menu');
    assert.equal(await page.locator('[data-agent-update=kiro]').textContent(), 'Reinstall latest');
    assert.equal(await page.locator('[data-agent-update-mode=cline] option[value=lock]').count(), 1);
    const shot = `${name}-agents.png`;
    await page.locator('[data-agent-row=codex]').scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(out, shot) });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    // Update removes the button; focus moves to the row's mode menu, never the body.
    await page.locator('[data-agent-update=codex]').click();
    await page.waitForFunction(() => !document.querySelector('[data-agent-update=codex]'));
    await page.waitForTimeout(200);
    const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-agent-update-mode') || document.activeElement?.tagName + ':' + document.activeElement?.className);
    // Choosing Lock shows the version field.
    await page.locator('[data-agent-update-mode=cline]').selectOption('lock');
    await page.locator('[data-agent-lock-version=cline]').waitFor();
    assert.deepEqual(calls.filter(([m]) => m.startsWith('agents.')).map(([m, p]) => [m, p.id]), [['agents.update', 'codex'], ['agents.updateMode', 'cline']]);
    assert.equal(overflow, false, `${name}: no horizontal overflow`);
    assert.equal(focused, 'codex', `${name}: focus moves to the Codex mode menu`);
    // A new version waiting brings the notice back; Update runs Update all.
    await notice.waitFor();
    assert.equal(await notice.locator('span').first().textContent(), 'Claude Code 2.1.330 is available.');
    await notice.locator('[data-action=cli-update-all]').click();
    await notice.waitFor({ state: 'detached' });
    const updateFocus = await page.evaluate(() => document.activeElement?.getAttribute('data-page'));
    assert.equal(await page.locator('#update-count').isHidden(), true);
    assert.ok(calls.some(([m]) => m === 'agents.updateAll'));
    assert.equal(dismissFocus, 'settings', `${name}: Dismiss hands focus to Settings`);
    assert.equal(updateFocus, 'settings', `${name}: a finished update hands focus to Settings`);
    assert.deepEqual(errors, [], `${name}: no renderer errors`);
    results.push({ profile: name, engine: browser.version(), viewport: page.viewportSize(), screenshot: shot, focusAfterUpdate: focused, overflow });
    await context.close(); await browser.close(); browser = null; console.log(`PASS ${name}`);
  }
  fs.writeFileSync(path.join(out, 'checks.json'), JSON.stringify(results, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { await browser?.close(); await new Promise(resolve => server.close(resolve)); });
