'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { loadPage } = require('../electron/page-load.cjs');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// A window whose loads do what the test says. A new load ends the one before, as in Electron.
function fixture(...loads) {
  const webContents = new EventEmitter(), window = { webContents, loads: 0, retries: 0 };
  let stop = () => {};
  window.loadFile = () => new Promise((resolve, reject) => {
    stop(); stop = () => reject(new Error('ERR_ABORTED (-3)'));
    loads[window.loads++]({ resolve, reject, commit: () => webContents.emit('did-navigate') });
  });
  window.load = () => loadPage(window, 'index.html', { patience: 40, onRetry: () => { window.retries++; } });
  return window;
}
const works = load => { load.commit(); load.resolve(); }, silent = () => {};

test('a window loads its page once', async () => {
  const window = fixture(works, works);
  await window.load(); await wait(60);
  assert.deepEqual([window.loads, window.retries], [1, 0]);
});

test('a load without an answer is started a second time', async () => {
  const window = fixture(silent, works);
  await window.load();
  assert.deepEqual([window.loads, window.retries], [2, 1]);
});

test('a page that is only slow keeps its load', async () => {
  const window = fixture(async load => { load.commit(); await wait(80); load.resolve(); }, works);
  await window.load();
  assert.deepEqual([window.loads, window.retries], [1, 0]);
});

test('a failed load is reported, also the second one', async () => {
  const missing = load => load.reject(new Error('ERR_FILE_NOT_FOUND (-6)'));
  const first = fixture(missing), second = fixture(silent, missing);
  await assert.rejects(first.load(), /FILE_NOT_FOUND/); await assert.rejects(second.load(), /FILE_NOT_FOUND/);
  await wait(60);
  assert.deepEqual([first.loads, second.loads], [1, 2]);
});
