'use strict';
// Exercise real IPC and disk saves in an isolated Electron profile.
const { _electron: electron } = require('playwright');
const { openPage } = require('./ui-navigation.cjs'), { PNG } = require('pngjs');
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..'), parent = path.join(root, 'test-data');
fs.mkdirSync(parent, { recursive: true });
const profile = fs.mkdtempSync(path.join(parent, 'appearance-'));
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ setupComplete: true, restoreConsoles: false, consoleDefaults: { provider: 'shell', cwd: root, name: '', command: '' } }));
let app;
(async () => {
  async function launch() {
    app = await electron.launch({ args: [root, '--smoke-test', `--data-dir=${profile}`] });
    const page = await app.firstWindow(); await page.waitForSelector('.session-grid');
    const call = (method, payload) => page.evaluate(async ([method, payload]) => { const r = await window.dock.call(method, payload); if (!r.ok) throw Error(r.error); return r.value; }, [method, payload]);
    return { page, call };
  }
  const backgrounds = () => fs.readdirSync(path.join(profile, 'backgrounds')), own = page => page.waitForFunction(() => document.body.dataset.background === 'own' && document.body.style.getPropertyValue('--own-picture').includes('blob:'));
  /** The color of the window beside the first console, where only the background is. */
  const color = async page => {
    const y = await page.locator('#consoles-page [data-slot]').first().evaluate(node => { const box = node.getBoundingClientRect(); return Math.round(box.y + box.height / 2); });
    const shot = PNG.sync.read(await page.screenshot({ path: path.join(profile, 'window.png') })), at = (y * shot.width + 2) * 4;
    return [...shot.data.subarray(at, at + 3)];
  };
  let { page, call } = await launch();
  for (const style of ['normal', 'cyber', 'icy', 'fiery']) {
    await call('slot.trim', { slot: 1, style });
    assert.equal((await call('state')).settings.slotTrims[1], style);
  }
  await call('settings', { trimStyle: 'icy', ambientMotion: false });
  await call('slot.trim', { slot: 1, style: 'redline' });
  await call('slot.trim', { slot: 2, style: 'blue' });
  const first = await call('session.create', { slot: 1, provider: 'shell', cwd: root });
  const second = await call('session.create', { slot: 3, provider: 'shell', cwd: root });
  await call('slot.trim', { slot: 3, sessionId: second.id, style: 'gamer' });
  await assert.rejects(call('slot.trim', { slot: 1, style: 'blue' }), /slot has changed/);
  await assert.rejects(call('slot.trim', { slot: 9, style: 'url(test)' }), /available console color/);
  await call('session.move', { id: first.id, slot: 2 });
  assert.deepEqual((await call('state')).settings.slotTrims, { 1: 'blue', 2: 'redline', 3: 'gamer' });
  await call('session.move', { id: first.id, slot: 3 });
  assert.deepEqual((await call('state')).settings.slotTrims, { 1: 'blue', 2: 'gamer', 3: 'redline' });
  await call('session.layout', { id: first.id, slot: 3, width: 1, height: 2 });
  assert.equal((await call('state')).settings.slotTrims[3], 'redline');
  await call('mode', 'fullscreen');
  assert.equal((await call('state')).sessions.filter(s => s.alive).length, 2, 'window mode changes keep both processes alive');
  await call('mode', 'dashboard');
  await page.reload(); await page.waitForSelector('.session-grid');
  assert.equal(await page.locator(`[data-console-id="${first.id}"]`).getAttribute('data-frame'), 'redline');
  // A picture of one's own goes through the file window, the real calls and the disk.
  await openPage(page, 'appearance');
  const blue = new PNG({ width: 1200, height: 800 });
  for (let i = 0; i < blue.data.length; i += 4) blue.data.set([20, 60, 220, 255], i);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.background-settings label', { hasText: 'My picture' }).click()]);
  await chooser.setFiles({ name: 'blue.png', mimeType: 'image/png', buffer: PNG.sync.write(blue) });
  await own(page);
  const { ownPicture } = (await call('state')).settings;
  assert.deepEqual([ownPicture.width, ownPicture.height], [1200, 800]); assert.deepEqual(backgrounds(), [ownPicture.file]);
  await openPage(page, 'consoles'); await page.waitForTimeout(500);
  const seen = await color(page); assert.ok(seen[2] > seen[0] * 3, `blue behind the consoles: ${seen}`);
  const saved = JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8'));
  assert.deepEqual(saved.slotTrims, { 1: 'blue', 2: 'gamer', 3: 'redline' });
  await call('session.end', first.id); await call('session.end', second.id);
  await app.close(); app = null;
  ({ page, call } = await launch());
  assert.equal((await call('state')).settings.trimStyle, 'icy');
  assert.equal((await call('state')).settings.ambientMotion, false);
  assert.deepEqual((await call('state')).settings.slotTrims, saved.slotTrims, 'colors survive restart');
  await own(page); await page.waitForTimeout(500);
  const again = await color(page); assert.ok(again.every((part, i) => Math.abs(part - seen[i]) < 6), `the picture is there again after a restart: ${seen}, then ${again}`);
  await call('background.remove');
  await page.waitForFunction(() => document.body.dataset.background === 'theme'); assert.deepEqual(backgrounds(), []);
  await call('slot.trim', { slot: 3, style: 'default' });
  assert.equal((await call('state')).settings.slotTrims[3], undefined, 'default clears only the selected override');
  console.log('PASS real Electron: frame persistence, an own picture, restart, move, swap, resize, stale writes and collapse preserving sessions. No model requests.');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { await app?.close(); });
