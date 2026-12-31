'use strict';
// Starts and stops the model server of Strata on this PC, with the setup that was saved in Strata and used last.
// Other servers have an app of their own that starts them.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { memoryChoice, memoryOptions, nearest, NEEDED } = require('./local-memory.cjs');

// Without a console it stops soon. With one it stops after a longer rest, and the next message starts it again.
const CLOSED = 2 * 60_000, UNUSED = 30 * 60_000, LIST_AGAIN = 5 * 60_000, GB = 2 ** 30;
// An answer with this many tokens takes the expected speed half of the way to its own.
const HALF = 2000;
const run = (program, args, { timeout = 20_000, env } = {}) => new Promise((resolve, reject) => {
  execFile(program, args, { windowsHide: true, timeout, maxBuffer: 4 * 2 ** 20, env }, (error, stdout, stderr) => error ? reject(Object.assign(error, { stdout, stderr })) : resolve(stdout));
});
const runAlone = (program, args, { env }) => { spawn(program, args, { windowsHide: true, detached: true, stdio: 'ignore', env }).on('error', () => {}).unref(); };
/** Strata writes the reason in a line of its own. */
const reason = ({ stdout = '', stderr = '' }) => /^(?:strata:|\[X\]) (.{1,300})/m.exec(`${stderr}\n${stdout}`)?.[1].trim();

class StrataServer {
  /** `file` keeps over a restart of Paddock which model it started, at which address, whether that was for a console (`auto`),
   *  and how fast each model was on this PC. `chosen` is the memory in GB that somebody chose, or null. */
  constructor({ file = null, folder = process.platform === 'win32' && process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Strata') : null, chosen = () => null,
    runner = run, alone = runAlone, freeMemory = os.freemem, allMemory = os.totalmem, now = Date.now, log = () => {}, onChange = () => {} } = {}) {
    Object.assign(this, { file, home: folder && path.join(folder, 'terminal', 'current'), chosen, runner, alone, freeMemory, allMemory, now, log, onChange });
    // Promises that end with that work.
    this.starting = this.stopping = null; this.problem = null; this.started = null; this.paces = {}; this.usedAt = this.openAt = now(); this.presets = this.card = null;
    try { const { started, paces } = JSON.parse(fs.readFileSync(file, 'utf8')); if (started?.name && started.origin) this.started = started; this.paces = { ...paces }; } catch { /* It started none. */ }
  }
  remember(started) {
    this.started = started;
    try { if (this.file) fs.writeFileSync(this.file, JSON.stringify({ started, paces: this.paces })); } catch (error) { this.log(`Local model: ${error.message}`); }
  }
  installed() { return !!this.home && ['python/python.exe', 'strata.py'].every(file => fs.existsSync(path.join(this.home, file))); }
  strata(args, { timeout, runner = this.runner } = {}) {
    const { home } = this, env = { ...process.env, PYTHONUTF8: '1', PYTHONNOUSERSITE: '1' };
    delete env.PYTHONHOME; delete env.PYTHONPATH;
    return runner(path.join(home, 'python', 'python.exe'), [path.join(home, 'strata.py'), 'launch', ...args], { timeout, env });
  }
  async list(option, field) {
    try { const found = JSON.parse(await this.strata([option, '--output', 'json']))[field]; return Array.isArray(found) ? found : null; } catch { return null; }
  }
  /** The saved setup that answers at this address with this model, the one used last. Null when there is none. */
  async preset(profile) {
    if (!profile || (profile.runtime || 'server') !== 'server' || !this.installed()) return null;
    if (!this.presets || !this.presets.items.length && this.now() - this.presets.at > LIST_AGAIN) this.presets = { items: await this.list('--list-presets', 'presets') || [], at: this.now() };
    const port = Number(new URL(profile.origin).port), wanted = profile.model?.toLowerCase();
    return this.presets.items.filter(item => typeof item?.name === 'string' && item.port === port && (!wanted || wanted.includes(String(item.model).toLowerCase())))
      .sort((a, b) => String(b.last_used || '').localeCompare(String(a.last_used || '')))[0] ?? null;
  }
  /** What a person can choose for this setup, and what is free now. Null when Strata alone decides: only one of its engines
   *  takes a limit, and the size of the model has to be known. */
  async memory(preset) {
    if (!preset) return null;
    const model = `${preset.family}/${preset.model}`; let weights;
    try { const known = JSON.parse(fs.readFileSync(path.join(this.home, 'data', 'gguf_fingerprints.json'), 'utf8'))[model]; if (known.arch === 'qwen4exp') weights = Object.values(known.expert_bytes).reduce((sum, bytes) => sum + bytes, 0) / GB; } catch { /* Not in its list. */ }
    if (!weights) return null;
    this.card ||= Math.max(0, ...(await this.cards()).map(([, total]) => total / 1024));
    return { model, ...memoryChoice({ weights, card: this.card, total: this.allMemory() / GB, free: this.freeMemory() / GB, pace: this.paces[model] }) };
  }
  /** The amount that counts: the chosen one, or the one that suits what is free. */
  amount({ steps, gb }) { const chosen = this.chosen(); return chosen ? nearest(steps, chosen) : gb; }
  /** The last answers correct the speed for this PC, each by its length: short ones say little about it. */
  learn(answers) {
    const { model, expects, until = 0 } = this.started || {}, fresh = (Array.isArray(answers) ? answers : []).filter(item => item.time > until && item.output_tokens > 0 && item.decode_tok_s > 0);
    if (!expects || !fresh.length) return;
    this.paces[model] = fresh.reduce((pace, { output_tokens: tokens, decode_tok_s: speed }) => pace + (speed / expects - pace) * tokens / (tokens + HALF), this.paces[model] || 1);
    this.remember({ ...this.started, until: Math.max(...fresh.map(item => item.time)) });
  }
  /** The server answers: what was known while it was off is old. */
  seen() { this.presets = null; this.problem = null; }
  /** Whether Strata has a model at work or on its way, or null when it does not say. One that is very busy answers late and
   *  looks as if it was off. */
  async runs(port) { const running = await this.list('--status', 'running'); return running && running.some(item => !port || item?.port === port); }
  /** The used and the whole memory of each graphics card in MB. */
  async cards() {
    const text = await this.runner('nvidia-smi', ['--query-gpu=memory.used,memory.total', '--format=csv,noheader,nounits'], { timeout: 8000 }).catch(() => '');
    return text.trim().split('\n').map(line => line.split(',').map(Number)).filter(([used, total]) => used >= 0 && total > 0);
  }
  /** A game and the model do not fit on one graphics card. */
  async graphicsProblem() {
    const cards = await this.cards();
    if (!cards.length || cards.some(([used, total]) => used <= total / 4)) return null;
    return `Another program, perhaps a game, uses ${Math.round(cards[0][0] / 1024)} GB of graphics memory. Close it, then try again.`;
  }
  /** Begins the start and returns once nothing speaks against it. `done` hears when the model answers, or the problem. Until
   *  it has looked, the start is not over. */
  async start(profile, { auto = false, done = () => {} } = {}) {
    // Set before the first wait, so two quick presses start one server.
    let over; this.starting = new Promise(resolve => { over = resolve; }); this.seen();
    const { origin } = profile, end = () => { this.starting = null; over(); this.onChange(); };
    let gb = null;
    try {
      const [runs, found, taken] = await Promise.all([this.runs(Number(new URL(origin).port)), this.preset(profile), this.graphicsProblem()]);
      // A console waits for that one. The button has to say why nothing happens.
      if (runs && auto) return end();
      const memory = await this.memory(found), short = memory && !memory.fits && `Only ${memory.free} GB of memory are free, and the local model needs ${NEEDED}. Close other programs, then try again.`;
      const problem = runs ? 'Strata already runs this model, and it does not answer yet. Look again in a minute.' : found ? taken || short : 'Strata has no saved setup for this model. Start it once in Strata, then try again.';
      if (problem) throw new Error(problem);
      if (memory) gb = Math.min(this.amount(memory), memory.fits);
      this.remember({ name: found.name, origin, auto, ...(gb && { model: memory.model, expects: memory.steps.find(([amount]) => amount === gb)[1] / (this.paces[memory.model] || 1) }) }); this.onChange();
    } catch (error) { end(); throw error; }
    void this.launch(gb).then(() => { this.usedAt = this.openAt = this.now(); }, error => {
      this.log(`Local model did not start: ${error.stderr || error.stdout || error.message}`); this.remember(null);
      const why = reason(error); this.problem = `The local model could not be started. ${why ? `Strata says: ${why}` : 'Start it in Strata to see why.'}`;
    }).then(() => done(this.problem)).catch(error => this.log(`Local model: ${error.message}`)).finally(end);
  }
  launch(gb) { return this.strata(['--preset', this.started.name, ...(gb ? memoryOptions(gb).flatMap(option => ['--set', option]) : []), '--no-tui', '--yes'], { timeout: 10 * 60_000 }); }
  /** Stops the model that Paddock started. Two that come at once share it. */
  stop() {
    if (this.starting) throw new Error('The local model is still starting. Stop it when it is ready.');
    if (!this.started) throw new Error('Paddock did not start this model. Stop it in its own app.');
    return this.stopping ||= this.shutDown().finally(() => { this.stopping = null; });
  }
  async shutDown() {
    // Strata ends without an error also when it could not stop the model. It says that as well when the model had to end in
    // the middle of an answer, and then it is gone.
    const said = await this.strata(['--stop', '--preset', this.started.name], { timeout: 200_000 }).catch(error => `Could not stop: ${error.stderr || error.message}`);
    if (/^Could not stop/m.test(said) && await this.runs() !== false) { this.log(`Local model: ${said}`); throw new Error('The local model could not be stopped. Stop it in Strata.'); }
    this.remember(null);
  }
  /** Paddock closes for good. The stop goes on without it. The note stays, in case the stop does not get through. */
  leave() { if (this.started) this.strata(['--stop', '--preset', this.started.name], { runner: this.alone }); }
  /** Looks after the model that Paddock started: it stops when nobody uses it (`busy`) and its consoles are closed (`open`) or
   *  rest for long. `keep` is for one that a person started by itself. One that is `off` was perhaps stopped in Strata. */
  async rest({ busy, open, keep, off }) {
    if (!this.started || this.starting) return false;
    const now = this.now(), needed = busy || keep;
    if (open) this.openAt = now;
    if (needed && !off) this.usedAt = now;
    if (now - this.usedAt < (open ? UNUSED : CLOSED) || !open && now - this.openAt < CLOSED) return false;
    if (off && await this.runs() === false) { this.remember(null); return false; }
    if (needed) return false;
    await this.stop(); return true;
  }
}
module.exports = { StrataServer };
