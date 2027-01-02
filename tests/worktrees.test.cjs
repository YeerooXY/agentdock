'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { Worktrees, cleanWorktree } = require('../electron/worktrees.cjs');

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.email=test@example.invalid', '-c', 'user.name=Paddock test', '-c', 'commit.gpgsign=false', '-C', cwd, ...args], { encoding: 'utf8', windowsHide: true }).trim();

test('a console worktree gets its own branch and folder, and is removed only when clean', async t => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'dock-worktree-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  const repo = path.join(root, 'repo'), data = path.join(root, 'data');
  fs.mkdirSync(path.join(repo, 'site'), { recursive: true }); fs.mkdirSync(data);
  git(repo, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(repo, 'site', 'index.html'), 'hello');
  git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'first');
  const worktrees = new Worktrees(data);

  await assert.rejects(worktrees.create(data, 'Not a repo'), /not in a Git repository/);
  const wt = await worktrees.create(path.join(repo, 'site'), 'Header redesign!');
  assert.match(wt.branch, /^paddock\/header-redesign-[a-f0-9]{6}$/);
  assert.ok(wt.path.startsWith(path.join(fs.realpathSync.native(data), 'worktrees') + path.sep), 'worktrees live in Paddock data, not the repository');
  assert.equal(wt.cwd, path.join(wt.path, 'site'), 'the console starts in the same subfolder');
  assert.equal(fs.readFileSync(path.join(wt.cwd, 'index.html'), 'utf8'), 'hello');
  assert.equal(git(wt.path, 'branch', '--show-current'), wt.branch);
  assert.equal(git(repo, 'branch', '--show-current'), 'main', 'the main checkout is unchanged');
  assert.deepEqual(cleanWorktree(wt), { repository: wt.repository, path: wt.path, branch: wt.branch, base: wt.base });

  fs.writeFileSync(path.join(wt.cwd, 'index.html'), 'changed');
  assert.deepEqual(await worktrees.status(wt), { dirty: true, ahead: 0 });
  await assert.rejects(worktrees.remove(wt), /uncommitted changes/);
  assert.ok(fs.existsSync(wt.path));

  git(wt.path, 'commit', '-q', '-am', 'agent change');
  assert.deepEqual(await worktrees.status(wt), { dirty: false, ahead: 1 });
  await worktrees.remove(wt);
  assert.equal(fs.existsSync(wt.path), false);
  assert.equal(git(repo, 'log', '-1', '--format=%s', wt.branch), 'agent change', 'the branch keeps its commits');

  await assert.rejects(worktrees.remove({ ...wt, path: repo }), /not managed by Paddock/);
  assert.equal(cleanWorktree({ ...wt, branch: 'main' }), null);
});

test('a console keeps its worktree in the saved layout; malformed values are dropped', async t => {
  const { Sessions } = require('../electron/sessions.cjs');
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'dock-worktree-save-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  const sessions = new Sessions(root, { pty: { spawn() { return { onData() {}, onExit() {}, kill() {} }; } }, findProgram: () => null });
  const worktree = { repository: root, path: path.join(root, 'worktrees', 'repo', 'a-123abc'), branch: 'paddock/a-123abc', base: 'b'.repeat(40) };
  const kept = await sessions.create({ provider: 'shell', cwd: root, worktree: { ...worktree, extra: 'dropped' }, notice: '.env could not be copied.' });
  const dropped = await sessions.create({ provider: 'shell', cwd: root, worktree: { ...worktree, branch: 'main' } });
  assert.deepEqual(kept.worktree, worktree);
  assert.equal(dropped.worktree, undefined);
  assert.equal(sessions.items.get(kept.id).buffer, 'Paddock: .env could not be copied.\r\n', 'the console says what its worktree lacks');
  assert.equal(sessions.items.get(dropped.id).buffer, '');
  assert.deepEqual(sessions.savedConsoles().find(x => x.slot === kept.slot).worktree, worktree);
});

test('a PC without Git says so for tasks and worktrees, and Git installed meanwhile works at once', async t => {
  const { findGit, withGit } = require('../electron/git-program.cjs'), delegation = require('../electron/delegation.cjs');
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'dock-no-git-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  const absent = Object.assign(new Error('spawn git ENOENT'), { code: 'ENOENT' }), missing = /Git is not installed on the PC\. Install it from git-scm\.com, then try again\./;
  const none = run => withGit(run, { folder: root, locate: () => null });
  await assert.rejects(none(async () => { throw absent; }), missing);
  await assert.rejects(new Worktrees(root, { git: () => none(async () => { throw absent; }) }).create(root, 'x'), missing);
  // A folder that is gone gives the same code and is no reason to install anything.
  await assert.rejects(withGit(async () => { throw absent; }, { folder: path.join(root, 'gone'), locate: () => null }), /ENOENT/);
  await assert.rejects(delegation.git(path.join(root, 'gone'), ['status']), error => error.code === 'ENOENT');
  let runs = 0;
  assert.equal(await withGit(async () => { if (!runs++) throw absent; return 'done'; }, { folder: root, locate: () => 'C:\\Git\\cmd\\git.exe' }), 'done');
  // Git's installer changes PATH for programs that start later.
  const cmd = path.join(root, 'Git', 'cmd'), env = { ProgramFiles: root, LOCALAPPDATA: path.join(root, 'none'), PATH: 'C:\\Windows' };
  assert.equal(findGit({ find: () => null, env, platform: 'win32' }), null);
  fs.mkdirSync(cmd, { recursive: true }); fs.writeFileSync(path.join(cmd, 'git.exe'), '');
  assert.equal(findGit({ find: () => null, env, platform: 'win32' }), path.join(cmd, 'git.exe'));
  assert.equal(env.PATH, ['C:\\Windows', cmd].join(path.delimiter));
  assert.equal(findGit({ find: () => null, env, platform: 'linux' }), null);
  assert.equal(findGit({ find: () => '/usr/bin/git', env, platform: 'linux' }), '/usr/bin/git');
});
