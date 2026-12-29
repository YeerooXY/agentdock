'use strict';
// Restarts Paddock with --in-tray, the way scripts/paddock-supervisor.ps1 does while a game fills the screen. Run it on an
// invisible desktop: python scripts/hidden-desktop.py 90 "node scripts/tray-start-check.cjs"
const assert = require('node:assert/strict');
const { testProfile, startApp, wait } = require('./fixtures/phone-emulator.cjs');
const { profile, repo, remove } = testProfile('tray-start', { grid: { columns: 2, rows: 2 }, restoreConsoles: true });
const window = ({ BrowserWindow }) => { const [item] = BrowserWindow.getAllWindows(); return { visible: item.isVisible(), minimized: item.isMinimized(), bounds: item.getBounds() }; };
let app;
async function until(ready, what) { for (let i = 0; i < 100; i++) { const found = await ready(); if (found) return found; await wait(200); } throw new Error(`Missing: ${what}`); }
(async () => {
  let opened = await startApp(profile); app = opened.app;
  const { bounds } = await app.evaluate(window), { id } = await opened.call('session.create', { provider: 'shell', cwd: repo, name: 'Kept' });
  await until(async () => (await opened.call('state')).sessions.find(item => item.id === id && item.alive), 'the first console'); await wait(1500); await app.close();

  opened = await startApp(profile, process.env, ['--in-tray']); app = opened.app;
  const kept = await until(async () => (await opened.call('state')).sessions.find(item => item.name === 'Kept' && item.alive), 'the console after the restart');
  await wait(1500); assert.deepEqual(await app.evaluate(window), { visible: false, minimized: false, bounds }); assert.equal((await opened.call('state')).trayHidden, true);
  await opened.call('session.input', { id: kept.id, data: 'echo works-%RANDOM%-$([1+1])\r' });
  await until(async () => /works-/.test((await opened.call('session.buffer', kept.id)).data), 'the console at work behind the tray');
  await opened.call('show'); await until(async () => (await app.evaluate(window)).visible, 'the window'); assert.deepEqual((await app.evaluate(window)).bounds, bounds); assert.equal((await opened.call('state')).trayHidden, false);
  console.log('PASS: Paddock starts in the tray, its console goes on there, and the window opens in its old place.');
})().catch(error => { console.error(error.stack); process.exitCode = 1; }).finally(async () => { await app?.close().catch(() => {}); await wait(500); remove(); });
