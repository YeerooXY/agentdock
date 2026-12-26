'use strict';
// Draws a local HTML or SVG mockup as a picture in a hidden window. The page runs in the browser
// sandbox without network, permissions or any connection to Paddock.
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { pathToFileURL, fileURLToPath } = require('node:url');
const { inside } = require('./results.cjs');
const HEIGHT = 800, MAX_HEIGHT = 3200, TIMEOUT = 15000, SETTLE = 400;
// A page is as tall as its content; an SVG fills the width in its own proportions.
const MEASURE = `(() => { const root = document.documentElement;
  if (!root.viewBox) return Math.max(root.scrollHeight, document.body ? document.body.scrollHeight : 0);
  if (!root.viewBox.baseVal?.width) root.setAttribute('viewBox', '0 0 ' + root.width.baseVal.value + ' ' + root.height.baseVal.value);
  const { width, height } = root.viewBox.baseVal;
  root.setAttribute('width', '100%'); root.setAttribute('height', '100%');
  return innerWidth * height / width; })()`;

async function drawPage({ BrowserWindow, session }, file, { width = 1280 } = {}) {
  const pageWidth = Math.max(320, Math.min(1600, Math.round(Number(width)) || 1280));
  const folder = path.dirname(file), own = session.fromPartition(`preview-${randomUUID()}`);
  own.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  own.webRequest.onBeforeRequest((details, answer) => {
    let allowed = /^(data|blob|about):/.test(details.url);
    // Pictures and styles next to the mockup load; nothing else on this PC does.
    if (details.url.startsWith('file:')) { try { allowed = inside(folder, fileURLToPath(details.url.replace(/[?#].*$/, ''))); } catch {} }
    answer({ cancel: !allowed });
  });
  const window = new BrowserWindow({ show: false, width: pageWidth, height: HEIGHT, useContentSize: true, frame: false, skipTaskbar: true, focusable: false, backgroundColor: '#ffffff',
    webPreferences: { session: own, offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  let timer;
  try {
    const contents = window.webContents;
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', event => event.preventDefault());
    contents.setAudioMuted(true);
    const work = (async () => {
      await window.loadURL(pathToFileURL(file).href);
      const height = Math.ceil(await contents.executeJavaScript(MEASURE));
      window.setContentSize(pageWidth, Math.max(200, Math.min(MAX_HEIGHT, Number(height) || HEIGHT)));
      await new Promise(resolve => setTimeout(resolve, SETTLE));
      const image = await contents.capturePage();
      if (image.isEmpty()) throw new Error('empty');
      return image.toPNG();
    })();
    work.catch(() => {});
    return await Promise.race([work, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), TIMEOUT); })]);
  } catch { throw new Error(`"${path.basename(file)}" could not be drawn. Save a PNG picture of it instead.`); }
  finally { clearTimeout(timer); window.destroy(); }
}
module.exports = { drawPage };
