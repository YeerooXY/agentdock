'use strict';
// Cross-agent reviews: an agent asks another of the user's own subscriptions to
// review its changes. Paddock runs that vendor's official CLI read-only, with
// the user's existing sign-in, and returns a short structured answer.
// Paddock never reads, copies or forwards sign-in tokens.
const fs = require('node:fs'), path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { StringDecoder } = require('node:string_decoder');
const { permitted } = require('./code-panel.cjs');
const { localArtifactsPathspec } = require('./capture-files.cjs');
const { programLaunch } = require('./platform.cjs');
const { withGit } = require('./git-program.cjs');
const { names, isNativeWorker, workerLaunch, workerInput, workerPrompt, workerReply, workerProgress } = require('./provider-workers.cjs');
const { launchArgs: effortLaunchArgs } = require('./task-effort.cjs');
const { claudeTokens } = require('./native-token-usage.cjs');
const { accountModels } = require('./routing-models.cjs');
const { accountAllowance } = require('./task-routing.cjs');
const { limitGroup } = require('./providers/strategies/antigravity-limits.cjs');
const { ExecutionHistory } = require('./execution-history.cjs');

const REVIEWERS = Object.keys(names);
const MAX_DIFF = 150_000, MAX_REPLY = 6000, MAX_FOCUS = 2000, MAX_FILES = 50;
const MAX_PER_HOUR = 20;

function git(cwd, args, run = execFile) {
  const safeArgs = args[0] === 'diff' ? ['diff', '--no-textconv', '--no-ext-diff', ...args.slice(1)] : args;
  return withGit(() => new Promise((resolve, reject) => run('git', ['-c', 'core.fsmonitor=false', ...safeArgs], { cwd, windowsHide: true, maxBuffer: 8 * 1024 * 1024, timeout: 20000 }, (error, stdout) => error ? reject(error) : resolve(String(stdout)))), { folder: cwd });
}

function cleanFiles(files) {
  if (files === undefined) return [];
  if (!Array.isArray(files) || files.length > MAX_FILES) throw new Error(`List up to ${MAX_FILES} files.`);
  return files.map(file => {
    const value = String(file).replaceAll('\\', '/');
    if (!value || value.startsWith('-') || path.isAbsolute(value) || /^[a-z]:/i.test(value) || value.split('/').includes('..')) throw new Error('Use file paths relative to the project folder.');
    return value;
  });
}

// The changes to review, with credential and generated files left out.
async function collectChanges(cwd, { base = 'HEAD', files = [], exclude = [], allowEmpty = false, maxDiff = MAX_DIFF, maxUntracked = 100 } = {}, run = execFile) {
  if (typeof base !== 'string' || !/^[\w./@^~-]{1,100}$/.test(base) || base.startsWith('-')) throw new Error('Use a branch, tag or commit as the base.');
  try { await git(cwd, ['rev-parse', '--verify', '--quiet', base + '^{commit}'], run); }
  catch (error) {
    if (error.killed || error.signal || /lock|timed? ?out|timeout/i.test(error.message || '') || !(error.code === 1 || /bad object|unknown revision|not a valid object/i.test(error.message || ''))) throw error;
    throw Object.assign(new Error(`The base ${base} is not a commit in this project.`), { code: 'PADDOCK_BASELINE_MISSING' });
  }
  const scope = ['--', ...files, localArtifactsPathspec];
  const excluded = new Set(exclude);
  const changed = (await git(cwd, ['diff', '--name-only', '-z', '--no-renames', base, ...scope], run)).split('\0').filter(file => file && !excluded.has(file));
  const untracked = (await git(cwd, ['ls-files', '-z', '--others', '--exclude-standard', ...scope], run)).split('\0').filter(file => file && !excluded.has(file));
  const included = changed.filter(permitted), fresh = untracked.filter(permitted);
  const omitted = changed.length - included.length + untracked.length - fresh.length;
  if (!allowEmpty && !included.length && !fresh.length) throw new Error(omitted ? 'Only private or generated files changed. Nothing to review.' : 'There are no changes to review.');
  const diff = included.length ? await git(cwd, ['diff', '--no-color', '--no-ext-diff', '--no-renames', base, '--', ...included], run) : '';
  if (diff.length > maxDiff) throw Object.assign(new Error(`The diff is ${Math.round(diff.length / 1000)} KB. Narrow the review to fewer files.`), { code: 'PADDOCK_DIFF_TOO_LARGE' });
  return { base, diff, files: included, untracked: fresh.slice(0, maxUntracked), omitted };
}

function reviewBrief({ focus, changes }) {
  return [
    'You are reviewing changes another coding agent made. Paddock started you read-only: do not edit files or change anything.',
    'Read the surrounding code in this folder where you need context.',
    `What to check: ${focus || 'correctness bugs, regressions and missing edge cases.'}`,
    '',
    'Reply in exactly this shape and nothing else:',
    'VERDICT: approve | changes-requested',
    'FINDINGS:',
    '- path:line — high|medium|low — the problem — the fix',
    '',
    'List at most 12 findings, most severe first. Write "- none" when there are none. Do not restate the diff or praise the change.',
    changes.untracked.length ? `\nNew files, not in the diff (read them directly): ${changes.untracked.join(', ')}` : '',
    changes.omitted ? `\n${changes.omitted} private or generated file(s) were left out of this review.` : '',
    changes.diff ? `\nDiff against ${changes.base}:\n\`\`\`diff\n${changes.diff}\n\`\`\`` : ''
  ].filter(line => line !== '').join('\n');
}

// Briefs use stdin or a private prompt file, never command arguments.
function reviewerLaunch(provider, executable, { outFile, model, effort, platform = process.platform, workFolder, promptFile, textOnly = false, images = [], permissions }) {
  const cleanImages = Array.isArray(images) ? images.filter(img => typeof img === 'string' && img.trim()) : [];
  if (isNativeWorker(provider)) return workerLaunch(provider, executable, { model, effort, review: true, workFolder, promptFile, textOnly, images: cleanImages, permissions });
  const effortLaunch = effortLaunchArgs(provider, effort);
  const imageArgs = provider === 'codex' ? cleanImages.flatMap(img => ['-i', img]) : [];
  // Claude Code opens pictures with its Read tool, which stays inside the folders it was given.
  const imageFolders = [...new Set(cleanImages.map(img => path.dirname(path.resolve(img))))].filter(folder => !workFolder || path.relative(path.resolve(workFolder), folder).startsWith('..') || path.isAbsolute(path.relative(path.resolve(workFolder), folder)));
  const args = provider === 'claude'
    ? ['-p', '--output-format', 'stream-json', '--verbose', '--tools', textOnly ? '' : 'Read,Grep,Glob', ...(textOnly ? ['--max-turns', '1', '--disable-slash-commands', '--setting-sources', '', '--mcp-config', '{"mcpServers":{}}'] : []), '--strict-mcp-config', '--no-session-persistence', ...(model ? ['--model', model] : []), ...effortLaunch.args, ...imageFolders.flatMap(folder => ['--add-dir', folder])]
    : provider === 'kiro'
      ? ['chat', '--no-interactive', '--trust-tools=fs_read', ...(model ? ['--model', model] : [])]
      // Codex's default Windows sandbox rejects every command, even reads; the unelevated one enforces read-only.
      : ['exec', '--sandbox', 'read-only', ...(platform === 'win32' ? ['-c', 'windows.sandbox=unelevated'] : []), '--json', '--ephemeral', '--skip-git-repo-check', '--color', 'never', '-o', outFile, ...(model ? ['-m', model] : []), ...effortLaunch.args, ...imageArgs, '-'];
  return { ...programLaunch(executable, args), effortDispatch: effortLaunch.evidence, ...(cleanImages.length ? { images: cleanImages } : {}) };
}

function parseReply(provider, stdout, outFile) {
  if (isNativeWorker(provider)) return workerReply(provider, stdout);
  let text = '', usage = null;
  if (provider === 'claude') {
    const line = stdout.trim().split('\n').reverse().find(l => {
      try { const data = JSON.parse(l); return data.type === 'result' || (!data.type && 'result' in data); } catch { return false; }
    });
    const data = line ? JSON.parse(line) : null;
    if (!data || data.is_error) throw new Error(String(data?.result || 'The reviewer returned no answer.').slice(0, 300));
    text = String(data.result || '');
    usage = data.usage ? { ...claudeTokens(data.usage), turns: data.num_turns ?? null } : null;
  } else if (provider === 'kiro') {
    // Kiro prints its working notes first; the answer is the last VERDICT block.
    text = stripAnsi(stdout);
    const last = text.lastIndexOf('VERDICT:');
    if (last >= 0) text = text.slice(last);
  } else {
    try { text = fs.readFileSync(outFile, 'utf8'); } catch { text = ''; }
  }
  text = text.trim();
  if (!text) throw new Error('The reviewer returned no answer.');
  const verdict = /VERDICT:\s*approve\b/i.test(text) ? 'approve' : /VERDICT:\s*changes-requested/i.test(text) ? 'changes-requested' : 'unclear';
  return { text, verdict, usage };
}

function stripAnsi(text) {
  return String(text).replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
}

// Only selected event fields become progress. Never publish raw JSON, tool
// output, shell commands, stdin, stderr, environment objects or usage tokens.
function progressLines(provider, line) {
  if (provider === 'kiro') return [stripAnsi(line)];
  let event; try { event = JSON.parse(line); } catch { return []; }
  if (!event || typeof event !== 'object') return [];
  if (isNativeWorker(provider)) return workerProgress(provider, event);
  if (provider === 'claude') {
    if (event.type === 'result') return [String(event.result || '')];
    if (event.type !== 'assistant') return [];
    return (Array.isArray(event.message?.content) ? event.message.content : []).flatMap(block => {
      if (!block || typeof block !== 'object') return [];
      if (block.type === 'text') return [String(block.text || '')];
      if (block.type !== 'tool_use') return [];
      if (block.name === 'Read') return [`Reading ${block.input?.file_path || 'file'}`];
      if (block.name === 'Grep') return ['Searching files'];
      if (block.name === 'Glob') return ['Finding files'];
      return ['Using read-only tool'];
    });
  }
  const item = event.item;
  if (!item) return [];
  if (item.type === 'agent_message' && event.type === 'item.completed') return [String(item.text || '')];
  if (event.type !== 'item.started') return [];
  if (item.type === 'command_execution') return ['Running read-only command'];
  if (item.type === 'mcp_tool_call') return ['Using read-only tool'];
  return [];
}

function redactText(text, environment = {}) {
  // Short values such as NUMBER_OF_PROCESSORS=32 or flags like 0 would mangle ordinary text ("320px").
  const values = [...new Set(Object.values(environment).filter(x => typeof x === 'string' && x.length >= 8))].sort((a, b) => b.length - a.length);
  if (values.length) text = String(text).replace(new RegExp(values.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g'), '[redacted]');
  return stripAnsi(text).replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[redacted private key]')
    .replace(/\b(?:sk-|gh[pousr]_|github_pat_|Bearer\s+)[\w.\-/+=]+/gi, '[redacted]')
    .replace(/(?<![\w/+=-])[A-Za-z0-9_=-]{40,}(?![\w/+=-])/g, value => /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value) ? '[redacted]' : value)
    .replace(/\b(?:[\w-]*(?:token|secret|password|api[_-]?key)[\w-]*)\s*[:=]\s*\S+/gi, '[redacted]');
}

function progressLog({ brief = '', environment = {}, append }) {
  // Boilerplate and short syntax also occur in legitimate findings. Only
  // suppress complete, substantial lines from the supplied focus/diff.
  const boilerplate = new Set(reviewBrief({ changes: { untracked: [], omitted: 0, diff: '' } }).split('\n').map(x => x.trim()));
  const privateLines = new Set(brief.split(/\r?\n/).map(x => x.trim()).filter(x => x.length >= 12 && !boilerplate.has(x)));
  return text => {
    for (let line of stripAnsi(text).split(/\r?\n/)) {
      line = line.trim();
      if (!line || privateLines.has(line)) continue;
      line = redactText(line, environment);
      append(line.slice(0, 4000));
    }
  };
}

function appendLog(job, line) {
  job.log ||= [];
  job.log.push(line);
  let bytes = job.log.reduce((sum, text) => sum + Buffer.byteLength(text, 'utf8') + 1, 0);
  while (job.log.length > 400 || bytes > 200_000) bytes -= Buffer.byteLength(job.log.shift(), 'utf8') + 1;
}

function progressStream(provider, write) {
  const decoder = new StringDecoder('utf8');
  let pending = '', dropping = false;
  function consume(text, end = false) {
    const lines = (pending + text).split('\n'); pending = lines.pop();
    for (const line of lines) {
      if (!dropping && line.length <= 256_000) for (const text of progressLines(provider, line)) write(text);
      dropping = false;
    }
    if (pending.length > 256_000) { pending = ''; dropping = true; }
    if (end) { if (!dropping && pending.length) for (const text of progressLines(provider, pending)) write(text); pending = ''; }
  }
  return { push: chunk => consume(typeof chunk === 'string' ? chunk : decoder.write(chunk)), end: () => consume(decoder.end(), true) };
}

function killTree(child) {
  try {
    if (process.platform === 'win32' && Number.isInteger(child.pid)) {
      const taskkill = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
      if (fs.existsSync(taskkill)) { const killer = spawn(taskkill, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); killer.once('error', () => {}); killer.unref(); return; }
    }
    if (process.platform !== 'win32' && Number.isInteger(child.pid)) {
      try { process.kill(-child.pid, 'SIGKILL'); return; } catch {}
    }
    child.kill();
  } catch {}
}

class Delegation extends EventEmitter {
  constructor(root, { admission, getSettings, candidates, getLimits, environment, prepareAccount = async () => {}, releaseAccount = () => {}, openPanel, panelOpen = () => false, spawnProcess = spawn, run = execFile, now = Date.now, testMode = false } = {}) {
    super();
    Object.assign(this, { getSettings, candidates, getLimits, environment, prepareAccount, releaseAccount, openPanel, panelOpen, spawnProcess, run, now, testMode });
    this.executionHistory = new ExecutionHistory(root, { now });
    this.admission = admission || require('./scheduler.cjs').getScheduler(root, { getSettings });
    this.dir = path.join(root, 'delegations'); this.jobs = new Map(); this.children = new Map(); this.finishers = new Map(); this.started = [];
  }
  snapshot() {
    return [...this.jobs.values()].sort((a, b) => b.startedAt - a.startedAt)
      .map(job => ({ job, open: !!job.panelId && this.panelOpen(job.panelId) }))
      .filter(({ job, open }, index) => job.state === 'running' || index < 20 || open)
      .map(({ job: { id, state, reviewer, why, consoleName, startedAt, finishedAt, verdict, error, executionHistory, reportError, log, panelId, noFreeSlot, queueReason, queuePosition }, open }) => ({ id, state, reviewer, why, consoleName, startedAt, finishedAt, verdict, error, executionHistory, reportError, log: state === 'running' || open ? [...(log || [])] : [], panelId, noFreeSlot, queueReason, queuePosition }));
  }
  allowed() {
    const settings = this.getSettings() || {};
    const providers = REVIEWERS.filter(id => (settings.delegationProviders || REVIEWERS).includes(id));
    return this.candidates().filter(c => providers.includes(c.provider) && c.signedIn !== false && c.installed !== false && c.available !== false);
  }
  async start(args = {}, caller) {
    if (this.getSettings()?.delegationEnabled !== true) throw new Error('Cross-agent reviews are off. The user can turn them on in Settings → Agents → Cross-agent reviews.');
    if (!caller?.sessionId || !caller.cwd) throw new Error('Start reviews from an open console.');
    const running = [...this.jobs.values()].filter(job => job.state === 'running');
    if (running.some(job => job.callerSessionId === caller.sessionId)) throw new Error('This console already has a review running. Read it with dock/delegation_status.');
    const hourAgo = this.now() - 3_600_000; this.started = this.started.filter(at => at > hourAgo);
    if (this.started.length >= MAX_PER_HOUR) throw new Error('The hourly review limit was reached. Try again later.');
    const focus = String(args.focus || '').slice(0, MAX_FOCUS);
    const choice = this.allowed().find(candidate => candidate.id === args.reviewer);
    if (!choice) throw new Error('Choose an allowed, signed-in reviewer account.');
    if (args.model !== undefined && !accountModels(choice, this.now()).some(model => model.id === args.model)) throw new Error('Choose a fresh discovered available model for this reviewer account.');
    const model = args.model ?? this.getSettings().delegationModels?.[choice.provider] ?? choice.model;
    const allowance = accountAllowance(choice.id, this.getLimits(), this.now(), limitGroup(model));
    if (allowance.blocked) throw new Error('The selected reviewer has reached its account limit.');
    const effort = effortLaunchArgs(choice.provider, args.effort).evidence.requested;
    const changes = await collectChanges(caller.cwd, { base: args.base || 'HEAD', files: cleanFiles(args.files) }, this.run);
    const id = randomUUID(), folder = path.join(this.dir, id);
    fs.mkdirSync(folder, { recursive: true });
    const brief = reviewBrief({ focus, changes }), outFile = path.join(folder, 'reply.md');
    const job = { id, state: 'running', reviewer: { accountId: choice.id, provider: choice.provider, label: choice.label, model, effort, requestedEffort: effort }, why: `Selected reviewer account. Usage ${allowance.status}.`,
      callerSessionId: caller.sessionId, consoleName: caller.consoleName || '', context: caller.context, cwd: caller.cwd, focus, files: changes.files.length + changes.untracked.length,
      startedAt: this.now(), finishedAt: null, verdict: null, text: '', error: '', usage: null, waiters: [], log: [], panelId: null, noFreeSlot: false };
    this.jobs.set(id, job); this.started.push(job.startedAt);
    if (this.getSettings()?.delegationPanels !== false && this.openPanel) {
      try { job.panelId = this.openPanel(job)?.id || null; } catch {}
      job.noFreeSlot = !job.panelId;
    }
    this.emit('changed');
    this.run_(job, { brief, outFile, folder });
    return this.status(id);
  }
  async run_(job, { brief, outFile, folder }) {
    const settings = this.getSettings() || {}, provider = job.reviewer.provider;
    let stream, progressTimer, release, processClosed = false, archiveEnvironment = {};
    const finish = (patch) => {
      if (job.state !== 'running') return;
      if (patch.text) patch.text = redactText(patch.text, archiveEnvironment);
      if (patch.error) patch.error = redactText(patch.error, archiveEnvironment);
      stream?.end(); this.admission.cancel(item => item.id === job.id);
      if (child && !processClosed) child.once('close', () => release?.()); else release?.();
      Object.assign(job, patch, { finishedAt: this.now() }); clearTimeout(timer); clearTimeout(progressTimer); this.children.delete(job.id); this.finishers.delete(job.id);
      appendLog(job, patch.state === 'done' ? `Verdict: ${job.verdict}` : patch.state === 'stopped' ? 'Stopped' : 'Failed');
      this.emit('changed');
      if (prepared) { try { this.releaseAccount(job.reviewer.accountId, provider); } catch {} }
      try { fs.rmSync(folder, { recursive: true, force: true }); } catch {}
      this.record(job, archiveEnvironment).finally(() => { for (const wake of job.waiters.splice(0)) wake(); this.emit('changed'); });
    };
    let timer;
    const startTimer = () => setTimeout(() => { if (child) killTree(child); finish({ state: 'failed', error: 'The review timed out after 10 minutes.' }); }, (settings.delegationTimeoutMinutes || 10) * 60_000);
    let child, stdout = '', stderr = '', prepared = false;
    const stdoutDecoder = new StringDecoder('utf8');
    this.finishers.set(job.id, patch => { finish(patch); if (child) killTree(child); });
    try {
      release = await this.admission.acquire({ id: job.id, kind: 'review', accountId: job.reviewer.accountId, accountLabel: job.reviewer.label,
        onQueued: (reason, position) => { job.queueReason = reason; job.queuePosition = position; this.emit('changed'); } });
      if (!release || job.state !== 'running') { release?.(); return; }
      timer = startTimer();
      const candidate = this.candidates().find(c => c.id === job.reviewer.accountId), executable = candidate?.executable;
      if (!executable) throw new Error(`${names[provider]} is no longer installed.`);
      const promptFile = workerPrompt(provider, folder, brief);
      const launch = reviewerLaunch(provider, executable, { outFile, model: job.reviewer.model, effort: job.reviewer.effort, workFolder: job.cwd || job.context?.project, promptFile });
      job.reviewer.effortDispatch = launch.effortDispatch;
      await this.prepareAccount(job.reviewer.accountId, provider); prepared = true;
      if (job.state !== 'running') { this.releaseAccount(job.reviewer.accountId, provider); return; }
      const env = this.environment(job.reviewer.accountId, provider);
      archiveEnvironment = env;
      const write = progressLog({ brief: brief + '\n' + job.focus, environment: env, append: line => { appendLog(job, line); } });
      stream = progressStream(provider, write);
      child = this.spawnProcess(launch.executable, launch.args, { cwd: job.cwd || job.context?.project || undefined, env: { ...env, ...launch.env }, windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
      child.stdin?.on('error', () => {});
      child.stdin?.end(workerInput(provider, brief));
    } catch (error) { finish({ state: 'failed', error: error.message }); return; }
    this.children.set(job.id, child);
    child.stdout?.on('data', chunk => {
      if (job.state !== 'running') return;
      stdout = (stdout + (typeof chunk === 'string' ? chunk : stdoutDecoder.write(chunk))).slice(-2_000_000); stream.push(chunk);
      if (!progressTimer) progressTimer = setTimeout(() => { progressTimer = null; this.emit('changed'); }, 100);
    });
    child.stderr?.on('data', chunk => { if (stderr.length < 20_000) stderr += chunk; });
    child.once('error', () => { processClosed = true; finish({ state: 'failed', error: `${names[provider]} could not start.` }); });
    child.once('close', code => {
      processClosed = true;
      if (job.state !== 'running') return;
      stdout += stdoutDecoder.end();
      try {
        if (code !== 0) throw new Error('The reviewer did not finish successfully.');
        const reply = parseReply(provider, stdout, outFile);
        finish({ state: 'done', ...reply });
      } catch (error) {
        const hint = /not (?:logged|signed) in|please (?:log|sign) ?in|please run \/login|run \/login to|(?:log|sign)[ -]?in (?:is )?required|unauthori[sz]ed|authentication (?:failed|required|expired)|session (?:has )?expired|invalid (?:api key|credentials)/i.test(stdout + stderr) ? ` Sign in to ${names[provider]} in a console first.` : '';
        finish({ state: 'failed', error: (code ? `${names[provider]} exited with code ${code}. ` : '') + error.message + hint });
      }
    });
  }
  async record(job, environment = {}) {
    const body = [`# Review by ${job.reviewer.label}`, '', `Requested by ${job.consoleName || 'a console'}. ${job.why}`, job.focus ? `\nFocus: ${job.focus}` : '', '',
      job.state === 'done' ? job.text : `Review failed: ${job.error}`].join('\n');
    try {
      const archived = this.executionHistory.put({ kind: 'review', id: job.id,
        title: `Review by ${job.reviewer.label}`, report: redactText(body, environment) });
      job.executionHistory = { kind: 'review', id: job.id, revision: archived.revision, updatedAt: archived.updatedAt };
      job.reportError = '';
    } catch { job.reportError = 'Execution history could not be saved.'; }
  }
  async status(id, { waitSeconds = 0, sessionId = null, includeReport = false, reportOffset, reportLimit, reportRevision } = {}) {
    const job = this.jobs.get(String(id));
    if (!job || (sessionId && job.callerSessionId !== sessionId)) throw new Error('No review with that ID for this console.');
    const wait = Math.min(Math.max(Number(waitSeconds) || 0, 0), 45);
    if (job.state === 'running' && wait) await new Promise(resolve => { const timer = setTimeout(resolve, wait * 1000); job.waiters.push(() => { clearTimeout(timer); resolve(); }); });
    const out = { id: job.id, state: job.state, reviewer: job.reviewer.label, model: job.reviewer.model || null, why: job.why, elapsedSeconds: Math.round(((job.finishedAt || this.now()) - job.startedAt) / 1000),
      ...(job.executionHistory ? { executionHistory: job.executionHistory } : {}),
      ...(job.reportError ? { reportError: job.reportError } : {}),
      ...(includeReport ? { report: this.executionHistory.read('review', job.id, { offset: reportOffset, limit: reportLimit, revision: reportRevision }) } : {}) };
    if (job.state === 'running') return { ...out, queueReason: job.queueReason, queuePosition: job.queuePosition, next: 'Call dock/delegation_status again with waitSeconds to keep waiting.' };
    if (job.state === 'failed' || job.state === 'stopped') return { ...out, error: job.error };
    return { ...out, verdict: job.verdict, review: job.text.length > MAX_REPLY ? job.text.slice(0, MAX_REPLY) + '\n[shortened; the full review is retained in execution history]' : job.text, usage: job.usage };
  }
  stop(id) { this.finishers.get(String(id))?.({ state: 'stopped', error: 'Stopped by the user.' }); }
  stopAll() { for (const id of [...this.finishers.keys()]) this.stop(id); }
}

module.exports = { Delegation, collectChanges, reviewBrief, reviewerLaunch, parseReply, cleanFiles, REVIEWERS, progressLines, progressLog, appendLog, progressStream, killTree, redactText, git };
