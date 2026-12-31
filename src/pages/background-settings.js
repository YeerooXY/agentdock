// Settings, Appearance, Background: what lies behind the consoles, everything
// that can be changed about a picture of one's own, and the sky in front of it.
import { escapeHtml as escape } from '../html-escape.js';
import { suitedLook } from '../../electron/own-picture.mjs';
import { canvasOf, develop, jpegOf, openPicture } from '../own-picture.js';
import { consoleTheme, starLevels } from '../console-themes.js';
import { starLevel } from '../ui/theme-sync.js';
import { busyMarkup } from '../ui/busy.js';
import { icon } from '../ui/icons.js';

const sliders = [['light', 'Brightness', 10, 150], ['contrast', 'Contrast', 50, 150], ['color', 'Color', 0, 200], ['blur', 'Blur', 0, 100]];
// What the sky of a theme has instead of stars.
const SKIES = { snow: 'Snow', embers: 'Embers', data: 'Falling data', candle: 'Gold dust' };
const steps = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] };
const percent = value => `${Math.round(value * 100)}%`;
/** Where the thumb stands, from 0 to 1. The filled part of the track ends there. */
const place = (value, least, most) => `--at:${(value - least) / (most - least)}`;

const LONGEST = 3840;
/** The chosen file as the picture that Paddock keeps, at most 4K wide or high. */
function keepable(picture) {
  const scale = Math.min(1, LONGEST / Math.max(picture.width, picture.height));
  const [canvas, g] = canvasOf(picture.width * scale, picture.height * scale);
  // Transparent parts become black instead of whatever a JPEG makes of them.
  g.fillStyle = '#000'; g.fillRect(0, 0, canvas.width, canvas.height); g.imageSmoothingQuality = 'high';
  g.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas;
}
/** A copy so small that its pixels tell how light and strong the picture is. */
function samplePixels(picture) {
  const [, g] = canvasOf(32, 32);
  g.imageSmoothingQuality = 'high'; g.drawImage(picture, 0, 0, 32, 32);
  return g.getImageData(0, 0, 32, 32).data;
}
/** Where the whole picture lies so that it fills a box. */
function cover(look, width, height) {
  const scale = Math.max(width / look.width, height / look.height), w = look.width * scale, h = look.height * scale;
  return { x: (width - w) * look.x, y: (height - h) * look.y, w, h };
}

export function backgroundSettings({ getState, call, toast, wallpaper, renderPage }) {
  const stage = () => document.querySelector('#picture-stage');
  const chooser = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/avif,image/gif,image/bmp' });
  // A change is shown from the draft until it is saved.
  let draft = null, busy = false, error = '', canvas = null, queued = 0, saving = 0;
  const look = () => draft || getState().settings.ownPicture, usable = () => look() && !wallpaper.error;

  /** What is done with the picture itself, beside the choice of the background. */
  const tools = () => `<div class="picture-tools"><button type="button" class="subtle" id="picture-choose" ${busyMarkup(busy)}>${icon('image')}Change picture</button><button type="button" class="subtle" data-picture="remove" ${busyMarkup(busy)}>${icon('trash')}Remove picture</button></div>`;
  function editor() {
    const picture = look(), message = `<p class="form-error" role="alert">${escape(error || wallpaper.error)}</p>`, spinner = busy ? '<span class="spinner" aria-hidden="true"></span>' : '';
    if (!usable()) return `<div class="picture-empty">${message}<button type="button" class="primary" id="picture-choose" ${busyMarkup(busy)}>${icon('image')}Choose a picture</button>${spinner}</div>`;
    const movable = Math.abs(picture.width / picture.height - innerWidth / innerHeight) > .01, moved = picture.x !== .5 || picture.y !== .5;
    return `<div class="picture-editor">
      <div class="picture-stage" id="picture-stage" style="--window:${innerWidth / innerHeight}" ${movable ? 'tabindex="0" role="application" aria-describedby="picture-hint"' : 'role="img"'} aria-label="Your picture behind the consoles">
        <div class="picture-consoles" aria-hidden="true"><span><pre>&gt; Do all the checks pass?\n\n  Yes, all 24 of them.</pre></span><span></span><span></span><span></span></div>${movable && !moved ? '<span class="picture-drag" aria-hidden="true">Drag to move</span>' : ''}${spinner}
      </div>
      <div class="picture-controls">${message}
        <div class="picture-head"><h3>Adjust</h3><button type="button" class="primary" data-picture="auto" ${busyMarkup(busy)}>${icon('wand')}Auto</button></div>
        ${sliders.map(([key, name, least, most]) => `<label class="star-scale">${name} <output>${percent(picture[key])}</output><input type="range" min="${least}" max="${most}" step="5" value="${Math.round(picture[key] * 100)}" style="${place(picture[key] * 100, least, most)}" data-look="${key}" aria-valuetext="${percent(picture[key])}"></label>`).join('')}
        ${movable ? '<p class="sr-only" id="picture-hint">Drag the picture or use the arrow keys to choose the part you see.</p>' : ''}
      </div>
    </div>`;
  }
  function render() {
    const { settings } = getState(), stars = starLevel(settings), background = settings.background || 'theme';
    const choice = (value, name) => `<label><input type="radio" name="background" data-setting="background" value="${value}" ${background === value ? 'checked' : ''}><span>${name}</span></label>`;
    const toggle = (key, name, detail, on) => `<label class="toggle-row"><span><strong>${name}</strong><small>${detail}</small></span><input type="checkbox" data-setting="${key}" ${on ? 'checked' : ''}></label>`;
    return `<section class="surface background-settings"><h2>Background</h2>
    <div class="background-choice"><fieldset class="chooser-segments"><legend class="sr-only">Background</legend>${choice('theme', 'Theme')}${choice('own', 'My picture')}${choice('none', 'None')}</fieldset>${background === 'own' && usable() ? tools() : ''}</div>
    ${background === 'own' ? editor() : ''}
    <label class="star-scale">${settings.festiveEffects ? 'Snow' : SKIES[consoleTheme(settings.trimStyle).sky] || 'Stars'} <output id="star-level-name">${starLevels[stars]}</output><input type="range" min="0" max="4" step="1" value="${stars}" style="${place(stars, 0, 4)}" data-setting="starDensity" aria-valuetext="${starLevels[stars]}"></label>
    ${toggle('festiveEffects', 'Christmas effects', 'Snow and fairy lights on every theme.', settings.festiveEffects)}
    ${toggle('ambientMotion', 'Ambient motion', 'Drifting stars, shooting stars and lighting effects.', settings.ambientMotion !== false)}
  </section>`;
  }
  // The picture is drawn into a canvas of its own, which stays in place while the page updates around it.
  function mount() {
    const box = stage();
    if (!box) { canvas = null; return; }
    if (!box.contains(canvas)) {
      canvas = document.createElement('canvas'); canvas.dataset.patchKeep = ''; canvas.setAttribute('aria-hidden', 'true');
      box.prepend(canvas);
    }
    paint();
  }
  function paint() {
    if (queued) return;
    queued = requestAnimationFrame(async () => {
      queued = 0;
      const target = canvas, picture = look();
      const source = target && picture && await wallpaper.open(picture).catch(() => null);
      if (!source || target !== canvas || !target.isConnected) return;
      const now = look() || picture, ratio = devicePixelRatio || 1, width = target.clientWidth * ratio, height = target.clientHeight * ratio;
      const drawn = develop(source, now, width, height, cover(now, width, height));
      target.width = drawn.width; target.height = drawn.height;
      const g = target.getContext('2d');
      g.drawImage(drawn, 0, 0);
      // The gaps between consoles are darker, as own-picture.css makes them.
      g.scale(ratio, ratio); g.beginPath(); g.rect(0, 0, target.clientWidth, target.clientHeight);
      for (const box of document.querySelectorAll('.picture-consoles span')) g.roundRect(box.offsetLeft, box.offsetTop, box.offsetWidth, box.offsetHeight, 8);
      g.fillStyle = 'rgb(3 4 8 / .5)'; g.fill('evenodd');
    });
  }
  function change(part) { draft = { ...look(), ...part }; paint(); }
  async function save() {
    clearTimeout(saving);
    const sent = draft;
    if (!sent) return;
    try { await call('settings', { ownPicture: sent }); if (draft === sent) draft = null; }
    catch (problem) { draft = null; toast(problem.message, true); renderPage(); }
  }
  function move(right, down) {
    const { clientWidth: width, clientHeight: height } = stage(), now = look(), shown = cover(now, width, height);
    const moved = (at, by, room) => room > -1 ? at : Math.min(1, Math.max(0, at + by / room));
    stage().querySelector('.picture-drag')?.remove();
    change({ x: moved(now.x, right, width - shown.w), y: moved(now.y, down, height - shown.h) });
  }
  async function run(work) {
    if (busy) return;
    busy = true; error = ''; renderPage();
    try { await work(); } catch (problem) { error = problem.message; }
    busy = false; renderPage();
  }
  async function add(file) {
    const picture = await openPicture(file), kept = keepable(picture);
    picture.close();
    const bytes = new Uint8Array(await (await jpegOf(kept)).arrayBuffer());
    draft = null;
    await call('background.add', { bytes, look: { width: kept.width, height: kept.height, ...suitedLook(samplePixels(kept)) } });
  }
  async function suit() {
    const suited = suitedLook(samplePixels(await wallpaper.open(look())));
    draft = null;
    await call('settings', { ownPicture: suited });
  }
  chooser.addEventListener('change', () => {
    const [file] = chooser.files;
    chooser.value = '';
    if (file) run(() => add(file));
  });
  wallpaper.onChange(() => { if (document.querySelector('.background-settings')) renderPage(); });

  document.addEventListener('input', event => {
    const { look: key } = event.target.dataset, { type, value: now, min, max } = event.target;
    if (type === 'range') event.target.style = place(now, min, max);
    if (!key) return;
    const value = Number(event.target.value) / 100;
    event.target.previousElementSibling.textContent = percent(value); event.target.setAttribute('aria-valuetext', percent(value));
    change({ [key]: value });
  });
  document.addEventListener('change', event => { if (event.target.dataset.look) save(); });
  document.addEventListener('keydown', event => {
    const step = event.target.id === 'picture-stage' && steps[event.key];
    if (!step) return;
    event.preventDefault(); move(...step);
    clearTimeout(saving); saving = setTimeout(save, 300);
  });
  document.addEventListener('pointerdown', event => {
    const box = event.button === 0 && event.target.closest?.('#picture-stage[tabindex]');
    if (!box) return;
    let { clientX: x, clientY: y } = event;
    const drag = now => { move(now.clientX - x, now.clientY - y); x = now.clientX; y = now.clientY; };
    const end = () => { box.removeEventListener('pointermove', drag); box.removeEventListener('lostpointercapture', end); save(); };
    box.setPointerCapture(event.pointerId);
    box.addEventListener('pointermove', drag); box.addEventListener('lostpointercapture', end);
  });
  document.addEventListener('click', event => {
    // Choosing "My picture" with the mouse opens the files at once. The arrow keys only select it.
    const own = event.detail && !look() && event.target.closest?.('.background-settings label')?.querySelector('[name=background][value=own]');
    if (own) chooser.click();
  });
  addEventListener('resize', () => { const box = stage(); if (box) { box.style.setProperty('--window', innerWidth / innerHeight); paint(); } });

  function click(button) {
    const action = button.id === 'picture-choose' ? 'choose' : button.dataset.picture;
    if (!action) return false;
    if (action === 'choose') chooser.click();
    if (action === 'auto') run(suit);
    if (action === 'remove') run(async () => {
      draft = null; await call('background.remove');
      document.querySelector('[name=background][value=theme]')?.focus({ preventScroll: true });
    });
    return true;
  }
  return { render, mount, click };
}
