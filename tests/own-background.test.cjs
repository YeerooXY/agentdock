'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { normalizeOwnPicture, suitedLook } = require('../electron/own-picture.mjs');
const { desktopBackgroundCommands } = require('../electron/desktop-background-commands.cjs');
const { desktopSettingsCommands } = require('../electron/desktop-settings-commands.cjs');
const { initialSettings } = require('../electron/settings.cjs');

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const same = (r, g, b) => Uint8ClampedArray.from({ length: 400 }, (_, i) => [r, g, b, 255][i % 4]);
const picture = { file: 'background-1.jpg', width: 400, height: 200, light: .5, contrast: 1, color: 1, blur: 0, x: .5, y: .5 };

function setup(t, saved = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-background-')), folder = path.join(root, 'backgrounds');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const h = { settings: initialSettings(saved, root, {}), published: 0 };
  const shared = { root, getSettings: () => h.settings, persistSettings: next => { h.settings = next; }, publish: () => { h.published++; } };
  const commands = { ...desktopBackgroundCommands(shared), ...desktopSettingsCommands({ ...shared, workspace: { setEnabled() {} }, stateV2Enabled: () => true, mobile: { clients: [] } }) };
  return Object.assign(h, { root, folder, commands, files: () => fs.existsSync(folder) ? fs.readdirSync(folder) : [] });
}

// mobile/test/own_picture_test.dart expects the same numbers from the phone.
test('a picture starts with the light, contrast and color that suit it', () => {
  assert.deepEqual(suitedLook(same(250, 250, 250)), { light: .25, contrast: 1.25, color: 1 }, 'a grey picture stays grey');
  assert.equal(suitedLook(same(20, 24, 30)).light, 1, 'a dark one keeps its light');
  const dull = suitedLook(same(140, 120, 118));
  assert.deepEqual([dull.color, dull.contrast], [1.3, 1.25]);
  const strong = suitedLook(Uint8ClampedArray.from({ length: 400 }, (_, i) => [255, 20, 0, 255, 0, 10, 90, 255][i % 8]));
  assert.deepEqual([strong.color, strong.contrast], [1, 1.25]);
  assert.deepEqual(suitedLook(new Uint8ClampedArray()), {});
});

test('saved picture settings stay inside their ranges and never leave the folder', () => {
  assert.deepEqual(normalizeOwnPicture(picture), picture);
  const wrong = normalizeOwnPicture({ ...picture, light: 90, contrast: 'much', x: -4, extra: true });
  assert.deepEqual(wrong, { ...picture, light: 1.5, x: 0 });
  for (const file of ['../settings.json', 'a/b.jpg', 'C:\\a.jpg', 'a.png', '', undefined]) assert.equal(normalizeOwnPicture({ ...picture, file }), null, String(file));
  for (const width of [0, -1, 1.5, 20_000, '400', undefined]) assert.equal(normalizeOwnPicture({ ...picture, width }), null, String(width));
  for (const value of [null, undefined, 'a.jpg', 4]) assert.equal(normalizeOwnPicture(value), null);
});

test('a chosen picture replaces the one before it and can be removed', async t => {
  const h = setup(t);
  await assert.rejects(h.commands['background.read'](), /Choose it again/);
  await h.commands['background.add']({ bytes: new Uint8Array(jpeg), look: { width: 400, height: 200, light: .35 } });
  assert.deepEqual([h.settings.background, h.settings.ownPicture.light, h.published], ['own', .35, 1]);
  assert.deepEqual(h.files(), [h.settings.ownPicture.file]);
  assert.deepEqual(await h.commands['background.read'](), jpeg);

  // A half-written file of an interrupted attempt goes as well.
  fs.writeFileSync(path.join(h.folder, 'background-5.jpg.part'), 'x');
  const first = h.settings.ownPicture.file;
  while (`background-${Date.now()}.jpg` === first);
  await h.commands['background.add']({ bytes: jpeg, look: { width: 200, height: 400 } });
  assert.notEqual(h.settings.ownPicture.file, first);
  assert.deepEqual(h.files(), [h.settings.ownPicture.file]);

  const kept = h.settings;
  for (const payload of [undefined, {}, { bytes: Buffer.from('GIF89a'), look: { width: 1, height: 1 } }, { bytes: jpeg }, { bytes: jpeg, look: { width: 0, height: 1 } }])
    await assert.rejects(h.commands['background.add'](payload), /could not be used/);
  assert.equal(h.settings, kept, 'a picture that cannot be used changes nothing');
  assert.equal(h.files().length, 1);

  await h.commands['background.remove']();
  assert.deepEqual([h.settings.background, h.settings.ownPicture, h.files()], ['theme', null, []]);
});

test('settings change how the picture looks, never which file it is', async t => {
  const h = setup(t);
  await assert.rejects(async () => h.commands.settings({ ownPicture: { light: 1 } }), /Choose a picture first/);
  await h.commands['background.add']({ bytes: jpeg, look: { width: 400, height: 200, blur: .2 } });
  const { file } = h.settings.ownPicture;
  await h.commands.settings({ ownPicture: { light: .8, file: '../settings.jpg', width: 9 } });
  assert.deepEqual(h.settings.ownPicture, { ...picture, file, light: .8, blur: .2 });
  await h.commands.settings({ background: 'none' }); assert.deepEqual([h.settings.background, h.settings.ownPicture.file], ['none', file]);
  await h.commands.settings({ background: 'own' }); assert.equal(h.settings.background, 'own');
  await assert.rejects(async () => h.commands.settings({ background: 'video' }), /Choose the theme/);
});

test('Christmas effects bring the sky back when it was off', async t => {
  const h = setup(t);
  assert.equal(h.settings.festiveEffects, false);
  await h.commands.settings({ starDensity: '0' }); await h.commands.settings({ festiveEffects: true });
  assert.deepEqual([h.settings.festiveEffects, h.settings.starDensity], [true, 2]);
  await h.commands.settings({ starDensity: '4' }); await h.commands.settings({ festiveEffects: false }); await h.commands.settings({ festiveEffects: true });
  assert.equal(h.settings.starDensity, 4);
});

test('the old switch for theme pictures becomes a background', () => {
  const background = saved => { const settings = initialSettings(saved, os.tmpdir(), {}); return [settings.background, settings.ownPicture, 'themeTextures' in JSON.parse(JSON.stringify(settings))]; };
  assert.deepEqual(background({}), ['theme', null, false]);
  assert.deepEqual(background({ themeTextures: true }), ['theme', null, false]);
  assert.deepEqual(background({ themeTextures: false }), ['none', null, false]);
  assert.deepEqual(background({ background: 'own', ownPicture: picture, themeTextures: false }), ['own', picture, false]);
  assert.deepEqual(background({ background: 'poster', ownPicture: { file: '../x.jpg' } }), ['theme', null, false]);
});
