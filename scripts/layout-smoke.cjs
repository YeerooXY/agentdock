'use strict';
const { openPage } = require('./ui-navigation.cjs');
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const shellCommand = require('./shell-commands.cjs');
const root = path.resolve(__dirname, '..'), parent = path.join(root, 'test-data'), artifacts = path.join(root, 'artifacts', 'console-layout');
fs.mkdirSync(parent, { recursive: true }); fs.mkdirSync(artifacts, { recursive: true });
const profile = fs.mkdtempSync(path.join(parent, 'layout-')), errors = [];
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ setupComplete: true, restoreConsoles: true, consoleDefaults: { provider: 'shell', cwd: root, name: 'Trader', command: '' } }));
let app, page;
async function until(fn) { const end = Date.now() + 20000; while (Date.now() < end) { if (await fn()) return; await new Promise(r => setTimeout(r, 80)); } throw Error('Timed out'); }
const call = (method, payload) => page.evaluate(async ([method, payload]) => { const result = await window.dock.call(method, payload); if (!result.ok) throw Error(result.error); return result.value; }, [method, payload]);
const capture = async name => { await page.waitForFunction(() => !document.body.classList.contains('window-moving')); await page.screenshot({ path: path.join(artifacts, name + '.png') }); };
async function signal(session, state = 'ready') {
  fs.mkdirSync(path.join(profile, 'events'), { recursive: true });
  fs.writeFileSync(path.join(profile, 'events', `${session.id}.${session.launchId}.state.json`), JSON.stringify({ session: session.id, launchId: session.launchId, state, at: Date.now() }));
  await until(async () => (await call('state')).sessions.find(x => x.id === session.id).state === state);
}
async function acknowledged(session, other) {
  await until(async () => {
    const state = await call('state');
    return state.sessions.find(x => x.id === session.id).state === 'open';
  });
  const state = await call('state');
  assert.equal(state.sessions.find(x => x.id === other.id).state, 'ready');
  await page.waitForFunction(() => document.querySelector('#ready-count').textContent === '1');
}
async function resize(id, edge, dx, dy, cancel = false, snapshot) {
  await page.evaluate(() => document.querySelectorAll('.session-card').forEach(el => el.getAnimations().filter(a => a.effect.getTiming().iterations !== Infinity).forEach(a => a.finish())));
  const handle = page.locator(`[data-console-id="${id}"] [data-resize-edge="${edge}"]`);
  const b = await handle.boundingBox(), step = await page.locator('.session-grid').evaluate(el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return { x: (r.width + parseFloat(s.columnGap)) / 3, y: (r.height + parseFloat(s.rowGap)) / 3 }; });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down();
  await page.locator('.console-resize-feedback:not([hidden])').waitFor();
  assert.equal(await page.locator('.resize-feedback-label').innerText(), 'Resizing');
  assert.equal(await page.locator('.resize-guide-cells i').count(), 9);
  assert.equal(await handle.evaluate(el => el.classList.contains('resize-edge-active')), true);
  await page.mouse.move(b.x + b.width / 2 + dx * step.x, b.y + b.height / 2 + dy * step.y, { steps: 8 });
  if (snapshot) {
    await page.waitForFunction(expected => document.querySelector('.console-resize-feedback').dataset.state === expected, snapshot.includes('blocked') ? 'blocked' : 'resizing');
    await page.evaluate(() => document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).forEach(a => a.finish()));
    await capture(snapshot);
  }
  if (cancel) await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.waitForFunction(() => !document.body.classList.contains('console-layout-active'));
  assert.equal(await page.locator('.console-resize-feedback').isVisible(), false);
  assert.equal(await page.locator('.console-resize-guide').isVisible(), false);
  assert.equal(await page.locator('.resize-edge-active,.console-resize-active').count(), 0);
  await page.evaluate(() => document.querySelectorAll('.session-card').forEach(el => el.getAnimations().filter(a => a.effect.getTiming().iterations !== Infinity).forEach(a => a.finish())));
}
(async () => {
  app = await electron.launch({ args: [root, '--smoke-test', `--data-dir=${profile}`] }); page = await app.firstWindow(); page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(e.message));
  await page.waitForSelector('.session-grid');
  const initialBounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
  const restoredBounds = await app.evaluate(({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows()[0], area = screen.getDisplayMatching(win.getBounds()).workArea;
    // Hosted macOS displays can be smaller than the requested desktop fixture.
    // Keep a custom rectangle within the work area so restoration need not clamp it.
    const width = Math.min(1080, area.width - 40), height = Math.min(740, area.height - 40);
    win.setBounds({ x: area.x + 20, y: area.y + 20, width, height });
    return win.getBounds();
  });
  for (let round = 0; round < 2; round++) {
    await page.keyboard.press('F11');
    await until(async () => { const value = await call('state'); return value.mode === 'fullscreen' && !value.transitioning; });
    await page.keyboard.press('F11');
    await until(async () => { const value = await call('state'); return value.mode === 'dashboard' && !value.transitioning; });
    assert.deepEqual(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds()), restoredBounds, 'F11 restores the previous size and position');
  }
  console.log('PASS repeated F11 preserves custom window bounds');
  await app.evaluate(({ BrowserWindow }, bounds) => BrowserWindow.getAllWindows()[0].setBounds(bounds), initialBounds);
  assert.equal(await page.locator('#results-count').count(), 0);
  assert.equal(await page.locator('.sidebar nav [data-page=tasks], .sidebar nav [data-page=results]').count(), 0);
  assert.deepEqual(await page.locator('.window-actions button').evaluateAll(els => els.map(el => el.dataset.action)), ['minimize', 'fullscreen', 'tray']);
  assert.equal((await call('state')).settings.cursorBlink, false);
  await page.keyboard.press('Control+Shift+N');
  await until(async () => (await call('state')).sessions.filter(x => x.alive).length === 1);
  const first = (await call('state')).sessions[0];
  assert.equal(first.name, 'Trader'); assert.equal(await page.locator('dialog[open]').count(), 0);
  await call('session.input', { id: first.id, data: shellCommand.shortPrompt(shellCommand.say('FROZEN_TERMINAL_PREVIEW_421')) + '\r' });
  await until(async () => (await call('session.buffer', first.id)).data.includes('FROZEN_TERMINAL_PREVIEW_421'));
  await page.locator('[data-action=new][data-slot="5"]').click({ button: 'right' });
  assert.equal(await page.locator('#one-off-console-form [name=name]').count(), 0);
  await page.locator('#one-off-console-form [type=submit]').click();
  await until(async () => (await call('state')).sessions.filter(x => x.alive).length === 2);
  const second = (await call('state')).sessions.find(x => x.id !== first.id);
  assert.equal(second.name, path.basename(root)); assert.equal((await call('state')).settings.consoleDefaults.name, 'Trader');
  const beforePreview = (await call('state')).sessions;
  await call('session.layout.preview', { id: first.id, width: 3, height: 1 });
  assert.deepEqual((await call('state')).sessions.map(x => [x.id, x.slot, x.width, x.height]), beforePreview.map(x => [x.id, x.slot, x.width, x.height]), 'Preview does not mutate sessions');
  await resize(first.id, 'e', 2, 0, false, 'resize-active-edge');
  await until(async () => (await call('state')).sessions.find(x => x.id === first.id).width === 3);
  assert.equal(await page.locator('.session-card:not([hidden])').count(), 7);
  await resize(first.id, 'se', -1, 1, false, 'resize-active');
  await until(async () => (await call('state')).sessions.find(x => x.id === first.id).height === 2);
  assert.ok(![1, 2, 4, 5].includes((await call('state')).sessions.find(x => x.id === second.id).slot));
  assert.ok((await call('session.buffer', first.id)).data.includes('FROZEN_TERMINAL_PREVIEW_421'));
  await resize(first.id, 'se', 1, 1, false, 'resize-blocked');
  assert.deepEqual((await call('state')).sessions.filter(x => x.id === first.id).map(x => [x.width, x.height]), [[2, 2]], 'Impossible resize preserves the layout');
  await resize(first.id, 'se', -1, -1, true);
  assert.deepEqual((await call('state')).sessions.filter(x => x.id === first.id).map(x => [x.width, x.height]), [[2, 2]], 'Escape cancels resize');
  const west = page.locator(`[data-console-id="${first.id}"] [data-resize-edge=w]`);
  await west.focus(); await page.keyboard.press('ArrowRight');
  await until(async () => (await call('state')).sessions.find(x => x.id === first.id).slot === 2);
  await page.waitForFunction(() => !document.body.classList.contains('console-layout-active'));
  await page.keyboard.press('ArrowLeft'); await until(async () => (await call('state')).sessions.find(x => x.id === first.id).slot === 1);
  await page.waitForFunction(() => !document.body.classList.contains('console-layout-active'));
  await resize(first.id, 'nw', 1, 1);
  assert.deepEqual((await call('state')).sessions.filter(x => x.id === first.id).map(x => [x.slot, x.width, x.height]), [[5, 1, 1]], 'Top-left corner moves both anchors');
  await resize(first.id, 'nw', -1, -1);
  assert.deepEqual((await call('state')).sessions.filter(x => x.id === first.id).map(x => [x.slot, x.width, x.height]), [[1, 2, 2]]);
  fs.mkdirSync(path.join(profile, 'events'), { recursive: true }); fs.writeFileSync(path.join(profile, 'events', `${second.id}.${second.launchId}.state.json`), JSON.stringify({ session: second.id, launchId: second.launchId, state: 'ready', at: Date.now() }));
  await until(async () => (await call('state')).sessions.find(x => x.id === second.id).state === 'ready');
  assert.equal(await page.locator('.session-card.ready .theme-trace').evaluate(el => getComputedStyle(el).animationName), 'console-ready-trace');
  assert.equal(await page.locator(`[data-console-id="${second.id}"] .console-ready-badge`).innerText(), '1');
  assert.equal(await page.locator('#ready-count').innerText(), '1');
  await page.locator('nav [data-page=consoles]').focus();
  await page.waitForFunction(() => !document.querySelector('#toast').classList.contains('visible'));
  await capture('desktop-grid');
  const fixture = await call('state');
  fs.writeFileSync(path.join(artifacts, 'fixture.json'), JSON.stringify(fixture));
  // Completion can arrive while the same terminal already has focus.
  await signal(first);
  await page.waitForFunction(() => document.querySelector('#ready-count').textContent === '2');
  await page.locator(`[data-terminal-id="${second.id}"] .xterm-screen`).click();
  await acknowledged(second, first);
  await capture('notification-click-cleared');
  await signal(second);
  await app.evaluate(({ BrowserWindow }, { id, launchId }) => BrowserWindow.getAllWindows()[0].webContents.send('dock:output', { id, launchId, sequence: 999999, data: '\r\nACK_OUTPUT_VISIBLE\x1b[6n' }), { id: second.id, launchId: second.launchId });
  await until(async () => (await page.locator(`[data-terminal-id="${second.id}"] .xterm-rows`).textContent()).includes('ACK_OUTPUT_VISIBLE'));
  assert.equal((await call('state')).sessions.find(x => x.id === second.id).state, 'ready', 'Output and terminal replies do not dismiss completion');
  await page.keyboard.type('x');
  await acknowledged(second, first);
  await signal(second);
  await page.keyboard.insertText('input');
  await acknowledged(second, first);
  await signal(second, 'attention');
  await page.locator(`[data-terminal-id="${second.id}"] .xterm-helper-textarea`).evaluate(el => {
    const clipboardData = new DataTransfer(); clipboardData.setData('text/plain', 'pasted');
    el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
  });
  await acknowledged(second, first);
  await call('session.acknowledge', first.id);
  await signal(second);
  const handle = page.locator(`[data-console-drag="${first.id}"]`), bounds = await handle.boundingBox();
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2); await page.mouse.down(); await page.mouse.move(bounds.x + 20, bounds.y + 15); await page.mouse.move(bounds.x + 150, bounds.y + 80, { steps: 8 });
  await page.locator('.console-drag-preview').waitFor();
  const previewText = await page.locator('.console-drag-preview').textContent();
  const previewInfo = await page.evaluate(id => { const card = document.querySelector(`.session-card[data-console-id="${id}"]`), box = card?.getBoundingClientRect(); return { width: Math.round(box?.width || 0), innerWidth, explorer: !!document.querySelector('#explorer-pane:not([hidden])')?.offsetWidth }; }, first.id);
  assert.ok(previewText.replace(/\s+/g, '').includes('FROZEN_TERMINAL_PREVIEW_421'), `drag preview lacks the frozen terminal text: ${JSON.stringify({ ...previewInfo, text: previewText.replace(/\s+/g, ' ').slice(-240) })}`);
  assert.equal(await page.locator('.console-drag-preview').getAttribute('aria-hidden'), 'true');
  await capture('drag-preview'); await page.keyboard.press('Escape'); await page.mouse.up();
  await page.locator('.console-drag-preview').waitFor({ state: 'detached' });
  // Drop a real terminal, preserving its output and its single live xterm node.
  const dragHandle = await page.locator(`[data-console-drag="${first.id}"]`).boundingBox();
  const grid = await page.locator('.session-grid').boundingBox();
  await page.mouse.move(dragHandle.x + dragHandle.width / 2, dragHandle.y + dragHandle.height / 2); await page.mouse.down();
  await page.mouse.move(dragHandle.x + 22, dragHandle.y + 18);
  await page.mouse.move(grid.x + grid.width * .5, grid.y + grid.height * .5, { steps: 10 });
  await page.locator('.console-drag-preview').waitFor(); await page.mouse.up();
  await until(async () => (await call('state')).sessions.find(x => x.id === first.id).slot === 5);
  await page.locator('.console-drag-preview').waitFor({ state: 'detached' });
  assert.equal(await page.locator(`[data-terminal-id="${first.id}"]`).count(), 1);
  assert.ok((await call('session.buffer', first.id)).data.includes('FROZEN_TERMINAL_PREVIEW_421'));
  const firstPanel = page.locator(`.session-card[data-console-id="${first.id}"]`);
  await firstPanel.locator('[data-action="toggle-console"]').click();
  await until(async () => (await call('state')).mode === 'fullscreen' && !(await call('state')).transitioning);
  await firstPanel.waitFor({ state: 'visible' });
  await until(async () => await firstPanel.evaluate(el => { const r = el.getBoundingClientRect(), top = document.querySelector('.titlebar').getBoundingClientRect().bottom; return Math.abs(r.left) <= 1 && Math.abs(r.top - top) <= 1 && Math.abs(r.right - innerWidth) <= 1 && Math.abs(r.bottom - innerHeight) <= 1; }));
  await capture('expanded-console');
  await signal(first);
  await firstPanel.locator('.xterm-screen').click();
  await acknowledged(first, second);
  await signal(first);
  await page.keyboard.type('x');
  await acknowledged(first, second);
  await page.keyboard.press('Control+C');
  await call('session.input', { id: first.id, data: shellCommand.write('\u001b[1 q') + '\r' });
  await firstPanel.locator('.xterm-helper-textarea').focus();
  await firstPanel.locator('.xterm-cursor').waitFor();
  await until(async () => await firstPanel.locator('.xterm-cursor').evaluate(el => getComputedStyle(el).animationName === 'none'));
  await page.keyboard.press('Control+Shift+Enter'); assert.equal((await call('state')).mode, 'fullscreen');
  const secondPanel = page.locator(`[data-console-id="${second.id}"]`);
  await secondPanel.locator('[data-action="toggle-console"]').click();
  await until(async () => (await call('state')).sessions.find(x => x.id === second.id).state === 'open');
  assert.equal(await page.locator('#ready-count').isVisible(), false);
  await secondPanel.locator('[data-action="toggle-console"]').click();
  await call('session.end', second.id); await until(async () => !(await call('state')).sessions.find(x => x.id === second.id)?.alive);
  assert.ok(!Object.values((await call('state')).settings.slotNames).includes(second.name), 'Ending a console clears its slot name');
  await page.locator('.sidebar-bottom [data-page=settings]').click(); await openPage(page, 'appearance'); await page.locator('.theme-choice[data-frame=blue]').click();
  await until(async () => (await call('state')).settings.trimStyle === 'blue');
  await page.locator('[data-setting=lighting]').selectOption('wave'); await until(async () => (await call('state')).settings.lighting === 'wave');
  await page.locator('[data-setting=starDensity]').fill('4'); await until(async () => (await call('state')).settings.starDensity === 4);
  await page.locator('[data-setting=cursorBlink]').check(); assert.equal((await call('state')).settings.cursorBlink, true);
  await page.locator('[data-setting=cursorBlink]').uncheck();
  await page.reload(); await page.waitForSelector('.session-grid'); assert.equal(await page.locator('body').getAttribute('data-trim'), 'blue'); assert.equal(await page.locator('body').getAttribute('data-lighting'), 'wave');
  assert.deepEqual(errors, []);
  await call('mode', 'dashboard');
  // macOS ignores a new size until it has finished leaving fullscreen, which takes a busy machine longer than Paddock waits.
  await until(() => app.evaluate(({ BrowserWindow }, bounds) => {
    const window = BrowserWindow.getAllWindows()[0]; window.setBounds(bounds);
    const now = window.getBounds(); return Object.keys(bounds).every(key => now[key] === bounds[key]);
  }, restoredBounds));
  await call('mode', 'fullscreen'); await call('mode', 'dashboard');
  assert.deepEqual(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds()), restoredBounds, 'leaving fullscreen restores the previous window');
  // With five rows of consoles only one to three lines fit into each. The newest stay in view, and scrolling back reaches the first.
  await call('grid.configure', { columns: 3, rows: 5 }); await call('session.layout', { id: first.id, width: 1, height: 1 });
  const low = firstPanel.locator('.terminal-instance'), rows = () => low.evaluate(pane => { const box = pane.getBoundingClientRect(); return [...pane.querySelectorAll('.xterm-rows > div')].map(row => { const { top, bottom } = row.getBoundingClientRect(); return { text: row.textContent.trim(), seen: top >= box.top - 1 && bottom <= box.bottom + 1 }; }); });
  const newest = async () => { const all = (await rows()).filter(row => row.text); return all.some(row => row.text === 'LOW_LINE_30') && all.at(-1).seen; };
  // A prompt with the name of this folder can fill the line exactly and leave the cursor on an empty one.
  await call('session.input', { id: first.id, data: 'cd /\r' });
  await call('session.input', { id: first.id, data: shellCommand.count('LOW_LINE_', 30) + '\r' }); await until(newest);
  assert.ok((await rows()).length > (await rows()).filter(row => row.seen).length, 'the console is lower than its terminal');
  await capture('low-console'); await low.hover(); await page.mouse.wheel(0, -9000); await until(async () => (await rows())[0].seen && !await newest());
  await page.mouse.wheel(0, 9000); await until(newest);
  console.log('PASS edge/corner grid resize, preview/cancel/invalid sizing, keyboard resize, sliding drop with terminal contents, low consoles, red badges/acknowledgment, window controls, steady cursor, settings persistence');
  await call('quit'); await app.close(); app = null;
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { if (app) await app.close().catch(() => {}); assert.equal(path.dirname(fs.realpathSync(profile)), fs.realpathSync(parent)); fs.rmSync(profile, { recursive: true, force: true }); });
