// Christmas behind the consoles: candle light with rising gold dust for the
// Christmas theme, snow and fairy lights on every theme while Christmas effects
// are on. A panel that shows it hides its shared sky and keeps the same rules:
// at most 24 frames a second, one still picture without motion, and no work in
// hidden windows or behind dialogs. festive_sky.dart draws the same on the phone.
import { stamp, glowSprite, snowSprite, flakeSprite, flameSprite } from './festive-sprites.js';

const density = [0, 22, 48, 90, 150]; // particles per 100 000 px²
const budget = 1450; // for all panels together
const margin = 26; // particles leave and enter out of sight
const bulbs = ['#ffd07a', '#ff6b63', '#6fdc8c', '#86bcff'];
// The flames in the Christmas pictures, as parts of their width and height. The
// tall one hangs below the console header, as christmas.css places it.
const pictures = {
  tall: { width: 768, height: 1376, top: 38, flames: [[.024, .238], [.986, .236]] },
  wide: { width: 1376, height: 768, flames: [[.1355, .902], [.9605, .826]] },
};
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const panels = new Map(); // every panel with a shared sky, and its Christmas sky if it has one
let level = 2, moving = true, frame = 0, timer = 0, last = 0;
// The clock of all slow waves. It never starts over, so nothing repeats.
let seconds = Math.random() * 600;

const effectsOn = () => document.body.dataset.festive === 'on';
const themeOf = host => host.closest('[data-frame]')?.dataset.frame;
const wrap = (value, size) => value - Math.floor(value / size) * size;

function particle() {
  return {
    x: Math.random(), y: Math.random(), depth: .25 + Math.random() * .75, size: .6 + Math.random() * 1.6,
    phase: Math.random() * Math.PI * 2, speed: .6 + Math.random() * 1.8, bright: Math.random() < .14, tone: Math.floor(Math.random() * 3),
  };
}

class FestiveSky {
  constructor(host, shared) {
    this.host = host; this.shared = shared; this.dust = []; this.snow = []; this.due = 0;
    this.canvas = document.createElement('canvas'); this.canvas.className = 'festive-sky'; this.canvas.setAttribute('aria-hidden', 'true');
    this.context = this.canvas.getContext('2d');
    // The light of the candles covers the whole panel. As a layer of its own it is never drawn again, only dimmed.
    this.light = document.createElement('span'); this.light.className = 'candle-light'; this.light.setAttribute('aria-hidden', 'true');
    shared.hidden = true; shared.after(this.light, this.canvas);
  }
  remove() { this.light.remove(); this.canvas.remove(); this.shared.hidden = false; }
  get visible() {
    if (!this.canvas.getClientRects().length || getComputedStyle(this.host).visibility === 'hidden') return false;
    return !(document.body.classList.contains('console-expanded') && this.host.id === 'consoles-page');
  }
  measure() {
    const { canvas } = this, ratio = Math.min(devicePixelRatio || 1, 2), w = this.w = canvas.clientWidth, h = this.h = canvas.clientHeight;
    this.candles = themeOf(this.host) === 'christmas'; this.snowing = effectsOn();
    this.wanted = Math.min(700, Math.round(w * h / 100000 * density[level])) * (this.candles + this.snowing);
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) { canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio); }
    this.ratio = ratio; this.light.hidden = !this.candles;
    this.light.style.setProperty('--reach', `${Math.max(w * .75, h * .42)}px`);
  }
  draw(dt, share) {
    const { context: g, w, h, ratio, candles, snowing } = this;
    if (!w || !h) return;
    const strength = .55 + level * .14, count = Math.ceil(this.wanted * share / (candles + snowing));
    g.setTransform(ratio, 0, 0, ratio, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, w, h); g.globalCompositeOperation = 'lighter';
    if (candles) { this.candleLight(strength); this.flames(); this.drift(this.dust, count, dt, strength, false); }
    if (snowing) {
      if (this.host.id !== 'consoles-page') this.fairyLights(strength);
      this.drift(this.snow, count, dt, strength, true);
    }
  }
  // Places are kept as parts of the panel, so resizing it moves nothing around.
  drift(field, count, dt, strength, snow) {
    const { context: g, w, h, ratio } = this, W = w + margin * 2, H = h + margin * 2, t = seconds;
    while (field.length < count) field.push(particle());
    // Wind that comes and goes carries the snow sideways.
    const wind = 38 * Math.sin(t * .043) + 23 * Math.sin(t * .071 + 2);
    for (let i = 0; i < count; i++) {
      const p = field[i], near = p.bright && p.depth > .62;
      // Two waves of unequal length, so nothing pulses in an even beat.
      const sway = .65 * Math.sin(t * p.speed * .5 + p.phase) + .35 * Math.sin(t * p.speed * .83 + p.phase * 2.3);
      p.y = wrap(p.y + dt * (snow ? 9 + 24 * p.depth * p.depth : -3 - 11 * p.depth) / H, 1);
      const x = wrap(p.x * W + (snow ? (wind + 9 * sway) * p.depth : 13 * sway), W) - margin, y = p.y * H - margin;
      const shine = strength * (p.bright ? .95 : .45 + p.depth * .35);
      let image, size;
      if (!snow) {
        // Gold dust is dense and bright near the light below.
        const height = Math.min(1, Math.max(0, y / h));
        image = glowSprite(p.tone ? '#ffd68a' : '#ff9f4a'); size = (p.bright ? 5.4 : 3) * p.size;
        g.globalAlpha = Math.min(1, shine * (.66 + .34 * sway) * (.22 + .78 * height * height));
      } else if (near && p.tone === 1) {
        // A few large flakes turn slowly on their way down.
        const angle = p.phase + t * .16 * (i % 2 ? -1 : 1), turn = Math.cos(angle) * ratio, lean = Math.sin(angle) * ratio;
        size = 11 + p.size * 3; g.globalAlpha = strength * .5;
        g.setTransform(turn, lean, -lean, turn, x * ratio, y * ratio);
        stamp(g, flakeSprite(), 0, 0, size, size * ratio);
        g.setTransform(ratio, 0, 0, ratio, 0, 0);
        continue;
      } else {
        image = near ? snowSprite() : glowSprite('#ffffff'); size = near ? 7 + p.size * 4 : 3 + p.depth * p.depth * 8;
        g.globalAlpha = Math.min(1, near ? strength * .22 : shine * (.9 + .1 * sway));
      }
      stamp(g, image, x, y, size, size * ratio);
    }
  }
  // The light of candles that stand below the panel.
  candleLight(strength) {
    this.light.style.setProperty('--light', (strength * (.84 + .1 * Math.sin(seconds * .53) + .06 * Math.sin(seconds * .87 + 1.7))).toFixed(3));
  }
  // The flames painted in the picture flicker: slow breathing with small quick movements on top.
  flames() {
    const skin = this.host.querySelector(':scope > .console-skin');
    if (!skin || document.body.dataset.background !== 'theme') return;
    const { context: g, w, h, ratio } = this, tall = skin.dataset.shape === 'tall', art = pictures[tall ? 'tall' : 'wide'];
    const scale = Math.max(w / art.width, h / art.height), left = (w - art.width * scale) / 2, top = art.top ?? h - art.height * scale;
    art.flames.forEach(([fx, fy], i) => {
      const light = .74 + .13 * Math.sin(seconds * 1.3 + i * 2.1) + .08 * Math.sin(seconds * 7.3 + i * 4) + .05 * Math.sin(seconds * 11.9 + i);
      const x = left + fx * art.width * scale, y = top + fy * art.height * scale, r = 768 * scale * .24;
      g.globalAlpha = light; stamp(g, flameSprite(), x, y, r * 2, r * 2 * ratio);
    });
  }
  // Small lights on a string below the header. Each one brightens and dims in its own time.
  fairyLights(strength) {
    const { context: g, w, ratio, host } = this, top = host.querySelector(':scope > .console-panel-header,:scope > .empty-panel-header')?.offsetHeight || 0;
    const arcs = Math.max(2, Math.round(w / 130)), arc = w / arcs, perArc = 5;
    g.globalAlpha = 1; g.strokeStyle = '#ffffff29'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, top + 2);
    for (let i = 0; i < arcs; i++) g.quadraticCurveTo((i + .5) * arc, top + 34, (i + 1) * arc, top + 2);
    g.stroke();
    for (let i = 0; i < arcs * perArc; i++) {
      // The same curve as the wire, with the bulb just below it.
      const part = (i % perArc + .5) / perArc, x = (Math.floor(i / perArc) + part) * arc, y = top + 5 + 64 * part * (1 - part);
      const seed = i * 2.4, light = .62 + .25 * Math.sin(seconds * (.5 + i % 7 * .09) + seed) + .13 * Math.sin(seconds * (.83 + i % 5 * .07) + seed * 1.7);
      const image = glowSprite(bulbs[i % 4]);
      g.globalAlpha = Math.min(1, strength * light * .62); stamp(g, image, x, y, 30, 30 * ratio);
      g.globalAlpha = Math.min(1, strength * (.4 + .6 * light)); stamp(g, image, x, y, 6, 6 * ratio);
    }
  }
}

function paused() {
  const body = document.body.dataset;
  return !level || !moving || document.hidden || body.ambient === 'off' || body.visualPaused === 'true' || reducedMotion.matches || !!document.querySelector('dialog[open]');
}
function drawAll(dt) {
  const shown = [...panels.values()].filter(sky => sky?.visible);
  for (const sky of shown) sky.measure();
  const wanted = shown.reduce((sum, sky) => sum + sky.wanted, 0);
  for (const sky of shown) {
    sky.due += dt;
    // Behind the consoles only the gaps between them show this sky, so four pictures a second are enough.
    if (dt && sky.host.id === 'consoles-page' && sky.due < .24) continue;
    sky.draw(sky.due, Math.min(1, budget / Math.max(1, wanted))); sky.due = 0;
  }
  return shown.length;
}
function tick(now) {
  frame = 0;
  if (paused()) return;
  if (now - last < 42) { frame = requestAnimationFrame(tick); return; }
  const dt = Math.min(.1, (now - last) / 1000);
  last = now; seconds += dt;
  // Showing a page again starts the clock again.
  if (!drawAll(dt)) return;
  // The loop sleeps until the next picture is due, instead of waking the page for every frame of the screen.
  timer = setTimeout(() => { timer = 0; frame = requestAnimationFrame(tick); }, 38);
}
function wake() { if (!frame && !timer && !paused() && [...panels.values()].some(Boolean)) { last = performance.now(); frame = requestAnimationFrame(tick); } }

/** Gives a panel its Christmas sky, or its shared one back. True when that changed something. */
function sync(host) {
  if (!host.isConnected) return panels.delete(host) && false;
  const sky = panels.get(host), wanted = effectsOn() || themeOf(host) === 'christmas';
  if (wanted === !!sky) return false;
  sky?.remove();
  panels.set(host, wanted ? new FestiveSky(host, host.querySelector(':scope > .panel-sky')) : null);
  return true;
}
const syncAll = () => [...panels.keys()].filter(sync).length > 0;
export function mountFestiveSky(host) {
  if (host.id === 'sidebar') return; // the title bar shows no sky
  if (!panels.has(host)) panels.set(host, null);
  if (sync(host)) requestAnimationFrame(refreshFestiveSky);
  wake();
}
export function refreshFestiveSky() { if (level) drawAll(0); wake(); }
export function setFestiveLevel(next, motion) {
  if (next === level && motion === moving) return;
  level = next; moving = motion; refreshFestiveSky();
}
/** Calls back when panels change between the shared sky and this one. */
export function watchFestiveSky(changed) {
  const looks = ['data-shape', 'data-festive', 'data-background'];
  new MutationObserver(records => {
    const swapped = syncAll();
    if (swapped) changed();
    // A sky that stands still has to be drawn again for its new surroundings.
    if (swapped || records.some(record => looks.includes(record.attributeName))) refreshFestiveSky(); else wake();
  }).observe(document.body, { attributes: true, subtree: true, attributeFilter: ['open', 'data-ambient', 'data-visual-paused', 'data-frame', ...looks] });
  document.addEventListener('visibilitychange', wake);
  reducedMotion.addEventListener('change', wake);
  addEventListener('resize', refreshFestiveSky);
}
