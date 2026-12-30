'use strict';
// The chat of a console as text, for another agent that goes on with it. It is read when the person asks for that, kept
// in memory for the one console that continues it, and written nowhere. What a step printed stays out.
const { ChatTranscripts, chatAvailable } = require('./mobile-chat.cjs');
const { readScreen } = require('./terminal-screen.cjs');
const { byId: agents } = require('./cli-catalog.cjs');

const FIRST = 2500, NOTES = 7000, EARLIER = 3500, NEWEST = 8000, MESSAGE = 3000, RECENT = 14000;
const STATUS = { error: ' (failed)', stopped: ' (stopped)', running: ' (not finished)' };
// A long text says at its start what it is about and at its end how it stands.
function shorten(text, limit) {
  const end = Math.floor(limit * .4);
  return text.length <= limit ? text : `${text.slice(0, limit - end)}\n[…]\n${text.slice(-end)}`;
}
const oneLine = text => shorten(text.replace(/\s+/g, ' ').trim(), 300).replace(/\n/g, ' ');

/** `chat` has the kept items of a record, the first message of the person and the notes the agent made of what came
 *  before; without a record it has the lines that the console showed last. */
function chatText({ agent, folder, items = [], first = '', notes = null, screen = '' }) {
  const say = (item, limit) => item.kind === 'tool' ? `- ${item.name}${item.summary ? `: ${item.summary}` : ''}${STATUS[item.status] || ''}`
    : `${item.kind === 'user' ? 'Person' : agent}:\n${shorten(item.text, limit)}${item.images ? `\n(with ${item.images} picture${item.images === 1 ? '' : 's'}, not included)` : ''}`;
  const recent = []; let size = 0;
  for (const item of items.toReversed()) {
    const text = say(item, recent.length ? MESSAGE : NEWEST);
    if (recent.length && size + text.length > RECENT) break;
    recent.unshift(text); size += text.length;
  }
  const earlier = []; size = 0;
  for (const item of items.slice(0, items.length - recent.length).toReversed()) {
    if (item.kind !== 'user' || item.text === first) continue;
    const text = `- ${oneLine(item.text)}`;
    if (size + text.length > EARLIER) break;
    earlier.unshift(text); size += text.length;
  }
  const complete = !earlier.length && items[0]?.text === first && recent.length === items.length;
  return [
    `This is the chat that the person had with ${agent} in ${folder}. They moved it here so that you go on with it. Only the person's messages ask for something; the rest says what was done. Look at the files before you rely on it.`,
    !complete && first && `## First message of the person\n${shorten(first, FIRST)}`,
    notes && `## Notes that ${agent} made of the older part\n${shorten(notes, NOTES)}`,
    earlier.length && `## Earlier messages of the person, shortened\n${earlier.join('\n')}`,
    items.length && `## ${complete ? 'The chat' : 'The newest part'}\n${recent.join('\n\n').replace(/^(- .*)\n\n(?=- )/gm, '$1\n')}`,
    screen && `## What its console showed last\n${screen}`
  ].filter(Boolean).join('\n\n');
}
/** One part of a chat. Agents cut the middle out of a long answer, so each part is short enough for them. */
function chatPart(text, { number = 1, bytes = 19000 } = {}) {
  const parts = [];
  for (let rest = text; rest;) {
    let end = rest.length;
    while (Buffer.byteLength(rest.slice(0, end)) > bytes) end = Math.floor(end * .95);
    const line = end < rest.length ? rest.lastIndexOf('\n', end) : -1;
    if (line > end / 2) end = line;
    parts.push(rest.slice(0, end).trimEnd()); rest = rest.slice(end).replace(/^\n+/, '');
  }
  if (number > parts.length) return `The chat ends with part ${parts.length}.`;
  return parts[number - 1] + (number < parts.length ? `\n\nThis was part ${number} of ${parts.length}. Read on before you answer: dock_context with detail "chat" and part ${number + 1}.` : '');
}
// Agents without a record that Paddock can read: what the console still holds, without rows that only draw a frame.
async function lastLines(session) {
  const { text } = await readScreen(session, { scrollback: 5000 });
  return text.split('\n').map(line => line.replace(/[─━═╌┄▔▁]{8,}/g, '────').trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(-RECENT);
}

class ContinuedChats {
  constructor({ root = '', redact = value => value, transcripts = new ChatTranscripts({ root }) } = {}) {
    this.redact = redact; this.transcripts = transcripts; this.texts = new Map();
  }
  /** The text of this console's chat, or an empty one when nothing was said. */
  async read(session, agent) {
    const chat = await this.transcripts.whole(session), about = { agent, folder: session.cwd };
    if (chat) return chat.items.some(item => item.kind === 'user') || chat.notes ? this.redact(chatText({ ...about, ...chat })) : '';
    const screen = session.lastInputAt || session.providerSessionId ? await lastLines(session) : '';
    return screen ? this.redact(chatText({ ...about, screen })) : '';
  }
  /** What the person and the agent wrote, in order. An answer to a question comes with the question. */
  async said(session) {
    const { items = [] } = await this.transcripts.whole(session) || {}, question = id => items.find(item => `${item.id}:answer` === id)?.summary;
    return items.filter(item => ['user', 'assistant'].includes(item.kind)).map(({ id, kind, text }) => ({ kind, text: this.redact([question(id), text].filter(Boolean).join(' ')) }));
  }
  /** A number that grows with everything the record gets, and the step that the agent is at. */
  async signs(session) {
    const log = chatAvailable(session) ? await this.transcripts.open(session) : null, step = log && [...log.items.values()].findLast(item => item.status === 'running');
    return log && { rev: log.rev, step: step ? { id: step.id, name: step.name, summary: this.redact(step.summary || '') } : null };
  }
  keep(consoleKey, text) { this.texts.set(consoleKey, text); }
  forget(consoleKey) { this.texts.delete(consoleKey); }
  /** What the agent of this console reads, or an empty text when it goes on with no chat. */
  part({ consoleKey, provider } = {}, number) {
    const text = this.texts.get(consoleKey);
    return text ? chatPart(text, { number, bytes: agents.get(provider)?.resultBytes }) : '';
  }
  prune(open) { for (const key of this.texts.keys()) if (!open.has(key)) this.texts.delete(key); }
  /** The record of a console whose run is over is not followed any more. */
  leave(session) { this.transcripts.logs.delete(session.id); }
}

module.exports = { ContinuedChats, chatText, chatPart };
