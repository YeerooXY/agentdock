'use strict';
// Backgrounds in the real phone app on an Android emulator, connected to the real app on this PC: the Christmas theme
// with its effects, and a picture of one's own from Android's photo picker. No account, no cost.
// How to start it: docs/release-check.md. PADDOCK_BACKGROUND_PART=christmas or picture runs only that part.
const assert = require('node:assert/strict'), { execFileSync } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path'), { PNG } = require('pngjs');
const { emulator, testProfile, startApp, pair, wait } = require('./fixtures/phone-emulator.cjs');
const device = process.env.PADDOCK_EMULATOR || 'emulator-5554', APP = 'com.yeeroo.agentdock.mobile', PHOTO = '/sdcard/Pictures/paddock-check.jpg';
const adb = (...args) => execFileSync(process.env.PADDOCK_ADB || 'adb', ['-s', device, ...args], { windowsHide: true, maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
const part = process.env.PADDOCK_BACKGROUND_PART;
const phone = emulator(path.join(__dirname, '../artifacts/phone-backgrounds')), { profile, repo, remove } = testProfile('phone-backgrounds', {});
/** Android waits for a screen that stands still before it says what is on it, so motion is off while the check reads. */
const motion = on => adb('shell', 'settings', 'put', 'global', 'transition_animation_scale', on ? '1' : '0');

const screen = () => PNG.sync.read(adb('exec-out', 'screencap', '-p'));
/** The average color around a place, given in parts of the screen. */
function color(shot, left, top, size = 24) {
  const sum = [0, 0, 0], x0 = Math.round(shot.width * left), y0 = Math.round(shot.height * top);
  for (let y = y0; y < y0 + size; y++) for (let x = x0; x < x0 + size; x++) sum.forEach((_, i) => { sum[i] += shot.data[(y * shot.width + x) * 4 + i]; });
  return sum.map(value => Math.round(value / size / size));
}
/** How much of the screen between two heights changes in a moment. */
async function moving(from, to) {
  const before = screen(); await wait(400); const after = screen(); let changed = 0;
  const start = Math.round(before.height * from) * before.width, end = Math.round(before.height * to) * before.width;
  for (let i = start; i < end; i += 3) if (Math.abs(before.data[i * 4] - after.data[i * 4]) > 6) changed++;
  return changed;
}

let app;
(async () => {
  const started = await startApp(profile), { call, page } = started; app = started.app;
  await call('session.create', { provider: 'shell', cwd: repo, name: 'Bakery' });
  // Red grows from left to right, green from top to bottom.
  const jpeg = await page.evaluate(() => {
    const side = 2000, canvas = Object.assign(document.createElement('canvas'), { width: side, height: side }), draw = canvas.getContext('2d'), data = draw.createImageData(side, side);
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) data.data.set([x / side * 255, y / side * 255, 128, 255], (y * side + x) * 4);
    draw.putImageData(data, 0, 0); return canvas.toDataURL('image/jpeg', .95).split(',')[1];
  });
  const file = path.join(profile, 'photo.jpg'); fs.writeFileSync(file, Buffer.from(jpeg, 'base64'));
  adb('push', file, PHOTO); adb('shell', 'content', 'call', '--method', 'scan_volume', '--uri', 'content://media', '--arg', 'external_primary');
  motion(false); await pair(phone, call);
  const settings = async () => { await phone.tap(/^Settings/); await phone.tap(/^Appearance\n/); await wait(700); };
  const leave = async () => { await phone.back(); await phone.tap(/^Console\nTab/); await wait(1500); };

  if (part !== 'picture') await christmas();
  if (part !== 'christmas') await ownPicture();

  async function christmas() {
    await settings(); await phone.tap('Christmas'); await wait(1500); phone.picture('christmas-settings');
    await phone.up(); await phone.tap(/^Christmas effects/); phone.picture('christmas-effects-settings'); await leave();
    motion(true); await wait(1500); phone.picture('christmas-console');
    assert.ok(await moving(.3, .7) > 200, 'snow falls in the console');
    motion(false); await wait(800); assert.equal(await moving(.3, .7), 0, 'it stands still when Android asks for less motion');
    console.log('PASS the Christmas theme and its effects show and move in a console');
  }
  async function ownPicture() {
    await settings(); await phone.up(); await phone.tap('My picture');
    // The picker shows the newest photo first.
    await phone.see(/^Photo taken/, 30); await wait(1000);
    const newest = phone.nodes().find(node => /^Photo taken/.test(node.label)); adb('shell', 'input', 'tap', `${newest.x}`, `${newest.y}`);
    await phone.see(/^Brightness: /, 30); await wait(1200); phone.picture('editor');
    const before = color(screen(), .5, .3); adb('shell', 'input', 'swipe', '700', '700', '400', '700', '600'); await wait(900); phone.picture('editor-dragged');
    const after = color(screen(), .5, .3); assert.ok(after[0] > before[0] + 5, `dragging to the left shows more of the right side: ${before}, then ${after}`);
    await phone.tap('Automatic'); await wait(700);
    await phone.back(); phone.picture('picture-settings');
    console.log('PASS a photo from the picker can be placed by dragging');

    await leave(); phone.picture('own-console');
    const seen = () => { const shot = screen(); return { left: color(shot, .08, .6), right: color(shot, .88, .6), low: color(shot, .88, .75) }; };
    const shown = seen(); assert.ok(shown.right[0] > shown.left[0] && shown.low[1] > shown.right[1], `the picture lies behind the console: ${JSON.stringify(shown)}`);
    adb('shell', 'am', 'force-stop', APP); adb('shell', 'am', 'start', '-n', `${APP}/${APP}.MainActivity`);
    await phone.see(/^Bakery\n/, 30); await wait(2500); phone.picture('own-console-restarted');
    const again = seen(); for (const place of Object.keys(shown)) assert.ok(again[place].every((part, i) => Math.abs(part - shown[place][i]) < 25), `${place}: ${shown[place]}, after a restart ${again[place]}`);
    console.log('PASS the picture lies behind the console, also after a restart');

    await settings(); await phone.up(); await phone.tap('Adjust picture'); await phone.tap('Remove picture');
    await phone.see('My picture'); await wait(500); assert.ok(!phone.shows(/^Adjust picture$/)); phone.picture('removed');
    console.log('PASS Remove goes back to the theme');
  }
})().catch(error => { console.error(error); phone.picture('failed'); process.exitCode = 1; }).finally(async () => { try { motion(true); adb('shell', 'rm', '-f', PHOTO); } catch {} await app?.close().catch(() => {}); await wait(1000); remove(); });
