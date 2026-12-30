'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const child = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
// Counted before the readers take their own references.
const started = [];
for (const name of ['spawn', 'execFile']) { const real = child[name]; child[name] = (...args) => { started.push(args[0]); return real(...args); }; }
const background = require('../electron/usage-background.cjs');
const { UsageError, stopUsageReaders } = require('../electron/subscription-usage.cjs');

// The Kimi reader runs `<program> web …`. Node reads that word as a script in its folder, so the test needs no real CLI.
function kimi(t, script) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-usage-')); t.after(() => fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 5 }));
  fs.writeFileSync(path.join(cwd, 'web'), script);
  return { cwd, options: { executable: process.execPath, cwd, env: { ...process.env }, accountId: 'kimi:default' } };
}
const gone = pid => { try { process.kill(pid, 0); return false; } catch { return true; } };
const until = async check => { for (let i = 0; i < 200 && !check(); i++) await new Promise(resolve => setTimeout(resolve, 25)); assert.ok(check()); };

test('a worker starts the program, so the process of the window starts none and gets the same reading', async t => {
  const { options } = kimi(t, `const server = require('http').createServer((request, answer) => {
    answer.end(JSON.stringify({ code: 0, data: { kind: 'ok', quota: { usages: { limit5h: { usedRatio: 0.25 } } } } })); });
    server.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port + '/#token=local '));`);
  const [reading] = await background.readKimiUsage(options);
  assert.deepEqual([reading.accountId, reading.windows[0].usedPercent], ['kimi:default', 25]);
  assert.deepEqual(started, []);
});

test('closing Paddock ends a program that a worker started', async t => {
  const { cwd, options } = kimi(t, "require('fs').writeFileSync('pid', String(process.pid)); setInterval(() => {}, 1000);"), file = path.join(cwd, 'pid');
  const reading = assert.rejects(background.readKimiUsage(options), error => error instanceof UsageError && error.code === 'unavailable');
  await until(() => fs.existsSync(file) && fs.readFileSync(file, 'utf8'));
  const pid = Number(fs.readFileSync(file, 'utf8')); assert.equal(gone(pid), false);
  stopUsageReaders(); await reading; await until(() => gone(pid));
});

test('what went wrong reaches the usage page with its code', async () => {
  for (const name of ['readClaudeUsage', 'readClaudeModels', 'readCopilotUsage', 'readKimiUsage', 'readPiUsage'])
    await assert.rejects(background[name]({ cwd: os.tmpdir(), env: {} }), error => error instanceof UsageError && error.code === 'not-installed', name);
});

test('the saved OpenCode key is asked for once, and only without a sign-in of its own', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-usage-')); t.after(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 }));
  const env = { XDG_DATA_HOME: home }, folder = path.join(home, 'opencode'); let asked = 0;
  const read = getKey => background.readOpenCodeUsage({ cwd: home, env, getKey });
  assert.equal((await read(() => { asked++; return null; })).missing, true); assert.equal(asked, 1);
  const locked = await read(() => { throw Error('vault-secret-detail'); });
  assert.equal(locked.error.code, 'unavailable'); assert.ok(locked.error instanceof UsageError); assert.doesNotMatch(locked.error.message, /vault-secret/);
  fs.mkdirSync(folder); fs.writeFileSync(path.join(folder, 'auth.json'), '{broken');
  assert.equal((await read(() => assert.fail('a broken sign-in is reported instead'))).error.code, 'unavailable');
});
