'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile, spawn } = require('node:child_process');
const { Worker } = require('node:worker_threads');
const { codexLimits } = require('./domain.cjs');
const { UsageError, responseError } = require('./subscription-usage.cjs');
// Codex reader failures carry a status and a reason the Usage page can show.
// Provider text is only classified, never shown: it can hold account details.
const CLOSED = 'The Codex usage reader closed before answering. Try Refresh.';
function codexRequestError(detail) {
  const known = responseError(typeof detail === 'string' ? detail : '');
  return known.code === 'unavailable' ? new UsageError('unavailable', 'Codex returned an error while reading account limits. Try Refresh.') : known;
}
/** The first program of this name in PATH. Asking where.exe instead held the window for up to two seconds on a busy PC. */
function findProgram(name) {
  let names = [name];
  if (process.platform === 'win32' && !/\.(exe|cmd|bat|com|ps1)$/i.test(name)) {
    // npm puts a script for other systems next to its .cmd file. Windows starts only files with one of these endings.
    names = (process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').toLowerCase().split(';').filter(end => /^\.(exe|cmd|bat|com|ps1)$/.test(end)).map(end => name + end);
  }
  for (const folder of (process.env.PATH || '').split(path.delimiter).map(x => x.replaceAll('"', '')).filter(Boolean)) {
    const file = names.map(x => path.join(folder, x)).find(x => fs.existsSync(x));
    if (file) return file;
  }
  return null;
}
// This looks into many folders and usage polling calls it often, so reuse a result for 30 s.
let codexLookup = null;
function nativeCodex() {
  if (codexLookup && Date.now() - codexLookup.at < 30_000 && (!codexLookup.file || fs.existsSync(codexLookup.file))) return codexLookup.file;
  const file = locateCodex(); codexLookup = { file, at: Date.now() }; return file;
}
function locateCodex() {
  if (process.platform !== 'win32') return findProgram('codex') || [path.join(os.homedir(), '.local', 'bin', 'codex')].find(file => fs.existsSync(file)) || null;
  const standalone = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe');
  if (fs.existsSync(standalone)) return standalone;
  const direct = findProgram('codex.exe');
  if (direct) return direct;
  const wrapper = findProgram('codex');
  const roots = [path.join(process.env.APPDATA || '', 'npm'), wrapper && path.dirname(wrapper)].filter(Boolean);
  for (const root of roots) {
    for (const arch of ['x64', 'arm64']) for (const directory of ['bin', 'codex']) {
      const triple = arch === 'x64' ? 'x86_64-pc-windows-msvc' : 'aarch64-pc-windows-msvc';
      const file = path.join(root, 'node_modules', '@openai', 'codex', 'node_modules', `@openai/codex-win32-${arch}`, 'vendor', triple, directory, 'codex.exe');
      if (fs.existsSync(file)) return file;
    }
  }
  return null;
}
function nativeClaude() {
  const ext = process.platform === 'win32' ? '.exe' : '';
  const found = findProgram('claude') || [path.join(os.homedir(), '.local', 'bin', 'claude' + ext), path.join(os.homedir(), '.claude', 'local', 'claude' + ext)].find(x => fs.existsSync(x));
  // An installation with npm starts this program through a .cmd file, which changes quotes in arguments.
  const packaged = ext && found && path.join(path.dirname(found), 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  const native = packaged && fs.existsSync(packaged) ? packaged : found;
  return native ? { kind: 'native', path: native, label: { win32: 'Windows', darwin: 'macOS', linux: 'Linux' }[process.platform] || process.platform } : null;
}
// Claude Code inside WSL, as the last search found it.
let wslClaude = null, wslSearch = null;
const findClaude = () => nativeClaude() || wslClaude;
const askWsl = (args, options) => new Promise(resolve => execFile('wsl.exe', args, { windowsHide: true, ...options }, (_error, text) => resolve(String(text || '').replaceAll('\0', ''))));
/** Looks for Claude Code inside WSL when Windows has none. The question starts Linux. That takes seconds, so nothing waits for it at the start. */
function searchWslClaude({ ask = askWsl, native = nativeClaude, platform = process.platform } = {}) {
  if (platform !== 'win32' || native()) return Promise.resolve(null);
  return wslSearch ||= (async () => {
    const list = await ask(['--list', '--quiet'], { encoding: 'utf16le', timeout: 20_000 });
    for (const distro of list.split(/\r?\n/).map(x => x.trim()).filter(x => x && !x.startsWith('docker-'))) {
      const found = await ask(['-d', distro, '--', 'sh', '-lc', 'command -v claude || test ! -x "$HOME/.local/bin/claude" || printf "%s\\n" "$HOME/.local/bin/claude"'], { encoding: 'utf8', timeout: 60_000 });
      const command = found.trim().split(/\r?\n/).find(x => x.startsWith('/'));
      if (command) return { kind: 'wsl', path: command, distro, label: `${distro} (WSL)` };
    }
    return null;
  })().then(found => wslClaude = found).finally(() => { wslSearch = null; });
}
function wslPath(value) {
  const match = /^([a-zA-Z]):[\\/](.*)$/.exec(value);
  if (!match) throw new Error('This WSL console needs a project on a Windows drive.');
  return `/mnt/${match[1].toLowerCase()}/${match[2].replaceAll('\\', '/')}`;
}
function modelEfforts(model) {
  const values = model.supportedReasoningEfforts || model.supported_reasoning_levels || model.supported_reasoning_efforts;
  if (!Array.isArray(values)) return {};
  const efforts = [...new Set(values.map(x => typeof x === 'string' ? x : x?.reasoningEffort || x?.effort).filter(x => /^(none|minimal|low|medium|high|xhigh|max|ultra)$/.test(x)))];
  const defaultEffort = model.defaultReasoningEffort || model.default_reasoning_level;
  return { efforts, ...(efforts.includes(defaultEffort) ? { defaultEffort } : {}) };
}
function consoleModels(provider, codexRoot = process.env.CODEX_HOME || path.join(os.homedir(), '.codex')) {
  if (provider === 'claude') return ['sonnet', 'opus', 'haiku', 'fable', 'opusplan'].map(id => ({ id, name: id === 'opusplan' ? 'Opus plan' : id[0].toUpperCase() + id.slice(1) }));
  if (provider !== 'codex') return [];
  try {
    const file = path.join(codexRoot, 'models_cache.json');
    if (fs.statSync(file).size > 4_000_000) return [];
    const { models } = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(models)) return [];
    return models.filter(x => x && x.visibility !== 'hide' && /^[a-zA-Z0-9][a-zA-Z0-9._:/\[\]@+-]{0,199}$/.test(x.slug || '')).slice(0, 80).map(x => ({ id: x.slug, name: String(x.display_name || x.slug).slice(0, 100), ...modelEfforts(x) }));
  } catch { return []; }
}
class CodexAccount {
  constructor(onUpdate, { env = process.env, accountId = 'codex:default', executable = nativeCodex, sqliteHome = null, spawnProcess = spawn } = {}) { this.onUpdate = onUpdate; this.env = env; this.accountId = accountId; this.executable = executable; this.sqliteHome = sqliteHome; this.spawnProcess = spawnProcess; this.child = null; this.pending = new Map(); this.nextId = 1; this.ready = null; }
  async start() {
    if (this.ready) return this.ready;
    let child = null;
    const ready = (async () => {
      const executable = this.executable();
      if (!executable) throw new UsageError('not-installed', 'Codex CLI was not found. Install Codex or wait for its update to finish, then refresh.');
      const args = [...(this.sqliteHome ? ['-c', `sqlite_home=${JSON.stringify(this.sqliteHome)}`] : []), 'app-server', '--listen', 'stdio://'];
      child = this.spawnProcess(executable, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: this.env });
      this.child = child;
      let buffer = '';
      child.stdout.on('data', data => {
        if (this.child !== child) return;
        buffer += data.toString('utf8');
        let index;
        while ((index = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, index); buffer = buffer.slice(index + 1);
          try {
            const message = JSON.parse(line);
            if (message.id !== undefined && this.pending.has(message.id)) {
              const pending = this.pending.get(message.id); this.pending.delete(message.id); clearTimeout(pending.timer);
              message.error ? pending.reject(codexRequestError(message.error?.message)) : pending.resolve(message.result);
            } else if (message.method === 'account/rateLimits/updated') this.onUpdate(codexLimits(message.params, Date.now(), this.accountId));
            else if (message.id !== undefined && message.method) child.stdin.write(JSON.stringify({ id: message.id, error: { code: -32601, message: 'This client only reads account usage.' } }) + '\n');
          } catch {}
        }
        if (buffer.length > 4_000_000) buffer = '';
      });
      child.stderr.on('data', () => {});
      child.stdin.on('error', () => {});
      const disconnected = error => {
        const reason = error instanceof Error ? new UsageError('unavailable', 'Codex could not start. Check the Codex installation, then refresh.') : new UsageError('unavailable', CLOSED);
        for (const [id, pending] of this.pending) if (pending.child === child) {
          clearTimeout(pending.timer); this.pending.delete(id); pending.reject(reason);
        }
        if (this.child === child) { this.child = null; if (this.ready === ready) this.ready = null; }
      };
      child.on('exit', disconnected); child.on('error', disconnected);
      await this.request('initialize', { clientInfo: { name: 'paddock', title: 'Paddock', version: '0.1.0' } }, child);
      child.stdin.write(JSON.stringify({ method: 'initialized', params: {} }) + '\n');
    })();
    this.ready = ready;
    // A failed start must not stay cached: a missing executable during a CLI update
    // fails before any child exists, and every later check would reuse the rejection.
    try { await ready; } catch (error) { if (this.ready === ready) this.ready = null; if (child && this.child === child) this.stop(); throw error; }
  }
  request(method, params, owner = this.child) {
    if (!owner || this.child !== owner) return Promise.reject(new UsageError('unavailable', CLOSED));
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const timer = setTimeout(() => { if (this.pending.get(id)?.child === owner) this.pending.delete(id); reject(new UsageError('timeout', 'Codex did not answer the usage request within 20 seconds. Try Refresh.')); }, 20000);
      this.pending.set(id, { resolve, reject, timer, child: owner });
      owner.stdin.write(JSON.stringify({ id, method, ...(params === undefined ? {} : { params }) }) + '\n');
    });
  }
  async refresh() { await this.start(); const result = await this.request('account/rateLimits/read'); const limits = codexLimits(result, Date.now(), this.accountId); this.onUpdate(limits); return limits; }
  async threadModel(threadId) {
    if (!/^[a-f0-9-]{36}$/i.test(threadId || '')) return null;
    await this.start();
    try {
      const result = await this.request('thread/read', { threadId, includeTurns: false });
      const model = result?.thread?.model;
      return typeof model === 'string' && model.length <= 200 ? model : null;
    } catch { return null; }
  }
  async models() {
    await this.start();
    const result = await this.request('model/list', { limit: 100, includeHidden: false });
    return (result.data || []).filter(x => !x.hidden && /^[a-zA-Z0-9][a-zA-Z0-9._:/\[\]@+-]{0,199}$/.test(x.model || x.id || ''))
      .map(x => ({ id: x.model || x.id, name: String(x.displayName || x.model || x.id).slice(0, 100), ...modelEfforts(x) }));
  }
  stop() { const child = this.child; this.child = null; this.ready = null; if (child) child.kill(); }
}
function readChunk(file, start, length) {
  const fd = fs.openSync(file, 'r');
  try { const buffer = Buffer.alloc(length); const size = fs.readSync(fd, buffer, 0, length, start); return buffer.subarray(0, size).toString('utf8'); }
  finally { fs.closeSync(fd); }
}
function summarizeLog(file, stat) {
  const head = readChunk(file, 0, Math.min(stat.size, 65536));
  let meta = {};
  try { const first = JSON.parse(head.split('\n')[0]); if (first.type === 'session_meta') meta = first.payload; } catch {}
  const offset = Math.max(0, stat.size - 512 * 1024);
  const tail = readChunk(file, offset, Math.min(stat.size, 512 * 1024));
  const lines = tail.split('\n'); if (offset) lines.shift();
  let usage = null, state = 'recent', model = null, effort = null, settingsAt = null, eventAt = stat.mtimeMs;
  for (const line of lines) {
    try {
      const entry = JSON.parse(line), payload = entry.payload || {};
      if (entry.type === 'turn_context') { model = payload.model || model; const level = payload.effort || payload.reasoning_effort || payload.reasoning?.effort; effort = /^(none|minimal|low|medium|high|xhigh|max|ultra)$/.test(level) ? level : null; settingsAt = Date.parse(entry.timestamp) || stat.mtimeMs; }
      if (entry.type !== 'event_msg') continue;
      if (payload.type === 'token_count' && payload.info?.total_token_usage) {
        const u = payload.info.total_token_usage;
        usage = { input: u.input_tokens || 0, output: u.output_tokens || 0, cached: u.cached_input_tokens || 0, total: u.total_tokens ?? ((u.input_tokens || 0) + (u.output_tokens || 0)) };
      }
      if (payload.type === 'task_started') { state = 'active'; eventAt = Date.parse(entry.timestamp); }
      if (['task_complete', 'task_completed', 'turn_complete'].includes(payload.type)) { state = 'ready'; eventAt = Date.parse(entry.timestamp); }
      if (payload.type === 'turn_aborted') { state = 'interrupted'; eventAt = Date.parse(entry.timestamp); }
    } catch {}
  }
  if (state === 'active' && Date.now() - stat.mtimeMs > 15 * 60000) state = 'recent';
  return { id: meta.id || path.basename(file), cwd: meta.cwd || '', provider: 'codex', name: path.basename(meta.cwd || 'Codex session'), usage, messages: require('./message-usage.cjs').codexMessages(lines, { complete: offset === 0 }), state, model, effort, settingsAt, updatedAt: stat.mtimeMs, eventAt };
}
class RecentCodex {
  constructor(root = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions')) {
    this.root = root;
    this.cache = new Map();
    this.results = [];
  }

  scan() {
    const files = [];
    for (let days = 0; days < 2; days++) {
      const date = new Date(Date.now() - days * 86400000);
      const dir = path.join(this.root, String(date.getFullYear()), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0'));
      try { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) if (entry.isFile() && entry.name.endsWith('.jsonl')) { const file = path.join(dir, entry.name); files.push({ file, stat: fs.statSync(file) }); } } catch {}
    }
    files.sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);
    const newest = files.slice(0, 64), nextCache = new Map(), result = [];
    for (const { file, stat } of newest) {
      try {
        const cached = this.cache.get(file);
        const key = `${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.ino}`;
        const entry = cached?.key === key ? cached : { key, value: summarizeLog(file, stat) };
        nextCache.set(file, entry);
        result.push(entry.value);
      } catch {}
    }
    this.cache = nextCache;
    if (result.length !== this.results.length || result.some((item, index) => item !== this.results[index])) this.results = result;
    return this.results;
  }

  scanAsync() {
    if (this.pending) return this.pending.promise;
    if (!this.worker) {
      const worker = new Worker(path.join(__dirname, 'recent-codex-worker.cjs'), { workerData: this.root });
      this.worker = worker;
      worker.on('message', results => {
        if (results !== null) this.results = results;
        this.pending?.resolve(this.results);
        this.pending = null;
        worker.unref();
      });
      worker.on('error', error => this.pending?.reject(error));
      worker.on('exit', code => {
        this.pending?.reject(new Error(`Recent chat reader exited (${code}).`));
        this.pending = null;
        this.worker = null;
      });
    }
    this.worker.ref();
    const promise = new Promise((resolve, reject) => {
      this.pending = { resolve, reject };
      this.worker.postMessage(null);
    });
    this.pending.promise = promise;
    return promise;
  }
}
module.exports = { findProgram, nativeCodex, findClaude, searchWslClaude, wslPath, consoleModels, CodexAccount, RecentCodex, summarizeLog };
