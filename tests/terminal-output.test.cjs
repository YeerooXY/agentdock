'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const outputModule = import('../src/terminal-output.js');

test('terminal output joins fragmented cursor redraws in order without changing ANSI data', async t => {
  const { terminalOutput } = await outputModule;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const writes = [], done = () => {};
  const output = terminalOutput((data, callback) => writes.push([data, callback]), done);
  for (const chunk of ['\x1b[?25', 'l\x1b[H', 'Thinking\r\n', '\x1b[?25h']) output.push(chunk);
  assert.equal(writes.length, 0);
  t.mock.timers.tick(16);
  assert.deepEqual(writes, [['\x1b[?25l\x1b[HThinking\r\n\x1b[?25h', done]]);
  output.dispose();
});

test('large terminal output flushes promptly and disposal cancels pending writes', async t => {
  const { terminalOutput } = await outputModule;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const writes = [], output = terminalOutput(data => writes.push(data));
  const large = 'x'.repeat(65536);
  output.push(large); assert.deepEqual(writes, [large]);
  output.push('next frame'); output.dispose();
  t.mock.timers.tick(1000); output.push('after close'); output.flush();
  assert.deepEqual(writes, [large]);
});

test('cursor redraw arriving after a display frame is painted once, with the cursor restored', async t => {
  const { terminalOutput } = await outputModule;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const writes = [], output = terminalOutput(data => writes.push(data));
  output.push('\x1b[?25l\x1b[Hworking');
  t.mock.timers.tick(24);
  assert.equal(writes.length, 0, 'Do not paint the temporary hidden cursor');
  output.push('\rready\x1b[?25'); t.mock.timers.tick(4);
  output.push('h'); t.mock.timers.tick(0);
  assert.deepEqual(writes, ['\x1b[?25l\x1b[Hworking\rready\x1b[?25h']);
  output.dispose();
});

test('intentional cursor hiding has a bounded delay and normal typing keeps its short flush', async t => {
  const { terminalOutput } = await outputModule;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const writes = [], output = terminalOutput(data => writes.push(data));
  output.push('\x1b[?25l'); t.mock.timers.tick(16); t.mock.timers.tick(32);
  assert.deepEqual(writes, ['\x1b[?25l']);
  output.push('typing'); t.mock.timers.tick(16);
  assert.deepEqual(writes, ['\x1b[?25l', 'typing']);
  output.push('\x1b]0;literal \x1b[?25l\x07title'); t.mock.timers.tick(16);
  assert.equal(writes.length, 3, 'Control-looking text inside OSC is not a cursor command');
  output.dispose();
});

test('only consoles that nobody types in wait, and only when the PC falls behind', async t => {
  const { terminalOutput, outputWait } = await outputModule;
  for (const quick of [0, 3, 8]) assert.equal(outputWait(quick, false), 16, 'a quick PC draws every console at once');
  assert.ok(outputWait(20, false) > 100 && outputWait(20, false) < outputWait(30, false));
  for (const slow of [60, 5000, Infinity]) { assert.equal(outputWait(slow, false), 250); assert.equal(outputWait(slow, true), 16, 'typing stays quick'); }
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let wait = 200;
  const writes = [], output = terminalOutput(data => writes.push(data), undefined, () => wait);
  output.push('one '); t.mock.timers.tick(150); output.push('two'); assert.deepEqual(writes, []);
  t.mock.timers.tick(50); assert.deepEqual(writes, ['one two'], 'nothing is lost and the order stays');
  wait = 16; output.push('three'); t.mock.timers.tick(16); assert.deepEqual(writes, ['one two', 'three']);
  wait = 250; output.push('x'.repeat(65536)); assert.equal(writes.length, 3, 'a lot of output does not wait');
  output.dispose();
});
