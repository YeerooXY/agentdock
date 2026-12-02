'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { taskPermissions, permissionRoute, sandboxedCheck, validationEnvironment } = require('../electron/task-permissions.cjs');
const { workspaceTools } = require('../electron/pi-workspace-tools.cjs');
const { checkOutcome } = require('../electron/worker-checks.cjs');

function folder(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-permissions-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test('permission profiles use the committed policy as a ceiling', async t => {
  const root = folder(t), file = path.join(root, '.paddock', 'permissions.json');
  const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
  git(root, ['init', '-q']);
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, JSON.stringify({ profile: 'tester', allowCommands: ['npm test', 'npm run build'] }));
  git(root, ['add', '.']);
  git(root, ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'Policy']);
  const revision = git(root, ['rev-parse', 'HEAD']).trim();
  fs.writeFileSync(file, JSON.stringify({ allowCommands: ['npm publish'] }));
  const policy = await taskPermissions(git, root, revision, { checks: 'npm test' });
  assert.deepEqual(policy, { profile: 'tester', allowCommands: ['npm test', 'npm run build'], checkAllowed: true });
  await assert.rejects(taskPermissions(git, root, revision, { allowCommands: ['npm publish'] }), /base commit/);
  await assert.rejects(taskPermissions(git, root, revision, { allowCommands: ['npm test; npm publish'] }), /literal/);
  await assert.rejects(taskPermissions(git, root, revision, { profile: 'reviewer', allowCommands: ['npm test'] }), /tester or builder/);
  assert.throws(() => permissionRoute(policy, 'codex'), /cannot enforce/);
  assert.doesNotThrow(() => permissionRoute(policy, 'pi'));
});

test('profile file tools reject traversal and links and expose writes only to editors and builders', async t => {
  const workFolder = folder(t), outside = folder(t);
  fs.writeFileSync(path.join(workFolder, 'file.txt'), 'hello');
  fs.writeFileSync(path.join(outside, 'outside.txt'), 'private');
  fs.symlinkSync(outside, path.join(workFolder, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
  for (const profile of ['reviewer', 'tester', 'editor', 'builder']) {
    const tools = workspaceTools({ permissions: { profile, allowCommands: ['npm test'] }, workFolder });
    const read = tools.find(tool => tool.name === 'read_workspace_file');
    assert.equal((await read.execute('1', { path: 'file.txt' })).content[0].text, 'hello');
    for (const path of ['../file.txt', '.git/config', 'link/outside.txt', 'file.txt:secret']) await assert.rejects(read.execute('2', { path }));
    assert.equal(tools.some(tool => tool.name === 'write_workspace_file'), ['editor', 'builder'].includes(profile));
    assert.equal(tools.some(tool => tool.name === 'run_validation'), false);
  }
});

test('validation failure and infrastructure blockers have distinct outcomes', t => {
  assert.equal(checkOutcome({ code: 0 }).state, 'passed');
  assert.equal(checkOutcome({ code: 1, output: 'Assertion failed' }).state, 'failed');
  for (const result of [{ code: 'ENOENT' }, { code: 127 }, { code: 1, output: 'CommandNotFoundException' }, { code: 0, timedOut: true }]) {
    assert.equal(checkOutcome(result).state, 'blocked');
  }
  const work = folder(t), home = folder(t), env = validationEnvironment(home, work);
  assert.equal(env.CODEX_HOME, home);
  assert.equal(env.OPENAI_API_KEY, undefined);
  const config = fs.readFileSync(path.join(home, 'config.toml'), 'utf8');
  assert.ok(config.includes(JSON.stringify(fs.realpathSync.native(work).replaceAll('\\', '/')) + ' = "write"'));
  assert.match(config, /\.git" = "deny"/);
  assert.match(config, /enabled = false/);
  assert.doesNotMatch(config, /":root" = "read"/);
  const launch = sandboxedCheck('node test.cjs', 'codex.exe', 'win32');
  assert.ok(launch.args.includes('paddock-validation'));
  assert.ok(launch.args.includes('windows.sandbox="elevated"'));
  assert.equal(checkOutcome({ code: 1, output: 'windows sandbox failed: Restricted read-only access requires the elevated Windows sandbox backend' }).state, 'blocked');
});
