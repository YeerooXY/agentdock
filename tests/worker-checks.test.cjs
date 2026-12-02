'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { workerCheckCommand, checkLaunch } = require('../electron/worker-checks.cjs');
const { spawnSync } = require('node:child_process');
const { implementerLaunch } = require('../electron/task-loop.cjs');
const { workerLaunch } = require('../electron/provider-workers.cjs');

test('check permissions accept literal commands and retain shell operators and patterns in the host verification phase', () => {
  assert.equal(workerCheckCommand(' npm test '), 'npm test');
  for (const command of ['npm test && whoami', 'npm test; whoami', 'npm test | cat', 'npm test > file', 'npm test *', 'npm test $(whoami)', 'node "test file.js"', 'npm test\nwhoami']) assert.equal(workerCheckCommand(command), '', command);
  assert.equal(workerCheckCommand('npm test', { review: true }), '');
  assert.equal(workerCheckCommand('npm test', { textOnly: true }), '');
  const claude = implementerLaunch('claude', 'claude.exe', { checks: 'npm test' });
  assert.ok(claude.args.includes('Bash(npm test)'));
  assert.ok(claude.args.includes('Read,Grep,Glob,Edit,Write,Bash'));
  const launch = review => workerLaunch('antigravity', 'agy.exe', { checks: 'npm test', review, workFolder: '/work' });
  const settings = review => { const args = launch(review).args; return JSON.parse(args[args.indexOf('--settings') + 1]); };
  assert.ok(settings(false).permissions.allow.includes('command(npm test)'));
  assert.ok(!settings(false).permissions.deny.includes('command(*)'));
  assert.ok(settings(true).permissions.deny.includes('command(*)'));
  assert.ok(settings(false).permissions.deny.includes('mcp(*)'));
  for (const restricted of [{ review: true }, { textOnly: true }]) {
    const { args } = workerLaunch('antigravity', 'agy.exe', { workFolder: '/work', sharedTools: true, ...restricted });
    const { permissions } = JSON.parse(args[args.indexOf('--settings') + 1]);
    assert.ok(permissions.deny.includes('mcp(*)'));
    assert.ok(!permissions.allow.includes('mcp(paddock/*)'));
  }
});

test('host checks propagate a native failure and prevent a pipe from masking it', () => {
  const run = command => { const { executable, args } = checkLaunch(command); return spawnSync(executable, args, { encoding: 'utf8', windowsHide: true }); };
  assert.equal(run('node -e "process.exit(7)"').status, 7);
  const piped = run('node -e "process.exit(7)" | node -e "process.exit(0)"');
  assert.equal(piped.status, process.platform === 'win32' ? 2 : 7);
  if (process.platform === 'win32') assert.match(piped.stderr, /explicitly propagates failures/);
});
