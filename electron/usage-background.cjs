'use strict';
// Reads subscriptions beside the window. Windows opens and scans a program before it starts, and the thread that asked
// waits for that: three seconds for Claude Code on a busy PC, and nothing in the window moved.
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { UsageError, trackUsageReader } = require('./subscription-usage.cjs');

const known = ({ code, message }) => code ? new UsageError(code, message) : new Error(message);
function read(name, { getKey, ...options }) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'usage-reader-worker.cjs'), { workerData: { name, options } });
    // What it started, so that Paddock can end it when it closes.
    const programs = new Map();
    worker.on('message', ({ started, ended, wantsKey, error, result }) => {
      if (started) return programs.set(started, trackUsageReader({ kill: () => process.kill(started) }));
      if (ended) { programs.get(ended)?.(); return programs.delete(ended); }
      // A saved key is only handed over when the program has no sign-in of its own.
      if (wantsKey) { try { return worker.postMessage({ key: getKey?.() || null }); } catch { return worker.postMessage({ failed: true }); } }
      if (error) return reject(known(error));
      resolve(result?.error ? { ...result, error: known(result.error) } : result);
    });
    worker.once('error', reject);
    worker.once('exit', () => {
      for (const forget of programs.values()) forget();
      reject(new UsageError('unavailable', 'The usage reader closed before answering. Try again.'));
    });
  });
}
const NAMES = ['readClaudeUsage', 'readClaudeModels', 'readCopilotUsage', 'readKiroUsage', 'readKimiUsage', 'readOpenCodeUsage', 'readPiUsage'];
module.exports = Object.fromEntries(NAMES.map(name => [name, options => read(name, options)]));
