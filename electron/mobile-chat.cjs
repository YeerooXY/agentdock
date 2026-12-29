'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { checkedRoot, candidates, matchingId, inside, UUID } = require('./account-history.cjs');
const { ChatLog } = require('./chat-log.cjs');
const { antigravityRecord } = require('./chat-antigravity.cjs');
const { readOpenCode, firstOpenCode } = require('./chat-opencode.cjs');
const { requestsFile, readRequests } = require('./request-digest.cjs');
const { screenText, asksAbout } = require('./terminal-screen.cjs');

// The phone's chat view. The PC reads the open console's own conversation
// record when the phone asks, keeps parsed items in memory only, and sends
// items changed after the phone's cursor. Paddock stores nothing.
const FIRST = 200;
// The first read starts this far from the end; long records stay fast.
const TAIL = 16 * 1024 * 1024, READ_LIMIT = 16 * 1024 * 1024, RETRY_MS = 3000;
// Enough for a long chat, and for the start of one that does not fit.
const WHOLE = 4000, START = 1024 * 1024;
const PROVIDERS = new Set(['claude', 'codex', 'antigravity', 'opencode']);
// All accounts of these share one folder, and their consoles for signing in have no conversation.
const SHARED = new Set(['antigravity', 'opencode']);

/** The console's conversation file, found with the account switcher's checks. */
async function findTranscript(configDir, provider, sessionId, home = os.homedir()) {
  if (!UUID.test(sessionId || '')) throw new Error('No conversation ID.');
  if (provider === 'antigravity') return antigravityRecord(home, sessionId);
  const { root, exists } = await checkedRoot(configDir, provider === 'codex' ? 'sessions' : 'projects');
  if (!exists) throw new Error('No conversation history.');
  const found = [];
  for (const { file } of await candidates(root, provider, sessionId)) {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink() || !inside(root, await fs.realpath(file))) continue;
    const handle = await fs.open(file, 'r');
    try {
      const buffer = Buffer.alloc(Math.min(stat.size, 256 * 1024));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      const first = buffer.subarray(0, bytesRead).toString('utf8').split(/\r?\n/, 1)[0];
      if (matchingId(provider, first, sessionId)) found.push(file);
    } finally { await handle.close(); }
  }
  if (found.length !== 1) throw new Error('The conversation could not be verified.');
  return found[0];
}

/** The record of another agent of a conversation. Claude Code keeps it in a folder beside the main one. */
async function agentRecord(file, sessionId, agent) {
  const folder = await fs.realpath(path.dirname(file)), found = path.join(folder, sessionId, 'subagents', `agent-${agent}.jsonl`);
  if (!(await fs.lstat(found)).isFile() || !inside(folder, await fs.realpath(found))) throw new Error('No record of this agent.');
  return found;
}

/** Consoles whose agent keeps a conversation record on this PC. Claude Code in WSL keeps its own there. */
const chatAvailable = session => PROVIDERS.has(session?.provider) && !session.remote && session.claudeTarget?.kind !== 'wsl'
  && (SHARED.has(session.provider) ? !['login', 'setup'].includes(session.purpose) : !!session.accountConfigDir);

/** The chats in which a console went on with one piece of work, the oldest first. */
const chatsOf = session => [...session.earlierChats || [], session.providerSessionId];

class ChatTranscripts {
  constructor({ root = '', find = findTranscript, redact = value => value, home } = {}) {
    this.root = root; this.find = find; this.redact = redact; this.home = home; this.logs = new Map();
  }
  async open(session) {
    if (!session.providerSessionId) return null;
    // After an account switch the conversation goes on in the other account's folder, and after a restart in the same one.
    const key = `${session.provider}:${session.accountConfigDir}:${chatsOf(session)[0]}:${session.launchId}`;
    let log = this.logs.get(session.id);
    if (!log || log.key !== key) { log = new ChatLog(key, session.cwd, session.createdAt); this.logs.set(session.id, log); }
    // One read at a time per console; a second request shares it.
    log.reading ||= this.load(log, session).finally(() => { log.reading = null; });
    await log.reading;
    return log.file ? log : null;
  }
  /** The calls the agent has made and not finished. */
  async openCalls(session) { return chatAvailable(session) ? [...((await this.open(session))?.calls.values() || [])] : []; }
  /** What the permission question on the screen is about, or null when that is not certain. Several can be open: Claude
   *  Code shows the oldest, and the hook of each one names only its own call. */
  async request(session) {
    const ask = session.link?.ask(session.ask);
    if (ask) return ask.questions ? null : { id: ask.id, title: ask.title, text: this.redact(ask.text), always: this.redact(ask.always) };
    const id = session.request, main = id && chatAvailable(session) && await this.open(session);
    if (!main) return null;
    const asked = await fs.readFile(requestsFile(this.root, session.id, session.launchId), 'utf8').catch(() => ''), open = new Map();
    let unknown = 0;
    for (const { agent, digest } of readRequests(asked, session.providerSessionId)) {
      const log = agent ? await this.agent(session, main, agent) : main, call = [...log.calls.values()].find(x => x.digest === digest);
      if (call) open.set(digest, call); else if (!log.done.has(digest)) unknown++;
    }
    let calls = [...open.values()];
    if (calls.length + unknown > 1) { const screen = await screenText(session); calls = calls.filter(call => asksAbout(screen, call)); }
    return calls.length === 1 ? { id, text: this.redact(calls[0].text) } : null;
  }
  /** Another agent of the conversation. Its record is read for one question and not kept. */
  async agent(session, main, agent) {
    const log = Object.assign(new ChatLog('', session.cwd, session.createdAt), { agent: true });
    await this.load(log, session, () => agentRecord(main.file, session.providerSessionId, agent));
    return log;
  }
  /** The question the agent is waiting on, in full, or null. A short terminal
   *  hides some of its options, so the phone cannot read them off the screen. */
  async question(session) {
    const asked = session.link ? session.link.ask(session.ask) : (await this.openCalls(session)).findLast(call => call.questions);
    return asked?.questions ? asked.questions.map(x => ({ ...x, question: this.redact(x.question), header: this.redact(x.header),
      options: x.options.map(y => ({ label: this.redact(y.label), description: this.redact(y.description) })) })) : null;
  }
  /** The whole chat at once, for another agent that goes on with it, or null without a record. Nothing of it is kept. */
  async whole(session) {
    if (!chatAvailable(session) || !session.providerSessionId) return null;
    const log = Object.assign(new ChatLog('', session.cwd, session.createdAt), { keep: WHOLE });
    await this.load(log, session);
    if (!log.file) return null;
    const items = log.order.map(id => log.items.get(id)), written = list => list.find(item => item.kind === 'user')?.text;
    let first = written(items);
    if (log.cut || log.n > items.length) {
      first = (session.provider === 'opencode' ? firstOpenCode(chatsOf(session)[0], this.home) : written(await this.start(log, session))) || first;
    }
    return { items: items.filter(item => item.n > (log.notes?.n || 0)), first: first || '', notes: log.notes?.text || '' };
  }
  /** The items at the start of a record that is too long to read whole. */
  async start(log, session) {
    const start = new ChatLog('', session.cwd, session.createdAt), handle = await fs.open(log.file, 'r');
    try { const { buffer, bytesRead } = await handle.read(Buffer.alloc(START), 0, START, 0); start.parse(buffer.subarray(0, bytesRead), session.provider, 0); }
    finally { await handle.close(); }
    return [...start.items.values()];
  }
  async read(session, { epoch, after = 0 } = {}) {
    if (!chatAvailable(session)) return { available: false, reason: 'unsupported' };
    const log = await this.open(session);
    if (!log) return { available: false, reason: 'waiting' };
    const fresh = epoch !== log.epoch;
    const since = fresh ? 0 : Math.max(0, Number(after) || 0);
    let items = log.order.map(id => log.items.get(id)).filter(x => x.rev > since);
    if (fresh) items = items.slice(-FIRST);
    return { available: true, epoch: log.epoch, cursor: log.rev, reset: fresh, ...(fresh && (log.cut || items.length < log.n) ? { earlier: true } : {}),
      items: items.map(item => ({ ...item, ...['text', 'summary', 'detail', 'output'].reduce((out, field) => item[field] ? { ...out, [field]: this.redact(item[field]) } : out, {}) })) };
  }
  async load(log, session, find = () => this.find(session.accountConfigDir, session.provider, session.providerSessionId)) {
    if (session.provider === 'opencode') {
      // A busy database is read with the next request.
      try { if (!readOpenCode(log, chatsOf(session), this.home)) this.logs.delete(session.id); } catch {}
      return;
    }
    if (!log.file) {
      if (Date.now() - log.failedAt < RETRY_MS) return;
      try {
        log.file = await find();
        const { size } = await fs.stat(log.file);
        log.offset = Math.max(0, size - TAIL);
        log.partial = log.cut = log.offset > 0;
      } catch { log.failedAt = Date.now(); return; }
    }
    const handle = await fs.open(log.file, 'r').catch(() => null);
    if (!handle) return;
    try {
      const { size } = await handle.stat();
      if (size < log.offset) { this.logs.delete(session.id); return; }
      const length = Math.min(size - log.offset, READ_LIMIT);
      if (length <= 0) return;
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, log.offset);
      let read = buffer.subarray(0, bytesRead), skipped = 0;
      if (log.partial) {
        // A tail read starts mid-record; begin at the next whole line.
        skipped = read.indexOf(0x0a) + 1;
        if (skipped <= 0) return;
        read = read.subarray(skipped); log.partial = false;
      }
      log.offset += skipped + log.parse(read, session.provider, log.offset + skipped);
    } finally { await handle.close(); }
  }
  /// Drops logs for consoles that no longer exist.
  prune(exists) { for (const id of this.logs.keys()) if (!exists(id)) this.logs.delete(id); }
}

module.exports = { ChatTranscripts, ChatLog, chatAvailable, findTranscript };
