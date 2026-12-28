// Opens a picture of the person's own and draws it with its settings.
export const openPicture = blob => createImageBitmap(blob).catch(() => { throw new Error('This picture could not be opened. Save it as a JPG or PNG and choose it again.'); });

export function canvasOf(width, height) {
  const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(width)); canvas.height = Math.max(1, Math.round(height));
  return [canvas, canvas.getContext('2d')];
}
export const jpegOf = (canvas, quality = .92) => new Promise((resolve, reject) =>
  canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('This picture is too large for this PC. Choose a smaller one.')), 'image/jpeg', quality));

/** Draws the picture into a box with all its settings. A full blur is one
    fiftieth of the width of the window, whatever the size of the box. */
export function develop(picture, look, width, height, place = { x: 0, y: 0, w: width, h: height }, screenWidth = width) {
  const blur = look.blur * screenWidth / 50, [canvas, g] = canvasOf(width, height);
  g.imageSmoothingQuality = 'high';
  const filter = `saturate(${look.color}) contrast(${look.contrast}) brightness(${look.light})`;
  if (blur < .5) { g.filter = filter; g.drawImage(picture, place.x, place.y, place.w, place.h); return canvas; }
  // Blurring mixes in what lies outside. A slightly larger copy lies there, so the edges stay as bright as the rest.
  const edge = Math.ceil(blur * 3), [under, u] = canvasOf(width + edge * 2, height + edge * 2);
  u.drawImage(picture, place.x, place.y, place.w + edge * 2, place.h + edge * 2);
  u.drawImage(picture, place.x + edge, place.y + edge, place.w, place.h);
  g.filter = `${filter} blur(${blur}px)`; g.drawImage(under, -edge, -edge);
  return canvas;
}
