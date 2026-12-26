'use strict';
// Windows virus scanners and backup tools hold a new file or folder open for a
// moment, and moving it fails meanwhile. Waiting and trying again is enough.
const fs = require('node:fs');
const HELD = new Set(['EPERM', 'EACCES', 'EBUSY']);
// Milliseconds between tries: about a third of a second, or five seconds for a
// large download that is scanned first.
const SHORT = [10, 20, 40, 80, 160], LONG = [...SHORT, 320, 640, 1280, 2560];

function moveFile(from, to, { platform = process.platform, waits = SHORT } = {}) {
  for (const wait of [...waits, null]) {
    try { return fs.renameSync(from, to); }
    catch (error) { if (wait === null || platform !== 'win32' || !HELD.has(error.code)) throw error; }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait);
  }
}
async function moveFileAsync(from, to, { platform = process.platform, waits = SHORT } = {}) {
  for (const wait of [...waits, null]) {
    try { return await fs.promises.rename(from, to); }
    catch (error) { if (wait === null || platform !== 'win32' || !HELD.has(error.code)) throw error; }
    await new Promise(resolve => setTimeout(resolve, wait));
  }
}
const moveDownload = (from, to, options) => moveFileAsync(from, to, { waits: LONG, ...options });
module.exports = { moveFile, moveFileAsync, moveDownload };
