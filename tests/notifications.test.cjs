'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { DockNotifications, isForeground } = require('../electron/notifications.cjs');
const { showWindow, windowPlacement } = require('../electron/window-visibility.cjs');

test('focused visible Paddock suppresses native notices and tray fallbacks', () => {
  const counts = { constructed: 0, balloons: 0 };
  class Notice extends EventEmitter { static isSupported() { return true; } constructor() { super(); counts.constructed++; } show() {} }
  const window = { isDestroyed: () => false, isFocused: () => true, isVisible: () => true, isMinimized: () => false };
  const center = new DockNotifications({ Notification: Notice, getWindow: () => window, getTray: () => ({ displayBalloon() { counts.balloons++; } }) });
  for (const kind of ['ready', 'question', 'error']) center.show({ title: 'Fixture', kind });
  center.Notification = { isSupported: () => false };
  center.show({ title: 'Fixture', kind: 'ready' });
  assert.deepEqual(counts, { constructed: 0, balloons: 0 });
  assert.equal(center.live.size, 0);
  assert.equal(isForeground(window), true);
  for (const change of [{ isFocused: () => false }, { isVisible: () => false }, { isMinimized: () => true }, { isDestroyed: () => true }]) {
    assert.equal(isForeground({ ...window, ...change }), false);
  }
});

test('background notifications remain available and delayed fallback checks current focus', () => {
  let focused = false, balloons = 0;
  class Notice extends EventEmitter { static isSupported() { return true; } show() {} }
  const center = new DockNotifications({ Notification: Notice, getWindow: () => ({ isDestroyed: () => false, isFocused: () => focused }), getTray: () => ({ displayBalloon() { balloons++; } }) });
  center.show({ title: 'Fixture', kind: 'ready' });
  const notice = [...center.live.values()][0]; assert.ok(notice);
  focused = true; notice.emit('failed');
  assert.equal(balloons, 0, 'returning to Paddock suppresses the delayed native fallback');
});

test('native notification clicks preserve window placement before routing the notice', async t => {
  class Notice extends EventEmitter { static isSupported() { return true; } show() {} close() { this.emit('close'); } }
  const normal = { x: -1237, y: 29, width: 1111, height: 719 };
  const expanded = { x: -1280, y: 0, width: 1280, height: 900 };
  const displaced = { x: 0, y: 0, width: 1240, height: 840 };
  for (const [label, { hidden = false, minimized = false, maximized = false, fullscreen = false, restoreLosesMaximized = false, calls }] of [
    ['hidden to tray on a 125% display', { hidden: true, calls: ['show', ['setBounds', normal]] }],
    ['minimized on a 125% display', { minimized: true, calls: ['restore', ['setBounds', normal]] }],
    ['behind other windows', { calls: [] }],
    ['maximized and behind other windows', { maximized: true, calls: [] }],
    ['maximized then hidden to tray', { hidden: true, maximized: true, calls: ['show', ['setBounds', normal], 'maximize'] }],
    ['maximized then minimized', { minimized: true, maximized: true, calls: ['restore'] }],
    ['minimized restore loses maximization', { minimized: true, maximized: true, restoreLosesMaximized: true, calls: ['restore', ['setBounds', normal], 'maximize'] }],
    ['fullscreen', { fullscreen: true, calls: [] }]
  ]) await t.test(label, async () => {
    let bounds = fullscreen || maximized ? expanded : normal, zoomed = maximized && !minimized, visible = true, iconic = minimized;
    const events = [], window = {
      isDestroyed: () => false, isFocused: () => false, isVisible: () => visible, isMinimized: () => iconic,
      isMaximized: () => zoomed, isFullScreen: () => fullscreen,
      getBounds: () => ({ ...bounds }),
      getNormalBounds: () => ({ ...(hidden && visible && !zoomed ? displaced : normal) }),
      setSkipTaskbar() {},
      show() { events.push('show'); visible = true; bounds = displaced; zoomed = false; },
      restore() { events.push('restore'); iconic = false; zoomed = maximized && !restoreLosesMaximized; bounds = zoomed ? expanded : displaced; },
      setBounds(value) { events.push(['setBounds', value]); bounds = value; },
      maximize() { events.push('maximize'); zoomed = true; bounds = expanded; },
      focus() { events.push('focus'); },
      webContents: { send: (...args) => events.push(args) }
    };
    const placement = hidden ? windowPlacement(window) : null;
    if (hidden) visible = false;
    const center = new DockNotifications({ Notification: Notice, getWindow: () => window, getTray: () => null,
      reveal: () => showWindow(window, placement, maximized) });
    const item = { kind: 'ready', sessionId: 'closed-console', resultId: 'saved-result', destination: 'results' };
    center.show(item); const notice = [...center.live.values()][0]; assert.ok(notice);
    notice.emit('click');
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(events, [...calls, 'focus', ['dock:notice', item]]);
    assert.deepEqual(window.getBounds(), fullscreen || maximized ? expanded : normal);
    assert.equal(window.isMaximized(), maximized);
    notice.emit('close'); assert.equal(center.live.size, 0);
  });
});

test('notification activation ignores destroyed windows', async () => {
  for (const destroyedOnReveal of [false, true]) {
    let destroyed = !destroyedOnReveal;
    const window = { isDestroyed: () => destroyed, webContents: { send() { assert.fail('Destroyed window received a notice'); } } };
    const center = new DockNotifications({ getWindow: () => window, reveal: () => { destroyed = true; } });
    await center.open({ kind: 'error' });
  }
});

test('unsupported native notifications use the same activation for the tray balloon', async () => {
  if (process.platform !== 'win32') return;
  let balloon, shown = false;
  const center = new DockNotifications({ Notification: { isSupported: () => false }, getTray: () => ({ displayBalloon: x => balloon = x }), getWindow: () => ({ isDestroyed: () => false, webContents: { send: () => {} } }), reveal: () => shown = true });
  center.show({ title: 'Review ready', resultId: 'a' }); assert.equal(balloon.title, 'Review ready'); await center.balloonClick(); assert.equal(shown, true);
});

test('a notification opens its own chat long after its banner, and each console has one at most', async () => {
  const shown = [], sent = [];
  class Notice extends EventEmitter {
    static isSupported() { return true; }
    static handleActivation(callback) { Notice.stale = callback; }
    constructor(options) { super(); this.options = options; }
    show() { shown.push(`show ${this.options.id} ${this.options.title}`); }
    close() { shown.push(`close ${this.options.id} ${this.options.title}`); this.emit('close', { reason: 'applicationHidden' }); }
  }
  let revealed = 0;
  const window = { isDestroyed: () => false, isFocused: () => false, webContents: { send: (_channel, item) => sent.push(item.sessionId) } };
  const center = new DockNotifications({ Notification: Notice, getWindow: () => window, getTray: () => null, reveal: () => { revealed++; } });
  const notice = id => center.live.get(id);
  for (const [sessionId, title] of [['a', 'first'], ['b', 'second'], ['a', 'third']]) center.show({ id: title, sessionId, title });
  assert.deepEqual(shown, ['show a first', 'show b second', 'close a first', 'show a third'], 'the older one goes before the new one comes');
  for (const id of ['a', 'b']) notice(id).emit('close', { reason: 'timedOut' });
  assert.deepEqual([...center.live.keys()], ['b', 'a'], 'Windows still has both in its notification centre');
  notice('b').emit('click'); await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(sent, ['b'], 'not the chat of the newest one'); assert.deepEqual([...center.live.keys()], ['a']);
  center.show({ id: 'x', sessionId: 'c', title: 'fourth' }); notice('c').emit('close', { reason: 'userCanceled' });
  assert.equal(notice('c'), undefined, 'a dismissed one is forgotten');
  center.clear('c'); center.clear('a'); assert.equal(shown.at(-1), 'close a third', 'seeing the console takes its notification away');
  center.show({ id: 'y', sessionId: 'd', title: 'fifth' }); center.show({ id: 'z', title: 'sixth' }); center.clear();
  assert.deepEqual(shown.slice(-2), ['close d fifth', 'close z sixth']); assert.equal(center.live.size, 0);
  revealed = 0; Notice.stale(); assert.equal(revealed, 1, 'one from before a crash still opens Paddock');
});
