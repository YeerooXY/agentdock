'use strict';
// The files that a run of "Keep going" changed, with real folders and real Git.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { CodePanel } = require('../electron/code-panel.cjs');
const { GoalChanges } = require('../electron/goal-changes.cjs');
const { mobileGoals } = require('../electron/goal-commands.cjs');
const { Workbench } = require('../electron/workbench.cjs');
const { PNG } = require('./fixtures/goal-console.cjs');

const ID = '11111111-2222-4333-8444-555555555555';
function made(t, { repository = true } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-changes-'))), cwd = path.join(root, 'project'), data = path.join(root, 'data');
  fs.mkdirSync(cwd); t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  // Without the cleanup that Git starts by itself after a commit, which would change the repository while the test looks at it.
  const git = (folder, ...args) => execFileSync('git', ['-c', 'maintenance.auto=false', '-c', 'gc.auto=0', '-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const write = (name, text) => { const file = path.join(cwd, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
  const commit = folder => { git(folder, 'init', '-q'); git(folder, 'config', 'core.autocrlf', 'false'); git(folder, 'add', '-A'); git(folder, 'commit', '-q', '-m', 'first'); };
  const goal = { id: ID, consoleKey: 'key', cwd, state: 'working', round: 1, startedAt: 1000 }, sessions = new Map();
  const goals = { time: 1000, now: () => goals.time++, items: [goal], updates: 0, get: () => goal, getSessions: () => ({ items: sessions }), update: (item, fields) => { goals.updates++; Object.assign(item, fields); } };
  const cover = text => /BEGIN PRIVATE KEY/.test(text) ? null : text.replaceAll('my-secret-token', '[redacted]');
  const changes = new GoalChanges(goals, { root: data, cover });
  return { root, cwd, data, git, write, commit, goal, goals, sessions, cover, changes, remove: name => fs.rmSync(path.join(cwd, name)), files: async round => (await changes.list({ id: ID, round })).files.map(({ stamp, ...file }) => file) };
}
/** Everything in the repository of the person that Git writes. */
const inside = folder => { const list = fs.readdirSync(path.join(folder, '.git'), { recursive: true, withFileTypes: true }).filter(item => item.isFile()).map(item => path.join(item.parentPath, item.name)).sort(); return createHash('sha256').update(list.map(file => file + fs.readFileSync(file).toString('hex')).join()).digest('hex'); };

test('a run shows what it changed, and the repository of the person stays as it was', async t => {
  const f = made(t); f.write('a.js', 'one\ntwo\nthree\n'); f.write('gone.js', 'old\n'); f.write('old/name.js', 'the same words\nin a file\nthat moves\n'); f.write('.gitignore', 'ignored/\n'); f.write('settled.js', 'x\n'); f.commit(f.cwd);
  // What was open before the start is no change of the run.
  f.write('settled.js', 'changed by the person\n'); f.write('draft.md', 'mine\n'); f.write('.env', 'A=1\n'); const before = inside(f.cwd);
  await f.changes.mark(f.goal, 0); assert.deepEqual(await f.files(), []);
  f.write('a.js', 'one\n2\nthree\nfour\n'); f.write('new/b.js', 'x\ny\n'); f.remove('gone.js'); f.write('new/name.js', fs.readFileSync(path.join(f.cwd, 'old/name.js'))); f.remove('old/name.js');
  f.write('.env', 'A=1\nB=2\n'); f.write('big.txt', 'x'.repeat(1024 * 1024 + 1)); f.write('ignored/c.js', 'z'); f.write('picture.png', PNG); f.write('data.bin', Buffer.from([0, 1, 2])); f.write('draft.md', 'mine\nand more\n');
  assert.deepEqual(await f.files(), [{ file: '.env', kind: 'changed', why: 'private' }, { file: 'a.js', kind: 'changed', added: 2, removed: 1 }, { file: 'big.txt', kind: 'added', why: 'large' }, { file: 'data.bin', kind: 'added', binary: true }, { file: 'draft.md', kind: 'changed', added: 1, removed: 0 },
    { file: 'gone.js', kind: 'removed', added: 0, removed: 1 }, { file: 'new/b.js', kind: 'added', added: 2, removed: 0 }, { file: 'new/name.js', kind: 'renamed', was: 'old/name.js', added: 0, removed: 0 }, { file: 'picture.png', kind: 'added', binary: true }]);
  assert.deepEqual(f.goal.changes, { files: 9, added: 5, removed: 2 }); const { updates } = f.goals; await f.files(); assert.equal(f.goals.updates, updates, 'the same numbers are no news');
  assert.equal(inside(f.cwd), before);

  const file = (name, more) => f.changes.file({ id: ID, file: name, ...more });
  assert.deepEqual((await file('a.js')).lines, ['@@ -1,3 +1,4 @@', ' one', '-two', '+2', ' three', '+four']);
  assert.deepEqual((({ before: was, after, places }) => [was, after, places])(await file('a.js', { whole: true })), ['one\ntwo\nthree\n', 'one\n2\nthree\nfour\n', [[2, 1, 2, 1], [3, 0, 4, 1]]]);
  assert.deepEqual((({ before: was, after }) => [was, after])(await file('new/b.js', { whole: true })), ['', 'x\ny\n']); assert.deepEqual((await file('gone.js')).lines, ['@@ -1 +0,0 @@', '-old']);
  const picture = await file('picture.png'); assert.deepEqual([picture.picture, picture.before, picture.after], [true, null, `data:image/png;base64,${PNG.toString('base64')}`]);
  assert.deepEqual([(await file('data.bin')).why, (await file('big.txt')).why, (await file('.env')).why, 'lines' in await file('.env')], ['binary', 'large', 'private', false]);
  await assert.rejects(file('settled.js'), /the same again/);
});

test('keys in a file stay hidden, and a very long file says what is left out', async t => {
  const f = made(t); f.commit = null; await f.changes.mark(f.goal, 0);
  f.write('key.txt', '-----BEGIN PRIVATE KEY-----\n'); f.write('call.js', 'send("my-secret-token")\n'); f.write('long.txt', 'line\n'.repeat(4000)); f.write('wide.js', `${'x'.repeat(50_000)}\n`); f.write('packed.js', `${'y'.repeat(3000)}\n`.repeat(300));
  await f.files(); const file = name => f.changes.file({ id: ID, file: name });
  assert.equal((await file('key.txt')).why, 'private'); assert.deepEqual((await file('call.js')).lines, ['@@ -0,0 +1 @@', '+send("[redacted]")']);
  assert.equal((await file('wide.js')).lines[1], `+${'x'.repeat(1999)}…`); const packed = await file('packed.js'); assert.deepEqual([packed.lines.length, packed.more], [250, 51], 'the phone gets half a million characters at most'); const long = await file('long.txt'); assert.deepEqual([long.lines.length, long.more], [3000, 1001]); assert.equal((await f.changes.file({ id: ID, file: 'key.txt', whole: true })).why, 'private');
});

test('each round has its own changes, and what the person did in a pause belongs to none', async t => {
  const f = made(t); f.write('a.js', '1\n'); f.commit(f.cwd); Object.assign(f.goal, { now: 'p1' }); await f.changes.mark(f.goal, 0);
  f.write('a.js', '1\n2\n'); await f.changes.mark(f.goal, 1); assert.deepEqual(f.goal.changes, { files: 1, added: 1, removed: 0 });
  Object.assign(f.goal, { round: 2, now: 'p2' }); f.write('b.js', 'b\n'); f.goal.state = 'paused'; await f.changes.mark(f.goal, 2);
  f.write('mine.js', 'by hand\n'); assert.deepEqual((await f.files()).map(({ file }) => file), ['a.js', 'b.js'], 'a pause ends the run for now');
  await f.changes.goOn(f.goal); Object.assign(f.goal, { state: 'working', round: 3 }); f.write('c.js', 'c\n');
  const names = async round => (await f.files(round)).map(({ file }) => file);
  assert.deepEqual([await names(1), await names(2), await names(3), await names()], [['a.js'], ['b.js'], ['c.js'], ['a.js', 'b.js', 'c.js', 'mine.js']]);
  const { rounds } = await f.changes.list({ id: ID }); assert.deepEqual(rounds.map(({ round, point, until }) => [round, point, until === null]), [[3, 'p2', true], [2, 'p2', false], [1, 'p1', false]]); assert.ok(rounds[0].from > rounds[1].until);
  await assert.rejects(f.changes.list({ id: ID, round: 9 }), /not there any more/);
  // A check that ends early and comes again is still the same round.
  await f.changes.mark(f.goal, 3); f.write('d.js', 'd\n'); await f.changes.mark(f.goal, 3); Object.assign(f.goal, { state: 'done' }); f.write('late.js', 'after the end\n');
  assert.deepEqual([await names(3), await names()], [['c.js', 'd.js'], ['a.js', 'b.js', 'c.js', 'd.js', 'mine.js']]);
});

test('after a restart of Paddock the run still knows its files, and the round that was cut off ends there', async t => {
  const f = made(t); f.write('a.js', '1\n'); f.commit(f.cwd); await f.changes.mark(f.goal, 0); f.write('a.js', '2\n'); f.goal.state = 'paused';
  const again = new GoalChanges(f.goals, { root: f.data }); assert.deepEqual((await again.list({ id: ID })).files.map(({ file, kind }) => [file, kind]), [['a.js', 'changed']]);
  f.write('b.js', 'later\n'); assert.equal((await again.list({ id: ID })).files.length, 1);
  // A run that is finished is not looked at again, so its list comes from the copies alone.
  f.goal.state = 'done'; const last = new GoalChanges(f.goals, { root: f.data }); assert.deepEqual((await last.file({ id: ID, file: 'a.js' })).lines, ['@@ -1 +1 @@', '-1', '+2']); assert.equal((await last.list({ id: ID, round: 1 })).files.length, 1);
  const other = path.join(f.data, 'goal-changes', '99999999-2222-4333-8444-555555555555'); fs.mkdirSync(other); await again.clear(); assert.deepEqual(fs.readdirSync(path.dirname(other)), [ID]);
  await again.drop(f.goal); assert.deepEqual(fs.readdirSync(path.dirname(other)), []); await assert.rejects(new GoalChanges(f.goals, { root: f.data }).list({ id: ID }), /before Paddock kept the files/);
});

test('a folder without Git works too, also with repositories in it and with one that the agent makes', async t => {
  const f = made(t); f.write('notes.txt', 'a\r\nb\r\n'); f.write('node_modules/x/index.js', 'x'); f.write('app/main.js', '1\n'); f.commit(path.join(f.cwd, 'app')); f.write('app/open.js', 'draft\n'); f.write('photo.jpg', PNG);
  const before = inside(path.join(f.cwd, 'app')); await f.changes.mark(f.goal, 0); assert.deepEqual(await f.files(), []); assert.equal(fs.existsSync(path.join(f.cwd, '.git')), false);
  f.write('notes.txt', 'a\r\nB\r\n'); f.write('node_modules/x/index.js', 'y'); f.write('app/main.js', '1\n2\n'); f.write('app/open.js', 'done\n'); f.write('photo.jpg', Buffer.concat([PNG, PNG])); f.write('tool/run.py', 'print(1)\n'); f.commit(path.join(f.cwd, 'tool'));
  assert.deepEqual(await f.files(), [{ file: 'app/main.js', kind: 'changed', added: 1, removed: 0 }, { file: 'app/open.js', kind: 'changed', added: 1, removed: 1 }, { file: 'notes.txt', kind: 'changed', added: 1, removed: 1 }, { file: 'photo.jpg', kind: 'changed', why: 'large' }, { file: 'tool/run.py', kind: 'added', added: 1, removed: 0 }]);
  assert.deepEqual((await f.changes.file({ id: ID, file: 'notes.txt' })).lines, ['@@ -1,2 +1,2 @@', ' a', '-b', '+B']); assert.equal(inside(path.join(f.cwd, 'app')), before);
  fs.rmSync(path.join(f.cwd, 'app'), { recursive: true, force: true }); assert.deepEqual((await f.files())[0], { file: 'app/', kind: 'removed', why: 'folder' }); assert.equal((await f.changes.file({ id: ID, file: 'app/' })).why, 'folder');
});

test('a folder that the repository around it leaves out has its own list, and a folder inside a repository uses that one', async t => {
  const f = made(t); f.write('.gitignore', 'trials/\n'); f.write('app/main.js', '1\n'); f.commit(f.cwd); f.write('trials/one/a.js', '1\n'); const before = inside(f.cwd), top = f.cwd;
  Object.assign(f.goal, { cwd: path.join(top, 'trials', 'one') }); await f.changes.mark(f.goal, 0); f.write('trials/one/a.js', '2\n'); f.write('trials/one/b.js', 'b\n'); f.write('app/main.js', '2\n');
  assert.deepEqual((await f.files()).map(({ file, kind }) => [file, kind]), [['a.js', 'changed'], ['b.js', 'added']]); assert.equal(inside(top), before);
  Object.assign(f.goal, { cwd: path.join(top, 'app') }); await f.changes.drop(f.goal); await f.changes.mark(f.goal, 0); f.write('app/main.js', '3\n'); f.write('README.md', 'r\n');
  assert.deepEqual((await f.files()).map(({ file, kind }) => [file, kind]), [['README.md', 'added'], ['app/main.js', 'changed']]);
});

test('one file that cannot be read does not keep the others out, and another console in the folder is named', async t => {
  const f = made(t); f.write('a.js', '1\n'); f.commit(f.cwd); await f.changes.mark(f.goal, 0); const { history } = f.changes.run(f.goal), { git } = history;
  history.git = (part, args, input) => args.includes('update-index') && input.includes('locked.db3') ? Promise.reject(new Error('Permission denied')) : git.call(history, part, args, input);
  f.write('a.js', '2\n'); f.write('b.js', '2\n'); f.write('c.js', '2\n'); f.write('locked.db3', 'x');
  assert.deepEqual((await f.files()).map(({ file, kind, why }) => [file, kind, why]), [['a.js', 'changed', undefined], ['b.js', 'added', undefined], ['c.js', 'added', undefined], ['locked.db3', 'added', 'large']]);
  const shared = async () => (await f.changes.list({ id: ID })).shared; assert.equal(await shared(), false);
  f.sessions.set('one', { consoleKey: 'key', cwd: f.cwd, lastInputAt: 1e9 }); f.sessions.set('two', { consoleKey: 'other', cwd: path.join(f.root, 'elsewhere'), lastInputAt: 1e9 }); f.sessions.set('three', { consoleKey: 'third', cwd: f.root, lastInputAt: 5 }); assert.equal(await shared(), false);
  f.sessions.get('three').lastInputAt = 1e9; assert.equal(await shared(), true);
});

test('without Git, or with a folder that is gone, the work goes on and the screen says why there is no list', async t => {
  const f = made(t), { history } = f.changes.run(f.goal); history.take = async () => { throw Object.assign(new Error('Git is not installed on the PC. Install it from git-scm.com, then try again.'), { code: 'PADDOCK_GIT_MISSING' }); };
  await f.changes.mark(f.goal, 0); await f.changes.goOn(f.goal); await assert.rejects(f.changes.list({ id: ID }), /Git is not installed on the PC/);
  history.take = async () => { throw Object.assign(new Error('Command failed: git ls-files'), { killed: true }); }; await f.changes.mark(f.goal, 0); await assert.rejects(f.changes.list({ id: ID }), /too many files to compare/);
});

test('the window and the phone read the changed files, and a key that Paddock keeps stays hidden in them', async t => {
  const f = made(t), workbench = new Workbench(f.data, {}, { nativeImage: {} }, { testMode: true, onChange() {}, getSessions: () => ({ items: f.sessions }) }), { goals } = workbench;
  workbench.turns = { codePanel: new CodePanel({ items: f.sessions }, { getSecrets: () => ['a-saved-key-of-paddock'] }) }; goals.items.push(f.goal); t.after(() => goals.pulse.stop());
  await goals.changes.mark(f.goal, 0); f.write('call.js', 'send("a-saved-key-of-paddock")\n'); f.write('cert.txt', '-----BEGIN PRIVATE KEY-----\n');
  const list = await workbench.call('goals.files', { id: ID }); assert.deepEqual(list.files.map(({ file, added }) => [file, added]), [['call.js', 1], ['cert.txt', 1]]); assert.deepEqual(list.total, { files: 2, added: 2, removed: 0 });
  const phone = mobileGoals(() => goals), ask = (method, more) => phone[`goals.${method}`]({}, { id: ID, ...more });
  assert.deepEqual((await ask('file', { file: 'call.js' })).lines, ['@@ -0,0 +1 @@', '+send("[redacted]")']); assert.equal((await workbench.call('goals.file', { id: ID, file: 'call.js', whole: true })).after, 'send("[redacted]")\n');
  assert.equal((await ask('file', { file: 'cert.txt' })).why, 'private'); assert.deepEqual((await ask('files')).files.length, 2); await assert.rejects(ask('files', { id: 'gone' }), /closed already/); await assert.rejects(ask('time', { minutes: 5 }), /between 10 minutes and 30 days/);
});
