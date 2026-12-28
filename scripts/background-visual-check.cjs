'use strict';
// The Christmas theme and effects, and a picture of one's own behind the
// consoles, in the built window. Runs in a hidden browser with made-up consoles
// and saves pictures to artifacts/backgrounds for a look.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { chromium } = require('playwright'), { PNG } = require('pngjs');
const { serve, openWindow } = require('./background-check-window.cjs');
const { openPage } = require('./ui-navigation.cjs');
const out = path.resolve(__dirname, '../artifacts/backgrounds');
const large = { viewport: { width: 1600, height: 950 } };
const done = [];
const step = async (name, work) => { await work(); done.push(name); console.log('ok', name); };

/** Every color of this picture tells its place: red goes from left to right, green from top to bottom. */
const mapPicture = (page, width, height, type = 'image/png') => page.evaluate(async ([width, height, type]) => {
  const canvas = Object.assign(document.createElement('canvas'), { width, height }), g = canvas.getContext('2d'), data = g.createImageData(width, height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.data.set([x / width * 255, y / height * 255, 128, 255], (y * width + x) * 4);
  g.putImageData(data, 0, 0);
  return canvas.toDataURL(type).split(',')[1];
}, [width, height, type]).then(text => ({ name: 'map.png', mimeType: type, buffer: Buffer.from(text, 'base64') }));

const skies = page => page.evaluate(() => {
  const shown = node => !!node.getClientRects().length;
  return { shared: [...document.querySelectorAll('.panel-sky')].filter(shown).length, festive: [...document.querySelectorAll('.festive-sky')].filter(shown).length,
    both: [...document.querySelectorAll('.festive-sky')].filter(sky => shown(sky) && [...sky.parentElement.querySelectorAll(':scope > .panel-sky')].some(shown)).length };
});
const drawing = page => page.evaluate(() => [...document.querySelectorAll('.festive-sky')].filter(sky => sky.getClientRects().length && sky.width).map(sky => {
  const { data } = sky.getContext('2d').getImageData(0, 0, sky.width, sky.height);
  let sum = 0;
  for (let i = 3; i < data.length; i += 4) sum = (sum * 31 + data[i]) >>> 0;
  return sum;
}).join());

async function checkSkies(window, capture) {
  const { page, state, publish } = window;
  const change = async (part, wait = 250) => { Object.assign(state.settings, part); await publish(); await page.waitForTimeout(wait); };
  await step('every panel has one sky, on the Christmas theme its own', async () => {
    const now = await skies(page);
    assert.ok(now.festive >= 4 && !now.shared && !now.both, JSON.stringify(now));
  });
  await step('the sky moves, and stands still when it should', async () => {
    const moves = async expected => {
      await page.waitForTimeout(250);
      const before = await drawing(page); await page.waitForTimeout(250);
      assert.equal(await drawing(page) !== before, expected, `moving: ${expected}`);
      assert.ok(before);
    };
    await moves(true);
    await change({ ambientMotion: false }); await moves(false);
    await change({ ambientMotion: true }); await moves(true);
    await page.emulateMedia({ reducedMotion: 'reduce' }); await moves(false);
    await page.emulateMedia({ reducedMotion: 'no-preference' }); await moves(true);
    await page.locator('[data-frame-slot="1"]').click(); await page.locator('#console-color-dialog[open]').waitFor(); await moves(false);
    await page.keyboard.press('Escape'); await moves(true);
    await change({ starDensity: 0 }); await moves(false);
    const off = () => page.evaluate(() => [...document.querySelectorAll('.panel-sky,.festive-sky')].filter(sky => sky.getClientRects().length).every(sky => getComputedStyle(sky).opacity === '0'));
    assert.ok(await off());
    await capture('christmas-stars-off');
    await change({ trimStyle: 'classic' }); assert.ok(await off(), 'Off hides the stars in consoles as well');
    await change({ trimStyle: 'christmas', starDensity: 3 }); await moves(true);
  });
  await step('each console keeps its own theme', async () => {
    await change({ trimStyle: 'blue', slotTrims: { 2: 'christmas' } });
    const hosts = await page.evaluate(() => [...document.querySelectorAll('.festive-sky')].map(sky => sky.parentElement.dataset.slot || sky.parentElement.id));
    assert.deepEqual(hosts, ['2']);
    await capture('christmas-one-console');
  });
  await step('Christmas effects reach every theme and leave again', async () => {
    await change({ festiveEffects: true, slotTrims: { 1: 'icy', 2: 'redline', 3: 'christmas' } }, 900);
    const now = await skies(page);
    assert.ok(now.festive >= 4 && !now.shared, JSON.stringify(now));
    await capture('effects-every-theme');
    await change({ background: 'none' }); await capture('effects-no-background');
    await change({ festiveEffects: false, background: 'theme', slotTrims: {} });
    assert.equal((await skies(page)).festive, 0);
    assert.ok((await skies(page)).shared >= 4);
  });
  await step('Christmas on the other pages and in one large console', async () => {
    await change({ trimStyle: 'christmas', festiveEffects: true });
    for (const target of ['projects', 'usage', 'general-settings']) { await openPage(page, target); await page.waitForTimeout(500); await capture(`christmas-${target}`); }
    await openPage(page, 'consoles');
    await page.locator('[data-slot="1"] [data-action="toggle-console"]').click(); await page.waitForTimeout(700);
    await capture('christmas-expanded');
    await page.locator('[data-slot="1"] [data-action="toggle-console"]').click(); await page.waitForTimeout(500);
  });
}

/** Compares the colors on the screen with the part of the map that should lie there. */
async function checkMap(page, places, share = 1, label = '', tolerance = 5) {
  const { size, look } = await page.evaluate(() => ({ size: [innerWidth, innerHeight], look: ['aspect', 'x', 'y'].map(name => Number(getComputedStyle(document.body).getPropertyValue(`--own-${name}`))) }));
  const png = PNG.sync.read(await page.screenshot()), [vw, vh] = size, [aspect, px, py] = look;
  const w = Math.max(vw, vh * aspect), h = w / aspect, left = (vw - w) * px, top = (vh - h) * py;
  for (const [x, y] of places) {
    const at = (Math.round(y) * png.width + Math.round(x)) * 4, seen = [png.data[at], png.data[at + 1]];
    const expected = [(x - left) / w * 255, (y - top) / h * 255].map(value => value * share + 4 * (1 - share));
    const off = Math.max(Math.abs(seen[0] - expected[0]), Math.abs(seen[1] - expected[1]));
    assert.ok(off <= tolerance, `${label} at ${Math.round(x)},${Math.round(y)}: ${seen} instead of ${expected.map(Math.round)}`);
  }
}
/** Places inside consoles, away from their text and edges. */
const consolePlaces = page => page.evaluate(() => [...document.querySelectorAll('#consoles-page [data-slot] > .console-skin')].flatMap(skin => {
  const box = skin.getBoundingClientRect();
  return [[.85, .3], [.7, .75], [.9, .9]].map(([x, y]) => [box.x + box.width * x, box.y + box.height * y]).filter(([, y]) => y > 70 && y < innerHeight - 90);
}));

async function checkOwnPicture(window, capture) {
  const { page, state, publish, folder, calls, errors } = window;
  const saved = () => calls.filter(([method, payload]) => method === 'settings' && payload.ownPicture).length;
  const active = () => page.evaluate(() => { const at = document.activeElement; return at.id || at.dataset.look || at.dataset.picture || (at.name ? `${at.name}=${at.value}` : at.tagName); });
  const shown = () => page.waitForFunction(() => document.body.dataset.background === 'own' && document.body.style.getPropertyValue('--own-picture').includes('blob:'));
  const choose = async (file, open) => { const [chooser] = await Promise.all([page.waitForEvent('filechooser'), open()]); await chooser.setFiles(file); };
  const map = await mapPicture(page, 1500, 1500);
  await openPage(page, 'appearance');
  await step('the arrow keys choose My picture without opening the files', async () => {
    let opened = false; page.once('filechooser', () => { opened = true; });
    await page.locator('[name=background][value=theme]').focus(); await page.keyboard.press('ArrowRight');
    await page.locator('#picture-choose').waitFor();
    assert.equal(await active(), 'background=own'); assert.equal(state.settings.background, 'own'); assert.equal(opened, false);
    assert.equal(await page.evaluate(() => document.body.dataset.background), 'theme', 'the theme stays until there is a picture');
    page.removeAllListeners('filechooser');
    await page.keyboard.press('Tab'); assert.equal(await active(), 'picture-choose');
    await capture('own-none-yet');
  });
  await step('a file that is no picture says so', async () => {
    await choose({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') }, () => page.keyboard.press('Enter'));
    await page.getByRole('alert').filter({ hasText: 'could not be opened' }).waitFor();
    assert.equal(await active(), 'picture-choose'); assert.equal(state.settings.ownPicture, null);
    await capture('own-broken-file');
  });
  await step('a chosen picture lies behind everything', async () => {
    await choose(map, () => page.keyboard.press('Space')); await shown();
    await page.locator('#picture-stage canvas').waitFor();
    assert.equal(await active(), 'picture-choose', 'focus stays on the button that opened the files');
    assert.equal(await page.locator('.picture-drag').count(), 1, 'the picture says that it can be moved');
    assert.equal(await page.getByRole('alert').filter({ hasText: 'could not' }).count(), 0);
    assert.deepEqual([state.settings.ownPicture.width, state.settings.ownPicture.height], [1500, 1500]);
    assert.deepEqual(fs.readdirSync(path.join(folder, 'backgrounds')), [state.settings.ownPicture.file]);
  });
  const plain = { light: 1, contrast: 1, color: 1, blur: 0 };
  const look = async part => { state.settings.ownPicture = { ...state.settings.ownPicture, ...part }; await publish(); await page.waitForTimeout(700); };
  await step('one picture runs through all consoles', async () => {
    state.settings.starDensity = 0; state.settings.lighting = 'static';
    await look({ ...plain, y: .2 }); await openPage(page, 'consoles'); await page.waitForTimeout(500);
    const places = await consolePlaces(page); assert.ok(places.length >= 9);
    await checkMap(page, places, 1, 'consoles');
    await capture('own-map-consoles');
    const gap = await page.evaluate(() => { const [a, b] = [1, 2].map(slot => document.querySelector(`[data-slot="${slot}"]`).getBoundingClientRect()); return [(a.right + b.left) / 2, a.top + a.height / 2]; });
    await checkMap(page, [gap], .5, 'gap', 16); // the frames beside it glow
  });
  await step('it stays in place when consoles move, grow or scroll', async () => {
    await page.locator('[data-slot="1"] [data-action="toggle-console"]').click(); await page.waitForTimeout(700);
    await checkMap(page, await page.evaluate(() => { const box = document.querySelector('.console-expanded > .console-skin').getBoundingClientRect(); return [[.6, .3], [.9, .5], [.7, .8]].map(([x, y]) => [box.x + box.width * x, box.y + box.height * y]); }), 1, 'expanded');
    await page.locator('[data-slot="1"] [data-action="toggle-console"]').click(); await page.waitForTimeout(700);
    await checkMap(page, await consolePlaces(page), 1, 'back in the grid');
    [state.sessions[0].slot, state.sessions[3].slot] = [4, 1]; await publish(); await page.waitForTimeout(700);
    await checkMap(page, await consolePlaces(page), 1, 'moved');
    await page.setViewportSize({ width: 1100, height: 760 }); await page.waitForTimeout(500);
    await checkMap(page, await consolePlaces(page), 1, 'smaller window');
    state.grid = state.settings.grid = { columns: 2, rows: 6 }; await publish(); await page.waitForTimeout(500);
    const scrolled = await page.evaluate(() => { const list = document.querySelector('#consoles-page'); list.scrollTop = 333; return list.scrollTop; });
    await page.waitForTimeout(400);
    if (scrolled) await checkMap(page, await consolePlaces(page), 1, 'scrolled');
    else console.log('   the grid does not scroll at this size');
    state.grid = state.settings.grid = { columns: 2, rows: 2 }; await publish();
    await page.setViewportSize(large.viewport); await page.waitForTimeout(400);
  });
  await step('sliders show at once and save when they are let go', async () => {
    await openPage(page, 'appearance');
    const light = page.locator('[data-look=light]'), before = saved();
    await light.focus(); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(400);
    assert.equal(state.settings.ownPicture.light, .9); assert.equal(await active(), 'light');
    assert.equal(await light.locator('xpath=preceding-sibling::output').textContent(), '90%'); assert.equal(await light.getAttribute('aria-valuetext'), '90%');
    assert.equal(saved() - before, 2);
    const box = await light.boundingBox();
    await page.mouse.move(box.x + box.width * .5, box.y + box.height / 2); await page.mouse.down();
    for (const at of [.4, .3, .2]) await page.mouse.move(box.x + box.width * at, box.y + box.height / 2);
    assert.equal(saved() - before, 2, 'nothing is saved while the slider moves');
    await page.mouse.up(); await page.waitForTimeout(400);
    assert.equal(saved() - before, 3); assert.ok(state.settings.ownPicture.light < .6);
  });
  await step('the visible part follows the mouse and the arrow keys', async () => {
    const stage = page.locator('#picture-stage'); await stage.scrollIntoViewIfNeeded();
    assert.equal(await page.locator('.picture-drag').count(), 0, 'a picture that was moved needs no hint');
    const from = { ...state.settings.ownPicture }, box = await stage.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 40, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(400);
    const dragged = { ...state.settings.ownPicture };
    assert.ok(dragged.y < from.y && dragged.x === from.x, 'the picture is as wide as the window, so it only moves up and down');
    await stage.focus(); for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(700);
    assert.ok(state.settings.ownPicture.y > dragged.y); assert.equal(await active(), 'picture-stage');
    await capture('own-editor');
  });
  await step('Auto brings back what suits the picture', async () => {
    const place = state.settings.ownPicture.y;
    await page.locator('[data-picture=auto]').focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(500);
    assert.notEqual(state.settings.ownPicture.light, 1); assert.equal(state.settings.ownPicture.y, place); assert.equal(await active(), 'auto');
  });
  await step('a damaged file is named, and another picture can be chosen', async () => {
    const file = path.join(folder, 'backgrounds', state.settings.ownPicture.file);
    fs.writeFileSync(file, 'damaged'); await page.reload(); await page.locator('.xterm-screen').first().waitFor(); await page.waitForTimeout(600);
    assert.equal(await page.evaluate(() => document.body.dataset.background), 'theme');
    await openPage(page, 'appearance'); await page.getByRole('alert').filter({ hasText: 'could not be opened' }).waitFor();
    assert.equal(await page.locator('#picture-stage').count(), 0, 'nothing to change until there is a picture');
    await page.locator('#picture-choose').scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await capture('own-damaged');
    await choose(await mapPicture(page, 2400, 1000), () => page.locator('#picture-choose').click()); await shown();
    await page.waitForFunction(() => ![...document.querySelectorAll('.background-settings [role=alert]')].some(node => node.textContent));
    assert.equal(state.settings.ownPicture.width, 2400);
  });
  await step('Remove goes back to the theme, and focus to its button', async () => {
    await page.locator('[data-picture=remove]').focus(); await page.keyboard.press('Space');
    await page.locator('#picture-stage').waitFor({ state: 'detached' });
    assert.equal(await active(), 'background=theme'); assert.equal(state.settings.ownPicture, null);
    assert.deepEqual(fs.readdirSync(path.join(folder, 'backgrounds')), []);
    assert.equal(await page.evaluate(() => document.body.dataset.background), 'theme');
  });
  // The broken file of the third step is the only thing a browser may complain about.
  assert.deepEqual(errors.filter(error => !/blob:|decode/i.test(error)), []);
}

async function checkSizes(browser, address, capture) {
  const photo = path.resolve(__dirname, '../.build/photos/landscape.jpg');
  // Void and Redline have deep accents, so their buttons need white text.
  for (const [width, height, consoles, grid, trimStyle = 'christmas'] of [[1280, 720, 3, { columns: 3, rows: 2 }], [2000, 1200, 9, { columns: 3, rows: 3 }], [720, 520, 2, { columns: 1, rows: 2 }], [1000, 760, 2, { columns: 2, rows: 1 }, 'void'], [900, 640, 2, { columns: 2, rows: 1 }, 'redline']]) {
    await step(`the window at ${width} x ${height}`, async () => {
      const window = await openWindow(browser, address, { options: { viewport: { width, height } }, consoles, grid, settings: { trimStyle, festiveEffects: trimStyle === 'christmas', starDensity: 3 } });
      const { page } = window, name = `${width}x${height}`;
      const sideways = () => page.evaluate(() => [document.documentElement, ...document.querySelectorAll('body *')].filter(node => node.scrollWidth > node.clientWidth && node.getClientRects().length
        && (node === document.documentElement || ['auto', 'scroll'].includes(getComputedStyle(node).overflowX))).map(node => `${node.tagName}.${node.className} ${node.scrollWidth - node.clientWidth}`));
      await page.waitForTimeout(900); await page.screenshot({ path: path.join(out, `size-${name}-christmas.png`) });
      assert.deepEqual(await sideways(), []);
      await openPage(page, 'appearance');
      const file = fs.existsSync(photo) ? photo : await mapPicture(page, 1600, 1200);
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.background-settings label', { hasText: 'My picture' }).click()]);
      await chooser.setFiles(file); await page.locator('#picture-stage canvas').waitFor(); await page.waitForTimeout(600);
      await page.locator('.background-settings').evaluate(node => node.scrollIntoView()); await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(out, `size-${name}-editor.png`) });
      assert.deepEqual(await sideways(), []);
      await openPage(page, 'consoles'); await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(out, `size-${name}-own.png`) });
      assert.deepEqual(window.errors, []); await window.close();
    });
  }
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const only = process.env.PADDOCK_BACKGROUND_PART, server = await serve(), browser = await chromium.launch();
  try {
    for (const [name, check, settings] of [['skies', checkSkies, { trimStyle: 'christmas', starDensity: 3 }], ['own', checkOwnPicture, { trimStyle: 'classic' }]]) {
      if (only && only !== name) continue;
      const window = await openWindow(browser, server.address, { options: large, settings });
      await window.page.waitForTimeout(700);
      await check(window, file => window.page.screenshot({ path: path.join(out, `${file}.png`) }));
      if (name === 'skies') assert.deepEqual(window.errors, []);
      await window.close();
    }
    if (!only || only === 'sizes') await checkSizes(browser, server.address);
    console.log(`${done.length} steps passed. Pictures: ${path.relative(process.cwd(), out)}`);
  } finally { await browser.close(); server.close(); }
})().catch(error => { console.error(error); process.exit(1); });
