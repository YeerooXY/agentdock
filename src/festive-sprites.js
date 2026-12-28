// The small pictures of the Christmas sky, each drawn once.
const sprites = new Map();
function sprite(name, size, paint) {
  if (!sprites.has(name)) {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
    paint(canvas.getContext('2d'), size); sprites.set(name, canvas);
  }
  return sprites.get(name);
}
function disc(g, size, stops) {
  const fill = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [at, color] of stops) fill.addColorStop(at, color);
  g.fillStyle = fill; g.fillRect(0, 0, size, size);
}
/** A white middle in a color that fades out so softly that no edge shows. */
export const glowSprite = color => sprite(color, 64, (g, size) =>
  disc(g, size, [[0, '#ffffff'], [.2, color], [.344, color + '57'], [.52, color + '21'], [.744, color + '09'], [1, color + '00']]));
/** Snow so close that it is out of focus. */
export const snowSprite = () => sprite('snow', 48, (g, size) =>
  disc(g, size, [[0, .9], [.3, .82], [.58, .5], [.82, .16], [1, 0]].map(([at, alpha]) => [at, `rgb(255 255 255 / ${alpha})`])));
/** The light around a flame, large and soft. */
export const flameSprite = () => sprite('flame', 128, (g, size) => disc(g, size, [[0, 'rgb(255 217 160 / .6)'], [.22, 'rgb(255 138 58 / .26)'], [1, 'rgb(255 138 58 / 0)']]));
export const flakeSprite = () => sprite('flake', 96, (g, size) => {
  g.translate(size / 2, size / 2); g.strokeStyle = '#ffffff'; g.lineWidth = 4.5; g.lineCap = 'round';
  for (let arm = 0; arm < 6; arm++) {
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, 42);
    for (const [from, side] of [[17, 11], [29, 8]]) { g.moveTo(-side, from + side); g.lineTo(0, from); g.lineTo(side, from + side); }
    g.stroke(); g.rotate(Math.PI / 3);
  }
});
