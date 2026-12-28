// Christmas: candle light comes up from below until the whole console is lit,
// and gold dust rises in it. candle_opening.dart draws the same on the phone.
const rand = (a, b) => a + Math.random() * (b - a);
const ease = t => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

export const candle = {
  duration: 1400,
  setup: () => ({
    dust: Array.from({ length: 72 }, () => ({ x: Math.random(), reach: Math.random(), delay: rand(0, .3), size: rand(1.4, 4), warm: Math.random() < .5 })),
  }),
  draw(g, w, h, t, c, s) {
    const x = w / 2, y = h * 1.05, whole = Math.hypot(x, y), reach = whole * (.12 + 1.5 * ease(t * 1.15));
    const dark = 1 - Math.min(1, Math.max(0, (t - .5) / .5)), light = Math.sin(Math.PI * Math.pow(t, .7));
    const fill = (radius, stops) => {
      const paint = g.createRadialGradient(x, y, 0, x, y, radius);
      stops.forEach(([at, color, alpha]) => paint.addColorStop(at, `rgb(${color} / ${alpha})`));
      g.fillStyle = paint; g.fillRect(0, 0, w, h);
    };
    fill(reach, [[.45, '18 6 10', 0], [1, '18 6 10', .86 * dark]]);
    g.globalCompositeOperation = 'lighter';
    fill(reach * .9, [[0, '255 179 92', .46 * light], [.5, '255 122 46', .15 * light], [1, '255 122 46', 0]]);
    for (const p of s.dust) {
      const age = (t - p.delay) / (1 - p.delay);
      if (age <= 0) continue;
      const px = w * (.5 + (p.x - .5) * (.45 + .7 * ease(age))), py = h * 1.02 - ease(age) * h * (.2 + .75 * p.reach);
      g.globalAlpha = Math.sin(Math.PI * Math.sqrt(age)) * .95;
      g.fillStyle = p.warm ? '#ffa24d' : '#ffdc94'; g.shadowColor = '#ff8a3a'; g.shadowBlur = p.size * 3;
      g.beginPath(); g.arc(px, py, p.size / 2, 0, 7); g.fill();
    }
    g.shadowBlur = 0;
  },
};
