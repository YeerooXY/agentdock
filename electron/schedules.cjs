'use strict';
// Schedules: a message that Paddock gives to an agent at a later time, once or again and again. They run while Paddock
// is open. What one run does stands in schedule-run.cjs, and when it is due in schedule-time.mjs. (scheduler.cjs is
// something else: the queue of the documentation upkeep.)
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { atomicJson, readJson } = require('./storage.cjs');
const { byId: agents } = require('./cli-catalog.cjs');
const { REPORTS, canKeepGoing } = require('./goal-plan.cjs');
const { allEfforts } = require('./task-effort.cjs');
const { STRATA_ACCOUNT, STRATA_MODEL } = require('./local-models.cjs');
const { cleanWhen, nextRun, whenText } = require('./schedule-time.mjs');
const { ScheduleRuns, isOpen } = require('./schedule-run.cjs');
const { reopenChat } = require('./console-handoff.cjs');

const MINUTE = 60_000, TICK_MS = 20_000, LATE_MS = 5 * MINUTE, KEEP_RUNS = 10, MOST = 100, MOST_PROPOSED = 10, NAME = 60, TEXT = 16_000;
const MODEL = /^[a-zA-Z0-9][a-zA-Z0-9._:/\[\]@+-]{0,199}$/;
const CLOSED = 'Paddock was closed.';
// Controls, and marks that hide or turn around a part of what the person reads before the yes.
const UNSEEN = /[\x00-\x08\x0b-\x1f\x7f-\x9f\u200b\u202a-\u202e\u2060-\u2069\ufeff]/g;

/** What an agent does already is stopped in its chat, and everything before that here. */
const cancels = run => isOpen(run) && (run.state === 'waiting' || !run.sent);
/** The first words of the message, for a schedule without a name. */
function shortName(text) {
  const line = text.trim().split('\n')[0].trim();
  return line.length <= NAME ? line : `${line.slice(0, NAME - 1).replace(/\s+\S*$/, '')}…`;
}
function cleanLaunch(raw) {
  const { provider, accountId, model, effort, permissions, projectId, cwd } = raw || {}, text = value => typeof value === 'string' && value.length <= 1000 && !value.includes('\0') ? value.trim() : '';
  if (!REPORTS.has(provider)) throw new Error(`Choose ${[...REPORTS].map(id => agents.get(id).name).join(', ').replace(/, ([^,]*)$/, ' or $1')}. Other agents do not report when they are done.`);
  if (text(model) && !MODEL.test(text(model))) throw new Error('Choose a model from the list.');
  if (effort && !allEfforts.includes(effort)) throw new Error('Choose an effort from the list.');
  if (!text(projectId) && !path.isAbsolute(text(cwd))) throw new Error('Choose a project or a folder.');
  // A console with the local model names that model instead of an account.
  const local = provider === 'opencode' && [text(accountId), text(model)].some(value => [STRATA_ACCOUNT, STRATA_MODEL].includes(value));
  return { provider, accountId: local ? STRATA_ACCOUNT : text(accountId) || null, model: local ? '' : text(model), effort: effort || null, permissions: permissions === 'unrestricted' ? 'unrestricted' : 'default', projectId: text(projectId) || null, cwd: text(cwd) || null };
}
function clean(raw) {
  const text = typeof raw?.text === 'string' ? raw.text.replace(/\r\n?/g, '\n').replace(UNSEEN, '').trim() : '', name = typeof raw?.name === 'string' ? raw.name.replace(UNSEEN, '').replace(/\s+/g, ' ').trim() : '';
  if (!text) throw new Error('Write what the agent should do.');
  if (text.length > TEXT) throw new Error('Keep the message below 16,000 characters.');
  if (name.length > NAME) throw new Error(`Keep the name below ${NAME} characters.`);
  return { name: name || shortName(text), text, when: cleanWhen(raw.when), launch: cleanLaunch(raw.launch), chat: raw.chat === 'same' ? 'same' : 'new', late: raw.late !== false };
}

class Schedules extends EventEmitter {
  /** `inUse` tells whether other work of Paddock still needs a chat. */
  constructor(root, { getSessions, getLimits = () => [], getPermissions = () => 'default', alerts, inUse = () => false, now = Date.now, ...options } = {}) {
    super();
    Object.assign(this, { file: path.join(root, 'schedules.json'), getSessions, getLimits, getPermissions, alerts, inUse, now, closed: false });
    const saved = readJson(this.file, {}, { recoverCorrupt: true });
    this.items = (Array.isArray(saved?.schedules) ? saved.schedules : []).flatMap(raw => { try { return [this.read(raw)]; } catch { return []; } });
    this.runs = new ScheduleRuns(this, options);
  }
  read(raw) {
    const runs = (Array.isArray(raw.runs) ? raw.runs : []).filter(run => run?.id && run.state).slice(0, KEEP_RUNS);
    // What was at work ended with Paddock. What had not begun yet still can.
    for (const run of runs) if (['working', 'asking'].includes(run.state)) Object.assign(run, run.sent ? { state: 'stopped', reason: CLOSED, endedAt: null } : { state: 'starting', reason: '' });
    return { id: String(raw.id || randomUUID()), ...clean(raw), on: raw.on === true, nextAt: Number.isFinite(raw.nextAt) ? raw.nextAt : null, ...(raw.proposed ? { proposed: true, by: String(raw.by || '') } : {}), ...(raw.last?.consoleKey ? { last: raw.last } : {}), runs };
  }
  save() { atomicJson(this.file, { schedules: this.items }); this.emit('changed'); }
  get(id) { const item = this.items.find(entry => entry.id === id); if (!item) throw new Error('This schedule was deleted already.'); return item; }
  alert(run, title, message, kind, sessionId = null) { this.alerts?.send({ key: `schedule:${run.id}:${run.state}:${this.now()}`, title, message, kind, ...(sessionId ? { sessionId } : { destination: 'schedules' }) }); }
  /** What the screens show. A run names its console only while that is open. */
  list() {
    const open = new Map([...(this.getSessions?.()?.items.values() || [])].filter(item => item.alive && !item.dismissed).map(item => [item.consoleKey, item.id]));
    return this.items.map(({ last, runs, ...item }) => ({ ...item, says: whenText(item.when), runs: runs.map(({ consoleKey, chatId, sent, tries, known, launch, ...run }) => ({ ...run, consoleId: open.get(consoleKey) || null, chat: !!(chatId || open.get(consoleKey)), stops: cancels({ ...run, sent }) })) }));
  }

  // What the person does
  /** A new schedule, or a changed one: what the change does not name stays. */
  put(raw = {}) {
    const before = raw.id ? this.get(raw.id) : null;
    if (!before && this.items.length >= MOST) throw new Error(`There can be ${MOST} schedules. Delete one first.`);
    // Another agent knows neither the account nor the model of the one before.
    const { accountId, model, effort, ...kept } = before?.launch || {}, same = !raw.launch?.provider || raw.launch.provider === kept.provider;
    const fields = clean({ ...before, ...raw, launch: { permissions: this.getPermissions(), ...kept, ...(same ? { accountId, model, effort } : {}), ...raw.launch } });
    this.known(fields.launch);
    const nextAt = nextRun(fields.when, this.now());
    // One that was turned off stays off. One whose only time is over begins again with a new one.
    const again = before && !before.proposed && nextAt !== null && nextRun(before.when, this.now()) === null;
    const on = raw.on === undefined ? !before || before.on || again : raw.on === true;
    if (on && nextAt === null) throw new Error('This time is over. Choose one that is still to come.');
    const item = before || { id: randomUUID(), runs: [] };
    Object.assign(item, fields, { on, nextAt: on ? nextAt : null });
    // Whoever changes what an agent suggested has read it.
    if (on) { delete item.proposed; delete item.by; }
    if (!before) this.items = [item, ...this.items];
    this.save();
    return { id: item.id };
  }
  /** The project, the folder and the account are there. A schedule that lost one of them says so when it runs. */
  known(launch) { const { projects, accounts } = this.getSessions() || {}; if (projects || accounts) this.runs.check(launch); }
  turn({ id, on } = {}) {
    const item = this.get(id), nextAt = nextRun(item.when, this.now());
    if (on && nextAt === null) throw new Error('This time is over. Change the schedule to a new one.');
    if (on) { delete item.proposed; delete item.by; }
    Object.assign(item, { on: on === true, nextAt: on === true ? nextAt : null }); this.save();
  }
  /** Its chats stay open, and a run that has not begun does not begin any more. */
  remove({ id } = {}) {
    const item = this.get(id), run = item.runs.find(isOpen);
    this.items = this.items.filter(entry => entry !== item);
    if (run) this.runs.end(item, run, 'stopped', 'The schedule was deleted.', { quiet: true }); else this.save();
  }
  runNow({ id } = {}) {
    const item = this.get(id); if (item.proposed) throw new Error('Turn this schedule on first.');
    const open = item.runs.find(isOpen); if (open && open.state !== 'waiting') throw new Error('It is running already.');
    if (open) { this.runs.again(item, open); if (open.state === 'waiting') throw new Error('The limit of its account is still used up.'); } else this.start(item);
  }
  /** Ends a run that only waits or has not begun. What an agent does already is stopped in its chat. */
  cancel({ id } = {}) {
    const item = this.get(id), run = item.runs.find(isOpen); if (!run) throw new Error('This run has ended already.');
    if (!cancels(run)) throw new Error('The agent is at work already. Stop it in its chat.');
    this.runs.end(item, run, 'stopped', 'You stopped it.');
  }
  /** The chat of a run: the open one, or the same one opened again. */
  async open({ id, runId } = {}) {
    const item = this.get(id), run = item.runs.find(entry => entry.id === runId), sessions = this.getSessions();
    if (!run) throw new Error('This run is no longer in the list.');
    const session = this.runs.session(run.consoleKey); if (session) return sessions.list().find(entry => entry.id === session.id);
    if (!run.chatId) throw new Error('This run has no chat.');
    return sessions.list().find(entry => entry.consoleKey === run.consoleKey && entry.restoreError) || reopenChat(sessions, { ...run.launch, chatId: run.chatId, consoleKey: run.consoleKey, name: item.name });
  }

  // What an agent does
  /** An agent can suggest a schedule for its own agent, account, project and at most its own rights. It waits for the person's yes. */
  propose(session, raw = {}) {
    if (!canKeepGoing(session)) throw new Error('This console cannot have a schedule. The owner can set one up on the Schedules page.');
    if (this.items.length >= MOST || this.items.filter(item => item.proposed).length >= MOST_PROPOSED) throw new Error('The owner has not answered the last suggestions yet.');
    const { provider, accountId, permissions, projectId, worktree, launchModel, modelId, effort, launchEffort } = session;
    // A folder of its own for one branch is gone after the work.
    const cwd = worktree ? path.resolve(worktree.repository, path.relative(worktree.path, session.cwd)) : session.cwd;
    const item = { id: randomUUID(), ...clean({ ...raw, launch: { provider, accountId, permissions, projectId, cwd, model: launchModel || modelId, effort: effort || launchEffort } }), on: false, nextAt: null, proposed: true, by: String(session.name || '').slice(0, 64), runs: [] };
    if (nextRun(item.when, this.now()) === null) throw new Error('This time is over. Choose one that is still to come.');
    this.items = [item, ...this.items]; this.save();
    this.alert(item, `${item.by} suggests a schedule`, `${item.name}: ${whenText(item.when)}`, 'question');
    return { id: item.id, name: item.name, runs: whenText(item.when), note: 'The owner sees it on the Schedules page of Paddock and turns it on there. Nothing runs before that.' };
  }

  /** What an agent reads about them. */
  forAgents() {
    const { projects } = this.getSessions() || {};
    return this.items.map(({ name, text, when, launch, on, proposed, nextAt, runs: [last] }) => ({ name, text, runs: whenText(when), state: proposed ? 'waits for the owner' : on ? 'on' : 'off', next: nextAt ? new Date(nextAt).toLocaleString('sv-SE').slice(0, 16) : null,
      agent: agents.get(launch.provider).name, model: launch.model || null, project: projects?.get(launch.projectId)?.name || null, folder: launch.cwd, lastRun: last ? { at: new Date(last.at).toLocaleString('sv-SE').slice(0, 16), state: last.state, reason: last.reason || null, summary: last.summary || null } : null }));
  }

  // The clock
  /** Once the consoles of the last time are back. A copy of Paddock that only tests something never starts it. */
  beginSoon() { this.timer ||= setTimeout(() => { this.timer = null; if (!this.closed) this.begin(); }, MINUTE); this.timer.unref?.(); }
  begin() {
    for (const item of this.items) if (item.on && !(item.nextAt && item.nextAt <= this.now())) { item.nextAt = nextRun(item.when, this.now()); item.on = !!item.nextAt; }
    this.timer ||= setInterval(() => this.tick(), TICK_MS); this.timer.unref?.(); this.tick();
  }
  /** Looks at the clock on the wall, so that a PC that slept or was set to another time is noticed. */
  tick() {
    const now = this.now(), back = now < (this.seen || 0) - MINUTE, first = !this.seen; this.seen = now;
    for (const item of [...this.items]) {
      const run = item.runs.find(isOpen);
      if (back && item.on) item.nextAt = nextRun(item.when, now);
      if (run && (run.state === 'waiting' && now >= run.until || first && run.state === 'starting')) this.runs.again(item, run);
      if (item.on && item.nextAt && now >= item.nextAt) this.due(item, now);
      this.runs.touched(item);
      if (run) void this.runs.settle(item, run).catch(() => {});
    }
    this.emit('tick');
  }
  due(item, now) {
    const at = item.nextAt, run = item.runs.find(isOpen); item.nextAt = nextRun(item.when, now);
    if (!item.nextAt) item.on = false;
    // A run that waits for a limit does the work of this one as well.
    if (run?.state === 'waiting') this.save();
    else if (run) this.skip(item, at, run.state === 'asking' ? 'The run before it still waited for your answer.' : 'The run before it was still at work.');
    else if (now - at > LATE_MS && !item.late) this.skip(item, at, 'Paddock was not running at that time.');
    else this.start(item);
  }
  start(item) { const run = { id: randomUUID(), at: this.now(), state: 'starting', reason: '' }; this.add(item, run); void this.runs.begin(item, run); }
  /** The same reason again and again is one line, so that it does not push the real runs out of the list. */
  skip(item, at, reason) {
    const [last] = item.runs;
    if (last?.state === 'skipped' && last.reason === reason) { Object.assign(last, { at, times: (last.times || 1) + 1 }); this.save(); }
    else this.add(item, { id: randomUUID(), at, state: 'skipped', reason });
  }
  add(item, run) { const runs = [run, ...item.runs]; item.runs = runs.filter((entry, index) => index < KEEP_RUNS || isOpen(entry)); this.save(); }

  /** A chat reported something. */
  watch() { if (!this.closed) for (const item of this.items) { const run = item.runs.find(isOpen); if (run) this.runs.follow(item, run); } }
  /** The last words of a turn, for the list of runs. */
  said({ consoleKey, state, summary }) {
    const run = state === 'ready' && summary && this.items.flatMap(item => item.runs).find(entry => entry.consoleKey === consoleKey && entry.sent && isOpen(entry));
    if (run) this.runs.change(run, { summary });
  }
  /** The PC stays awake for these. */
  running() { return this.items.some(item => item.runs.some(run => this.runs.soon(run))); }
  /** Before the consoles end, so that closing Paddock does not look like the end of every run. */
  stop() { for (const item of this.items) this.runs.touched(item); this.closed = true; clearInterval(this.timer); }
}
module.exports = { Schedules, shortName };
