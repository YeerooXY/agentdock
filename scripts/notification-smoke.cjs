'use strict';
const { _electron: electron } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'), parent = path.join(root, 'test-data'); fs.mkdirSync(parent, { recursive: true });
const profile = fs.mkdtempSync(path.join(parent, 'notifications-'));
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ setupComplete: true, restoreConsoles: false, notifications: false }));
let app;
async function until(check) { const end = Date.now() + 15000; while (Date.now() < end) { if (await check()) return; await new Promise(r => setTimeout(r, 50)); } throw Error('Notification activation timed out'); }
(async () => {
  const executablePath = process.argv.find(x => x.startsWith('--app='))?.slice(6);
  app = await electron.launch({ ...(executablePath ? { executablePath } : {}), args: [...(executablePath ? [] : [root]), '--smoke-test', `--data-dir=${profile}`] });
  const page = await app.firstWindow(); await page.locator('.session-grid').waitFor();
  const call = (method, payload) => page.evaluate(async ([m, p]) => { const r = await window.dock.call(m, p); if (!r.ok) throw Error(r.error); return r.value; }, [method, payload]);
  const session = await call('session.create', { provider: 'shell', cwd: profile, name: 'Notification console' });
  const activate = async item => {
    // Simulate the native click event; all window transitions and renderer
    // navigation below go through the real main-process/IPC code.
    await app.evaluate(async ({ BrowserWindow, app: electronApp }, item) => {
      const appRoot = electronApp.getAppPath();
      const require = process.getBuiltinModule('module').createRequire(appRoot + '/package.json');
      const { DockNotifications } = require(require('node:path').join(appRoot, 'electron', 'notifications.cjs'));
      const { EventEmitter } = require('node:events');
      class Notice extends EventEmitter { static isSupported() { return true; } show() {} close() { this.emit('close'); } }
      const window = BrowserWindow.getAllWindows()[0];
      const center = new DockNotifications({ Notification: Notice, getWindow: () => window, getTray: () => null,
        reveal: () => window.webContents.executeJavaScript("window.dock.call('show')") });
      center.show(item);
      const notice = [...center.live.values()][0];
      if (notice) notice.emit('click');
      else await center.open(item);
    }, item);
  };
  const bounds = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
  for (const [mode, action] of [['dashboard', 'minimize'], ['dashboard', 'tray'], ['fullscreen', 'show']]) {
    await call('mode', mode);
    const previous = await bounds();
    await call(action);
    await activate({ sessionId: session.id, title: 'Notification console is ready' });
    await until(async () => (await call('state')).mode === mode && await page.evaluate(id =>
      !document.querySelector('.session-card.console-expanded') &&
      document.activeElement.closest('[data-console-id]')?.dataset.consoleId === id, session.id));
    assert.equal(await page.locator(`.session-card[data-console-id="${session.id}"] .console-name`).inputValue(), session.name);
    assert.ok(await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; return w.isVisible() && !w.isMinimized(); }));
    assert.equal((await call('state')).trayHidden, false);
    assert.deepEqual(await bounds(), previous);
  }
  fs.mkdirSync(path.join(root, 'artifacts', 'notifications'), { recursive: true });
  await page.screenshot({ path: path.join(root, 'artifacts', 'notifications', 'windows-console-activation.png') });
  console.log('PASS notification activation preserves bounds and focuses the console in its grid');
  await call('quit');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { await app?.close().catch(() => {}); assert.equal(path.dirname(fs.realpathSync(profile)), fs.realpathSync(parent)); fs.rmSync(profile, { recursive: true, force: true }); });
