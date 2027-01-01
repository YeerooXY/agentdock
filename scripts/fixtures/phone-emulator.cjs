'use strict';
// Drives the phone app on an Android emulator, and starts the real app on this PC next to it.
// It never touches a real phone: only device names like emulator-5554 are accepted.
const { _electron: electron } = require('playwright');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), net = require('node:net');
const root = path.resolve(__dirname, '../..'), parent = path.join(root, 'test-data');
const APP = 'com.yeeroo.agentdock.mobile', DEVICE = process.env.PADDOCK_EMULATOR || 'emulator-5554', wait = ms => new Promise(resolve => setTimeout(resolve, ms));
if (!/^emulator-\d+$/.test(DEVICE)) throw new Error('This check only drives an emulator, never a real phone.');
const adb = (...args) => execFileSync(process.env.PADDOCK_ADB || 'adb', ['-s', DEVICE, ...args], { windowsHide: true, maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
const plain = value => value.replace(/&#(\d+);/g, (_, code) => String.fromCharCode(code)).replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');

/** The emulator's screen. Pictures go into the folder of the check. */
function emulator(out) {
  fs.mkdirSync(out, { recursive: true });
  const phone = {
    nodes() {
      try { adb('shell', 'uiautomator', 'dump', '/sdcard/window.xml'); } catch { return []; }
      return [...adb('exec-out', 'cat', '/sdcard/window.xml').toString().matchAll(/<node\b[^>]*>/g)].map(([node]) => {
        // A text with a " in it stands between two '.
        const value = Object.fromEntries([...node.matchAll(/([\w-]+)=(?:"([^"]*)"|'([^']*)')/g)].map(match => [match[1], plain(match[2] ?? match[3])]));
        const [x, y, right, bottom] = (value.bounds.match(/-?\d+/g) || [0, 0, 0, 0]).map(Number);
        return { type: value.class, label: [value['content-desc'], value.text, value.hint].filter(Boolean).join('\n'), x: Math.round((x + right) / 2), y: Math.round((y + bottom) / 2) };
      });
    },
    /** Waits for something on the screen: a whole line of text, or what an expression matches. */
    async see(wanted, seconds = 20) {
      const fits = node => typeof wanted === 'string' ? node.label.split('\n').includes(wanted) : wanted.test(node.label);
      for (const end = Date.now() + seconds * 1000; ;) {
        const found = phone.nodes().filter(fits).at(-1);
        if (found) return found;
        if (Date.now() > end) { phone.picture('not-found'); throw new Error(`The phone does not show ${wanted}. It shows: ${phone.nodes().map(node => node.label.replaceAll('\n', ' / ')).filter(Boolean).join(' | ').slice(0, 900)}`); }
        await wait(300);
      }
    },
    async tap(wanted, seconds) { const node = await phone.see(wanted, seconds); adb('shell', 'input', 'tap', `${node.x}`, `${node.y}`); await wait(500); },
    shows: label => phone.nodes().some(node => label.test(node.label)),
    /** Taps an answer of the open question. A low console shows some answers only when its list is moved. */
    async choose(label) { for (let i = 0; i < 5 && !phone.shows(label); i++) { await phone.tap('More choices below'); await wait(1000); } await phone.tap(label); await wait(1500); },
    /** Types into the last field of the screen and closes the keyboard. */
    async type(value) {
      const field = () => phone.nodes().filter(node => node.type === 'android.widget.EditText').at(-1), { x, y } = field();
      adb('shell', 'input', 'tap', `${x}`, `${y}`); await wait(700);
      // Android drops keys that wait longer than ten seconds, so a long text goes in parts.
      for (let typed = 0; typed < value.length;) {
        const part = value.slice(typed, typed += 60), end = Date.now() + 15000;
        adb('shell', 'input', 'text', part.replaceAll(' ', '%s'));
        while (!field()?.label.includes(value.slice(0, typed).trimEnd().slice(-12))) { if (Date.now() > end) { phone.picture('not-found'); throw new Error(`The phone shows only a part of what was typed: ${field()?.label}`); } await wait(300); }
      }
      await phone.back();
    },
    erase(letters) { adb('shell', 'input', 'keyevent', '123', ...Array(letters).fill('67')); },
    back() { adb('shell', 'input', 'keyevent', '4'); return wait(500); },
    swipe(x, y, toX, toY) { adb('shell', 'input', 'swipe', ...[x, y, toX, toY, 300].map(String)); return wait(500); },
    up: () => phone.swipe(540, 1700, 540, 900),
    /** The app in front, for example a PDF viewer. */
    front: () => /topResumedActivity=ActivityRecord\{\S+ \S+ (\S+)/.exec(adb('shell', 'dumpsys', 'activity', 'activities').toString())?.[1] || '',
    async opens(app) { for (let i = 0; i < 40; i++) { const front = phone.front(); if (app.test(front)) return front; await wait(500); } throw new Error(`Expected ${app} in front, not ${phone.front()}.`); },
    picture(name) { fs.writeFileSync(path.join(out, `${name}.png`), adb('exec-out', 'screencap', '-p')); }
  };
  return phone;
}

/** An empty data folder for one run, with the settings of a new installation. */
function testProfile(name, settings) {
  fs.mkdirSync(parent, { recursive: true });
  const profile = fs.mkdtempSync(path.join(parent, `${name}-`)), repo = path.join(profile, 'bakery');
  fs.mkdirSync(repo); fs.writeFileSync(path.join(repo, 'main.py'), 'def launch(): pass\n');
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ setupComplete: true, restoreConsoles: false, consoleTextSize: 13, ...settings, consoleDefaults: { cwd: repo, provider: 'shell', name: 'Bakery', command: '', ...settings?.consoleDefaults } }));
  return { profile, repo, remove() { assert.equal(path.dirname(fs.realpathSync(profile)), fs.realpathSync(parent)); fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } };
}
/** PADDOCK_CHECK_FLAGS=--disable-gpu leaves the memory of the graphics card to a model that works at the same time. */
/** `first` stands before the app, such as `-r` with a file that is loaded before it. */
async function startApp(profile, env = process.env, more = [], first = []) {
  const flags = (process.env.PADDOCK_CHECK_FLAGS || '').split(' ').filter(Boolean);
  const app = await electron.launch({ args: [...first, root, '--smoke-test', `--data-dir=${profile}`, ...flags, ...more], timeout: 30000, env });
  const page = await app.firstWindow(); await page.waitForSelector('.session-grid');
  const call = (method, payload) => page.evaluate(async ([name, value]) => { const answer = await window.dock.call(name, value); if (!answer.ok) throw Error(answer.error); return answer.value; }, [method, payload]);
  return { app, page, call };
}
/** Pairs a freshly installed phone app the way a person does, except that the code is typed. `alerts` turns them on. */
async function pair(phone, call, { alerts = false } = {}) {
  const free = net.createServer(); await new Promise(resolve => free.listen(0, '127.0.0.1', resolve)); const { port } = free.address(); await new Promise(resolve => free.close(resolve));
  // Paddock accepts phones only over Tailscale. The emulator reaches this PC's own address there.
  const host = (await call('state')).mobile.interfaces.find(item => item.tailscale)?.address;
  assert.ok(host, 'This check needs Tailscale turned on.');
  await call('mobile.configure', { enabled: true, host, port });
  const { code } = await call('mobile.invite');
  // A run that stopped early can leave the list of notifications open.
  adb('shell', 'cmd', 'statusbar', 'collapse'); adb('shell', 'pm', 'clear', APP); adb('shell', 'pm', 'grant', APP, 'android.permission.POST_NOTIFICATIONS');
  adb('shell', 'am', 'start', '-n', `${APP}/${APP}.MainActivity`);
  await phone.see('Connect'); await phone.type(code); await phone.tap('Connect');
  let pending; for (let i = 0; i < 40 && !pending; i++) { await wait(500); pending = (await call('state')).mobile.pendingPairing; }
  assert.ok(pending, 'the phone asked to be paired'); await phone.see(new RegExp(pending.code.replace(/(\d{3})(\d{3})/, '$1 ?$2')));
  await call('mobile.decide-pairing', { id: pending.id, allow: true });
  await phone.tap(alerts ? 'Turn on' : 'Not now');
}
module.exports = { emulator, testProfile, startApp, pair, wait };
