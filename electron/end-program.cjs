'use strict';
// Ends the program of a console together with its commands. Claude Code starts each command apart from its terminal, so
// after the terminal is closed the command goes on unseen, and the chat is told that it has stopped.
const { execFile, execFileSync } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path');
const { isWindows, powershell } = require('./platform.cjs');

const isShell = item => /(?:^|[\\/])-?(?:bash|sh|zsh|dash|fish|pwsh|powershell)(?:\.exe)?$/i.test(item.file);
// A slow PC needs several seconds for the list. Without it the commands would stay behind unseen.
const LIMITS = { timeout: 10_000, maxBuffer: 8 * 1024 * 1024, windowsHide: true };
const run = (file, args) => new Promise(resolve => execFile(file, args, LIMITS, (_error, text) => resolve(String(text || ''))));
const WINDOWS_LIST = "Get-CimInstance -Query 'SELECT ProcessId, ParentProcessId, CreationDate, ExecutablePath FROM Win32_Process' | Where-Object CreationDate | ForEach-Object { '{0} {1} {2} {3}' -f $_.ProcessId, $_.ParentProcessId, ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds(), $_.ExecutablePath }";

async function windowsPrograms() {
  const list = (await run(powershell(), ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_LIST])).split(/\r?\n/)
    .map(line => /^(\d+) (\d+) (\d+) (.*)$/.exec(line)).filter(Boolean).map(([, pid, parent, at, file]) => ({ pid: +pid, parent: +parent, at: +at, file }));
  // A script in Git Bash loses its link to what started it. It keeps a group, which only Git Bash's own list shows.
  const lists = new Set(list.filter(isShell).map(item => path.join(path.dirname(item.file), 'ps.exe')));
  for (const file of lists) {
    if (!fs.existsSync(file)) continue;
    for (const line of (await run(file, ['-l'])).split(/\r?\n/)) {
      const [, group, pid] = /^\s*[A-Z]?\s+\d+\s+\d+\s+(\d+)\s+(\d+)\s/.exec(line) || [], item = pid && list.find(one => one.pid === +pid);
      if (item) item.group = `${file} ${group}`;
    }
  }
  return list;
}
const otherPrograms = () => execFileSync('ps', ['-axo', 'pid=,ppid=,pgid=,comm='], { ...LIMITS, encoding: 'utf8' }).split('\n')
  .map(line => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(line)).filter(Boolean).map(([, pid, parent, group, file]) => ({ pid: +pid, parent: +parent, group, file }));

// Consoles that close at the same moment, as all do when Paddock quits, share one list.
let listing = null;
function runningPrograms() {
  if (!isWindows) return otherPrograms();
  if (!listing) { listing = windowsPrograms(); setImmediate(() => { listing = null; }); }
  return listing;
}

/** The commands of a running program: the shells it opened, what came from them, and whatever shares a group with one of these. */
function commandsOf(list, program) {
  const start = list.find(item => item.pid === program), found = new Map(), groups = new Set();
  if (!start) return [];
  for (let known = -1; known !== found.size;) {
    known = found.size;
    for (const item of list) {
      if (found.has(item.pid) || [program, process.pid].includes(item.pid)) continue;
      // Windows keeps the number of a parent that is long gone, and gives that number to new programs.
      const parent = item.parent === program ? isShell(item) && start : found.get(item.parent);
      if (!(parent && !(item.at < parent.at)) && !groups.has(item.group)) continue;
      found.set(item.pid, item); if (item.group) groups.add(item.group);
    }
  }
  return [...found.keys()];
}

/** Closes the terminal. When the chat is at work or has something running, its commands are looked up first and end with it. */
async function endProgram(session) {
  const { terminal, state, background } = session, works = ['active', 'attention'].includes(state) || background?.length > 0;
  if (!works || !Number.isInteger(terminal.pid)) return terminal.kill();
  let left = [];
  try { left = commandsOf(await runningPrograms(), terminal.pid); }
  finally { terminal.kill(); }
  if (!left.length) return;
  if (isWindows) await run(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/F', '/T', ...left.flatMap(pid => ['/PID', String(pid)])]);
  else for (const pid of left) try { process.kill(pid, 'SIGKILL'); } catch {}
}

module.exports = { endProgram, commandsOf };
