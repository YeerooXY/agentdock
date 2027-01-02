'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { takeIgnoredFiles, namedFolders } = require('../electron/worktree-files.cjs');
const { Worktrees, prepareWorktree } = require('../electron/worktrees.cjs');
const { fillWorktree } = require('../electron/task-checkout.cjs');

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.email=test@example.invalid', '-c', 'user.name=Paddock test', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', '-C', cwd, ...args], { encoding: 'utf8', windowsHide: true }).trim();

// A repository with its tracked files committed, and everything in `others` lying around in it afterwards.
function project(t, tracked, others = {}) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'dock-worktree-files-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  const repo = path.join(root, 'repo'), data = path.join(root, 'data'), work = path.join(root, 'work');
  const write = (folder, files) => { for (const [name, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true }); fs.writeFileSync(path.join(folder, name), text); } };
  fs.mkdirSync(data); write(repo, tracked);
  git(repo, 'init', '-q', '-b', 'main'); git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'first');
  write(repo, others);
  return { root, repo, data, work, write: files => write(repo, files), add: () => git(repo, 'worktree', 'add', '-q', '-b', 'work', work), has: name => fs.existsSync(path.join(work, name)), read: name => fs.readFileSync(path.join(work, name), 'utf8') };
}

test('a console in a new worktree gets the ignored files its repository names, and nothing else', async t => {
  const p = project(t, {
    '.gitignore': '.env*\n!.env.example\nnode_modules/\ncerts/\n*.local.json\n', '.env.example': 'KEY=', 'app/main.js': 'start()',
    '.worktreeinclude': '# What the app needs to start\n.env*\ncerts/\nconfig/*.local.json\nnotes.txt\n'
  }, {
    '.env': 'KEY=main', 'app/.env.test': 'KEY=test', 'certs/dev/server.key': 'key', 'config/db.local.json': '{}', 'other.local.json': '{}',
    'notes.txt': 'not ignored by Git', 'node_modules/left-pad/.env': 'somebody else\'s'
  });
  const launch = { cwd: p.repo, name: 'Sign-in page' };
  await prepareWorktree(launch, new Worktrees(p.data), p.repo);
  const has = name => fs.existsSync(path.join(launch.cwd, name)), read = name => fs.readFileSync(path.join(launch.cwd, name), 'utf8');
  assert.equal(launch.notice, undefined, 'nothing to say when everything went along');
  assert.deepEqual([read('.env'), read('app/.env.test'), read('certs/dev/server.key'), read('config/db.local.json')], ['KEY=main', 'KEY=test', 'key', '{}']);
  assert.equal(has('other.local.json'), false, 'an ignored file that no line names stays behind');
  assert.equal(has('notes.txt'), false, 'a file that Git would show as new stays behind');
  assert.equal(has('node_modules'), false, 'packages that no line names are not searched');

  // The copies are no changes: nothing can be committed by mistake, and the worktree can go again.
  const worktrees = new Worktrees(p.data);
  assert.deepEqual(await worktrees.status(launch.worktree), { dirty: false, ahead: 0 });
  fs.writeFileSync(path.join(launch.cwd, '.env'), 'KEY=changed here');
  await worktrees.remove(launch.worktree);
  assert.equal(fs.existsSync(launch.cwd), false);
  assert.equal(fs.readFileSync(path.join(p.repo, '.env'), 'utf8'), 'KEY=main', 'the file in the repository folder is its own');
});

test('a file that the new worktree would show as new stays behind, so that no secret can be committed there', async t => {
  const p = project(t, { '.gitignore': 'dist/\n', '.worktreeinclude': '.env\n' }, { '.env': 'KEY=1' });
  p.write({ '.gitignore': 'dist/\n.env\n' });
  p.add();
  assert.equal(await takeIgnoredFiles(p.repo, p.work), '');
  assert.equal(p.has('.env'), false, 'the rule that ignores it is not committed yet');
  git(p.repo, 'commit', '-q', '-am', 'ignore it'); git(p.work, 'merge', '-q', 'main');
  assert.equal(await takeIgnoredFiles(p.repo, p.work), '');
  assert.equal(p.read('.env'), 'KEY=1');
});

test('existing files and linked folders are left alone, and what stays behind is named', async t => {
  const p = project(t, { '.gitignore': '.env*\nnode_modules/\ndata/\n', '.worktreeinclude': '.env*\nnode_modules/\ndata/\n' }, {
    '.env': 'KEY=main', '.env.b': 'b', 'node_modules/a/index.js': '1', 'data/one.db': 'x'.repeat(700 * 1024), 'data/two.db': 'x'.repeat(700 * 1024), 'data/outside/secret.txt': 'x'
  });
  p.add(); fs.writeFileSync(path.join(p.work, '.env'), 'KEY=own');
  const outside = path.join(p.root, 'outside'); fs.mkdirSync(outside); fs.writeFileSync(path.join(outside, 'secret.txt'), 'x');
  fs.rmSync(path.join(p.repo, 'data', 'outside'), { recursive: true });
  fs.symlinkSync(outside, path.join(p.repo, 'data', 'outside'), 'junction');
  const note = await takeIgnoredFiles(p.repo, p.work, { maxMegabytes: 1 });
  assert.equal(p.read('.env'), 'KEY=own', 'a file that is there already is never overwritten');
  assert.equal(p.read('.env.b'), 'b');
  assert.equal(p.has('data/outside/secret.txt'), false, 'nothing from outside the repository comes along');
  assert.deepEqual([p.has('data/one.db'), p.has('data/two.db')], [true, false]);
  assert.match(note, /^1 file named in \.worktreeinclude stayed behind\. A worktree gets up to 1000 files and 1 MB\./);

  // Task worktrees share the installed packages through a link: naming them in the list copies nothing into the repository folder.
  const second = path.join(p.root, 'second'); git(p.repo, 'worktree', 'add', '-q', '-b', 'second', second);
  fs.rmSync(path.join(p.repo, 'data'), { recursive: true });
  assert.equal(await fillWorktree(p.repo, second), '');
  assert.equal(fs.lstatSync(path.join(second, 'node_modules')).isSymbolicLink(), true);
  assert.equal(fs.readFileSync(path.join(second, '.env'), 'utf8'), 'KEY=main');
  // On Linux and the Mac Git takes the link for a file, and a line that ends with a slash names folders only.
  assert.deepEqual(git(second, 'status', '--porcelain').split('\n').filter(line => line && line !== '?? node_modules'), [], 'the copied files are no changes');
});

test('a long list ends at the limit, and a repository without a list is not searched', async t => {
  const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`cache/${String(i).padStart(2, '0')}-${'long-name-'.repeat(8)}.bin`, String(i)]));
  const p = project(t, { '.gitignore': 'cache/\n*.tmp\n' }, { ...many, ...Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`${'deep/'.repeat(6)}${'name-'.repeat(12)}${i}.tmp`, '1'])) });
  p.add();
  assert.equal(await takeIgnoredFiles(p.repo, p.work), '');
  assert.equal(p.has('cache'), false);
  p.write({ '.worktreeinclude': '/cache\n**/*.tmp\n' });
  assert.match(await takeIgnoredFiles(p.repo, p.work, { maxFiles: 410 }), /^30 files named in \.worktreeinclude stayed behind\. A worktree gets up to 410 files and 200 MB\.$/);
  assert.equal(await takeIgnoredFiles(p.repo, p.work), '', 'a second try brings the rest');
  assert.equal(fs.readdirSync(path.join(p.work, 'cache')).length, 40);
  assert.equal(fs.readdirSync(path.join(p.work, ...Array(6).fill('deep'))).length, 400);
});

test('ignored folders are searched only when a line names them', () => {
  const folders = ['node_modules/', 'dist/', 'packages/a/dist/', 'config/local/', 'packages/b/config/', '.venv/', 'pkg.egg-info/'];
  const named = list => namedFolders(folders, list);
  assert.deepEqual(named('.env*\n*.key\n# dist/\n!dist/\n\n'), []);
  assert.deepEqual(named('dist/\n'), ['dist/', 'packages/a/dist/']);
  assert.deepEqual(named('/dist/\r\n'), ['dist/']);
  assert.deepEqual(named('config/local/*.json'), ['config/local/']);
  assert.deepEqual(named('node_modules/some-package/settings.json'), ['node_modules/']);
  assert.deepEqual(named('**/config/local.json'), ['config/local/', 'packages/b/config/']);
  assert.deepEqual(named('*.egg-info'), ['pkg.egg-info/']);
  assert.deepEqual(named('.ven[v]'), ['.venv/'], 'an unusual line searches rather more than too little');
  assert.deepEqual(named('*'), folders);
});
