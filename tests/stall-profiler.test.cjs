'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { performance } = require('node:perf_hooks');
const { startStallProfiler } = require('../electron/stall-profiler.cjs');
const { Responsiveness } = require('../electron/responsiveness.cjs');

test('a profile marker captures the first detected stall before the rotation interval', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-profile-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const diagnostics = path.join(root, 'diagnostics');
  const messages = [];
  assert.equal(startStallProfiler(root, () => {}, { env: {}, args: [] }), null);
  fs.mkdirSync(diagnostics);
  fs.writeFileSync(path.join(diagnostics, 'enable-stall-profiler'), '');
  const profiler = startStallProfiler(root, message => messages.push(message), { env: {}, args: [] });
  try {
    await profiler.ready;
    assert.deepEqual(messages, ['Stall profiler active (file marker)']);
    let tick, now = 0;
    new Responsiveness({
      now: () => now,
      schedule: callback => { tick = callback; return {}; },
      log: () => { void profiler.stall(); },
      onTick: () => profiler.tick()
    });
    function blockMainThread() {
      const end = performance.now() + 120;
      while (performance.now() < end) {}
    }
    blockMainThread();
    now = 23666;
    tick();
  } finally { await profiler.stop(); }
  const dir = path.join(diagnostics, 'stall-profiles');
  const [file] = fs.readdirSync(dir);
  assert.match(file, /^stall-.*\.cpuprofile$/);
  const profile = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  assert.ok(profile.nodes.some(node => node.callFrame.functionName === 'blockMainThread'));
  assert.ok(profile.samples.length > 0);
});

test('the launch switch activates profiling without an inherited environment', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-profile-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const messages = [];
  const profiler = startStallProfiler(root, message => messages.push(message), { env: {}, args: ['--stall-profile'] });
  await profiler.stop();
  assert.deepEqual(messages, ['Stall profiler active (command line)']);
});
