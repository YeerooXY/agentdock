'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const usage = require('./subscription-usage.cjs');
const { readPiUsage } = require('./pi-usage.cjs');

const plain = error => ({ code: error instanceof usage.UsageError ? error.code : null, message: String(error?.message || '') });
usage.watchUsageReaders(child => {
  if (!child.pid) return;
  parentPort.postMessage({ started: child.pid });
  child.once('exit', () => parentPort.postMessage({ ended: child.pid }));
});
const getKey = () => new Promise((resolve, reject) => {
  parentPort.once('message', ({ key, failed }) => failed ? reject(new Error('The saved key could not be read.')) : resolve(key));
  parentPort.postMessage({ wantsKey: true });
});
const read = { ...usage, readPiUsage }[workerData.name];
read({ ...workerData.options, getKey }).then(result => {
  parentPort.postMessage({ result: result?.error ? { ...result, error: plain(result.error) } : result });
}, error => parentPort.postMessage({ error: plain(error) }));
