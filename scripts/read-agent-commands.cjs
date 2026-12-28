'use strict';
// Reads the slash commands of the installed Claude Code and Codex into electron/agent-command-list.cjs, which the phone
// shows when a message starts with "/". Each program runs hidden in an empty folder with an invented account and a
// small server on this PC in place of a model, and its own menu is read line by line. No account, no cost.
// Antigravity cannot start without its account, so its commands come from its public reference.
// Run it before a release. Usage: node scripts/read-agent-commands.cjs <paths of claude and codex> [antigravity]
const fs = require('node:fs'), path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const pty = require('node-pty');
const { Terminal } = require('@xterm/headless');
const { AccountProfiles } = require('../electron/account-profiles.cjs');
const { OFFLINE, modelServer, testAccount } = require('./fixtures/model-server.cjs');
// Codex does not accept a home in the system's temporary folder.
const DATA = path.join(__dirname, '../test-data');
const OUT = path.join(__dirname, '../electron/agent-command-list.cjs'), COLS = 220, ROWS = 60, MOST = 250;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const ANTIGRAVITY = 'https://antigravity.google/docs/cli/reference.md';
const wantsAntigravity = process.argv.includes('antigravity');
const programs = Object.fromEntries(process.argv.slice(2).filter(value => value !== 'antigravity').map(file => [path.basename(file, path.extname(file)).toLowerCase(), path.resolve(file)]));
if (!programs.claude && !programs.codex && !wantsAntigravity) throw new Error('Name the installed programs: node scripts/read-agent-commands.cjs <paths of claude and codex> [antigravity]');

/** What a command does, as a sentence without the model of the moment or a tag in front. */
function plain(text) {
  const value = text.replace(/\s+/g, ' ').replace(/^\[[^\]]*\]\s*/, '').replace(/^\S+ · /, '').replace(/ \(currently [^)]*\)$/, '').trim();
  return value.charAt(0).toUpperCase() + value.slice(1);
}
/** A row of the menu: the marker of the chosen one, the command with its other names, and what it does. */
function row(line) {
  const found = /^\s*(?:[❯›>]\s+)?\/([a-z][\w-]*)((?:\s\([^)]*\))?)\s{2,}(\S.*)$/.exec(line);
  return found && { name: found[1], about: plain(found[3]) };
}
/** The commands in the tables of Antigravity's reference: | **[`/name`](link) `what follows`** | group | other name | what it does | */
async function antigravity() {
  const reply = await fetch(ANTIGRAVITY, { signal: AbortSignal.timeout(20000) });
  if (!reply.ok) throw new Error(`Antigravity's reference answers with ${reply.status}.`);
  const bare = text => text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|`/g, '').trim();
  const commands = (await reply.text()).split('\n').filter(line => /^\| \*\*\[?`\//.test(line)).map(line => {
    const cells = line.replace(/^\| | \|\s*$/g, '').split(' | '), [, name, follows] = /^\/([a-z][\w-]*)\s*(.*)$/.exec(bare(cells[0]));
    return { name, about: plain(bare(cells.at(-1)).split(/(?<=\.)\s/)[0]).replace(/\.$/, ''), ...(follows ? { follows } : {}) };
  });
  // A command of two words is part of the one before it.
  return { version: `reference of ${new Date().toISOString().slice(0, 10)}`, commands: commands.filter((item, i) => commands.findIndex(other => other.name === item.name) === i).sort((a, b) => a.name.localeCompare(b.name)) };
}
async function menu(agent, executable, env, cwd) {
  const term = new Terminal({ cols: COLS, rows: ROWS, allowProposedApi: true, scrollback: 0 });
  const child = pty.spawn(executable, agent === 'codex' ? ['--no-daemon'] : [], { name: 'xterm-256color', cols: COLS, rows: ROWS, cwd, env });
  child.onData(data => term.write(data)); term.onData(data => child.write(data));
  const lines = () => Array.from({ length: ROWS }, (_, i) => term.buffer.active.getLine(term.buffer.active.baseY + i)?.translateToString(true) || '');
  const until = async (test, seconds, what) => { for (const end = Date.now() + seconds * 1000; ;) { if (lines().some(line => test.test(line))) return; if (Date.now() > end) throw new Error(`${agent} does not show ${what}:\n${lines().filter(Boolean).join('\n')}`); await wait(100); } };
  try {
    await until(agent === 'codex' ? /^\s*›/ : /^\s*❯/, 25, 'its prompt'); await wait(1500);
    if (lines().some(line => /keep manual mode/.test(line))) { child.write('\x1b'); await wait(1500); }
    child.write('/'); await until(/^\s*(?:[❯›]\s+)?\/[a-z][\w-]*\s{2,}\S/, 10, 'its commands'); await wait(500);
    const found = new Map(); let quiet = 0;
    for (let i = 0; i < MOST && quiet < 12; i++) {
      const before = found.size;
      for (const item of lines().map(row).filter(Boolean)) if (!found.has(item.name)) found.set(item.name, item);
      quiet = found.size > before ? 0 : quiet + 1;
      child.write('\x1b[B'); await wait(70);
    }
    return [...found.values()];
  } finally { child.kill(); }
}
/** Claude Code also names what can follow a command, without a message to a model. */
function hints(executable, env, cwd) {
  return new Promise(resolve => {
    const child = spawn(executable, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'], { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let text = ''; const end = value => { clearTimeout(timer); child.kill(); resolve(value); }, timer = setTimeout(() => end({}), 20000);
    child.stdout.on('data', data => {
      text += data;
      for (const line of text.split('\n').slice(0, -1)) try { const list = JSON.parse(line).response?.response?.commands; if (list) end(Object.fromEntries(list.map(item => [item.name, item.argumentHint || '']))); } catch {}
    });
    child.stdin.write(`${JSON.stringify({ type: 'control_request', request_id: '1', request: { subtype: 'initialize' } })}\n`);
  });
}
async function read(agent, executable, url) {
  fs.mkdirSync(DATA, { recursive: true });
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(DATA, 'commands-'))), cwd = path.join(folder, 'work'); fs.mkdirSync(cwd);
  try {
    const accounts = new AccountProfiles(folder), id = testAccount(accounts, agent, 'Reader', url, cwd);
    const env = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(CLAUDE|ANTHROPIC|CODEX|OPENAI|PADDOCK)/i.test(name))), ...OFFLINE, TERM: 'xterm-256color', [agent === 'codex' ? 'CODEX_HOME' : 'CLAUDE_CONFIG_DIR']: accounts.getAccount(id, agent).configDir };
    const [commands, follows] = await Promise.all([menu(agent, executable, env, cwd), agent === 'claude' ? hints(executable, env, cwd) : {}]);
    const version = /\d+\.\d+\.\d+/.exec(execFileSync(executable, ['--version'], { env, encoding: 'utf8', windowsHide: true }))[0];
    return { version, commands: commands.sort((a, b) => a.name.localeCompare(b.name)).map(({ name, about }) => ({ name, about, ...(follows[name] ? { follows: follows[name] } : {}) })) };
  } finally { await wait(1500); fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); }
}
(async () => {
  const server = await modelServer(async () => 'Fine.'), known = { ...require(OUT) };
  try {
    const results = await Promise.all([...Object.entries(programs).map(async ([agent, executable]) => [agent, await read(agent, executable, server.url)]), ...(wantsAntigravity ? [antigravity().then(result => ['antigravity', result])] : [])]);
    for (const [agent, result] of results) { if (result.commands.length < 10) throw new Error(`Only ${result.commands.length} commands were read from ${agent}.`); known[agent] = result; console.log(`${agent} ${result.version}: ${result.commands.length} commands`); }
    fs.writeFileSync(OUT, `'use strict';\n// Written by scripts/read-agent-commands.cjs from the programs' own menus and Antigravity's reference.\nmodule.exports = ${JSON.stringify(known, null, 1)};\n`);
  } finally { server.close(); }
  process.exit(0);
})().catch(error => { console.error(error); process.exit(1); });
