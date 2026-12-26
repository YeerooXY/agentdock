'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { moveFile, moveFileAsync, moveDownload } = require('../electron/move-file.cjs');
const { atomicJson, atomicJsonAsync, readJson } = require('../electron/storage.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'move-file-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return name => path.join(root, name);
}
const locked = code => Object.assign(new Error(code), { code });

test('a file held by a scanner is moved as soon as it is released', async t => {
  const at = fixture(t), sync = fs.renameSync, promised = fs.promises.rename;
  let left = 3; fs.writeFileSync(at('a'), 'one');
  t.mock.method(fs, 'renameSync', (...args) => { if (left-- > 0) throw locked('EPERM'); return sync(...args); });
  t.mock.method(fs.promises, 'rename', async (...args) => { if (left-- > 0) throw locked('EBUSY'); return promised(...args); });
  moveFile(at('a'), at('b'), { platform: 'win32' }); assert.equal(fs.readFileSync(at('b'), 'utf8'), 'one');
  left = 3; await moveFileAsync(at('b'), at('c'), { platform: 'win32' }); assert.equal(fs.readFileSync(at('c'), 'utf8'), 'one');
  left = 6; await moveDownload(at('c'), at('d'), { platform: 'win32' }); assert.equal(fs.readFileSync(at('d'), 'utf8'), 'one');
});

test('a move that stays blocked, or fails for another reason, still reports its error', async t => {
  const at = fixture(t); let calls = 0;
  t.mock.method(fs, 'renameSync', () => { calls++; throw locked('EACCES'); });
  assert.throws(() => moveFile(at('a'), at('b'), { platform: 'win32', waits: [1, 1] }), { code: 'EACCES' }); assert.equal(calls, 3);
  calls = 0; assert.throws(() => moveFile(at('a'), at('b'), { platform: 'linux' }), { code: 'EACCES' }); assert.equal(calls, 1);
  t.mock.restoreAll();
  await assert.rejects(moveFileAsync(at('missing'), at('b'), { platform: 'win32' }), { code: 'ENOENT' });
});

test('saving settings survives a held file and leaves no temporary copy', { skip: process.platform !== 'win32' }, async t => {
  const at = fixture(t), sync = fs.renameSync, promised = fs.promises.rename;
  let left = 2;
  t.mock.method(fs, 'renameSync', (...args) => { if (left-- > 0) throw locked('EPERM'); return sync(...args); });
  t.mock.method(fs.promises, 'rename', async (...args) => { if (left-- > 0) throw locked('EPERM'); return promised(...args); });
  atomicJson(at('settings.json'), { grid: 3 }); assert.deepEqual(readJson(at('settings.json')), { grid: 3 });
  left = 2; await atomicJsonAsync(at('settings.json'), { grid: 4 }); assert.deepEqual(readJson(at('settings.json')), { grid: 4 });
  assert.deepEqual(fs.readdirSync(at('.')), ['settings.json']);
});
