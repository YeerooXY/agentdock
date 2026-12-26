'use strict';
// Version checks and updates for installed agent CLIs. Each CLI has a mode:
// notify (show an update button), auto (update when no console uses it) or
// lock (keep one exact version). npm installs default to auto; others, which
// Paddock cannot check, to notify. Latest versions come from the public npm
// registry, so only CLIs published there can be checked or locked.
const fs = require('node:fs'), path = require('node:path');
const { byId } = require('./cli-catalog.cjs');
const { installEnvironment } = require('./cli-setup.cjs');
const { readJson, atomicJson } = require('./storage.cjs');
const { putBack } = require('./npm-put-back.cjs');

// Script-installed CLIs that also publish the same versions on npm.
const NPM_MIRRORS = { codex: '@openai/codex', claude: '@anthropic-ai/claude-code' };
const MODES = ['notify', 'auto', 'lock'];
const VERSION = /^\d+\.\d+\.\d+(?:-[\w.]+)?$/;
const DAY = 24 * 60 * 60 * 1000;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const alive = pid => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };

const packageFor = id => byId.get(id)?.npm || NPM_MIRRORS[id] || null;
const parseVersion = text => String(text || '').match(/\d+\.\d+\.\d+(?:-[\w.]+)?/)?.[0] || null;
function compareVersions(a, b) {
  const [x, y] = [a, b].map(v => v.split('-')[0].split('.').map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return (b.includes('-') ? 1 : 0) - (a.includes('-') ? 1 : 0);
}

class CliUpdates {
  constructor(cliSetup, { getSettings, persistSettings, isRunning, onChange = () => {}, beforeUpdate = () => {}, afterUpdate = () => {}, fetch: fetchImpl = fetch, testMode = false }) {
    Object.assign(this, { cliSetup, getSettings, persistSettings, isRunning, onChange, beforeUpdate, afterUpdate, fetch: fetchImpl, testMode });
    this.state = {}; this.busy = new Set();
  }
  preference(id) {
    const saved = this.getSettings().cliUpdates?.[id];
    return MODES.includes(saved?.mode) ? saved : { mode: this.state[id]?.kind === 'npm' ? 'auto' : 'notify' };
  }
  updatesLocked(id) { return this.preference(id).mode === 'lock'; }

  // Finds the npm folder that holds the package, walking up from the executable
  // (a shim beside node_modules, or a binary deep inside the package).
  install(id) {
    const executable = this.cliSetup.executable(id); if (!executable) return null;
    const pkg = packageFor(id);
    let dir = path.dirname(executable);
    for (let depth = 0; pkg && depth < 12; depth++) {
      const manifest = path.join(dir, 'node_modules', ...pkg.split('/'), 'package.json');
      try {
        const version = JSON.parse(fs.readFileSync(manifest, 'utf8')).version;
        const managed = path.resolve(dir) === path.resolve(this.cliSetup.directory, id);
        // Global installs outside Windows live in <prefix>/lib/node_modules.
        const prefix = !managed && this.cliSetup.platform !== 'win32' && path.basename(dir) === 'lib' ? path.dirname(dir) : dir;
        return { kind: 'npm', executable, prefix, managed, version };
      } catch {}
      const parent = path.dirname(dir); if (parent === dir) break; dir = parent;
    }
    return { kind: 'vendor', executable, version: null };
  }
  async latest(pkg) {
    const response = await this.fetch(`https://registry.npmjs.org/${pkg.replace('/', '%2f')}/latest`, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('The npm registry did not answer.');
    return parseVersion((await response.json()).version);
  }
  async check(ids = this.cliSetup.snapshot().filter(agent => agent.installed).map(agent => agent.id)) {
    await Promise.all(ids.map(async id => {
      const found = this.install(id); if (!found) { delete this.state[id]; return; }
      const pkg = packageFor(id), entry = { kind: found.kind, version: found.version, latest: null, checkedAt: Date.now(), error: null };
      try {
        if (!entry.version) entry.version = parseVersion((await this.cliSetup.verify(found.executable, ['--version'], { cwd: this.cliSetup.directory })).stdout);
        if (pkg) entry.latest = await this.latest(pkg);
      } catch { entry.error = 'Could not check for updates. Check your connection and retry.'; }
      this.state[id] = { ...this.state[id], ...entry };
    }));
    this.onChange();
  }
  status(id) {
    const entry = this.state[id], { mode, version: locked } = this.preference(id);
    const lockable = !!packageFor(id) && (entry?.kind === 'npm' || id === 'claude');
    const target = mode === 'lock' ? locked : entry?.latest;
    const behind = !!(entry?.version && target && (mode === 'lock' ? entry.version !== target : compareVersions(target, entry.version) > 0));
    return { mode, locked: locked || null, lockable, checkable: !!packageFor(id), ...(entry || {}), target: behind ? target : null, updating: this.busy.has(id) };
  }

  async update(id, version = 'latest') {
    if (this.testMode) throw new Error('CLI updates are disabled during tests.');
    const agent = byId.get(id); if (!agent) throw new Error('Choose an agent from the list.');
    if (version !== 'latest' && !VERSION.test(version)) throw new Error('Enter a version such as 1.2.3.');
    if (this.busy.has(id)) throw new Error(`${agent.name} is already updating.`);
    if (this.isRunning(id)) throw new Error(`Close the ${agent.name} consoles and wait for its running tasks, then update.`);
    const found = this.install(id); if (!found) throw new Error(`${agent.name} is not installed.`);
    let failure = null;
    this.busy.add(id); this.state[id] = { ...this.state[id], error: null }; this.onChange();
    try {
      // Paddock's own background helpers (Codex usage readings) let go of the files first.
      await this.beforeUpdate(id);
      const work = path.join(this.cliSetup.directory, found.managed ? id : '.updates');
      fs.mkdirSync(work, { recursive: true });
      for (const file of ['npmrc', 'global-npmrc']) if (!fs.existsSync(path.join(work, file))) fs.writeFileSync(path.join(work, file), '', { mode: 0o600 });
      const env = installEnvironment(this.cliSetup.runtime, work, id), { runtime } = this.cliSetup;
      if (found.kind === 'npm') {
        const scripts = agent.ignoreScripts ? '--ignore-scripts' : '--dangerously-allow-all-scripts';
        const target = found.managed ? ['--save-exact'] : ['--global'];
        await this.cliSetup.run(runtime.node, [runtime.npm, 'install', '--prefix', found.prefix, ...target, '--no-audit', '--no-fund', '--registry=https://registry.npmjs.org', scripts, `${packageFor(id)}@${version}`],
          { cwd: work, env, onStart: pid => { try { atomicJson(this.unfinished(id), { prefix: found.prefix, pid, at: Date.now() }); } catch { /* The update runs without this safety net. */ } } });
        fs.rmSync(this.unfinished(id), { force: true });
      } else if (id === 'claude') {
        // Claude's native installer takes a version or "latest".
        await this.cliSetup.run(found.executable, ['install', version], { cwd: work, env });
      } else {
        const script = this.cliSetup.platform === 'win32' ? agent.script : agent.shScript;
        if (version !== 'latest' || !script) throw new Error(`Paddock cannot choose a ${agent.name} version. Use its own update command.`);
        const installer = path.join(work, `${id}-install.${this.cliSetup.platform === 'win32' ? 'ps1' : 'sh'}`);
        fs.writeFileSync(installer, await this.cliSetup.download(script), { mode: 0o600 });
        const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
        if (this.cliSetup.platform === 'win32') await this.cliSetup.run(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', installer, ...(agent.installArgs || [])], { cwd: work, env });
        else await this.cliSetup.run('/bin/bash', [installer], { cwd: work, env });
      }
    } catch (error) {
      failure = error?.message || 'The update failed. Retry or open the setup guide.';
      throw error;
    } finally {
      await this.finish(id).catch(() => {});
      this.busy.delete(id); this.cliSetup.refresh();
      await this.check([id]).catch(() => {});
      if (failure) { this.state[id] = { ...this.state[id], error: failure }; this.onChange(); }
      try { this.afterUpdate(id); } catch { /* A follow-up check must not turn a finished update into a failure. */ }
    }
    return this.status(id);
  }
  // npm removes the old version before it downloads the new one. When it is stopped in between, by a shutdown for
  // example, the agent is missing. Then the old version comes back, and the next check updates it again.
  unfinished(id) { return path.join(this.cliSetup.directory, '.updates', `${id}.json`); }
  async finish(id) {
    const file = this.unfinished(id), { prefix, pid, at } = readJson(file, {}); if (!prefix) return;
    // npm can go on when only Paddock was closed. After a quarter of an hour its number belongs to another program.
    const running = () => Date.now() - at < 15 * 60 * 1000 && alive(pid);
    for (let i = 0; i < 12 && running(); i++) await wait(250);
    if (running()) return;
    const executable = this.cliSetup.executable(id);
    const works = executable && await this.cliSetup.verify(executable, ['--version'], { cwd: this.cliSetup.directory }).then(() => true, () => false);
    if (!works) { putBack(prefix); this.cliSetup.refresh(); }
    fs.rmSync(file, { force: true });
  }
  async recover() { for (const id of byId.keys()) if (!this.busy.has(id)) await this.finish(id); }
  /** Waits for a running update, for work that starts without a person. */
  async settled(id) { while (this.busy.has(id)) await wait(500); }
  // Updates every CLI with a newer or locked version waiting, one at a time.
  async updateAll() {
    const results = [];
    for (const id of Object.keys(this.state)) {
      const { target, mode } = this.status(id); if (!target) continue;
      try { await this.update(id, mode === 'lock' ? target : 'latest'); results.push({ id, ok: true }); }
      catch (error) { results.push({ id, ok: false, error: error?.message || 'The update failed.' }); }
    }
    return results;
  }
  async setMode(id, { mode, version } = {}) {
    if (!byId.has(id) || !MODES.includes(mode)) throw new Error('Choose Notify, Auto or Lock.');
    const next = { mode };
    if (mode === 'lock') {
      if (!this.status(id).lockable) throw new Error(`${byId.get(id).name} cannot be locked to a version.`);
      const value = String(version || this.state[id]?.version || '').trim();
      if (!VERSION.test(value)) throw new Error('Enter a version such as 1.2.3.');
      next.version = value;
    }
    const settings = this.getSettings();
    this.persistSettings({ ...settings, cliUpdates: { ...settings.cliUpdates, [id]: next } });
    this.onChange();
    return this.status(id);
  }

  // Auto and Lock run on start-up and once a day, skipping CLIs in use.
  start({ delay = 60_000 } = {}) {
    if (this.testMode) return;
    const run = () => this.runScheduled().catch(() => {});
    this.timers = [setTimeout(run, delay), setInterval(run, DAY)];
    for (const timer of this.timers) timer.unref?.();
  }
  stop() { for (const timer of this.timers || []) { clearTimeout(timer); clearInterval(timer); } }
  async runScheduled() {
    await this.recover().catch(() => {});
    await this.check();
    for (const id of Object.keys(this.state)) {
      const { mode, target } = this.status(id);
      if (target && mode !== 'notify' && !this.isRunning(id)) await this.update(id, mode === 'lock' ? target : 'latest').catch(() => {});
    }
  }
}

module.exports = { CliUpdates, compareVersions, parseVersion, packageFor };
