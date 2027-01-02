'use strict';
// A chat that its used up limit stopped goes on by itself: it gets one more message once something is left again, and
// after the next limit another one, until its work is done. A run is the same as the one of a schedule in its own chat.
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { atomicJson, readJson } = require('./storage.cjs');
const { canKeepGoing } = require('./goal-plan.cjs');
const { settingsAdapter } = require('./provider-settings.cjs');
const { ScheduleRuns } = require('./schedule-run.cjs');

const LATE_MS = 24 * 60 * 60_000;
/** What a chat uses up: its account, and in it the group of its model. */
const uses = session => `${session.accountId || ''} ${settingsAdapter(session.provider).limitGroup(session) || ''}`;

class WaitRuns extends ScheduleRuns {
  /** The person went on in the meantime, so nothing is left to say. */
  yields = true;
  /** A chat that was closed is not opened again. */
  begin(item, run) { this.end(item, run, 'stopped', '', { quiet: true }); }
  end(item, run, ...how) { super.end(item, run, ...how); this.schedules.drop(item); }
}

class LimitWaits {
  /** `inUse` tells whether something else of Paddock goes on in a chat already, and `always` whether every chat waits. */
  constructor(root, { getSessions, getLimits = () => [], alerts, inUse = () => false, always = () => false, now = Date.now, ...options } = {}) {
    Object.assign(this, { file: path.join(root, 'limit-waits.json'), getSessions, getLimits, alerts, inUse, always, now, closed: false });
    // The consoles that were open in this run of Paddock, and what each of them did last.
    this.seen = new Set(); this.states = new WeakMap();
    const saved = readJson(this.file, {}, { recoverCorrupt: true }), known = Array.isArray(saved?.waits) ? saved.waits : [];
    this.items = known.filter(item => typeof item?.consoleKey === 'string' && Number.isFinite(item.until)).map(item => this.item(item));
    this.saved = JSON.stringify(this.waiting());
    this.runs = new WaitRuns(this, options);
  }
  item({ consoleKey, name, used, until }) {
    return { id: consoleKey, name: String(name || ''), used: String(used || ''), last: { consoleKey }, runs: [{ id: randomUUID(), at: this.now(), state: 'waiting', until, sent: true, consoleKey }] };
  }
  find(session) { return this.items.find(item => item.id === session?.consoleKey) || null; }
  waiting() { return this.items.filter(({ runs: [run] }) => run.state === 'waiting').map(({ id, name, used, runs: [{ until }] }) => ({ consoleKey: id, name, used, until })); }
  save() {
    const text = JSON.stringify(this.waiting());
    if (text !== this.saved) { atomicJson(this.file, { waits: JSON.parse(text) }); this.saved = text; }
    this.show();
  }
  /** The PC and the phone read it with the console: when it goes on, or why it cannot yet. */
  show() {
    const sessions = this.getSessions(); let changed = false;
    for (const session of sessions?.items.values() || []) {
      const [run] = this.find(session)?.runs || [], next = run && ['waiting', 'starting'].includes(run.state) ? { at: run.until || null, reason: run.reason || '' } : null;
      if (JSON.stringify(session.goesOn || null) === JSON.stringify(next)) continue;
      if (next) session.goesOn = next; else delete session.goesOn;
      changed = true;
    }
    if (changed) sessions.emit('changed');
  }
  alert(run, title, message, kind, sessionId = null) { this.alerts?.send({ key: `wait:${run.id}:${run.state}:${this.now()}`, title, message, kind, ...(sessionId ? { sessionId } : {}) }); }
  drop(item) { if (!this.items.includes(item)) return; this.items = this.items.filter(entry => entry !== item); this.save(); }

  // What the person does
  start({ id, launchId } = {}) {
    const session = this.getSessions().items.get(id);
    if (!canKeepGoing(session) || launchId && session.launchId !== launchId) throw new Error('Choose an open chat of an agent that reports when it is done.');
    if (this.find(session)) return { at: this.find(session).runs[0].until || null };
    if (this.inUse(session)) throw new Error('This chat goes on by itself already.');
    const until = this.runs.limitEnds(session);
    if (!until) throw new Error('The limit of this chat has something left. Send your message.');
    this.seen.add(session.consoleKey);
    this.items.push(this.item({ consoleKey: session.consoleKey, name: session.name, used: uses(session), until })); this.save();
    return { at: until };
  }
  stop({ id } = {}) { const item = this.find(this.getSessions().items.get(id)); if (item) this.runs.end(item, item.runs[0], 'stopped', '', { quiet: true }); }

  /** A chat reported something. */
  watch() {
    if (this.closed) return;
    for (const item of [...this.items]) {
      const [run] = item.runs, session = this.runs.session(item.id);
      // After a start of Paddock the consoles come back one after the other.
      if (!session) { if (this.seen.has(item.id)) this.runs.gone(item, run); continue; }
      this.seen.add(item.id);
      if (session.switching) continue;
      if (run.state !== 'waiting') this.runs.follow(item, run);
      // Another account or model has a limit of its own, and the person goes on with that.
      else if (uses(session) !== item.used || this.inUse(session)) this.drop(item);
      else if (session.state === 'active') item.worked = true;
      // The person wrote a message. A limit that is still used up refused it, and after any other turn nothing is left to do.
      else if (item.worked && session.state !== 'attention') { item.worked = false; if (!this.runs.limitEnds(session)) this.drop(item); }
    }
    for (const session of this.getSessions().items.values()) this.ended(session);
    this.show();
  }
  /** With the setting every chat waits that its limit stopped. */
  ended(session) {
    const before = this.states.get(session), { state } = session; this.states.set(session, state);
    const rests = () => !this.closed && session.state === state && this.always() && canKeepGoing(session) && !session.switching && !this.find(session) && !this.inUse(session);
    if (before !== 'active' || !['ready', 'error'].includes(state) || !rests()) return;
    setTimeout(async () => { if (rests() && await this.runs.usedUp(session).catch(() => null) && rests()) this.start(session); }, this.runs.settleMs).unref?.();
  }
  /** One clock for these and the schedules. */
  tick() {
    const now = this.now();
    for (const item of [...this.items]) {
      const [run] = item.runs, session = this.runs.session(item.id), due = run.state === 'waiting' && now >= run.until;
      // Paddock was closed for a long time, and the person is back at the PC.
      if (due && now - run.until > LATE_MS) this.drop(item);
      else if (due && session && session.state !== 'active') this.runs.again(item, run);
      else void this.runs.settle(item, run).catch(() => {});
    }
  }
  /** The PC stays awake for these. */
  running() { return this.items.some(({ runs: [run] }) => this.runs.soon(run)); }
  close() { this.closed = true; }
}
/** The same on the PC and the phone. */
const waitCommands = getWaits => Object.fromEntries(['start', 'stop'].map(action => [`waits.${action}`, async payload => {
  const waits = getWaits?.(); if (!waits) throw new Error('This PC cannot wait for a limit.');
  return waits[action](payload || {}) ?? true;
}]));
module.exports = { LimitWaits, waitCommands };
