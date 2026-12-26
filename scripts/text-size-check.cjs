'use strict';
const { installStateTransport } = require('./state-test-transport.cjs');
// A−/A+ buttons change one console's xterm font size and persist per viewer.
const { chromium, webkit, devices } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict');
const profile = process.env.PROFILE || 'windows-chromium';
const root = path.resolve(__dirname, '..'), dist = path.join(root, 'dist'), out = path.join(root, 'artifacts/console-font-2026-11-01', profile);
fs.mkdirSync(out, { recursive: true });
const base = JSON.parse(fs.readFileSync(path.join(root, 'artifacts/console-layout/fixture.json')));
const server = http.createServer((req, res) => {
  const p = req.url.split('?')[0], file = path.join(dist, p === '/' ? 'index.html' : p);
  if (!file.startsWith(dist + path.sep) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.setHeader('Content-Type', { '.js': 'text/javascript', '.css': 'text/css' }[path.extname(file)] || 'text/html'); fs.createReadStream(file).pipe(res);
});
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const engine = profile.includes('webkit') ? webkit : chromium;
  const device = profile === 'iphone-webkit' ? devices['iPhone 13'] : profile === 'android-chromium' ? devices['Pixel 7'] : { viewport: { width: 1280, height: 800 } };
  const browser = await engine.launch(), context = await browser.newContext(device), state = structuredClone(base), errors = [];
  state.mode = 'dashboard'; Object.assign(state.settings, { setupComplete: true, trimStyle: 'classic', grid: { columns: 4, rows: 3 } }); state.grid = { columns: 4, rows: 3 };
  state.sessions = [0, 1].map(i => ({ ...base.sessions[0], id: `fx-${i}`, consoleKey: `font-${i}`, launchId: 'font-check', slot: i + 1, width: 1, height: 1, state: 'open', name: `Console ${i + 1}` }));
  await context.exposeFunction('fixtureCall', async (method) => method === 'state' ? { ok: true, value: state } : method === 'session.buffer' ? { ok: true, value: { data: 'Readable text check\r\nPS C:\\> ', sequence: 0, launchId: 'font-check' } } : { ok: true, value: [] });
  await installStateTransport(context);
await context.addInitScript(() => { window.dock = { call: (m, p) => window.fixtureCall(m, p), get state() { return window.fixtureStateTransport; }, onOutput: () => {}, onSelect: fn => window.fixtureSelect = fn, onNotice: () => {} }; });
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`); await page.locator('.session-grid .xterm').first().waitFor();
  await page.waitForFunction(() => document.querySelector('.session-grid .xterm-rows')?.textContent.includes('Readable'));
  const size = slot => page.locator(`.session-grid > [data-slot="${slot}"] .xterm-rows`).evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  // A narrow console keeps its text size buttons in the More tools menu.
  const press = async (step, times) => {
    const card = page.locator('.session-grid > [data-slot="1"]'), direct = card.locator(`[data-text-size="${step}"]`), inMenu = !await direct.isVisible();
    if (inMenu) await card.locator('.console-more-tools > button').click();
    const button = inMenu ? card.locator('[data-header-tool]').filter({ hasText: step < 0 ? 'Smaller text' : 'Larger text' }) : direct;
    for (let i = 0; i < times; i++) await button.click({ force: true });
    if (inMenu) await page.keyboard.press('Escape');
  };
  const before = await size(1), other = await size(2);
  assert.equal(before, 21, 'consoles from before the setting keep the largest size');
  assert.equal(await page.locator('.session-grid > [data-slot="1"] [data-text-size="1"]').isDisabled(), true);
  await press(-1, 3);
  await page.waitForTimeout(200);
  assert.equal(await size(1), before - 3); assert.equal(await size(2), other, 'other consoles keep their size');
  await page.screenshot({ path: path.join(out, 'text-size-larger.png') });
  await page.reload(); await page.locator('.session-grid .xterm').first().waitFor(); await page.waitForTimeout(200);
  assert.equal(await size(1), before - 3, 'size survives reload');
  await press(-1, 20);
  assert.equal(await size(1), before - 14); assert.equal(await page.locator('.session-grid > [data-slot="1"] [data-text-size="-1"]').isDisabled(), true);
  await press(1, 4);
  await page.reload(); await page.locator('.session-grid .xterm').first().waitFor();
  assert.equal(await size(1), 11, 'a saved zero step survives the largest default');
  await page.evaluate(() => window.fixtureSelect({ id: 'fx-0', textSize: 'largest' }));
  await page.waitForTimeout(200);
  assert.equal(await size(1), 21, 'study launch selects the largest size');
  await page.screenshot({ path: path.join(out, 'largest-console-text.png') });
  // The size in Settings reaches consoles without their own size, at once.
  const follow = async value => { state.settings.consoleTextSize = value; await page.evaluate(next => window.fixtureState(next), state); await page.waitForTimeout(200); };
  await follow(13);
  assert.equal(await size(2), 13, 'an untouched console follows the setting'); assert.equal(await size(1), 21, 'a resized console keeps its own size');
  await follow(21);
  assert.equal(await size(2), 21);
  const header = await page.locator('.session-grid > [data-slot="1"] .console-panel-header').evaluate(el => el.scrollWidth <= el.clientWidth + 1);
  assert.ok(header, 'header fits'); assert.deepEqual(errors, []);
  console.log('PASS per-console text size buttons, limits, persistence, header fit');
  await browser.close(); server.close();
})().catch(e => { console.error(e); process.exit(1); });
