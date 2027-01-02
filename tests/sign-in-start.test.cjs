'use strict';
// "Start with Windows", with a Windows that only remembers the entry. Nothing on this PC changes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SignInStart } = require('../electron/sign-in-start.cjs');
const { APP_ID } = require('../electron/windows-identity.cjs');
const { desktopSettingsCommands } = require('../electron/desktop-settings-commands.cjs');

const execPath = 'C:\\Users\\First Last\\AppData\\Local\\Programs\\Paddock\\Paddock.exe';
function windows({ isPackaged = true, refuses = false } = {}) {
  const system = { entry: null, reads: 0 }, same = ({ path: file, args }) => JSON.stringify([file, args]);
  system.app = { isPackaged, getAppPath: () => 'D:\\my code\\agent-dock',
    getLoginItemSettings(command) { system.reads++; const { entry } = system; return { openAtLogin: !!entry && same(entry) === same(command), launchItems: entry ? [{ name: 'Other', enabled: false }, { name: APP_ID, enabled: entry.enabled }] : [] }; },
    setLoginItemSettings({ openAtLogin, ...command }) { if (!refuses) system.entry = openAtLogin ? { ...command, enabled: true } : null; } };
  return system;
}

test('Windows keeps the choice, and Paddock waits in the tray', () => {
  const system = windows(), start = new SignInStart(system.app, { offered: true, execPath }); assert.equal(start.on, false);
  start.set(true); assert.equal(start.on, true); assert.deepEqual(system.entry, { path: execPath, args: ['--in-tray'], enabled: true });
  // Turned off in the Task Manager: the entry stays, and a yes in Paddock counts again.
  system.entry.enabled = false; assert.equal(start.read(), true); assert.equal(start.on, false); assert.equal(start.read(), false); start.set(true); assert.equal(start.on, true);
  start.set(false); assert.equal(system.entry, null); assert.equal(start.on, false);
});

test('a copy in its source folder starts Electron with that folder, and the entry of another copy is not its own', () => {
  const system = windows({ isPackaged: false }), start = new SignInStart(system.app, { offered: true, execPath: 'D:\\electron.exe' }); start.set(true);
  assert.deepEqual(system.entry.args, ['D:\\my code\\agent-dock', '--in-tray']);
  assert.equal(new SignInStart({ ...system.app, isPackaged: true }, { offered: true, execPath }).on, false);
});

test('without the choice nothing of the system is read or changed', () => {
  const system = windows(), start = new SignInStart(system.app, { offered: false }); assert.equal(start.on, null); assert.equal(start.read(), false); assert.equal(system.reads, 0);
  assert.throws(() => start.set(true), /on Windows only/); assert.equal(system.entry, null);
});

test('the switch in Settings changes Windows and nothing in the saved settings, and a no of Windows is told', async () => {
  const saved = [], commands = system => desktopSettingsCommands({ getSettings: () => ({ restoreConsoles: true }), persistSettings: next => saved.push(next), publish() {}, workspace: { setEnabled() {} }, stateV2Enabled: () => true, mobile: { scheduleState() {} },
    signInStart: new SignInStart(system.app, { offered: true, execPath }) });
  const system = windows(); await commands(system).settings({ startWithWindows: true }); assert.ok(system.entry); assert.deepEqual(saved, [{ restoreConsoles: true }]);
  await commands(system).settings({ notifications: true }); assert.ok(system.entry);
  await assert.rejects(commands(windows({ refuses: true })).settings({ startWithWindows: true }), /did not change this.*Startup apps/); assert.equal(saved.length, 2);
});

test('the uninstaller takes its own entry along, as Electron writes it', () => {
  const script = fs.readFileSync(path.join(__dirname, '../assets/installer.nsh'), 'utf8'); assert.match(script, /\$\{IfNot\} \$\{isUpdated\}/);
  assert.ok(script.includes(`'"$INSTDIR\\\${APP_EXECUTABLE_FILENAME}" ${new SignInStart(windows().app, { offered: false }).command.args.join(' ')}'`));
});
