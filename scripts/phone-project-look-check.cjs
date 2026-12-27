'use strict';
// New console on the phone: the real app, the real phone app on an Android emulator, two projects, a
// favourite, and a row image from Android's own photo picker. No account, no cost.
// How to start it: docs/release-check.md. Usage: node scripts/phone-project-look-check.cjs
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path');
const { emulator, testProfile, startApp, pair, wait } = require('./fixtures/phone-emulator.cjs');
const device = process.env.PADDOCK_EMULATOR || 'emulator-5554';
const adb = (...args) => execFileSync(process.env.PADDOCK_ADB || 'adb', ['-s', device, ...args], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
const phone = emulator(path.join(__dirname, '../artifacts/phone-projects'));
const { profile, repo, remove } = testProfile('phone-projects', {});
const LONG = 'A bakery with a name that needs far more room than one row has', PHOTO = '/sdcard/Pictures/paddock-check.jpg';
// Turn right: a camera held upright saves its photo lying on the side with this note.
const TURN = Buffer.from('ffe100224578696600004d4d002a00000008000101120003000000010006000000000000', 'hex');

let app;
(async () => {
  const started = await startApp(profile), { call, page } = started; app = started.app;
  const save = name => call('projects.save', { name, folders: [{ path: repo, label: '' }] });
  await save(LONG); const shop = await save('Corner shop');
  const saved = id => JSON.parse(fs.readFileSync(path.join(profile, 'projects.json'), 'utf8')).find(item => item.id === id);
  // Red left of blue in the file is red above blue once the photo stands upright.
  const jpeg = Buffer.from(await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 2400, height: 1800 }), draw = canvas.getContext('2d');
    draw.fillStyle = '#d02020'; draw.fillRect(0, 0, 1200, 1800); draw.fillStyle = '#2040d0'; draw.fillRect(1200, 0, 1200, 1800);
    return canvas.toDataURL('image/jpeg', .9).split(',')[1];
  }), 'base64');
  const file = path.join(profile, 'photo.jpg'); fs.writeFileSync(file, Buffer.concat([jpeg.subarray(0, 2), TURN, jpeg.subarray(2)]));
  adb('push', file, PHOTO); adb('shell', 'content', 'call', '--method', 'scan_volume', '--uri', 'content://media', '--arg', 'external_primary');
  await pair(phone, call);

  await phone.tap('New console'); await phone.see('PC default'); await wait(800); phone.picture('accounts');
  await phone.tap('PC default'); await phone.see('Choose a project'); await wait(500); phone.picture('projects');
  await phone.tap(`Add ${LONG} to favourites`); await phone.see(`Remove ${LONG} from favourites`);
  const favourite = JSON.parse(fs.readFileSync(path.join(profile, 'projects.json'), 'utf8')).find(item => item.name === LONG);
  assert.equal(favourite.starred, true);
  assert.ok((await phone.see(LONG)).y < (await phone.see('Corner shop')).y, 'the favourite stands first');
  console.log('PASS a favourite is saved on the PC and stands first');

  const { x, y } = await phone.see('Corner shop'); adb('shell', 'input', 'swipe', `${x}`, `${y}`, `${x}`, `${y}`, '900'); await wait(700);
  await phone.see('Row image'); phone.picture('look'); await phone.tap('Row image');
  // The picker shows the newest photo first.
  await phone.see(/^Photo taken/, 30); await wait(1000);
  const newest = phone.nodes().find(node => /^Photo taken/.test(node.label)); adb('shell', 'input', 'tap', `${newest.x}`, `${newest.y}`);
  await phone.see('Save', 30); await wait(500); phone.picture('crop'); await phone.tap('Save');
  await phone.see('Remove row image', 30); phone.picture('look-with-image');
  const colors = await page.evaluate(async source => {
    const image = new Image(); image.src = source; await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }), draw = canvas.getContext('2d'); draw.drawImage(image, 0, 0);
    const at = (left, top) => { const [red, , blue] = draw.getImageData(left, top, 1, 1).data; return red > blue ? 'red' : 'blue'; };
    return [image.width, image.height, at(20, 10), at(940, 10), at(20, 170), at(940, 170)];
  }, saved(shop.id).banner);
  assert.deepEqual(colors, [960, 180, 'red', 'red', 'blue', 'blue'], 'the photo stands upright and is cut to the row');
  console.log('PASS a photo from the picker becomes the row image, upright');

  await phone.back(); await phone.see('Choose a project'); await wait(500); phone.picture('projects-with-image');
  await phone.tap('Corner shop');
  let made; for (let i = 0; i < 40 && !made; i++) { await wait(500); made = (await call('state')).sessions.find(item => !item.dismissed); }
  assert.equal(made?.projectId, shop.id);
  console.log('PASS the page still opens a console after the photo picker');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { try { adb('shell', 'rm', '-f', PHOTO); } catch {} await app?.close().catch(() => {}); await wait(1000); remove(); });
