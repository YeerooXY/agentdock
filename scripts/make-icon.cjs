'use strict';
// Draws Paddock's icon, the letters "Pa", for every place that shows it: the tile of Windows, macOS, Linux and older
// Android versions, and the layers that Android cuts to the shape of its home screen. Only the tile has a frame,
// because Android would cut it off.
const { chromium } = require('playwright');
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..'), res = path.join(root, 'mobile/android/app/src/main/res');
const android = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
const icoSizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];

// The letters in units of the tile, 256 wide. Their middle is at 126.5, 130.
const LETTERS = ['M70 192V76h34a29 29 0 0 1 0 58H70', 'M183 159a25 25 0 1 1 -50 0a25 25 0 1 1 50 0', 'M183 126v66'], STROKE = 21;
const INK = { x1: 60, y1: 70, x2: 200, y2: 196, from: '#a9c8ff', to: '#f6a8e0' }, NIGHT = { from: '#1f1a38', to: '#0b0916' };
const tile = small => {
  const [inset, width] = small ? [15.5, 11] : [13.5, 7], side = 256 - 2 * inset;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs>
    <radialGradient id="pd-night" cx=".5" cy=".42" r=".75"><stop offset="0" stop-color="${NIGHT.from}"/><stop offset="1" stop-color="${NIGHT.to}"/></radialGradient>
    <linearGradient id="pd-edge" x1="10" y1="10" x2="246" y2="246" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#89b4ff"/><stop offset="1" stop-color="#f19cda"/></linearGradient>
    <linearGradient id="pd-ink" x1="${INK.x1}" y1="${INK.y1}" x2="${INK.x2}" y2="${INK.y2}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${INK.from}"/><stop offset="1" stop-color="${INK.to}"/></linearGradient>
  </defs>
  <rect x="10" y="10" width="236" height="236" rx="53" fill="url(#pd-night)"/>
  <rect x="${inset}" y="${inset}" width="${side}" height="${side}" rx="${63 - inset}" fill="none" stroke="url(#pd-edge)" stroke-width="${width}"/>
  <path transform="translate(128 128) scale(.955) translate(-128 -130)" d="${LETTERS.join(' ')}" fill="none" stroke="url(#pd-ink)" stroke-width="${STROKE}" stroke-linejoin="round"/>
</svg>
`;
};

const gradient = (attribute, type, points, from, to) => `<aapt:attr name="android:${attribute}"><gradient android:type="${type}" ${points} android:startColor="${from}" android:endColor="${to}"/></aapt:attr>`;
const vector = (side, body) => `<?xml version="1.0" encoding="utf-8"?>
<!-- Written by scripts/make-icon.cjs. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android" xmlns:aapt="http://schemas.android.com/aapt" android:width="${side}dp" android:height="${side}dp" android:viewportWidth="${side}" android:viewportHeight="${side}">
${body}
</vector>
`;
/** The letters in the middle of a square, in one color or in their own. */
const letters = (side, scale, color) => vector(side, `    <group android:scaleX="${scale}" android:scaleY="${scale}" android:translateX="${(side / 2 - 126.5 * scale).toFixed(3)}" android:translateY="${(side / 2 - 130 * scale).toFixed(3)}">
${LETTERS.map(d => `        <path android:pathData="${d}" android:strokeWidth="${STROKE}" android:strokeLineJoin="round"${color ? ` android:strokeColor="${color}"/>`
    : `>${gradient('strokeColor', 'linear', `android:startX="${INK.x1}" android:startY="${INK.y1}" android:endX="${INK.x2}" android:endY="${INK.y2}"`, INK.from, INK.to)}</path>`}`).join('\n')}
    </group>`);
const layers = {
  // Android shows the middle 72 of 108 units, in a circle on many phones.
  'drawable/ic_launcher_background.xml': vector(108, `    <path android:pathData="M0 0h108v108h-108z">${gradient('fillColor', 'radial', 'android:centerX="54" android:centerY="45.4" android:gradientRadius="81"', NIGHT.from, NIGHT.to)}</path>`),
  'drawable/ic_launcher_foreground.xml': letters(108, .304),
  'drawable/ic_launcher_monochrome.xml': letters(108, .304, '#ffffff'),
  'drawable/ic_notification.xml': letters(24, .158, '#ffffff'),
  'mipmap-anydpi-v26/ic_launcher.xml': `<?xml version="1.0" encoding="utf-8"?>
<!-- Written by scripts/make-icon.cjs. -->
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/ic_launcher_background"/>
    <foreground android:drawable="@drawable/ic_launcher_foreground"/>
    <monochrome android:drawable="@drawable/ic_launcher_monochrome"/>
</adaptive-icon>
`
};

(async () => {
  const browser = await chromium.launch(), png = {};
  for (const size of new Set([...icoSizes, ...Object.values(android), 1024])) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    // A thicker frame keeps the smallest tiles clear.
    await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block}</style>${tile(size < 40).replace('<svg ', `<svg width="${size}" height="${size}" `)}`);
    png[size] = await page.screenshot({ omitBackground: true }); await page.close();
  }
  await browser.close();
  fs.writeFileSync(path.join(root, 'assets/icon.svg'), tile(false));
  fs.writeFileSync(path.join(root, 'assets/icon.png'), png[256]);
  fs.writeFileSync(path.join(root, 'assets/icon-1024.png'), png[1024]);
  for (const [density, size] of Object.entries(android)) fs.writeFileSync(path.join(res, `mipmap-${density}/ic_launcher.png`), png[size]);
  for (const [file, text] of Object.entries(layers)) { fs.mkdirSync(path.dirname(path.join(res, file)), { recursive: true }); fs.writeFileSync(path.join(res, file), text); }
  const header = Buffer.alloc(6 + 16 * icoSizes.length); header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(icoSizes.length, 4);
  let offset = header.length;
  icoSizes.forEach((size, i) => {
    const at = 6 + 16 * i, data = png[size];
    header.writeUInt8(size % 256, at); header.writeUInt8(size % 256, at + 1); header.writeUInt16LE(1, at + 4); header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(data.length, at + 8); header.writeUInt32LE(offset, at + 12); offset += data.length;
  });
  fs.writeFileSync(path.join(root, 'assets/icon.ico'), Buffer.concat([header, ...icoSizes.map(size => png[size])]));
  console.log('Wrote the icon for Windows, macOS, Linux and Android.');
})().catch(error => { console.error(error); process.exit(1); });
