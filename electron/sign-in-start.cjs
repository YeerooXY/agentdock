'use strict';
// "Start with Windows": Paddock waits in the tray once the person has signed in. Windows keeps this choice, and people
// also change it in the Task Manager, so it is read from there.
const { APP_ID } = require('./windows-identity.cjs');

class SignInStart {
  /** `offered` is false where Paddock cannot do this, and in tests, which change nothing on this PC. */
  constructor(app, { offered = process.platform === 'win32', execPath = process.execPath } = {}) {
    // Null means that there is no such choice. A copy that runs from its source folder is Electron with that folder.
    Object.assign(this, { app, offered, on: null, command: { path: execPath, args: [...(app.isPackaged ? [] : [app.getAppPath()]), '--in-tray'] } });
    this.read();
  }
  /** True when it is another choice than before. */
  read() {
    if (!this.offered) return false;
    const before = this.on, { openAtLogin, launchItems = [] } = this.app.getLoginItemSettings(this.command);
    // What was turned off in the Task Manager is still an entry.
    this.on = openAtLogin && launchItems.find(item => item.name === APP_ID)?.enabled !== false;
    return this.on !== before;
  }
  set(on) {
    if (!this.offered) throw new Error('Paddock starts by itself on Windows only.');
    this.app.setLoginItemSettings({ ...this.command, openAtLogin: on }); this.read();
    if (this.on !== on) throw new Error('Windows did not change this. Look for Paddock under Startup apps in the Windows settings.');
  }
}
module.exports = { SignInStart };
