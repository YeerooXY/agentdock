// The background of the window: the picture of the theme, the person's own, or
// none. own-picture.css places it behind the consoles and pages.
import { develop, jpegOf, openPicture } from '../own-picture.js';

const screenSize = () => [screen.width, screen.height].map(side => Math.round(side * (devicePixelRatio || 1)));
const drawnFrom = ({ file, light, contrast, color, blur }) => [file, light, contrast, color, blur, ...screenSize()].join();

export function wallpaper({ call }) {
  let settings = {}, opened = null, closing = 0, drawn = '', url = '', wanted = null, working = false, error = '';
  const listeners = new Set();
  const own = settings => settings.background === 'own' ? settings.ownPicture || null : null;

  function close() {
    opened?.picture.then(picture => picture.close(), () => {});
    opened = null;
  }
  /** The saved picture. It stays open for two minutes, so that further changes are quick. */
  function open(look) {
    if (opened?.file !== look.file) {
      close();
      const read = call('background.read').then(bytes => openPicture(new Blob([bytes], { type: 'image/jpeg' })));
      opened = { file: look.file, picture: read.catch(() => { throw new Error('Your picture could not be opened. Choose it again.'); }) };
    }
    clearTimeout(closing); closing = setTimeout(close, 120_000);
    return opened.picture;
  }
  // The picture is drawn once in the size of the screen. Moving its visible part or the window only changes styles.
  async function draw(look) {
    const picture = await open(look), [width, height] = screenSize();
    const scale = Math.min(1, Math.max(width / look.width, height / look.height));
    const canvas = develop(picture, look, look.width * scale, look.height * scale, undefined, width);
    return URL.createObjectURL(await jpegOf(canvas, .95));
  }
  /** Shows a finished drawing and lets go of the one before it. */
  function replace(next) {
    const old = url;
    url = next;
    document.body.style.setProperty('--own-picture', url ? `url("${url}")` : 'none');
    // Styles may still paint the old one in this frame.
    if (old) setTimeout(() => URL.revokeObjectURL(old), 1000);
  }
  async function work() {
    if (working || !wanted || drawnFrom(wanted) === drawn) return;
    working = true;
    while (wanted && drawnFrom(wanted) !== drawn) {
      const look = wanted, name = drawnFrom(look);
      let next = '';
      try { next = await draw(look); error = ''; }
      catch (problem) { close(); error = problem.message; }
      drawn = name; replace(next); show();
    }
    working = false;
    listeners.forEach(listener => listener());
  }
  function show() {
    const look = own(settings), body = document.body;
    if (look) for (const [name, value] of [['aspect', look.width / look.height], ['x', look.x], ['y', look.y]]) body.style.setProperty(`--own-${name}`, value);
    const background = settings.background === 'none' ? 'none' : look && !error ? 'own' : 'theme';
    if (body.dataset.background !== background) body.dataset.background = background;
  }
  return {
    apply(next) {
      settings = next; wanted = own(next); show();
      if (!next.ownPicture && drawn) { close(); drawn = error = ''; replace(''); }
      work();
    },
    open, get error() { return own(settings) ? error : ''; },
    onChange(listener) { listeners.add(listener); },
  };
}
