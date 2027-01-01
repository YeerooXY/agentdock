'use strict';
// A tapped notification opens its own chat: the real app, the real phone app on an Android emulator and the installed
// Claude Code with an invented account. A server on this PC answers instead of Claude.
// How to start it: docs/release-check.md. Usage: node scripts/phone-notification-check.cjs <path of claude>
const assert = require('node:assert/strict'), { execFileSync } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path'), tls = require('node:tls'), { createHash } = require('node:crypto');
const { AccountProfiles } = require('../electron/account-profiles.cjs');
const { emulator, testProfile, startApp, pair, wait } = require('./fixtures/phone-emulator.cjs'), { OFFLINE, modelServer, testAccount } = require('./fixtures/model-server.cjs');
const claude = process.argv[2];
if (!claude || !fs.existsSync(claude)) throw new Error('Name the installed Claude Code program: node scripts/phone-notification-check.cjs <path of claude>');
const device = process.env.PADDOCK_EMULATOR || 'emulator-5554', APP = 'com.yeeroo.agentdock.mobile';
const adb = (...args) => execFileSync(process.env.PADDOCK_ADB || 'adb', ['-s', device, 'shell', ...args], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
const phone = emulator(path.join(__dirname, '../artifacts/phone-notifications'));
const { profile, repo, remove } = testProfile('phone-notifications', { consoleDefaults: { provider: 'claude' } });

const started = Date.now(), pass = text => console.log(`${((Date.now() - started) / 1000).toFixed(0).padStart(4)} s  PASS ${text}`);
const home = () => { adb('input', 'keyevent', '3'); return wait(900); }, shade = () => { adb('cmd', 'statusbar', 'expand-notifications'); return wait(900); };
/** Taps the notification of a console, once the list has stopped moving. */
async function tapNotice(name) {
  const at = () => phone.see(new RegExp(`^${name} is ready`));
  for (let before = await at(), now; ; before = now) { await wait(300); now = await at(); if (now.y === before.y) { adb('input', 'tap', `${now.x}`, `${now.y}`); return wait(300); } }
}
/** Android shows two alerts as one entry with their number, some seconds after the second one came. */
async function merged() {
  for (const end = Date.now() + 30000; ; await wait(1500)) {
    await shade(); if (phone.nodes().some(node => node.label === '2')) return;
    if (Date.now() > end) { phone.picture('not-merged'); throw new Error('Android did not merge the two alerts.'); }
    adb('cmd', 'statusbar', 'collapse');
  }
}
/** The names of the consoles whose notifications Android shows. */
const shown = () => [...adb('dumpsys', 'notification', '--noredact').matchAll(/NotificationRecord\([^\n]*?pkg=com\.yeeroo\.agentdock\.mobile[\s\S]*?android\.title=\w+ \(([^\n]*)\)/g)].map(match => /^(\w+) is ready$/.exec(match[1])?.[1]).filter(Boolean).sort();
let app, server;
(async () => {
  // Long enough to put the phone away first.
  server = await modelServer(async ({ last }) => { if (/bake/.test(last)) await wait(4000); return `The bread is done in the ${/south/.test(last) ? 'south' : 'north'}.`; });
  const account = testAccount(new AccountProfiles(profile), 'claude', 'First', server.url, repo);
  const opened = await startApp(profile, { ...process.env, ...OFFLINE, PATH: `${path.dirname(claude)}${path.delimiter}${process.env.PATH}` }), { call } = opened; app = opened.app;
  const consoles = {};
  for (const name of ['North', 'South']) consoles[name] = (await call('session.create', { provider: 'claude', accountId: account, cwd: repo, name })).id;
  const state = async name => (await call('state')).sessions.find(item => item.id === consoles[name]);
  const until = async (name, test, what) => { for (const end = Date.now() + 40000; Date.now() < end; await wait(300)) if (test(await state(name))) return; throw new Error(`${what} did not happen: ${JSON.stringify(await state(name))}`); };
  await pair(phone, call, { alerts: true });
  for (const name of ['North', 'South']) await until(name, item => item.draftSupported, `the start of ${name}`);
  await wait(3000);
  const bake = async name => { await call('session.input', { id: consoles[name], data: `bake in the ${name.toLowerCase()}` }); await wait(600); await call('session.input', { id: consoles[name], data: '\r' }); };
  const notified = async names => { for (const end = Date.now() + 30000; Date.now() < end; await wait(700)) if (shown().join() === names.join()) return; throw new Error(`Android shows ${shown()}, not ${names}.`); };
  const open = name => phone.see(new RegExp(`The bread is done in the ${name.toLowerCase()}\\.`), 25);

  await phone.see(/^North/); await home();
  await bake('North'); await bake('South'); await notified(['North', 'South']);
  await merged(); phone.picture('merged'); await tapNotice('North'); await phone.see('All consoles'); await phone.see('North'); await phone.see('South'); phone.picture('all');
  assert.deepEqual(shown(), []);
  pass('a tap on both notifications together shows the list of consoles');

  await home(); await bake('North'); await bake('South'); await notified(['North', 'South']);
  await shade(); phone.picture('shade'); await tapNotice('South'); await open('South'); phone.picture('south');
  assert.deepEqual(shown(), ['North'], 'the other notification stays');
  pass('a tap opens the chat of the notification, not the one that was open last');

  await phone.tap(/^Settings/); await home(); await shade(); await tapNotice('North'); await open('North'); phone.picture('north');
  assert.deepEqual(shown(), []);
  pass('it comes before the page that was open, and the notification is gone');

  await home(); await bake('South'); await notified(['South']); adb('monkey', '-p', APP, '-c', 'android.intent.category.LAUNCHER', '1'); await wait(2500);
  await open('North'); assert.deepEqual(shown(), []);
  pass('opening the app itself keeps the chat that was open and clears the notifications');

  // Android starts the app with this after it ended in the background.
  const { host, port } = (await call('state')).mobile, pin = await new Promise((resolve, reject) => {
    const socket = tls.connect({ host, port, rejectUnauthorized: false }, () => { resolve(createHash('sha256').update(socket.getPeerCertificate().raw).digest('hex')); socket.destroy(); }).on('error', reject);
  });
  adb('am', 'force-stop', APP);
  adb('am', 'start', '-n', `${APP}/${APP}.MainActivity`, '-a', `console.${consoles.South}`, '--es', 'pc', pin, '--es', 'session', consoles.South);
  await open('South'); phone.picture('cold-start');
  pass('a start of the app from a notification opens its chat too');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { await app?.close().catch(() => {}); server?.close(); await wait(1000); remove(); });
