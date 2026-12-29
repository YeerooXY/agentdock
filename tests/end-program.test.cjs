'use strict';
// The end of a console ends the commands of its chat too, also those that the program started apart from its terminal.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawn } = require('node:child_process');
const { endProgram, commandsOf } = require('../electron/end-program.cjs');

const BIN = 'C:\\Program Files\\Git\\bin\\bash.exe', GIT = 'C:\\Program Files\\Git\\usr\\bin\\';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

test('a script in Git Bash belongs to its chat although its parent is gone', () => {
  // Recorded on 29 December 2026: Claude Code, a command that runs a script, and its pause.
  const list = [
    { pid: 301248, parent: 299692, at: 100, file: 'C:\\Users\\me\\.local\\bin\\claude.exe' },
    { pid: 312552, parent: 301248, at: 101, file: 'C:\\Paddock\\node.exe' },
    { pid: 311304, parent: 301248, at: 200, file: BIN },
    { pid: 305504, parent: 311304, at: 201, file: `${GIT}bash.exe`, group: 'git 296841' },
    { pid: 268704, parent: 311752, at: 208, file: `${GIT}bash.exe`, group: 'git 296841' },
    { pid: 306100, parent: 302768, at: 300, file: `${GIT}sleep.exe`, group: 'git 296841' },
    { pid: 306200, parent: 268704, at: 301, file: 'C:\\Python\\python.exe' },
    { pid: 309244, parent: 299692, at: 100, file: 'C:\\Users\\me\\.local\\bin\\claude.exe' },
    { pid: 303048, parent: 309244, at: 250, file: BIN },
    { pid: 311004, parent: 303048, at: 251, file: `${GIT}bash.exe`, group: 'git 301411' }
  ];
  assert.deepEqual(commandsOf(list, 301248).sort(), [268704, 305504, 306100, 306200, 311304], 'its tool server ends by itself, and the other chat goes on');
  assert.deepEqual(commandsOf(list, 309244).sort(), [303048, 311004]);
  assert.deepEqual(commandsOf(list, 1), [], 'a program that has ended already');
});

test('an old program whose parent had the same number is left alone', () => {
  const program = { pid: 4242, parent: 1, at: 100, file: 'claude.exe' };
  assert.deepEqual(commandsOf([program, { pid: 197240, parent: 4242, at: 50, file: BIN }, { pid: 5, parent: 4242, at: 150, file: BIN }, { pid: 6, parent: 5, at: 140, file: BIN }], 4242), [5]);
  assert.deepEqual(commandsOf([program, { pid: process.pid, parent: 4242, at: 150, file: BIN }], 4242), [], 'never Paddock itself');
});

test('a quiet chat only closes its terminal', async () => {
  const closed = [], terminal = { pid: process.pid, kill: () => closed.push('closed') };
  for (const state of ['open', 'ready', 'error']) await endProgram({ terminal, state });
  await endProgram({ terminal: { kill: terminal.kill }, state: 'active' });
  assert.equal(closed.length, 4);
});

const shell = process.platform === 'win32' ? [path.join(process.env.ProgramFiles || '', 'Git', 'bin', 'bash.exe')].find(fs.existsSync) : '/bin/sh';
test('commands that were started apart from the terminal end with their program', { skip: !shell && 'needs Git Bash' }, async t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-end-')), script = path.join(folder, 'count.sh');
  t.after(() => fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  fs.writeFileSync(script, 'i=0\nwhile [ $i -lt 60 ]; do echo $i >> "$1"; i=$((i+1)); sleep 0.5; done\n');
  const counted = name => { try { return fs.readFileSync(path.join(folder, name), 'utf8').length; } catch { return 0; } };
  const posix = file => file.replaceAll('\\', '/');
  // A program that starts a command as Claude Code does, and one that does the same for another chat.
  const chat = name => {
    const args = ['-c', `sh "${posix(script)}" "${posix(path.join(folder, name))}"; echo done`];
    const program = spawn(process.execPath, ['-e', `require('node:child_process').spawn(${JSON.stringify(shell)}, ${JSON.stringify(args)}, { detached: process.platform !== 'win32', windowsHide: true, stdio: 'ignore' }); setInterval(() => {}, 1000);`], { stdio: 'ignore', windowsHide: true });
    return { terminal: { pid: program.pid, kill: () => program.kill() }, state: 'ready', background: ['Count'] };
  };
  const mine = chat('mine'), other = chat('other');
  try {
    for (let i = 0; i < 60 && !(counted('mine') && counted('other')); i++) await wait(250);
    assert.ok(counted('mine') && counted('other'), 'both commands run');
    await endProgram(mine);
    const mineThen = counted('mine'), otherThen = counted('other'); await wait(1800);
    assert.equal(counted('mine'), mineThen, 'the command has ended');
    assert.ok(counted('other') > otherThen, 'the other chat goes on');
  } finally { await endProgram(other); }
  const then = counted('other'); await wait(1200); assert.equal(counted('other'), then);
});
