'use strict';
// The phone's settings in the real phone app on an Android emulator, connected to the real app on this PC:
// every row opens its page, Android's Back returns to the list, and a changed value shows in its row.
// How to start it: docs/release-check.md.
const assert = require('node:assert/strict'), path = require('node:path');
const { emulator, testProfile, startApp, pair } = require('./fixtures/phone-emulator.cjs');
const phone = emulator(path.join(__dirname, '../artifacts/phone-settings'));
const { profile, remove } = testProfile('phone-settings');
let app;
(async () => {
  const started = await startApp(profile), { call } = started; app = started.app;
  await pair(phone, call);
  await phone.tap(/^Settings/); await phone.see(/^Appearance\n/); phone.picture('list');
  await phone.see(/^App update\nPreview \d+$/);
  assert.ok(!phone.shows(/^More options$/));
  console.log('PASS the list shows the values and the installed version');

  for (const [row, page, name, below] of [
    [/\nConnected$/, 'Add computer', 'devices'], [/^Appearance\n/, 'Background', 'appearance', /^Lighting/],
    [/^Notifications\n/, /^Alerts from your PC/, 'notifications'], [/^Mobile data\n/, /^Data saver/, 'mobile-data'],
    [/^App update\n/, 'Check for updates', 'app-update'], [/^Tools/, /None yet|Needs setup|Not checked|Off/, 'tools'],
  ]) {
    await phone.tap(row); await phone.see(page); phone.picture(name);
    if (below) { await phone.up(); await phone.see(below); }
    await phone.back(); await phone.see(/^Appearance\n/);
  }
  console.log('PASS the PC and the settings of the phone open and close');

  const before = (await phone.see(/^Mobile data\n/)).label;
  await phone.tap(/^Mobile data\n/); await phone.tap(/^Data saver/); await phone.back();
  assert.notEqual((await phone.see(/^Mobile data\n/)).label, before); phone.picture('changed');
  console.log('PASS a changed switch shows in its row');

  await phone.up(); await phone.up(); await phone.see('Open-source licenses'); phone.picture('list-end');
  for (const [name, page] of [['Models', /None yet|on your PC\.$/], ['Saved keys', /on your PC\.$/], ['Instructions', /on your PC\.$/]]) {
    await phone.tap(new RegExp(`^${name}`)); await phone.see(page); phone.picture(name.toLowerCase().replace(' ', '-'));
    await phone.back(); await phone.see('Open-source licenses');
  }
  console.log('PASS the settings of the PC open and close');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { await app?.close().catch(() => {}); remove(); });
