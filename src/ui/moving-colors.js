// The colors that move by themselves: RGB, on single consoles or the whole window, and Spectrum.
// An animation of inherited colors in CSS makes the browser go through every element below it for each picture of the
// screen, 144 times a second on a fast one. This changes them as often as an eye needs, and only where they show.
const RGB = { names: ['--rgb-blue', '--rgb-pink'], duration: 12000, every: 83,
  colors: [['#ff7895', '#80bfff'], ['#ffbd80', '#b79bff'], ['#e6ff85', '#ff8fe3'], ['#85ffb1', '#ff7895'], ['#80dfff', '#ffbd80'], ['#b79bff', '#85ffb1']] };
const SPECTRUM = { names: ['--spec-a', '--spec-b'], duration: 10000, every: 42,
  colors: [['#ff577f', '#ffb35c'], ['#ffcd56', '#9dff6a'], ['#45ed98', '#33e0ff'], ['#00e5ff', '#5b8cff'], ['#8f7bff', '#d466ff'], ['#ff5db4', '#ff577f']] };
const REST = 500;

/** What a cycle looks like after this part of its way round, from 0 to 1. */
export function colorsAt({ names, colors }, turn) {
  const place = turn * colors.length, from = Math.floor(place), part = place - from;
  const channel = (color, at) => parseInt(color.slice(at, at + 2), 16);
  return Object.fromEntries(names.map((name, i) => {
    const [a, b] = [colors[from % colors.length][i], colors[(from + 1) % colors.length][i]];
    return [name, `rgb(${[1, 3, 5].map(at => Math.round(channel(a, at) * (1 - part) + channel(b, at) * part)).join(', ')})`];
  }));
}

export function movingColors() {
  const body = document.body, reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => document.hidden || reduced.matches || body.dataset.ambient === 'off' || body.dataset.windowIdle === 'true' || !!document.querySelector('dialog[open]');
  let painted = [], turn = 0, last = null;

  // Returns the time until the next change, or nothing when no color moves.
  function step() {
    const cycle = body.dataset.lighting === 'spectrum' ? SPECTRUM : RGB;
    const nodes = cycle === SPECTRUM || body.dataset.trim === 'gamer' ? [body]
      : [...document.querySelectorAll('[data-frame=gamer]')].filter(node => node.checkVisibility({ visibilityProperty: true }));
    for (const node of painted) if (!nodes.includes(node)) {
      delete node.dataset.colorsMove;
      for (const name of ['--chroma-turn', ...RGB.names, ...SPECTRUM.names]) node.style.removeProperty(name);
    }
    painted = nodes;
    if (!nodes.length) turn = 0;
    if (!nodes.length || still()) { last = null; return 0; }
    const now = performance.now(), speed = cycle === SPECTRUM ? Number(getComputedStyle(body).getPropertyValue('--light-speed')) || 1 : 1;
    if (last !== null) turn = (turn + Math.min(now - last, REST) / (cycle.duration * speed)) % 1;
    last = now;
    const values = { ...colorsAt(cycle, turn), ...(cycle === RGB && { '--chroma-turn': `${(turn * 360).toFixed(1)}deg` }) };
    for (const node of nodes) {
      node.dataset.colorsMove = '';
      for (const [name, value] of Object.entries(values)) node.style.setProperty(name, value);
    }
    return cycle.every;
  }
  function run() {
    const every = step();
    if (!every) return setTimeout(run, REST);
    // On a slow PC a picture with new colors takes long. They change less often there, so the consoles get the time.
    requestAnimationFrame(start => setTimeout(() => setTimeout(run, Math.max(every, (performance.now() - start) * 8))));
  }
  run();
}
export const cycles = { RGB, SPECTRUM };
