'use strict';
// How much RAM the model of Strata may take on different PCs, and the speed to expect.
const test = require('node:test'), assert = require('node:assert/strict');
const { memoryChoice, memoryOptions, nearest } = require('../electron/local-memory.cjs');

const measured = { weights: 33, card: 15.9, total: 61.6 };
const speed = ({ steps }, gb) => steps.find(([amount]) => amount === gb)[1];

test('the estimate is close to what was measured, and more RAM is never slower', () => {
  const choice = memoryChoice({ ...measured, free: 35 });
  // The averages of 30 and 31 December 2026.
  for (const [gb, real] of [[12, 41], [16, 47], [20, 65], [22, 70], [26, 92]]) assert.ok(Math.abs(speed(choice, gb) / real - 1) < .1, `${gb} GB: ${speed(choice, gb)}`);
  for (const pc of [measured, { weights: 71.7, card: 24, total: 127 }, { weights: 33, card: 0, total: 61.6 }, { weights: 24, card: 47.5, total: 127 }]) {
    const { steps } = memoryChoice({ ...pc, free: 30 }), speeds = steps.map(([, value]) => value);
    assert.deepEqual(speeds, speeds.toSorted((a, b) => a - b), JSON.stringify(pc)); assert.ok(speeds[0] > 0);
    assert.ok(steps.every(([gb], index) => gb === 12 + 2 * index && gb <= pc.total - 4), 'the PC keeps some memory whatever is chosen');
  }
  assert.ok(speed(memoryChoice({ weights: 66, card: 15.9, total: 127, free: 90 }), 24) < speed(choice, 24) / 2, 'a model twice as large');
  assert.ok(Math.abs(speed(memoryChoice({ ...measured, free: 35, pace: .5 }), 24) - speed(choice, 24) / 2) < 1, 'a PC that is half as fast');
});

test('it only offers what helps, and starts with what is free', () => {
  assert.equal(memoryChoice({ ...measured, free: 55 }).steps.at(-1)[0], 34, 'everything that the graphics card does not hold');
  assert.equal(memoryChoice({ weights: 24, card: 47.5, total: 127, free: 100 }).steps.length, 1, 'the graphics card holds all of it');
  assert.deepEqual(memoryChoice({ weights: 33, card: 8, total: 15.8, free: 9.4 }), { gb: 12, free: 9, fits: 0, steps: [[12, 39]] }, 'a PC that is too small');
  for (let free = 8; free <= 56; free += .7) {
    const { gb, fits } = memoryChoice({ ...measured, free });
    assert.ok(fits ? free - fits >= 4 && fits >= 12 : free < 16, `${fits} of ${free} GB`); assert.ok(!fits || free < 20 || free - gb >= 8, 'nobody chose yet, so other programs get more');
  }
  assert.deepEqual([11, 12, 13, 25, 90].map(gb => nearest(memoryChoice({ ...measured, free: 35 }).steps, gb)), [12, 12, 12, 24, 34], 'an amount that was chosen for another model');
  assert.deepEqual(memoryOptions(24), ['mmap-experts=on', 'resident-experts=off', 'resident-budget-gib=16', 'conversation-cache-mib=2048']);
});
