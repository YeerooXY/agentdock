'use strict';
// How long the phone app needs to connect again after it was in the background, on an Android emulator.
// First without trouble, then with every packet to the PC lost for 3.5 seconds, then without a network for 3.5 seconds,
// as right after a phone wakes. The emulator repeats lost packets after 1, 3 and 7 seconds, as Android before Linux 6.5.
// Needs an emulator image that allows "adb root". How to start it: docs/release-check.md.
const path = require('node:path'), assert = require('node:assert/strict'), { execFileSync } = require('node:child_process');
const { emulator, testProfile, startApp, pair, wait } = require('./fixtures/phone-emulator.cjs');
const APP = 'com.yeeroo.agentdock.mobile', LOST = 3500, DEVICE = process.env.PADDOCK_EMULATOR || 'emulator-5554';
if (!/^emulator-\d+$/.test(DEVICE)) throw new Error('This check only drives an emulator, never a real phone.');
const adb = (...args) => execFileSync(process.env.PADDOCK_ADB || 'adb', ['-s', DEVICE, ...args], { windowsHide: true, encoding: 'utf8' });
const phone = emulator(path.join(__dirname, '../artifacts/phone-reconnect')), { profile, remove } = testProfile('phone-reconnect');
let app, block = null;
(async () => {
  adb('root'); await wait(1500); adb('wait-for-device'); assert.match(adb('shell', 'id'), /uid=0/, 'this emulator image allows no root');
  try { adb('shell', 'sysctl', '-w', 'net.ipv4.tcp_syn_linear_timeouts=0'); } catch {}
  const { call, app: started } = await startApp(profile); app = started;
  await pair(phone, call);
  const mobile = async () => (await call('state')).mobile, connected = async () => (await mobile()).devices[0].connected;
  const until = async (wanted, limit) => { const start = Date.now(); while (await connected() !== wanted) { if (Date.now() - start > limit) return null; await wait(50); } return Date.now() - start; };
  const { host } = await mobile(), rule = action => adb('shell', 'iptables', action, 'OUTPUT', '-d', host, '-j', 'DROP');
  const times = { clear: [], lost: [], offline: [] };
  const network = on => { for (const kind of ['wifi', 'data']) adb('shell', 'svc', kind, on ? 'enable' : 'disable'); };
  for (let round = 0; round < 5; round++) {
    adb('shell', 'input', 'keyevent', '3'); assert.notEqual(await until(false, 10000), null, 'the app disconnects in the background'); await wait(1000);
    const kind = ['clear', 'lost', 'offline', 'lost', 'offline'][round];
    if (kind === 'lost') { rule('-I'); block = () => rule('-D'); }
    if (kind === 'offline') { network(false); block = () => network(true); await wait(500); }
    const start = Date.now(); adb('shell', 'am', 'start', '-n', `${APP}/${APP}.MainActivity`);
    if (block) { await wait(Math.max(0, LOST - (Date.now() - start))); block(); block = null; }
    assert.notEqual(await until(true, 30000), null, 'the app connects again'); times[kind].push(Date.now() - start);
  }
  const seconds = list => list.map(value => (value / 1000).toFixed(1)).join(', ');
  console.log(`Without lost packets: ${seconds(times.clear)} s. With ${LOST / 1000} s of lost packets: ${seconds(times.lost)} s. With ${LOST / 1000} s without a network: ${seconds(times.offline)} s.`);
  const passed = Math.max(...times.lost) < LOST + 1800 && Math.max(...times.clear) < 2500;
  console.log(`${passed ? 'PASS' : 'FAIL'} the phone connects within two seconds once its packets get through`); if (!passed) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { try { block?.(); } catch {} await app?.close().catch(() => {}); remove(); });
