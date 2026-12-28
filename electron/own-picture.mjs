// How a picture of the person's own is shown as the background. 1 leaves light,
// contrast and color as they are. mobile/lib/features/appearance/own_picture.dart
// follows the same rules on the phone.
export const lookRanges = { light: [.1, 1.5], contrast: [.5, 1.5], color: [0, 2], blur: [0, 1], x: [0, 1], y: [0, 1] };
const plainLook = { light: .5, contrast: 1, color: 1, blur: 0, x: .5, y: .5 };

/** The saved form of a picture, or null when there is none to show. */
export function normalizeOwnPicture(value) {
  if (!value || typeof value !== 'object' || !/^[\w-]+\.jpg$/.test(value.file)) return null;
  const { file, width, height } = value;
  if (![width, height].every(side => Number.isInteger(side) && side > 0 && side <= 10_000)) return null;
  const look = Object.fromEntries(Object.entries(lookRanges).map(([key, [least, most]]) =>
    [key, Number.isFinite(value[key]) ? Math.min(most, Math.max(least, value[key])) : plainLook[key]]));
  return { file, width, height, ...look };
}

/** What suits a picture: light text stays readable on it, a flat picture gets
    more contrast and a dull one more color. `pixels` are a small copy of it with
    four bytes each. */
export function suitedLook(pixels) {
  const lights = [];
  let strength = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const [r, g, b] = pixels.subarray(i, i + 3);
    lights.push((.2126 * r + .7152 * g + .0722 * b) / 255);
    strength += (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  }
  if (!lights.length) return {};
  lights.sort((a, b) => a - b);
  strength /= lights.length;
  const between = (value, least, most) => Math.min(most, Math.max(least, value));
  const step = value => Math.round(value * 20) / 20;
  const dark = lights[Math.floor(lights.length * .1)], bright = lights[Math.floor(lights.length * .9)];
  const contrast = step(between(.55 / Math.max(.01, bright - dark), 1, 1.25));
  const shown = .5 + (bright - .5) * contrast;
  return {
    light: shown <= .3 ? 1 : step(.3 / shown),
    contrast,
    // A grey picture stays grey.
    color: strength < .04 ? 1 : step(between(.3 / strength, 1, 1.3)),
  };
}
