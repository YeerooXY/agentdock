'use strict';
const test = require('node:test'), assert = require('node:assert/strict');

test('a Christmas stamp is drawn from the version nearest to its width on the screen', async () => {
  const { stamp } = await import('../src/festive-sprites.js');
  const versions = [64, 32, 16, 8, 4, 2].map(width => ({ width }));
  const drawn = (size, pixels) => { let call; stamp({ drawImage: (...values) => { call = values; } }, versions, 10, 20, size, pixels); return [call[0].width, ...call.slice(1)]; };
  assert.deepEqual(drawn(30, 30), [32, -5, 5, 30, 30]);
  assert.deepEqual(drawn(6, 6), [8, 7, 17, 6, 6]);
  assert.deepEqual(drawn(6, 12), [16, 7, 17, 6, 6], 'a screen with double the pixels takes the next larger version');
  assert.equal(drawn(400, 400)[0], 64);
  assert.equal(drawn(.4, .4)[0], 2);
});
