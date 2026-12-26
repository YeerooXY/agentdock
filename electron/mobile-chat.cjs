'use strict';
const fs = require('node:fs/promises');
const { checkedRoot, candidates, matchingId, inside, UUID } = require('./account-history.cjs');

// The phone's chat view. The PC reads the open console's own conversation
// record when the phone asks, keeps parsed items in memory only, and sends
// items changed after the phone's cursor. Paddock stores nothing.
const KEEP = 300, FIRST = 200, TEXT = 20000, DETAIL = 4000, OUTPUT = 1500;
// The first read starts this far from the end; long records stay fast.
const TAIL = 4 * 1024 * 1024, READ_LIMIT = 8 * 1024 * 1024, RETRY_MS = 3000;
const PROVIDERS = new Set(['claude', 'codex']);

const clip = (value, limit) => {
  const text = String(value ?? '');
  return text.length > limit ? `${text.slice(0, limit)}\n…` : text;
};
const firstLine = value => String(value ?? '').split(/\r?\n/).find(x => x.trim())?.trim().slice(0, 160) || '';
// Agent-injected context (instructions, reminders, command echoes) is not chat.
const injected = text => /^\s*(<|# AGENTS\.md instructions|\[Image: source:|\[Request interrupted)/.test(text);
const resultText = content => typeof content === 'string' ? content
  : Array.isArray(content) ? content.map(x => typeof x === 'string' ? x : x?.text || '').filter(Boolean).join('\n') : '';

// Claude's AskUserQuestion input: at most four questions of a few options.
function askedQuestions(input) {
  if (!Array.isArray(input?.questions)) return null;
  const text = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : '';
  const questions = input.questions.slice(0, 8).map(x => ({
    question: text(x?.question, 2000), header: text(x?.header, 80), multiple: x?.multiSelect === true,
    options: (Array.isArray(x?.options) ? x.options : []).slice(0, 20).map(y => ({ label: text(y?.label, 500), description: text(y?.description, 2000) }))
  }));
  return questions.length && questions.every(x => x.question && x.options.length && x.options.every(y => y.label)) ? questions : null;
}

function toolSummary(name, input = {}) {
  if (name === 'AskUserQuestion') return firstLine(input.questions?.[0]?.question) || name;
  const value = input.command ?? input.cmd ?? input.file_path ?? input.path ?? input.pattern ?? input.url ?? input.query ?? input.description ?? input.prompt ?? '';
  return firstLine(Array.isArray(value) ? value.join(' ') : value) || name;
}

// A dock/show_preview call: the phone shows it as a link to the pictures.
function shownPreview(input) {
  let args = input?.tool === 'dock/show_preview' ? input.arguments : null;
  if (typeof args === 'string') { try { args = JSON.parse(args); } catch { args = null; } }
  return args && typeof args === 'object' ? firstLine(args.question) || 'Preview' : null;
}
const previewId = output => /"id"\s*:\s*"([a-f0-9-]{36})"/.exec(output)?.[1] || null;

function toolDetail(name, input = {}) {
  if (typeof input.old_string === 'string' || typeof input.new_string === 'string') {
    const lines = (text, mark) => String(text || '').split(/\r?\n/).map(x => `${mark} ${x}`).join('\n');
    return clip(`${lines(input.old_string, '-')}\n${lines(input.new_string, '+')}`, DETAIL);
  }
  if (typeof input.content === 'string') return clip(input.content, DETAIL);
  const command = input.command ?? input.cmd;
  if (command) return clip(Array.isArray(command) ? command.join(' ') : command, DETAIL);
  return '';
}

/** The console's conversation file, found with the account switcher's checks. */
async function findTranscript(configDir, provider, sessionId) {
  if (!UUID.test(sessionId || '')) throw new Error('No conversation ID.');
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

class ChatLog {
  constructor(key) {
    this.key = key; this.epoch = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    this.items = new Map(); this.order = []; this.tools = new Map(); this.rev = 0; this.n = 0;
    this.question = null; this.file = null; this.offset = 0; this.failedAt = 0; this.reading = null;
  }
  put(id, fields) {
    let item = this.items.get(id);
    if (!item) {
      item = { id, n: ++this.n }; this.items.set(id, item); this.order.push(id);
      while (this.order.length > KEEP) { const old = this.order.shift(); this.items.delete(old); }
    }
    Object.assign(item, fields, { rev: ++this.rev });
    return item;
  }
  finishTool(callId, output, error) {
    if (this.question?.callId === callId) this.question = null;
    const id = this.tools.get(callId);
    const item = id && this.items.get(id);
    if (!item) return;
    const preview = item.name === 'Preview' && !error ? previewId(output) : null;
    this.put(id, { status: error ? 'error' : 'done', ...(preview ? { preview } : { output: clip(output, OUTPUT) }) });
  }
  claude(entry, at) {
    if (!['user', 'assistant'].includes(entry.type) || entry.isSidechain || entry.isMeta) return;
    const content = entry.message?.content;
    const blocks = typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content : [];
    const images = blocks.filter(x => x?.type === 'image').length;
    blocks.forEach((block, index) => {
      const id = `${at}:${index}`;
      if (block?.type === 'text' && typeof block.text === 'string' && block.text.trim() && !injected(block.text)) {
        this.put(id, { kind: entry.type, text: clip(block.text.trim(), TEXT), ...(entry.type === 'user' && images ? { images } : {}) });
      } else if (block?.type === 'tool_use' && entry.type === 'assistant') {
        this.tools.set(block.id, id);
        if (block.name === 'AskUserQuestion') {
          const questions = askedQuestions(block.input);
          this.question = questions && { callId: block.id, questions };
        }
        const shown = shownPreview(block.input);
        if (shown) this.put(id, { kind: 'tool', name: 'Preview', summary: shown, detail: '', status: 'running' });
        else this.put(id, { kind: 'tool', name: String(block.name || 'Tool').slice(0, 60), summary: toolSummary(block.name, block.input), detail: toolDetail(block.name, block.input), status: 'running' });
      } else if (block?.type === 'tool_result') {
        this.finishTool(block.tool_use_id, resultText(block.content), block.is_error === true);
      }
    });
  }
  codex(entry, at) {
    if (entry.type !== 'response_item') return;
    const p = entry.payload || {};
    if (p.type === 'message' && ['user', 'assistant'].includes(p.role)) {
      const text = (p.content || []).map(x => x?.text || '').join('\n').trim();
      if (text && !injected(text)) this.put(`${at}:0`, { kind: p.role, text: clip(text, TEXT) });
    } else if (['function_call', 'custom_tool_call', 'local_shell_call'].includes(p.type)) {
      let input = p.input ?? p.action ?? {};
      if (typeof p.arguments === 'string') { try { input = JSON.parse(p.arguments); } catch { input = { command: p.arguments }; } }
      const patch = typeof input === 'string' ? input : '';
      const files = [...patch.matchAll(/^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm)].map(x => x[1]);
      const id = `${at}:0`;
      this.tools.set(p.call_id || p.id, id);
      const shown = shownPreview(input);
      if (shown) { this.put(id, { kind: 'tool', name: 'Preview', summary: shown, detail: '', status: 'running' }); return; }
      this.put(id, { kind: 'tool', name: String(p.name || 'shell').slice(0, 60),
        summary: files.length ? files.join(', ').slice(0, 160) : patch ? firstLine(patch) : toolSummary(p.name, input),
        detail: patch ? clip(patch, DETAIL) : toolDetail(p.name, input), status: p.status === 'completed' && p.type === 'local_shell_call' ? 'done' : 'running' });
    } else if (['function_call_output', 'custom_tool_call_output'].includes(p.type)) {
      let output = p.output, error = false;
      if (typeof output === 'string') { try { const parsed = JSON.parse(output); output = parsed.output ?? output; error = Number(parsed.metadata?.exit_code) > 0; } catch {} }
      this.finishTool(p.call_id, resultText(output), error);
    }
  }
  parse(buffer, provider, base) {
    let start = 0;
    while (start < buffer.length) {
      const end = buffer.indexOf(0x0a, start);
      if (end < 0) break;
      const line = buffer.subarray(start, end).toString('utf8');
      const at = base + start;
      start = end + 1;
      let entry; try { entry = JSON.parse(line); } catch { continue; }
      if (provider === 'claude') this.claude(entry, at); else this.codex(entry, at);
    }
    // An unfinished last line is read again with the next request.
    return start;
  }
}

/** Consoles whose agent keeps a conversation record on this PC. */
const chatAvailable = session => PROVIDERS.has(session?.provider) && !session.remote && !!session.accountConfigDir;

class ChatTranscripts {
  constructor({ find = findTranscript, redact = value => value } = {}) {
    this.find = find; this.redact = redact; this.logs = new Map();
  }
  async open(session) {
    if (!session.providerSessionId) return null;
    const key = `${session.provider}:${session.providerSessionId}`;
    let log = this.logs.get(session.id);
    if (!log || log.key !== key) { log = new ChatLog(key); this.logs.set(session.id, log); }
    // One read at a time per console; a second request shares it.
    log.reading ||= this.load(log, session).finally(() => { log.reading = null; });
    await log.reading;
    return log.file ? log : null;
  }
  /** The question the agent is waiting on, in full, or null. A short terminal
   *  hides some of its options, so the phone cannot read them off the screen. */
  async question(session) {
    const asked = chatAvailable(session) ? (await this.open(session))?.question : null;
    return asked ? asked.questions.map(x => ({ ...x, question: this.redact(x.question), header: this.redact(x.header),
      options: x.options.map(y => ({ label: this.redact(y.label), description: this.redact(y.description) })) })) : null;
  }
  async read(session, { epoch, after = 0 } = {}) {
    if (!chatAvailable(session)) return { available: false, reason: 'unsupported' };
    const log = await this.open(session);
    if (!log) return { available: false, reason: 'waiting' };
    const fresh = epoch !== log.epoch;
    const since = fresh ? 0 : Math.max(0, Number(after) || 0);
    let items = log.order.map(id => log.items.get(id)).filter(x => x.rev > since);
    if (fresh) items = items.slice(-FIRST);
    return { available: true, epoch: log.epoch, cursor: log.rev, reset: fresh,
      items: items.map(item => ({ ...item, ...['text', 'summary', 'detail', 'output'].reduce((out, field) => item[field] ? { ...out, [field]: this.redact(item[field]) } : out, {}) })) };
  }
  async load(log, session) {
    if (!log.file) {
      if (Date.now() - log.failedAt < RETRY_MS) return;
      try {
        log.file = await this.find(session.accountConfigDir, session.provider, session.providerSessionId);
        const { size } = await fs.stat(log.file);
        log.offset = Math.max(0, size - TAIL);
        log.partial = log.offset > 0;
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

module.exports = { ChatTranscripts, ChatLog, chatAvailable };
