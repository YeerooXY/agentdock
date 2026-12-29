'use strict';
// What goes on in a chat after its reply: a command, a watcher or another agent. The program notes the start and the end
// of each in the record of the chat. The rules for one program are in providers/strategies/background.cjs.
const fs = require('node:fs/promises');
const { findTranscript, chatAvailable } = require('./mobile-chat.cjs');
const { settingsAdapter } = require('./provider-settings.cjs');

// The first look starts this far from the end. What an earlier start of the program began has ended with it.
const TAIL = 16 * 1024 * 1024, READ = 4 * 1024 * 1024, RETRY_MS = 3000;
const CALLS = 200, SHOWN = 20, NAME = 120;
const short = text => { const line = String(text || '').trim().split(/\r?\n/, 1)[0]; return line.length > NAME ? `${line.slice(0, NAME - 1)}…` : line; };

/** The notes about one start of a program. */
class Notes {
  constructor(key, since) { this.key = key; this.since = since; this.calls = new Map(); this.running = new Map(); this.file = null; this.offset = 0; this.cut = false; this.failedAt = 0; }
  /** A call that can go on in the background, by what the agent says it does. */
  called(id, name) { this.calls.set(id, short(name)); if (this.calls.size > CALLS) this.calls.delete(this.calls.keys().next().value); }
  started(id, name) { this.running.set(String(id), short(name)); }
  ended(id) { this.running.delete(String(id)); }
  /** Nothing goes on, so what the record named until now has ended, also when it does not say so. */
  over() { this.running.clear(); this.since = Date.now(); }
}

class BackgroundWork {
  constructor({ find = findTranscript, redact = value => value } = {}) { this.find = find; this.redact = redact; this.notes = new WeakMap(); }

  /** Updates `session.background`, the names of what goes on although the reply is finished. True when it changed. */
  async look(session) {
    // A reply is work itself, and after it the next look tells what is left.
    if (session.alive && session.state === 'active') return false;
    const rules = settingsAdapter(session.provider).background();
    const names = session.alive && session.said && rules && session.providerSessionId && chatAvailable(session) ? await this.names(session, rules) : [];
    if (names === null || JSON.stringify(names) === JSON.stringify(session.background || [])) return false;
    if (names.length) session.background = names; else delete session.background;
    return true;
  }

  async names(session, rules) {
    const key = `${session.launchId}:${session.providerSessionId}`;
    let notes = this.notes.get(session);
    if (notes?.key !== key) { notes = new Notes(key, session.createdAt); this.notes.set(session, notes); }
    // While the chat asks something its program counts as busy, so only the record tells.
    const told = session.state !== 'attention' && rules.goesOn ? await rules.goesOn(session, notes) : undefined;
    if (told === null) return null;
    // The search for a record takes a while in a full folder, so a quiet chat does without it.
    if (told === false) { notes.over(); return []; }
    await this.follow(notes, session, rules);
    const names = rules.tellsEnds?.(notes) === false ? [] : [...notes.running.values()].slice(0, SHOWN).map(name => this.redact(name));
    // Something can go on that the record does not name, such as a command from before /clear.
    return told && !names.length ? [''] : names;
  }

  /** Reads what the program has written since the last look. */
  async follow(notes, session, rules) {
    if (!notes.file) {
      if (Date.now() - notes.failedAt < RETRY_MS) return;
      try {
        const file = await this.find(session.accountConfigDir, session.provider, session.providerSessionId);
        notes.offset = Math.max(0, (await fs.stat(file)).size - TAIL); notes.cut = notes.offset > 0; notes.file = file;
      } catch { notes.failedAt = Date.now(); return; }
    }
    const { size } = await fs.stat(notes.file);
    if (size < notes.offset) { this.notes.delete(session); return; }
    if (size === notes.offset) return;
    const handle = await fs.open(notes.file, 'r');
    try {
      while (notes.offset < size) {
        const buffer = Buffer.alloc(Math.min(READ, size - notes.offset)), { bytesRead } = await handle.read(buffer, 0, buffer.length, notes.offset);
        const read = this.lines(buffer.subarray(0, bytesRead), notes, rules);
        if (!read) break;
        notes.offset += read;
      }
    } finally { await handle.close(); }
  }

  /** Takes the whole lines of this piece and returns how far it came. */
  lines(piece, notes, rules) {
    let start = 0;
    if (notes.cut) {
      start = piece.indexOf(10) + 1;
      if (!start) return piece.length;
      notes.cut = false;
    }
    for (let end; (end = piece.indexOf(10, start)) !== -1; start = end + 1) {
      const line = piece.subarray(start, end);
      if (!rules.marks.some(mark => line.includes(mark))) continue;
      try {
        const entry = JSON.parse(line.toString('utf8'));
        if (!(Date.parse(entry.timestamp) < notes.since)) rules.note(entry, notes);
      } catch {}
    }
    // A single line that fills the whole piece holds a picture or a long text, and nothing about background work.
    if (!start && piece.length === READ) { notes.cut = true; return piece.length; }
    return start;
  }
}

module.exports = { BackgroundWork };
