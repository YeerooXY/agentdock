'use strict';
const path = require('node:path');
const { Worker } = require('node:worker_threads');

/** Runs one of the files in this folder beside the window and gives its one answer. Reading many files here would hold
 *  the window for as long as it takes, which is seconds while another program uses the disk and the memory. */
function workerAnswer(file, workerData) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, file), { workerData });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', () => reject(new Error(`${file} ended without an answer.`)));
  });
}
module.exports = { workerAnswer };
