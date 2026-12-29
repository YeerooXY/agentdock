'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { WorkPower, LEFT_RUNNING_MS } = require('../electron/power.cjs');

function fixture() {
  const active = new Set(), started = [], stopped = [];
  const power = new WorkPower({
    start(type) { const id = started.length; started.push(type); active.add(id); return id; },
    stop(id) { assert.ok(active.delete(id), 'Only release a live request'); stopped.push(id); }
  });
  return { power, active, started, stopped };
}

test('keeps one sleep request until the last working console finishes', () => {
  const { power, active, started } = fixture();
  const a = { alive: true, state: 'open' }, b = { alive: true, state: 'open' };
  const update = () => power.update({ enabled: true, sessions: [a, b] });
  update(); assert.equal(active.size, 0, 'An open console alone must not block sleep');
  a.state = 'active'; update(); assert.deepEqual([...active], [0]);
  b.state = 'active'; update(); update();
  assert.deepEqual(started, ['prevent-app-suspension'], 'Allow the screen to sleep; do not stack requests');
  a.state = 'ready'; update(); assert.equal(active.size, 1);
  b.state = 'attention'; update(); assert.equal(active.size, 0);
  for (const state of ['open', 'ready', 'attention', 'error', 'ended']) {
    a.state = state; b.state = state; update(); assert.equal(active.size, 0);
  }
  a.state = 'active'; a.alive = false; update(); assert.equal(active.size, 0);
  b.state = 'active'; b.dismissed = true; update(); assert.equal(active.size, 0);
});

test('a command that goes on after the reply keeps the PC awake until it ends', () => {
  const { power, active } = fixture(), at = 1_000_000, session = { alive: true, state: 'ready', background: ['Read the food pages'], updatedAt: at }, update = (now = at) => power.update({ enabled: true, sessions: [session], now });
  update(); assert.equal(active.size, 1); session.background = []; update(); assert.equal(active.size, 0);
  session.background = ['Read the food pages']; session.alive = false; update(); assert.equal(active.size, 0);
  session.alive = true; update(at + LEFT_RUNNING_MS - 1); assert.equal(active.size, 1, 'a whole night counts');
  update(at + LEFT_RUNNING_MS); assert.equal(active.size, 0, 'a forgotten test server does not count for days');
  session.updatedAt = at + LEFT_RUNNING_MS; update(at + LEFT_RUNNING_MS); assert.equal(active.size, 1, 'something new came in the chat');
});

test('turning the setting off releases immediately and turning it on follows current work', () => {
  const { power, active, stopped } = fixture();
  const sessions = [{ alive: true, state: 'active' }];
  power.update({ enabled: true, sessions });
  power.update({ enabled: false, sessions }); assert.equal(active.size, 0);
  power.update({ enabled: false, sessions }); assert.deepEqual(stopped, [0]);
  power.update({ enabled: true, sessions }); assert.deepEqual([...active], [1]);
  power.dispose(); assert.equal(active.size, 0);
});

test('API work overlaps console work and shutdown prevents reacquiring a request', () => {
  const { power, active, stopped } = fixture();
  power.update({ enabled: true, apiBusy: true }); assert.equal(active.size, 1);
  const sessions = [{ alive: true, state: 'active' }];
  power.update({ enabled: true, sessions, apiBusy: false }); assert.equal(active.size, 1);
  sessions[0].alive = false;
  power.update({ enabled: true, sessions }); assert.equal(active.size, 0);
  power.update({ enabled: true, apiBusy: true }); assert.equal(active.size, 1);
  power.dispose(); power.dispose(); assert.deepEqual(stopped, [0, 1]);
  power.update({ enabled: true, apiBusy: true }); assert.equal(active.size, 0);
});

test('plain shells keep the PC awake while they print output, then release after a quiet period', () => {
  const { power, active } = fixture();
  const { SHELL_QUIET_MS } = require('../electron/power.cjs');
  const now = 1_000_000, build = { alive: true, state: 'open', provider: 'shell', lastOutputAt: now - 1000 };
  const agent = { alive: true, state: 'open', provider: 'codex', lastOutputAt: now - 1000 };
  power.update({ enabled: true, sessions: [agent], now }); assert.equal(active.size, 0, 'agent output alone is not work; its status decides');
  power.update({ enabled: true, sessions: [build], now }); assert.equal(active.size, 1);
  power.update({ enabled: true, sessions: [build], now: now + SHELL_QUIET_MS }); assert.equal(active.size, 0);
  power.update({ enabled: false, sessions: [{ ...build, lastOutputAt: now }], now }); assert.equal(active.size, 0);
});
