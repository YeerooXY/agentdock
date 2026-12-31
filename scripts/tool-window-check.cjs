'use strict';
const { openPage } = require('./ui-navigation.cjs');
const assert = require('node:assert/strict');
const path = require('node:path');
async function checkToolsAndWindow({ app, page, invoke, eventually, capture, dataDir }) {
  await invoke('mode', 'dashboard');
  await openPage(page, 'instructions');
  const guide = page.locator('[data-working-guide=web-design]');
  if (!(await guide.isChecked())) { await guide.check(); await eventually(async () => (await invoke('state')).shared.guideIds.includes('web-design')); }
  const original = (await invoke('state')).shared.instructions;
  await page.locator('#shared-instructions').fill('Unsaved instruction draft');
  await guide.uncheck(); await eventually(async () => !(await invoke('state')).shared.guideIds.length);
  assert.equal(await page.locator('#shared-instructions').inputValue(), 'Unsaved instruction draft');
  assert.doesNotMatch((await invoke('state')).shared.summary, /Web design and page review/);
  await guide.check(); await eventually(async () => (await invoke('state')).shared.guideIds.includes('web-design'));
  assert.match((await invoke('state')).shared.summary, /website_guide/);
  assert.match(require('../electron/website-guide.cjs').websiteGuide('checklist').content, /Data deletion requests/);
  await page.locator('#shared-instructions').fill(original);
  await capture('test-working-guides.png');
  await openPage(page, 'add-tools');
  assert.equal(await page.locator('.integrations [data-integration]').count(), 6, 'Blender, Unity, Meshy, REA, MiroFish and Upscayl');
  assert.match(await page.locator('[data-integration=upscayl]').textContent(), /Vulkan GPU/);
  assert.equal(await page.locator('[name=projectPath]').inputValue(), '');
  await app.evaluate(({ dialog }, folder) => { globalThis.toolFolderDialog = dialog.showOpenDialog; dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] }); }, dataDir);
  await page.locator('[data-unity-folder]').click();
  assert.equal(await page.locator('[name=projectPath]').inputValue(), dataDir);
  await app.evaluate(({ dialog }) => { dialog.showOpenDialog = globalThis.toolFolderDialog; });
  await page.locator('[data-integration-setup=meshy]').click();
  await page.locator('[data-integration=meshy] [data-integration-status]').filter({ hasText: 'Paste your Meshy API key' }).waitFor();
  // The key is pasted on the card; connecting saves it and connects in one step.
  await page.locator('[data-integration=meshy] [name=newKey]').fill('TEST_ONLY_MESHY_KEY');
  await page.locator('#tool-form-title').click();
  await page.locator('#tool-form [name=name]').fill('Unfinished custom tool');
  await page.locator('[data-integration-setup=meshy]').click();
  await eventually(async () => (await invoke('state')).shared.connections.some(x => x.integration === 'meshy'));
  assert.ok(!JSON.stringify(await invoke('state')).includes('TEST_ONLY_MESHY_KEY'));
  // The card moves from Built-in tools to the connected list; focus moves with it.
  await eventually(() => page.evaluate(() => document.activeElement !== document.body && !document.querySelector('.integration-card[data-integration=meshy]') && !!document.querySelector('.connection-list [data-integration=meshy]')),
    async () => 'Connecting a tool must preserve keyboard focus. Focus and Meshy cards: ' + await page.evaluate(() => JSON.stringify([document.activeElement.outerHTML.slice(0, 160), [...document.querySelectorAll('[data-integration=meshy]')].map(card => card.className)])));
  assert.equal(await page.locator('#tool-form [name=name]').inputValue(), 'Unfinished custom tool');
  assert.equal(await page.locator('[name=projectPath]').inputValue(), dataDir);
  await openPage(page, 'tools');
  await page.locator('[data-browse-tool=meshy]').click({ timeout: 10000 }).catch(async error => {
    // CI logs are only readable as annotations, so name what the page shows instead.
    const connection = (await invoke('state')).shared.connections.find(x => x.integration === 'meshy');
    const list = await page.locator('.connection-list').innerText().catch(() => '(no connection list)');
    const card = await page.locator('[data-integration=meshy]').innerText().catch(() => '(no Meshy card)');
    const pageId = await page.evaluate(() => document.querySelector('.page:not([hidden])')?.id || document.body.className);
    throw new Error(`${error.message}\nPage: ${pageId}\nMeshy connection: ${JSON.stringify(connection && { ...connection, envKeys: Object.keys(connection.envKeys || {}) })}\nConnection list: ${list.slice(0, 600)}\nMeshy card: ${card.slice(0, 600)}`);
  });
  await page.locator('#tool-catalog .catalog-state').filter({ hasText: 'tools available' }).waitFor();
  assert.ok(await page.locator('.catalog-tools details').count() >= 20);
  await page.keyboard.press('Escape'); assert.equal(await page.locator('#tool-catalog').isVisible(), false);
  assert.equal(await page.locator('[data-browse-tool=meshy]').evaluate(x => document.activeElement === x), true);
  await capture('test-integrations.png');
  await invoke('tools.remove', 'meshy'); await invoke('vault.remove', 'meshy');
  await openPage(page, 'consoles');

  const before = (await invoke('state')).sessions.filter(x => x.alive).map(x => x.id);
  assert.ok(before.length > 0);
  const bounds = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
  const drag = async selector => {
    await page.waitForFunction(() => !document.body.classList.contains('window-moving'));
    const grip = page.locator(selector), box = await grip.boundingBox(); assert.ok(box.width > 20);
    // The search box covers the middle of the title bar, so drag near the left end.
    const x = box.x + 12, y = box.y + box.height / 2;
    assert.equal(await page.evaluate(([px, py, target]) => !!document.elementFromPoint(px, py)?.closest(target), [x, y, selector]), true, 'The drag handle is uncovered');
    const previous = await bounds();
    await page.mouse.move(x, y); await page.mouse.down();
    // One short step: the window follows the simulated pointer, so steps add up and can push it off a small CI display.
    await page.mouse.move(x + 16, y + 12);
    await eventually(async () => { const next = await bounds(); return next.x !== previous.x || next.y !== previous.y; }, 'Dragging moves the window');
    await page.mouse.up();
    await eventually(() => page.evaluate(() => !document.body.classList.contains('window-dragging')));
  };
  await drag('.window-drag-handle');
  await invoke('mode', 'fullscreen'); await drag('.window-drag-handle');
  assert.equal((await invoke('state')).mode, 'dashboard');
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen()), false);
  const dashboardBounds = await bounds();
  await invoke('mode', 'fullscreen');
  await invoke('mode', 'dashboard');
  assert.deepEqual(await bounds(), dashboardBounds);
  // macOS uses its own window buttons, so Paddock hides the tray button there.
  if (process.platform === 'darwin') await invoke('tray'); else await page.locator('#dashboard [data-action=tray]').click();
  await eventually(async () => (await invoke('state')).trayHidden);
  await eventually(async () => !await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()), 'Tray hides the native window');
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized()), false);
  await invoke('show'); assert.deepEqual(await bounds(), dashboardBounds);
  await invoke('mode', 'fullscreen');
  if (process.platform === 'darwin') await invoke('tray'); else await page.locator('#dashboard [data-action=tray]').click();
  await invoke('show');
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen()), true);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await eventually(async () => (await invoke('state')).trayHidden);
  assert.deepEqual((await invoke('state')).sessions.filter(x => x.alive).map(x => x.id), before);
  await invoke('show'); await invoke('mode', 'dashboard');
}
module.exports = { checkToolsAndWindow };
