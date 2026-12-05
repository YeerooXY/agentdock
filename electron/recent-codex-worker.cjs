'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const { RecentCodex } = require('./adapters.cjs');

const reader = new RecentCodex(workerData);
let previous;
parentPort.on('message', () => {
  const results = reader.scan();
  parentPort.postMessage(results === previous ? null : results);
  previous = results;
});
