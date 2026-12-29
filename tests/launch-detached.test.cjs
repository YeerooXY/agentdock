'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const helper = path.resolve(__dirname, '../scripts/launch-detached.cjs');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

test('app keeps running after its PowerShell launcher is closed', { skip: process.platform !== 'win32', timeout: 15000 }, async t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "paddock launch ' "));
  const heartbeat = path.join(folder, 'heartbeat.json');
  fs.writeFileSync(path.join(folder, 'index.js'), `
    const fs = require('node:fs');
    let count = 0;
    setInterval(() => {
      fs.writeFileSync('heartbeat.tmp', JSON.stringify({ pid: process.pid, count: ++count }));
      try { fs.renameSync('heartbeat.tmp', 'heartbeat.json'); } catch {} // the test is reading the file
    }, 50);
    setTimeout(() => process.exit(), 10000);
  `);
  const quote = value => "'" + value.replaceAll("'", "''") + "'";
  const command = '& ' + [process.execPath, helper, process.execPath, folder].map(quote).join(' ') + '; Start-Sleep -Seconds 30';
  const parent = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', command], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let appPid;
  t.after(async () => {
    parent.kill();
    if (appPid) { try { process.kill(appPid); } catch {} }
    await pause(150);
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
  });
  let output = '', errors = '';
  parent.stdout.on('data', data => { output += data; });
  parent.stderr.on('data', data => { errors += data; });
  for (let i = 0; i < 100 && (!/^\d+\s*$/.test(output) || !fs.existsSync(heartbeat)); i++) await pause(50);
  assert.match(output, /^\d+\s*$/, errors);
  appPid = Number(output.trim());
  assert.equal(JSON.parse(fs.readFileSync(heartbeat)).pid, appPid);
  const exited = once(parent, 'exit');
  parent.kill();
  await exited;
  const beats = () => JSON.parse(fs.readFileSync(heartbeat)).count, before = beats();
  // A busy computer can hold the app back for a moment.
  for (let i = 0; i < 100 && beats() <= before; i++) await pause(50);
  process.kill(appPid, 0);
  assert.ok(beats() > before);
});

test('the restart asks Windows whether a program fills the screen, and Paddock then starts in the tray', { skip: process.platform !== 'win32' }, () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../scripts/paddock-supervisor.ps1'), 'utf8').replaceAll('\r\n', '\n'), check = /^function ScreenIsTaken \{\n[\s\S]*?\n\}/m.exec(source)[0];
  const { stdout, stderr } = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; ${check.replace('catch { return $false }', 'catch { throw }')}\nScreenIsTaken; ScreenIsTaken`], { encoding: 'utf8', windowsHide: true });
  assert.match(stdout.trim(), /^(True|False)\s+(True|False)$/, stderr);
  assert.match(source, /if \(ScreenIsTaken\) \{ \$more = @\('--in-tray'\)/); assert.match(source, /launch-detached\.cjs'\) \$config\.exe \$folder @more\n/);
});

test('failed detached launch returns an error without reporting an app PID', () => {
  const result = spawnSync(process.execPath, [helper, path.join(os.tmpdir(), 'paddock-missing-executable', 'missing.exe'), os.tmpdir()], { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /ENOENT/);
});
