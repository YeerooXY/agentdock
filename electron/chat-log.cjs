'use strict';
// One conversation as the phone's chat shows it, read from the record that the agent keeps.
const { requestDigest } = require('./request-digest.cjs');
const { antigravityEntry } = require('./chat-antigravity.cjs');
const { TEXT, clip, resultText, outputText, printedStep, askedQuestions, givenAnswers, planText, requestText, previewId, toolStep, codexStep, finishedStep } = require('./chat-steps.cjs');

const KEEP = 300;
// The notes of Claude Code, without its reminders and what it tells itself after them.
const ownNotes = text => text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>\s*/g, '').split('\n\nIf you need specific details from before compaction')[0].trim();
// Context that an agent adds in the person's name (instructions, reminders, command echoes) is not chat. Newer versions
// say whether the person wrote a message; older ones leave only its first characters to go by.
const INTERRUPTED = /^\s*\[Request interrupted/;
const written = (text, person) => !INTERRUPTED.test(text) && (person ?? !/^\s*(<|# AGENTS\.md instructions|\[Image: source:)/.test(text));
const byPerson = origin => origin?.kind ? origin.kind === 'human' : undefined;
// Claude Code puts marks around a long text that was pasted, which every message from the phone is.
const unmarked = text => text.replace(/\n*<\/?pasted_content id="[^"]*">\n*/g, '\n').trim();
// What Codex writes above the output of a command or a script.
const HEADER = /^(?:(?:Script (?:completed|failed)|Chunk ID|Wall time|Process exited|Exit code|Original token count|Total output lines)[^\n]*\n)+(?:Output:[ \t]*\n*)?/;
const FAILED = /^(?:Script failed|(?:[^\n]*\n){0,2}(?:Process exited with code|Exit code:?) [1-9])/;
// The person said no, or stopped it.
const REFUSED = /^The user doesn't want to proceed/, ABORTED = /^aborted by user\b/;
// What the person typed instead of a yes or no to a plan or a permission question.
const typedAnswer = result => /^The user doesn't want to proceed[\s\S]*?the user said:\n([\s\S]+)/.exec(result)?.[1].trim();
const blocksOf = content => typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content : [];
// The lines that a program prints are no Markdown.
const printed = text => text.includes('\n') ? `\`\`\`\`\n${text}\n\`\`\`\`` : text;
// A command of the program itself, such as /effort, or one that the person ran with "!", and what it answered.
function ownCommand(text) {
  const part = name => new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text)?.[1].replace(/\x1b\[[\d;]*m/g, '').trim();
  const name = part('command-name'), command = part('bash-input');
  if (name || command) return { kind: 'user', text: name ? [name, part('command-args')].filter(Boolean).join(' ') : `!${command}` };
  const answer = part('local-command-stdout') || part('local-command-stderr'), output = part('bash-stdout') || part('bash-stderr');
  return answer ? { kind: 'assistant', text: printed(clip(answer, TEXT)) } : output ? printedStep(output) : null;
}

class ChatLog {
  constructor(key, cwd = '', startedAt = 0) {
    this.key = key; this.cwd = cwd; this.startedAt = startedAt; this.over = false; this.epoch = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    this.items = new Map(); this.order = []; this.tools = new Map(); this.rev = 0; this.n = 0;
    this.calls = new Map(); this.done = new Set(); this.cells = new Map(); this.unfilled = new Set(); this.current = null;
    // Whether this is the record of another agent that the main one started.
    this.agent = false; this.slid = false;
    // How many items stay, and the notes the agent made in place of older ones.
    this.keep = KEEP; this.notes = null;
    this.file = null; this.offset = 0; this.parts = 0; this.cut = false; this.failedAt = 0; this.reading = null;
  }
  put(id, fields) {
    let item = this.items.get(id);
    if (!item) {
      item = { id, n: ++this.n }; this.items.set(id, item); this.order.push(id);
      while (this.order.length > this.keep) { const old = this.order.shift(); this.items.delete(old); }
    }
    Object.assign(item, fields, { rev: ++this.rev });
    return item;
  }
  startTool(callId, id, step) { this.tools.set(callId, id); this.put(id, { kind: 'tool', ...step, status: this.over ? 'stopped' : 'running' }); }
  finishTool(callId, output, status) {
    this.endCall(callId);
    const id = this.tools.get(callId), item = id && this.items.get(id);
    if (item) this.endStep(id, item.name, output, status);
  }
  endCall(callId) { const call = this.calls.get(callId); if (call) { this.done.add(call.digest); this.calls.delete(callId); } }
  endStep(id, name, output, status, step = {}) {
    const preview = name === 'Preview' && status === 'done' ? previewId(output) : null;
    this.put(id, { ...step, status, ...(preview ? { preview } : { output: outputText(name, output) }) });
  }
  // A new turn ends what the last one left open, for example after Escape or a restart.
  stopOpenTools() {
    for (const item of this.items.values()) if (item.status === 'running') this.put(item.id, { status: 'stopped' });
    for (const callId of this.calls.keys()) this.endCall(callId);
    this.cells.clear(); this.current = null;
  }
  claude(entry, at) {
    if (!!entry.isSidechain !== this.agent || entry.isMeta) return;
    if (entry.isCompactSummary) { this.notes = { n: this.n, text: ownNotes(resultText(entry.message?.content)) }; return; }
    if (entry.type === 'attachment') {
      // A message sent while the agent was working.
      const sent = entry.attachment;
      if (sent?.type === 'queued_command' && (sent.commandMode || 'prompt') === 'prompt') this.said(blocksOf(sent.prompt), at, byPerson(sent.origin));
      return;
    }
    if (entry.type === 'system') {
      const own = entry.subtype === 'local_command' ? ownCommand(String(entry.content)) : null, note = entry.subtype === 'informational' ? String(entry.content || '') : '';
      const [, unknown] = /^Unknown command: (\/\S+)/.exec(note) || [];
      if (own && this.moved(own)) return;
      if (own || unknown) this.put(`${at}:0`, own || { kind: 'user', text: unknown });
      // Such as a reached limit and when the program goes on.
      if (unknown || note && entry.level === 'notice') this.put(`${at}:1`, { kind: 'assistant', text: clip(note, TEXT) });
      return;
    }
    const blocks = blocksOf(entry.message?.content);
    if (entry.type === 'user') {
      const person = byPerson(entry.origin);
      if (blocks.some(x => x?.type === 'text' && (INTERRUPTED.test(x.text) || written(x.text, person)))) this.stopOpenTools();
      this.said(blocks, at, person);
      blocks.forEach((block, index) => {
        if (block?.type !== 'tool_result') return;
        const result = resultText(block.content), error = block.is_error === true;
        const refused = error && REFUSED.test(result), typed = error ? typedAnswer(result) : givenAnswers(entry.toolUseResult?.answers);
        this.finishTool(block.tool_use_id, refused || typed ? '' : result, refused ? 'stopped' : error ? 'error' : 'done');
        if (typed) this.put(`${at}:${index}`, { kind: 'user', text: clip(typed, TEXT) });
      });
    } else if (entry.type === 'assistant') blocks.forEach((block, index) => {
      const id = `${at}:${index}`;
      // Claude Code marks what it shows of its thinking as an update for the person. The rest stays out.
      const said = block?.type === 'text' ? block.text : block?.type === 'thinking' && entry.thinkingDisplay === 'updates' ? block.thinking : '';
      if (said?.trim()) this.put(id, { kind: 'assistant', text: clip(said.trim(), TEXT) });
      else if (block?.type === 'tool_use') {
        const plan = planText(block.name, block.input);
        if (!this.over) this.calls.set(block.id, { digest: requestDigest(block.name, block.input), name: block.name, file: block.input?.file_path ?? block.input?.notebook_path,
          text: requestText(block.name, block.input, this.cwd), questions: block.name === 'AskUserQuestion' ? askedQuestions(block.input) : null });
        if (plan) this.put(id, { kind: 'assistant', text: plan });
        else this.startTool(block.id, id, toolStep(block.name, block.input, this.cwd));
      }
    });
  }
  /** The slider of the effort, which Paddock moves too. The button beside the message box has its level, so it is no message. */
  moved({ kind, text }) {
    const { slid } = this; this.slid = kind === 'user' && text === '/effort';
    return this.slid || slid && /^(?:Set effort level to|Cancelled)\b/.test(text);
  }
  /** What the person wrote, with the number of pictures. */
  said(blocks, at, person) {
    const images = blocks.filter(x => x?.type === 'image').length;
    blocks.forEach((block, index) => {
      if (block?.type !== 'text' || !block.text?.trim()) return;
      const own = /^\s*</.test(block.text) && ownCommand(block.text), item = own || written(block.text, person) && { kind: 'user', text: clip(unmarked(block.text), TEXT), ...(images ? { images } : {}) };
      if (item && !(own && this.moved(own))) this.put(`${at}:${index}`, item);
    });
  }
  codex(entry, at) {
    const p = entry.payload || {}, id = `${at}:0`;
    if (entry.type === 'event_msg') {
      if (['task_started', 'turn_aborted', 'task_complete'].includes(p.type)) this.stopOpenTools();
      else if (p.type === 'item_completed') this.finishedStep(p.item, at);
    } else if (entry.type !== 'response_item') return;
    else if (p.type === 'message' && ['user', 'assistant'].includes(p.role)) {
      const own = p.role === 'assistant', images = (p.content || []).filter(x => x?.type === 'input_image').length;
      const kinds = p.internal_chat_message_metadata_passthrough?.content_item_kinds, person = Array.isArray(kinds) && kinds.length ? kinds.includes('user.text') : undefined;
      const text = (p.content || []).map(x => x?.text || '').filter(x => own || !/^\s*<\/?image\b[^>]*>\s*$/.test(x)).join('\n').replace(own ? /^<\/?proposed_plan>$/gm : '', '').trim();
      if (text && (own || written(text, person))) this.put(id, { kind: p.role, text: clip(text, TEXT), ...(images ? { images } : {}) });
    } else if (['function_call', 'custom_tool_call', 'local_shell_call'].includes(p.type)) this.codexCall(p, id);
    else if (['function_call_output', 'custom_tool_call_output'].includes(p.type)) this.codexOutput(p, id);
  }
  codexCall(p, id) {
    const callId = p.call_id || p.id, step = codexStep(p, this.cwd);
    if (step) { this.startTool(callId, id, step); this.unfilled.add(id); this.current = id; return; }
    // Waiting for an earlier script goes on in its row.
    let cell = null; try { cell = String(JSON.parse(p.arguments).cell_id); } catch {}
    this.current = this.cells.get(cell) || null;
    if (this.current) this.tools.set(callId, this.current);
  }
  codexOutput(p, at) {
    let output = p.output, error = false, answered = '';
    if (typeof output === 'string') { try { const parsed = JSON.parse(output); answered = givenAnswers(parsed.answers); output = parsed.output ?? (answered ? '' : output); error = Number(parsed.metadata?.exit_code) > 0; } catch {} }
    if (answered) this.put(at, { kind: 'user', text: clip(answered, TEXT) });
    const text = resultText(output), id = this.tools.get(p.call_id), [, cell] = /^Script running with cell ID (\S+)/.exec(text) || [];
    if (cell && id) { this.cells.set(cell, id); return; }
    // The finished steps of a script say more than the script.
    if (!this.unfilled.delete(id)) return;
    const result = text.replace(HEADER, ''), stopped = ABORTED.test(result);
    this.finishTool(p.call_id, stopped ? '' : result, stopped ? 'stopped' : error || FAILED.test(text) ? 'error' : 'done');
  }
  finishedStep(item, at) {
    const step = finishedStep(item, this.cwd), id = `${at}:0`;
    if (!step) return;
    if (item.source === 'user_shell') {
      this.put(id, { kind: 'user', text: `!${step.detail}` });
      this.put(`${at}:1`, printedStep(step.output, step.status, step.status === 'error' ? `Exit code ${item.exit_code}` : undefined));
      return;
    }
    // It takes the row of its call. Further steps of a script get their own.
    const called = [this.tools.get(item.id), this.current].find(x => this.unfilled.has(x)), row = called || id;
    this.unfilled.delete(called);
    const { output = '', status, ...fields } = step;
    this.endStep(row, fields.name, output, status, { kind: 'tool', ...fields });
  }
  /** Reads whole lines and returns how far it came. An unfinished last line is read again with the next request. */
  parse(buffer, provider, base) {
    let start = 0;
    while (start < buffer.length) {
      const end = buffer.indexOf(0x0a, start);
      if (end < 0) break;
      const at = base + start, from = start;
      start = end + 1;
      // Claude Code keeps large entries for itself in the same file.
      if (provider === 'claude' && /^\{"type":"(?!user"|assistant"|attachment"|system")/.test(buffer.toString('latin1', from, Math.min(end, from + 40)))) continue;
      let entry; try { entry = JSON.parse(buffer.toString('utf8', from, end)); } catch { continue; }
      // What an earlier launch of the program left open ended with it.
      this.over = Date.parse(entry.timestamp ?? entry.created_at) < this.startedAt;
      if (provider === 'claude') this.claude(entry, at); else if (provider === 'antigravity') antigravityEntry(this, entry, at); else this.codex(entry, at);
    }
    return start;
  }
}

module.exports = { ChatLog };
