'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { readJson } = require('./storage.cjs');
const { sessionPolicy } = require('./providers/index.cjs');
const { settingsAdapter } = require('./provider-settings.cjs');
const { screenText, menuOpen, keepOutput } = require('./terminal-screen.cjs');
const { BackgroundWork } = require('./background-work.cjs');
const { byId: agents } = require('./cli-catalog.cjs');

// Arrow keys, focus reports and the terminal's own replies. Every other key can answer an open question.
const NO_ANSWER = /^(?:\x1b\[[A-DIO]|\x1bO[A-D]|\x1b\[[?>\d;]*[cRn]|\x1b[\]P][^\x07\x1b]*(?:\x07|\x1b\\))+$/;
// Every message from the phone is a paste. Claude Code keeps it, with the Enter that sends it, for after its open question.
const PASTE = /^\x1b\[200~[\s\S]*\x1b\[201~$/;
// How long a command of Paddock can mark the title. Measured: up to 0.4 seconds.
const COMMAND_MS = 2000;
// A program that listens on an address of its own hears this question while it seems to work.
const ASK_MS = 8000;

/** Tells one version of a file from the next. On Windows two files in a row can have the same time. */
const stampOf = ({ mtimeMs, size, ino }) => `${mtimeMs} ${size} ${ino}`;

/** Why a program is gone that nobody quit. A normal quit follows a key and ends with 0, or comes right after Ctrl+C or Ctrl+D,
 *  which some programs answer with an error code. The console of any other stays open with its last words. */
const QUIT_KEY = /[\x03\x04]/, QUIT_TIME = 5000;
function stoppedAlone(item, exitCode, { resumed = false } = {}) {
  const agent = agents.get(item.provider);
  if (Date.now() - item.quitKeyAt < QUIT_TIME) return '';
  if (!agent || item.dismissed || item.taskId || ['login', 'setup', 'review'].includes(item.purpose) || !exitCode && item.lastInputAt) return '';
  if (resumed && !item.lastInputAt) return 'The saved chat could not be reopened. The console shows why.';
  return exitCode ? `${agent.name} stopped with error code ${exitCode}.` : `${agent.name} stopped by itself.`;
}

/** Whether a used-up limit ended the last turn, and the console still has a model that counts against it. */
const limitReached = item => !!item.stoppedBy && !(item.stoppedBy.resetsAt <= Date.now()) && item.stoppedBy.group === settingsAdapter(item.provider).limitGroup(item);

// Owns PTY callbacks and file-based provider events. The host exposes only the
// session maps, provider services and notifications needed by this runtime.
class SessionEventRuntime {
  constructor(host) { this.host = host; this.signs = new WeakMap(); this.worked = new WeakMap(); this.reports = new WeakMap(); this.quiet = new WeakMap(); this.pasted = new WeakSet(); this.answered = new WeakSet(); this.asked = new WeakMap();
    this.background = new BackgroundWork({ redact: value => host.getHub?.()?.redact?.(value) ?? value }); }

  bindAgent(session, { resumeId = null } = {}) {
    const h = this.host, { id, launchId, terminal } = session;
    terminal.onData(data => {
      session.buffer = keepOutput(session.buffer, data);
      session.lastOutputAt = Date.now();
      if (h.items.get(id) === session) h.emit('output', { id, launchId, data, sequence: ++session.sequence });
      else session.sequence++;
      this.readTitle(session, data);
      this.readStatus(session, data);
    });
    terminal.onExit(({ exitCode }) => {
      h.getHub()?.revoke(id, launchId); h.getDraftBridge()?.unregister(id, launchId);
      session.alive = false; session.exitCode = exitCode; session.updatedAt = Date.now(); delete session.background;
      if (h.pendingStages.get(launchId) === session) h.pendingStages.delete(launchId);
      if (session.purpose === 'setup' && h.setupAccounts.get(session.accountId) === session) h.setupAccounts.delete(session.accountId);
      if (h.items.get(id) !== session) { session.state = 'ended'; session.exitResolve?.(); h.emit('changed'); return; }
      h.contexts.delete(id); session.state = 'ended';
      const reason = !h.isStopping?.() && stoppedAlone(session, exitCode, { resumed: !!resumeId });
      if (reason) Object.assign(session, { state: 'error', restoreError: reason });
      if (session.purpose === 'login' && h.getAccounts()) h.getAccounts().markLoginCompleted(session.accountId, exitCode === 0);
      void h.getCredentialSwitch()?.release(session.provider);
      h.emit('changed');
    });
  }

  bindLogin(session, { switched = false } = {}) {
    const h = this.host, { id, launchId, accountId, terminal } = session;
    terminal.onData(data => { session.buffer = keepOutput(session.buffer, data); session.lastOutputAt = Date.now(); h.emit('output', { id, launchId, data, sequence: ++session.sequence }); });
    // Its last words say why it failed, so the console stays open then.
    const failed = reason => { if (!session.dismissed && !h.isStopping?.()) Object.assign(session, { state: 'error', restoreError: reason }); };
    const unconfirmed = 'The sign-in was not completed.';
    terminal.onExit(({ exitCode }) => {
      session.alive = false; session.state = 'ended'; session.exitCode = exitCode; session.updatedAt = Date.now();
      if (h.loginAccounts.get(accountId) === session) h.loginAccounts.delete(accountId);
      if (switched) {
        void h.getCredentialSwitch().completeLogin(session.provider, accountId).then(result => {
          h.getAccounts().markLoginCompleted(accountId, result.completed);
          if (!result.completed) failed(result.duplicate ? 'This Google account is already in Paddock. Sign in with a different one.' : unconfirmed);
        }, () => failed('Paddock could not save this sign-in.'))
          .finally(() => { void h.getCredentialSwitch().release(session.provider); h.emit('changed'); });
      } else if (exitCode === 0 && !session.dismissed) {
        const completed = h.getAccounts().hasCredentials(accountId, session.provider) !== false;
        h.getAccounts().markLoginCompleted(accountId, completed);
        if (!completed) failed(unconfirmed);
      } else failed(unconfirmed);
      h.emit('changed');
    });
  }

  bindRemote(session) {
    const h = this.host, { id, terminal } = session;
    terminal.onData(data => { session.buffer = keepOutput(session.buffer, data); h.emit('output', { id, data, sequence: ++session.sequence }); });
    terminal.onExit(({ exitCode }) => {
      session.alive = false; session.state = 'ended'; session.exitCode = exitCode;
      if (!session.dismissed) { session.state = 'error'; session.restoreError = 'SSH disconnected. The remote session may still be running.'; }
      session.updatedAt = Date.now(); h.emit('changed');
    });
  }

  tracked(item) { return this.host.items.get(item.id) === item && !item.taskId && !['login', 'setup'].includes(item.purpose) && !!item.launchId && !item.switching; }

  /** The person pressed a key, which can answer an open permission question. */
  typed(item, data) {
    if (NO_ANSWER.test(data)) return;
    if (QUIT_KEY.test(data)) item.quitKeyAt = Date.now();
    const paste = PASTE.test(data), kept = paste || item.request && data === '\r' && this.pasted.has(item);
    if (paste) this.pasted.add(item); else this.pasted.delete(item);
    if (typeof item.request === 'string' && !kept) { delete item.request; this.answered.add(item); this.host.emit('changed'); }
    // Enter and a number can also answer the one that follows. Anything else is a message or a command.
    else if (!/^[\r\d]$/.test(data)) this.answered.delete(item);
  }

  // The window title says what a program does: a moving mark while it works and, for Codex, "Action Required" while it
  // waits for the person. The hooks miss that, and every turn without an end: a limit, Escape, commands such as /status.
  readTitle(session, data) {
    const rules = data.includes('\x1b]') && sessionPolicy(session.provider).titles;
    const title = rules && [...data.matchAll(/\x1b\][02];([^\x07\x1b]*)/g)].at(-1)?.[1];
    if (typeof title !== 'string') return;
    const state = rules.asks && title.includes(rules.asks) ? 'attention' : new RegExp(rules.works).test(title) ? 'active' : 'idle';
    if (state === 'active' && Date.now() < this.quiet.get(session)) return;
    if (this.signs.get(session)?.state === state) return;
    this.sign(session, state);
    if (state === 'active') { delete session.request; this.answered.delete(session); if (session.lastInputAt) session.said = true; }
    // A program that only starts has nothing to report.
    if (state !== 'idle' && session.lastInputAt && session.state !== state && session.alive && this.tracked(session)) this.setState(session, state);
  }

  /** Paddock types a command into a resting chat. Claude Code marks its title as working for that moment, without an end. */
  expectCommand(session) { if (this.signs.get(session)?.state !== 'active') this.quiet.set(session, Date.now() + COMMAND_MS); }

  /** What the program itself showed last: that it works, waits for the person or does nothing. */
  sign(session, state) {
    const at = Date.now(), before = this.signs.get(session)?.state; this.signs.set(session, { state, at });
    if (state !== 'active' || before === 'active') return;
    this.worked.set(session, at); delete session.unsent; delete session.stoppedBy;
  }

  // OSC 7501: the program itself says that it works, waits for the person or is done. A report can be cut between two reads.
  readStatus(session, data) {
    if (!sessionPolicy(session.provider).statusReports) return;
    const text = (this.reports.get(session) || '') + data;
    this.reports.set(session, /\x1b(?:\][^\x07\x1b]{0,2000})?$/.exec(text)?.[0] || '');
    const report = [...text.matchAll(/\x1b\]7501;(?:[^\x07\x1b]*:)?state=(\w+)[^\x07\x1b]*(?=\x07|\x1b\\|\x1b$)/g)].at(-1)?.[1];
    if (!report || !session.alive) return;
    // Also for a replacement that is still being checked: it reports that it is ready only once, at its start.
    this.sign(session, { working: 'active', blocked: 'attention' }[report] || 'idle');
    if (!this.tracked(session)) return;
    const busy = ['active', 'attention'].includes(session.state);
    if (busy && report !== 'working') void this.afterTurn(session).catch(() => {});
    // The end of a turn counts only after a turn: a program that starts or reopens a chat has nothing to report.
    const state = { working: 'active', blocked: 'attention', done: busy && 'ready', error: busy && 'error', idle: busy && 'open' }[report];
    if (!state) return;
    session.turnEvents = true;
    if (state === 'active') session.said = true;
    if (session.state !== state) this.setState(session, state);
  }

  /** The model that the screen names after a turn, and a limit that ended it. No hook and no record tells of either. */
  async afterTurn(session) {
    const h = this.host, { afterTurn, limitGroup } = settingsAdapter(session.provider);
    const { model, limit } = await afterTurn({ home: h.agentHome, session, readScreen: () => screenText(session), since: this.worked.get(session) || session.createdAt });
    if (!model && !limit || !session.alive || !this.tracked(session) || this.signs.get(session)?.state === 'active') return;
    const changed = model && model !== session.shownModel || limit && limit.group !== session.stoppedBy?.group;
    if (model) session.shownModel = model;
    if (limit) { session.stoppedBy = limit; h.emit('limit-reached', { session, limit, own: limit.group === limitGroup(session) }); }
    if (changed) h.emit('changed');
  }

  setState(session, state, { tell = true } = {}) {
    const h = this.host;
    session.state = state; session.updatedAt = Date.now(); h.emit('changed');
    if (tell && ['ready', 'attention'].includes(state)) h.emit('attention', { ...h.listItem(session.id), turnId: null, summary: '' });
  }

  /** Ends "working" when the program has shown nothing of it for a while and nothing reported the end. An Enter that only
   *  opened a list, or that a used-up limit refused, brings no report at all. */
  async settle(item) {
    if (item.link) return void this.ask(item).catch(() => {});
    const shown = this.signs.get(item), input = item.lastInputAt || 0, since = Math.max(shown?.at, input);
    // A program that reports its state names only changes. After an Enter that changed nothing it still waits for the person.
    const waits = shown?.state === 'attention' && sessionPolicy(item.provider).statusReports;
    // Right after an Escape or a command the person is there and needs no alert.
    const own = !input || shown?.at - input < 5000;
    const idle = () => item.alive && item.state === 'active' && this.signs.get(item) === shown && (item.lastInputAt || 0) === input && this.tracked(item);
    if (shown?.state !== 'idle' && !waits || shown.checked === since || Date.now() - since < (own ? 3000 : 8000) || !idle()) return;
    shown.checked = since;
    const screen = await screenText(item);
    const asks = menuOpen(screen), next = asks && this.answered.has(item);
    // The title can be switched off or changed. The screen names the key that stops the work.
    if (!idle() || /\besc\b[^\n]*\binterrupt\b/i.test(screen) || !asks && /^\s*esc to cancel\b/im.test(screen)) return;
    // Nothing worked since that Enter, so its text may still stand in the message box.
    if (!waits && shown.at < input) item.unsent = input;
    // The person may have chosen another model with it.
    await this.afterTurn(item);
    if (!idle()) return;
    if (waits) return this.setState(item, 'attention', { tell: false });
    // Claude Code opens several requests of one answer one after the other. It reported all of them with the first.
    if (next) item.request = `next-${since}`;
    this.setState(item, next || asks && shown.at > input ? 'attention' : limitReached(item) ? 'error' : own ? 'open' : 'ready');
  }

  /** A program that listens on an address of its own is asked: an Enter that only chose something in it brings no report. */
  async ask(item) {
    // Both: a pasted message counts as work before the Enter that sends it.
    const { lastInputAt: input = 0, updatedAt } = item, now = Date.now(), waits = () => item.alive && item.state === 'active' && (item.lastInputAt || 0) === input && item.updatedAt === updatedAt && this.tracked(item);
    if (now - Math.max(input, updatedAt, this.asked.get(item) || 0) < ASK_MS || !waits()) return;
    this.asked.set(item, now);
    // What it did in the meantime is reported by the look itself.
    if (await item.link.look() !== false || !waits()) return;
    item.unsent = input; this.setState(item, 'open');
  }

  *eventFiles() {
    const h = this.host;
    for (const item of h.items.values()) {
      const policy = sessionPolicy(item.provider);
      if (!this.tracked(item)) continue;
      for (const kind of ['identity', 'state', 'usage']) {
        const file = path.join(h.root, 'events', `${item.id}.${item.launchId}.${kind}.json`);
        yield { file, item, policy, kind };
      }
    }
  }

  applyEvent({ item, policy, kind }, event) {
    const h = this.host;
    if (item.switching || h.items.get(item.id) !== item || event.session !== item.id || event.launchId !== item.launchId) return false;
    if (kind === 'identity') {
      if (policy.identityEvents === 'none' || (policy.identityEvents === 'tagged-uuid' && event.provider !== item.provider) || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(event.providerSessionId || '')) return false;
      h.codexIdentities.set(item.id, event.providerSessionId);
    } else if (policy.identityEvents !== 'none' && h.codexIdentities.has(item.id) && event.providerSessionId && event.providerSessionId !== h.codexIdentities.get(item.id)) return false;
    let changed = false;
    if (event.providerSessionId && event.providerSessionId !== item.providerSessionId) {
      item.providerSessionId = event.providerSessionId;
      // The person went to another chat, so what stands above this one does not belong to it.
      delete item.earlierChats;
      delete item.model; delete item.modelId; delete item.effort; delete item.settingsAt;
      changed = true;
    }
    if (kind === 'identity') return changed;
    // `said`: the conversation of this console has a message, so it must be there after a restart or a switch.
    if (event.cleared) { delete item.said; delete item.title; }
    if (event.usage) { item.usage = event.usage; if (event.usage.total > 0) item.said = true; changed = true; }
    if (event.messageUsage) h.emit('message-usage', { session: item, messages: [event.messageUsage] });
    // The person can have chosen another effort since this report.
    if (event.model && !(event.at < item.settingsAt)) {
      item.model = event.model; item.modelId = event.modelId || event.model; item.effort = event.effort || null; item.settingsAt = event.at;
      changed = true;
    }
    if (event.contextPercent !== undefined && item.contextPercent !== event.contextPercent) {
      item.contextPercent = event.contextPercent;
      changed = true;
    }
    if (event.state && item.alive) {
      item.turnEvents = true;
      if (!event.idle && !['open', 'ended'].includes(event.state)) item.said = true;
      if (event.studyContinuation && !h.getHub()?.workbench?.completion?.canContinueStudy(item.id, event.turnId || null)) return changed;
      // An idle reminder only ends a turn that never reported its end, such as one stopped with Escape.
      if (event.idle && item.state !== 'active') return changed;
      // Claude Code reports a message as soon as it is sent, also one that waits until its open question is answered.
      if (event.state === 'active' && item.request) return changed;
      item.state = event.state; item.updatedAt = event.at;
      // The reminder that Claude Code sends a few seconds after its question names no call.
      // `ask` names a question that Paddock can answer for the person, see providers/strategies/opencode-asks.cjs.
      for (const field of ['request', 'ask']) if (event.state !== 'attention') delete item[field]; else if (typeof event[field] === 'string') item[field] = event[field];
      changed = true;
      if (['ready', 'attention'].includes(event.state)) h.emit('attention', { ...h.listItem(item.id), turnId: event.turnId || null, summary: typeof event.summary === 'string' ? event.summary.slice(0, 200) : '' });
    }
    if (event.limits) h.emit('limits', event.limits);
    return changed;
  }

  scanEvents() {
    const h = this.host;
    let changed = false;
    for (const entry of this.eventFiles()) {
      try {
        const stamp = stampOf(fs.statSync(entry.file));
        if (h.eventTimes.get(entry.file) === stamp) continue;
        const event = readJson(entry.file, null);
        // One that a virus scanner holds right now is read the next time.
        if (!event) continue;
        h.eventTimes.set(entry.file, stamp);
        changed = this.applyEvent(entry, event) || changed;
      } catch {}
    }
    if (changed) h.emit('changed');
  }

  /** A report of a program that Paddock itself listens to. It counts even while a virus scanner holds its file, which
   *  is there for a console that is not in the list yet. */
  take(file, event) {
    const entry = [...this.eventFiles()].find(item => item.file === file); if (!entry) return;
    try { this.host.eventTimes.set(file, stampOf(fs.statSync(file))); } catch { /* Read again later, which changes nothing. */ }
    if (this.applyEvent(entry, event)) this.host.emit('changed');
  }

  pollEvents() {
    return this.polling ||= this.readEvents().finally(() => { this.polling = null; });
  }

  async readEvents() {
    const h = this.host;
    let changed = false;
    for (const entry of this.eventFiles()) {
      try {
        const previous = h.eventTimes.get(entry.file);
        const stamp = stampOf(await fs.promises.stat(entry.file));
        if (previous === stamp || h.eventTimes.get(entry.file) !== previous) continue;
        const raw = await fs.promises.readFile(entry.file, 'utf8');
        if (h.eventTimes.get(entry.file) !== previous) continue;
        h.eventTimes.set(entry.file, stamp);
        changed = this.applyEvent(entry, JSON.parse(raw.replace(/^\uFEFF/, ''))) || changed;
      } catch {}
    }
    if (changed) h.emit('changed');
    for (const item of h.items.values()) await this.settle(item).catch(() => {});
    await this.lookBehind();
  }

  /** What goes on in each chat although its reply is finished. */
  async lookBehind() {
    const h = this.host, looks = [...h.items.values()].filter(item => this.tracked(item)).map(item => this.background.look(item).catch(() => false));
    if ((await Promise.all(looks)).some(Boolean)) h.emit('changed');
  }

  updateUsage(recent) {
    const h = this.host;
    let changed = false;
    for (const session of h.items.values()) {
      if (['login', 'setup'].includes(session.purpose) || (sessionPolicy(session.provider).recentUsageDefaultOnly && (session.accountId || `${session.provider}:default`) !== `${session.provider}:default`)) continue;
      const match = recent.find(x => x.id === session.providerSessionId);
      if (match?.usage && match.usage !== session.usage) {
        session.usage = match.usage;
        changed = true;
      }
      if (match?.model) {
        const effort = match.effort || null;
        if (session.model !== match.model || session.modelId !== match.model || session.effort !== effort || session.settingsAt !== match.settingsAt) {
          session.model = match.model;
          session.modelId = match.model;
          session.effort = effort;
          session.settingsAt = match.settingsAt;
          changed = true;
        }
      }
      if (match?.messages?.length) h.emit('message-usage', { session, messages: match.messages });
    }
    return changed;
  }
}

module.exports = { SessionEventRuntime, limitReached };
