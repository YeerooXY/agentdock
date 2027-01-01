'use strict';
// What moves by itself in the window, and when it stands still: RGB, Spectrum, the stars and the pulse of a waiting console.
// Decoration that redraws with every picture of the screen takes a fifth of a weak graphics card, all day.
// Usage: node scripts/calm-window-check.cjs [--profiles=pc,mac,android,iphone] [--dist=<folder>]. Build the renderer first.
const assert = require('node:assert/strict');
const { openWorkspace, serve, PROFILES } = require('./busy-workspace-check.cjs');
const profiles = process.argv.find(value => value.startsWith('--profiles='))?.slice(11).split(',') || ['pc', 'mac', 'android', 'iphone'];
const SLOT = 1; // of the first console in the fixture

// Runs in the page: how often the colors changed and the star canvases were drawn within this time.
const watch = async ms => {
  const count = { rgb: 0, spectrum: 0, others: 0, stars: 0 }, draw = CanvasRenderingContext2D.prototype.clearRect;
  CanvasRenderingContext2D.prototype.clearRect = function (...box) { if (this.canvas.matches?.('.panel-sky,.festive-sky')) count.stars++; return draw.apply(this, box); };
  const last = new Map(), names = { '--rgb-blue': 'rgb', '--spec-a': 'spectrum' };
  const observer = new MutationObserver(records => { for (const { target } of records) for (const [name, kind] of Object.entries(names)) {
    const value = target.style.getPropertyValue(name), key = `${name} ${target.dataset.consoleId || target.tagName}`;
    if (value && last.get(key) !== value) { last.set(key, value); count[target === document.body || target.matches('[data-frame=gamer]') ? kind : 'others']++; }
  } });
  observer.observe(document.body, { attributes: true, subtree: true, attributeFilter: ['style'] });
  await new Promise(resolve => setTimeout(resolve, ms));
  observer.disconnect(); CanvasRenderingContext2D.prototype.clearRect = draw;
  return { ...count, perSecond: Object.fromEntries(Object.entries(count).map(([name, value]) => [name, Math.round(value * 1000 / ms)])) };
};

async function check(profile, url) {
  const [engine, options] = PROFILES[profile], browser = await engine.launch(), errors = [];
  try {
    const { context, page, state } = await openWorkspace(browser, options, url, errors, state => {
      Object.assign(state.settings, { trimStyle: 'classic', lighting: 'static', starDensity: 2, ambientMotion: true, slotTrims: { [SLOT]: 'gamer' } });
      for (const session of state.sessions) delete session.background; // so that a chat that waits says so
    });
    const look = async (name, ms = 1500) => { await page.waitForTimeout(700); const seen = await page.evaluate(watch, ms); console.log(profile.padEnd(8), name.padEnd(34), JSON.stringify(seen.perSecond)); return seen; };
    const publish = async change => { Object.assign(state.settings, change); await page.evaluate(() => window.fixturePublish()); };
    const still = seen => assert.equal(seen.rgb + seen.spectrum + seen.stars, 0);
    const idle = value => page.evaluate(value => { document.body.dataset.windowIdle = value; }, value);

    let seen = await look('RGB on one console');
    // An engine without a graphics card draws slowly, and the colors wait for it.
    assert.ok(seen.rgb > 0 && seen.perSecond.rgb <= 13, 'RGB moves, twelve times a second at most'); assert.equal(seen.spectrum + seen.others, 0);
    assert.ok(seen.stars > 0, 'the stars move');
    assert.equal(await page.evaluate(() => document.body.style.getPropertyValue('--rgb-blue')), '', 'the rest of the page does not restyle');
    const color = () => page.evaluate(() => getComputedStyle(document.querySelector('[data-frame=gamer]')).getPropertyValue('--frame-a'));
    await idle('true'); still(await look('another window has the focus'));
    const held = await color(); await page.waitForTimeout(300); assert.equal(await color(), held, 'colors stay as they were');
    await idle('false'); seen = await look('focus again'); assert.ok(seen.rgb > 0 && seen.stars > 0, 'both go on');
    await publish({ ambientMotion: false }); still(await look('Background motion off'));
    await publish({ ambientMotion: true });
    await page.emulateMedia({ reducedMotion: 'reduce' }); still(await look('reduced motion'));
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    await publish({ trimStyle: 'gamer' }); seen = await look('RGB on the whole window');
    assert.ok(seen.rgb > 0 && seen.perSecond.rgb <= 13);
    const pairs = await page.evaluate(() => [document.body, ...document.querySelectorAll('.session-card[data-frame]')].map(node => getComputedStyle(node).getPropertyValue('--rgb-blue')));
    assert.equal(new Set(pairs).size, 1, 'every console and the page show the same color');
    await publish({ trimStyle: 'classic', slotTrims: {} }); still({ ...await look('RGB nowhere'), stars: 0 });
    assert.equal(await page.evaluate(() => document.querySelectorAll('[data-colors-move]').length), 0);
    await publish({ lighting: 'spectrum' }); seen = await look('Spectrum');
    assert.ok(seen.spectrum > 0 && seen.perSecond.spectrum <= 25); assert.equal(seen.rgb, 0);

    // Whatever repeats for ever moves in steps of at least 40 ms. Only a spinner, which is gone soon, may turn freely.
    const endless = () => page.evaluate(() => document.getAnimations().filter(item => item.effect?.getTiming().iterations === Infinity).map(item => {
      const { duration } = item.effect.getTiming(), frames = item.effect.getKeyframes(), steps = frames.slice(0, -1).map((frame, i) => (frames[i + 1].computedOffset - frame.computedOffset) * duration / (Number(/^steps\((\d+)/.exec(frame.easing)?.[1]) || Infinity));
      return { name: item.animationName, kind: item.constructor.name, step: Math.round(Math.min(...steps)), properties: [...new Set(frames.flatMap(Object.keys))].filter(key => !['offset', 'computedOffset', 'easing', 'composite'].includes(key)) };
    }));
    for (const lighting of ['static', 'breathe', 'wave']) {
      await publish({ lighting }); await page.waitForTimeout(400); const list = (await endless()).filter(item => item.name !== 'spinner-turn');
      for (const name of ['console-ready-trace', 'ready-dot', 'ready-glow']) assert.ok(list.some(item => item.name === name), `a waiting console shows ${name}`);
      for (const item of list) { assert.ok(item.step >= 40, `${item.name} moves with every picture of the screen`); assert.deepEqual(item.properties, [item.name === 'light-wave' ? 'transform' : 'opacity'], `${item.name} changes more than it needs to`); }
      console.log(profile.padEnd(8), `${lighting}, endless`.padEnd(34), [...new Set(list.map(item => `${item.name} every ${item.step} ms`))].join(', '));
    }
    assert.deepEqual(errors, []);
    await context.close();
  } finally { await browser.close(); }
}

(async () => {
  const server = await serve(), url = `http://127.0.0.1:${server.address().port}/`;
  try { for (const pair of [profiles.slice(0, 2), profiles.slice(2)]) await Promise.all(pair.map(profile => check(profile, url))); } finally { server.close(); }
  console.log('Calm window check passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
