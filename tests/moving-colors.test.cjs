'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const load = import('../src/ui/moving-colors.js');

test('moving colors go round without a jump and pass through each of their pairs', async () => {
  const { cycles, colorsAt } = await load;
  for (const cycle of Object.values(cycles)) {
    const [a, b] = cycle.names, rgb = color => color.match(/\d+/g).map(Number), hex = color => [1, 3, 5].map(at => parseInt(color.slice(at, at + 2), 16));
    cycle.colors.forEach((pair, i) => {
      const shown = colorsAt(cycle, i / cycle.colors.length + 1e-9);
      assert.deepEqual([rgb(shown[a]), rgb(shown[b])], pair.map(hex));
    });
    assert.deepEqual(colorsAt(cycle, .999999), colorsAt(cycle, 0), 'the end meets the start');
    const steps = Math.round(cycle.duration / cycle.every);
    for (let i = 0; i < steps; i++) {
      const now = colorsAt(cycle, i / steps), next = colorsAt(cycle, (i + 1) % steps / steps);
      for (const name of cycle.names) rgb(now[name]).forEach((value, at) => assert.ok(Math.abs(value - rgb(next[name])[at]) <= 9, `${name} at ${i} of ${steps}`));
    }
  }
});
