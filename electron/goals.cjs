'use strict';
// "Keep going": a console works until a list of points is true. The list is agreed with the person first, Paddock
// checks it whenever the agent stops, and what is not true yet goes back to the agent as its next message.
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { atomicJson, readJson } = require('./storage.cjs');
const { accountAllowance } = require('./task-routing.cjs');
const { byId: agents } = require('./cli-catalog.cjs');
const { sendMessage } = require('./console-message.cjs');
const { settingsAdapter } = require('./provider-settings.cjs');
const { screenText, menuOpen } = require('./terminal-screen.cjs');
const { GoalHelper } = require('./goal-helper.cjs');
const { checkGoal } = require('./goal-check.cjs');
const { GoalSteps, oneByOne, nextPoint } = require('./goal-steps.cjs');
const plan = require('./goal-plan.cjs');

const MINUTES = [30, 60, 120, 240, 480, 720], KEEP = 30, STALE_ROUNDS = 3, SETTLE_MS = 5000, WRAP_UP_MS = 10 * 60_000, RETRY_MS = [60_000, 300_000, 900_000];
const RUNS = new Set(['working', 'checking', 'waiting']), HELPING = new Set(['planning', 'checking']), OVER = new Set(['done', 'stopped']);
const hours = minutes => minutes < 60 ? `${minutes} minutes` : minutes === 60 ? 'One hour' : `${minutes / 60} hours`;

class Goals extends EventEmitter {
  constructor(root, { getSessions, getLoop, results, alerts, chat = async () => '', said, helper = new GoalHelper({ getLoop }), check = checkGoal, pause, busy = () => false, now = Date.now, settleMs = SETTLE_MS } = {}) {
    super();
    Object.assign(this, { file: path.join(root, 'goals.json'), getSessions, getLoop, results, alerts, chat, helper, check, pause, busy, now, settleMs });
    // What only this run of Paddock knows: running checks, timers and whether the agent was seen at work.
    this.live = new Map(); this.lastCheckers = new Map(); this.steps = new GoalSteps(this, { said });
    const saved = readJson(this.file, [], { recoverCorrupt: true });
    this.items = (Array.isArray(saved) ? saved : []).filter(goal => goal?.id && goal.consoleKey && Array.isArray(goal.points)).map(goal =>
      RUNS.has(goal.state) ? { ...goal, state: 'paused', reason: 'Paddock was closed.', stage: '', waitUntil: null } : goal.state === 'planning' ? { ...goal, state: 'failed', reason: 'Paddock was closed.' } : goal);
  }
  save() { atomicJson(this.file, this.items); this.emit('changed'); }
  update(goal, fields) { Object.assign(goal, fields); this.save(); return goal; }
  get(id) { const goal = this.items.find(item => item.id === id); if (!goal) throw new Error('This was closed already.'); return goal; }
  state(goal) { if (!this.live.has(goal.id)) this.live.set(goal.id, { timers: new Set() }); return this.live.get(goal.id); }
  session(goal) { return [...this.getSessions().items.values()].find(item => (item.consoleKey || item.id) === goal.consoleKey && item.alive && !item.dismissed) || null; }
  /** Who can check the work of this console. The chosen one stays in the list when its limit is used up. */
  checkers(session, goal) {
    const ready = this.helper.choices?.(session) || [], chosen = goal?.checkers?.find(item => item.id === goal.checker);
    return !chosen || ready.some(item => item.id === chosen.id) ? ready : [...ready, chosen];
  }
  list() {
    const open = new Set([...(this.getSessions?.()?.items.values() || [])].filter(item => !item.dismissed).map(item => item.consoleKey || item.id));
    return this.items.filter(goal => open.has(goal.consoleKey)).map(({ cwd, projectId, base, fails, added, steps, leaveAt, pausedAt, said, points, ...goal }) => ({ ...goal, points: points.map(({ turn, broke, seconds, wish, ...point }) => point) }));
  }
  /** The agent stopped, but the work goes on, so its own "is ready" would be wrong. */
  holds(session) { return session.state === 'ready' && this.items.some(goal => goal.consoleKey === (session.consoleKey || session.id) && RUNS.has(goal.state)); }
  alert(goal, title, message, kind) { this.alerts?.send({ key: `goal:${goal.id}:${goal.state}:${goal.round}:${this.now()}`, title, message, kind, sessionId: this.session(goal)?.id || null }); }
  name(goal) { return this.session(goal)?.name || 'This console'; }

  // Agreeing on the list
  start({ consoleId, text } = {}) {
    const session = this.getSessions().items.get(consoleId), words = typeof text === 'string' ? text.trim() : '';
    if (!plan.canKeepGoing(session)) throw new Error('This console cannot keep going by itself. Use a Claude Code, Codex, Antigravity or OpenCode console.');
    if (!words) throw new Error('Write what should be finished.');
    if (words.length > 4000) throw new Error('Keep it below 4,000 characters.');
    const consoleKey = session.consoleKey || session.id, before = this.items.find(goal => goal.consoleKey === consoleKey);
    if (before && RUNS.has(before.state)) throw new Error('This console is already working on something. Stop that first.');
    if (before) this.drop(before);
    const last = this.lastCheckers.get(consoleKey) || {};
    const goal = { id: randomUUID(), consoleKey, projectId: session.projectId || null, cwd: session.cwd, text: words, state: 'planning', reason: '', at: this.now(), minutes: 240, round: 0, points: [], questions: [], app: null, helper: null, checker: last.checker || '', checkers: this.checkers(session, last), stage: '', startedAt: null, stopAt: null, waitUntil: null, ...(oneByOne(session) ? { steps: true, now: null } : {}) };
    this.items = [goal, ...this.items]; for (const old of this.items.slice(KEEP)) this.drop(old);
    this.save();
    void this.plan(goal);
    return goal.id;
  }
  async plan(goal) {
    const signal = this.begun(goal), session = this.session(goal);
    try {
      const answers = goal.questions.length ? goal.questions : null;
      const chat = answers || !session ? '' : String(await this.chat(session, agents.get(session.provider)?.name || 'the agent').catch(() => '')).slice(-12_000);
      const { value, by } = await this.helper.ask(goal, session || {}, plan.planPrompt({ request: goal.text, chat, answers, steps: goal.steps }), { signal, read: raw => plan.parsePlan(raw, { questions: !answers }) });
      if (signal.aborted) return;
      if (value.questions) this.update(goal, { state: 'asking', questions: value.questions, helper: by });
      else this.update(goal, { state: 'draft', app: value.app, points: value.points.map((point, index) => ({ id: `p${index + 1}`, ...point, status: 'wait', note: '', pictures: [] })), helper: by });
      this.alert(goal, value.questions ? `${this.name(goal)} has a question` : `${this.name(goal)} can start`, value.questions ? value.questions[0].question : `The list for "${goal.text.slice(0, 80)}" is ready.`, 'question');
    } catch (error) { if (!signal.aborted) this.update(goal, { state: 'failed', reason: error.message }); }
    finally { this.finished(goal, signal); }
  }
  /** Who checks from now on. Nobody in particular means the best one that has something left of its limit. */
  chooseChecker({ id, checker = '' } = {}) {
    const goal = this.get(id), checkers = this.checkers(this.session(goal), goal);
    if (checker && !checkers.some(item => item.id === checker)) { this.update(goal, { checkers }); throw new Error('This one cannot check now. Choose another one.'); }
    this.update(goal, { checker, checkers }); this.lastCheckers.set(goal.consoleKey, { checker, checkers });
  }
  answer({ id, answers } = {}) {
    const goal = this.get(id);
    if (goal.state !== 'asking') throw new Error('These questions were answered already.');
    if (!Array.isArray(answers) || answers.length !== goal.questions.length) throw new Error('Answer every question.');
    // No answer means the one that the second agent would choose.
    this.update(goal, { state: 'planning', questions: goal.questions.map((item, index) => ({ ...item, answer: plan.text(answers[index], 300) || item.options[0] })) });
    void this.plan(goal);
  }
  retry({ id } = {}) { const goal = this.get(id); if (goal.state !== 'failed') throw new Error('This is running already.'); this.update(goal, { state: 'planning', reason: '' }); void this.plan(goal); }
  edit({ id, points, minutes } = {}) {
    const goal = this.get(id);
    if (goal.state !== 'draft') throw new Error('The list can be changed before the start.');
    if (minutes !== undefined && !MINUTES.includes(minutes)) throw new Error('Choose one of the shown times.');
    let next = goal.points;
    if (points !== undefined) {
      if (!Array.isArray(points) || !points.length || points.length > plan.MAX_POINTS) throw new Error(`Keep between one and ${plan.MAX_POINTS} points.`);
      let last = Math.max(0, ...goal.points.map(point => Number(point.id.slice(1))));
      next = points.map(raw => {
        const words = plan.pointText(raw?.text), known = goal.points.find(point => point.id === raw?.id);
        if (!words) throw new Error('A point needs words.');
        // Only the words change. Commands come from the list that the person has read.
        return known ? { ...known, text: words } : { id: `p${++last}`, text: words, check: goal.app ? 'try' : 'read', status: 'wait', note: '', pictures: [] };
      });
      next = [...next.filter(point => point.check !== 'you'), ...next.filter(point => point.check === 'you')];
    }
    this.update(goal, { points: next, ...(minutes ? { minutes } : {}) });
  }

  // Working
  async begin({ id } = {}) {
    const goal = this.get(id);
    if (goal.state !== 'draft') throw new Error('This has started already.');
    const base = await Promise.resolve(this.getLoop?.()?.git?.(goal.cwd, ['rev-parse', 'HEAD'])).then(value => String(value || '').trim(), () => '');
    if (goal.state !== 'draft') return;
    this.update(goal, { state: 'working', round: 1, startedAt: this.now(), stopAt: this.now() + goal.minutes * 60_000, base, fails: 0 });
    try { await (goal.steps ? this.steps.turn(goal, nextPoint(goal), { fresh: false }) : this.say(goal, plan.firstMessage(goal))); }
    catch (error) { this.update(goal, { state: 'draft', round: 0, startedAt: null, stopAt: null }); throw error; }
    this.watchTime(goal);
  }
  async say(goal, text) {
    const live = Object.assign(this.state(goal), { active: false, ended: false, presses: 0, cut: false });
    await sendMessage(this.getSessions(), () => this.session(goal), text, { ...(this.pause ? { pause: this.pause } : {}), then: 'then go on' });
    live.sentAt = this.session(goal)?.lastInputAt;
  }
  /** Nothing worked after the Enter of the last message, so it still stands in the message box. One more Enter sends it. */
  async press(goal, session) {
    const live = this.state(goal), enter = live.sentAt; live.active = false;
    const open = live.presses++ < 2 && !menuOpen(await screenText(session));
    if (goal.state !== 'working' || session.lastInputAt !== enter || session.state !== 'open') return;
    if (!open) return this.halt(goal, 'The last message was typed but not sent. Send it in the console, then go on here.');
    this.getSessions().write(session.id, '\r'); live.sentAt = session.lastInputAt;
  }
  /** Sends the next message, or pauses with the reason when the chat does not take one. */
  async push(goal, text) {
    this.update(goal, { state: 'working', stage: '', reason: '', waitUntil: null });
    try { await this.say(goal, text); } catch (error) { if (goal.state === 'working') this.halt(goal, error.message); }
  }
  /** A console reported something. `ready` and `error` end a turn, "open" after work means that the person stopped it. */
  watch() {
    for (const goal of this.items) {
      if (!['working', 'checking', 'waiting'].includes(goal.state)) continue;
      const session = this.session(goal), live = this.state(goal);
      if (!session) { if (![...this.getSessions().items.values()].some(item => item.consoleKey === goal.consoleKey && !item.dismissed)) this.halt(goal, 'The console was closed.'); continue; }
      if (session.switching) continue;
      if (goal.state === 'waiting') {
        // Another model or account can have something left. An open question is the person's.
        if (['open', 'ready', 'error'].includes(session.state) && this.uses(session) !== live.waits?.on && !this.limitEnds(session)) this.waited(goal);
        continue;
      }
      if (session.state === 'active') {
        live.active = true; live.ended = false;
        // It went on by itself, for example when a background job ended. What was checked is out of date.
        if (goal.state === 'checking') { live.check?.abort(); this.update(goal, { state: 'working', stage: '' }); }
      } else if (goal.state === 'working' && live.active && !live.ended) {
        if (['ready', 'error'].includes(session.state)) this.ended(goal, session.state);
        else if (session.state === 'open' && session.unsent && session.unsent === live.sentAt) void this.press(goal, session);
        else if (session.state === 'open' && live.cut) this.ended(goal, 'ready');
        else if (session.state === 'open') this.halt(goal, 'You stopped the agent.', false);
      }
    }
  }
  ended(goal, how) {
    const live = this.state(goal); live.ended = true;
    this.after(goal, this.settleMs, () => {
      const session = this.session(goal);
      if (goal.state !== 'working' || !live.ended || !session || session.state === 'active') return;
      const until = this.limitEnds(session);
      if (until) return this.waitFor(goal, until);
      if (how === 'error') return this.stumble(goal);
      // It shows the person a choice of its own and goes on with the pick.
      if (!this.busy(session)) return this.look(goal);
    });
  }
  async look(goal) {
    const signal = this.begun(goal), live = this.state(goal), session = this.session(goal); live.check = this.checking(goal); live.stumbles = 0;
    this.update(goal, { state: 'checking', stage: '' });
    const onStage = ({ stage, by }) => { if (!signal.aborted) this.update(goal, { ...(stage ? { stage } : {}), ...(by ? { helper: by } : {}) }); };
    try {
      if (goal.steps) await this.steps.takeNotes(goal);
      const before = new Set(goal.points.filter(point => point.status === 'ok').map(point => point.id));
      const mine = goal.points.filter(point => point.check !== 'you'), open = goal.steps ? this.steps.toCheck(goal) : mine.filter(point => point.status !== 'ok' || point.check === 'test');
      const run = (points, missing) => this.check({ goal, points, session, helper: this.helper, signal, missing, onStage, git: (cwd, args) => this.getLoop().git(cwd, args) });
      let { results, missing } = await run(open, open.length === mine.length && !goal.added);
      if (signal.aborted) return;
      await this.keep(goal, results);
      // With one point at a time the others wait because nobody has worked on them. After a failed test nobody has looked at this one either.
      const looked = !open.some(point => point.check === 'test' && results.get(point.id)?.ok === false);
      if (goal.steps && looked) for (const point of open) if (point.status === 'wait') this.unsure(point);
      // Later work can break what was true before, so the end needs one look at everything.
      if (open.length < mine.length && mine.every(point => point.status === 'ok' || point.check === 'you')) {
        ({ results, missing } = await run(mine, !goal.added));
        if (signal.aborted) return;
        await this.keep(goal, results);
      }
      if (mine.every(point => point.status === 'ok') && missing.length && !goal.added) {
        const last = Math.max(...goal.points.map(point => Number(point.id.slice(1))));
        const fresh = missing.slice(0, plan.MAX_POINTS + 2 - goal.points.length).map((words, index) => ({ id: `p${last + index + 1}`, text: words, check: goal.app ? 'try' : 'read', status: 'bad', note: 'The second agent found this in your request.', pictures: [] }));
        goal.points = [...mine, ...fresh, ...goal.points.filter(point => point.check === 'you')]; goal.added = true;
      }
      this.next(goal, before);
    } catch (error) { if (!signal.aborted) this.halt(goal, error.message); }
    finally { this.finished(goal, signal); }
  }
  async keep(goal, results) {
    for (const point of goal.points) {
      const result = results.get(point.id); if (!result) continue;
      const old = point.pictures.map(picture => picture.id);
      Object.assign(point, { broke: result.ok === false && (point.status === 'ok' ? goal.now || true : point.broke || false), ...(result.seconds ? { seconds: result.seconds } : {}), status: result.ok ? 'ok' : result.ok === null ? 'wait' : 'bad', note: result.note, pictures: (result.pictures || []).flatMap(buffer => {
        try { return [{ id: this.results.add({ buffer, ext: '.png', title: point.text, kind: 'preview', groupId: goal.id }, { project: goal.cwd, projectId: goal.projectId, consoleKey: goal.consoleKey, trusted: true }).id, ratio: this.results.ratio(buffer) || null }]; } catch { return []; }
      }) });
      if (old.length) await this.results.remove(old).catch(() => {});
      if (result.ok === null) this.unsure(point);
    }
    this.save();
  }
  /** What nobody could check by itself is for the person, who sees it with the rest. */
  unsure(point) { Object.assign(point, { check: 'you', note: point.note || 'The second agent could not check this.' }); }
  next(goal, before) {
    const mine = goal.points.filter(point => point.check !== 'you');
    if (mine.every(point => point.status === 'ok' || !goal.steps && point.status === 'wait')) {
      for (const point of mine) if (point.status === 'wait') this.unsure(point);
      const yours = goal.points.some(point => point.check === 'you' && point.status !== 'ok');
      this.quiet(goal); this.update(goal, { state: yours ? 'yours' : 'done', stage: '', endedAt: this.now(), ...(goal.steps ? { now: null } : {}) });
      this.alert(goal, yours ? `${this.name(goal)} is ready for you to look at` : `${this.name(goal)} is finished`, goal.text.slice(0, 200), 'ready');
      return;
    }
    const better = goal.points.some(point => point.status === 'ok' && !before.has(point.id));
    if (this.now() >= goal.stopAt) return this.halt(goal, `${hours(goal.minutes)} are over.`);
    if (goal.steps) return this.steps.next(goal, better);
    goal.fails = better ? 0 : (goal.fails || 0) + 1;
    if (goal.fails >= STALE_ROUNDS) return this.halt(goal, `${STALE_ROUNDS} rounds in a row brought nothing new.`);
    goal.round++;
    void this.push(goal, plan.roundMessage(goal));
  }

  // Waiting and stopping
  limitEnds(session) {
    const loop = this.getLoop?.(); if (!loop) return null;
    const used = accountAllowance(session.accountId || `${session.provider}:default`, loop.getLimits(), this.now(), settingsAdapter(session.provider).limitGroup(session));
    if (!used.blocked) return null;
    const ends = used.windows.filter(window => window.status === 'fresh' && window.usedPercent >= 100 && Number.isFinite(window.resetsAt)).map(window => window.resetsAt);
    return Math.max(this.now() + 60_000, ends.length ? Math.max(...ends) + 60_000 : this.now() + 30 * 60_000);
  }
  /** What a console uses up: its account, and in it the group of its model. */
  uses(session) { return `${session.accountId} ${settingsAdapter(session.provider).limitGroup(session)}`; }
  waitFor(goal, until) {
    const session = this.session(goal), waits = this.state(goal).waits = { since: this.now(), on: session && this.uses(session) };
    this.update(goal, { state: 'waiting', stage: '', waitUntil: until });
    this.after(goal, until - waits.since, () => { if (goal.state === 'waiting' && this.state(goal).waits === waits) this.waited(goal); });
  }
  waited(goal) {
    const live = this.state(goal), session = this.session(goal), again = session && this.limitEnds(session);
    // Waiting is no work, so it does not use up the time.
    const waited = this.now() - live.waits.since; goal.stopAt += waited; if (goal.leaveAt) goal.leaveAt += waited;
    if (again) return this.waitFor(goal, again);
    this.watchTime(goal); if (goal.steps) this.steps.watchTime(goal);
    void this.push(goal, plan.againMessage(goal));
  }
  /** The program ended its turn with an error, mostly a short failure of its service. */
  stumble(goal) {
    const live = this.state(goal), delay = RETRY_MS[live.stumbles || 0]; live.stumbles = (live.stumbles || 0) + 1;
    if (!delay) return this.halt(goal, 'The agent stopped with an error several times.');
    this.after(goal, delay, () => { if (goal.state === 'working' && live.ended && this.session(goal)?.state !== 'active') void this.push(goal, plan.againMessage(goal)); });
  }
  halt(goal, reason, tell = true) {
    // Neither a pause nor the waiting before it is work, so they do not use up the time.
    const pausedAt = goal.state === 'waiting' ? this.state(goal).waits?.since : this.now();
    this.quiet(goal); this.update(goal, { state: 'paused', reason, stage: '', waitUntil: null, pausedAt, checkers: this.checkers(this.session(goal), goal) });
    if (tell) this.alert(goal, `${this.name(goal)} is paused`, reason, 'question');
  }
  watchTime(goal) {
    const { stopAt } = goal, live = Object.assign(this.state(goal), { leaving: false });
    this.after(goal, stopAt - this.now(), async () => {
      if (goal.stopAt !== stopAt || goal.state !== 'working' || live.leaving || await this.timeUp(goal, () => goal.stopAt === stopAt)) return;
      // A turn that has just ended is checked in a moment. Otherwise nothing works, for example at a question to the person.
      if (!live.ended || this.session(goal)?.state === 'error') this.halt(goal, `${hours(goal.minutes)} are over.`);
    });
  }
  /** The agent hears with its next step that its time is over, and Paddock stops it when it does not come to an end then.
   *  The check afterwards says how far it came. `same` tells whether this still is the time that counts. */
  async timeUp(goal, same) {
    const live = this.state(goal), works = () => goal.state === 'working' && same() && this.session(goal)?.state === 'active';
    live.leaving = true;
    if (!works()) return false;
    await this.say(goal, plan.timeUpMessage(goal)).catch(() => {});
    this.after(goal, WRAP_UP_MS, () => { if (works()) { live.cut = true; this.stopTurn(this.session(goal)); } });
    return true;
  }
  pauseGoal({ id } = {}) {
    const goal = this.get(id); if (!RUNS.has(goal.state)) throw new Error('This is not running.');
    const session = this.session(goal), busy = session?.state === 'active';
    this.halt(goal, '', false);
    if (busy) this.stopTurn(session);
  }
  /** OpenCode wants a second Escape before it stops, so Paddock tells it on its own address. */
  stopTurn(session) { if (session.link) void session.link.stop(session.providerSessionId); else this.getSessions().write(session.id, '\x1b'); }
  async resume({ id } = {}) {
    const goal = this.get(id); if (goal.state !== 'paused') throw new Error('This is not paused.');
    if (!this.session(goal)) throw new Error('Open the console again first.');
    const busy = this.session(goal).state === 'active', now = this.now(), left = (goal.stopAt || 0) - (goal.pausedAt || now);
    this.update(goal, { fails: 0, stopAt: now + Math.max(left, Math.min(goal.minutes, 60) * 60_000), pausedAt: null, round: goal.round + 1 });
    this.state(goal).stumbles = 0; this.watchTime(goal);
    // It is at work already, so its next stop is the time to check.
    const message = goal.steps ? this.steps.again(goal) : plan.againMessage(goal);
    if (busy) { this.update(goal, { state: 'working', reason: '' }); return this.watch(); }
    if (message) await this.push(goal, message);
    else if (nextPoint(goal)) await this.steps.go(goal, nextPoint(goal));
    else return void this.look(goal);
    if (goal.state === 'paused') throw new Error(goal.reason);
  }
  approve({ id } = {}) {
    const goal = this.get(id); if (goal.state !== 'yours') throw new Error('This is not ready yet.');
    for (const point of goal.points) if (point.check === 'you') Object.assign(point, { status: 'ok', note: '' });
    this.update(goal, { state: 'done' });
  }
  async change({ id, text } = {}) {
    const goal = this.get(id), wish = plan.text(text, 1000); if (!['yours', 'done'].includes(goal.state)) throw new Error('This is not ready yet.');
    if (!wish) throw new Error('Write what should change.');
    const last = Math.max(...goal.points.map(point => Number(point.id.slice(1)))), points = goal.points.map(point => point.check === 'you' ? { ...point, status: 'wait' } : point);
    const added = { id: `p${last + 1}`, text: plan.pointText(wish), check: goal.app ? 'look' : 'read', status: 'wait', note: '', pictures: [], ...(goal.steps ? { wish } : {}) };
    if (!goal.steps) await this.say(goal, plan.changeMessage(wish));
    this.update(goal, { state: 'working', round: goal.round + 1, fails: 0, stopAt: this.now() + goal.minutes * 60_000, points: [...points.filter(point => point.check !== 'you'), added, ...points.filter(point => point.check === 'you')] });
    this.watchTime(goal);
    if (goal.steps) { await this.steps.go(goal, added); if (goal.state === 'paused') throw new Error(goal.reason); }
    this.watch();
  }
  async close({ id } = {}) { const goal = this.get(id); if (RUNS.has(goal.state) && goal.state !== 'waiting') this.pauseGoal({ id }); this.drop(goal); this.save(); }
  drop(goal) {
    this.quiet(goal); this.live.delete(goal.id); this.helper.forget?.(goal);
    this.items = this.items.filter(item => item !== goal);
    const pictures = goal.points.flatMap(point => (point.pictures || []).map(picture => picture.id));
    if (pictures.length) void this.results.remove(pictures).catch(() => {});
  }

  // Timers and running checks
  checking(goal) { return this.state(goal).controller; }
  begun(goal) { const live = this.state(goal); live.controller?.abort(); live.controller = new AbortController(); return live.controller.signal; }
  finished(goal, signal) { const live = this.live.get(goal.id); if (live?.controller?.signal === signal) live.controller = live.check = null; }
  after(goal, ms, action) {
    // A timer longer than 24 days would fire at once.
    const timers = this.state(goal).timers, timer = setTimeout(() => { timers.delete(timer); if (this.items.includes(goal)) void action(); }, Math.min(2 ** 31 - 1, Math.max(0, ms)));
    timer.unref?.(); timers.add(timer);
  }
  quiet(goal) { const live = this.state(goal); for (const timer of live.timers) clearTimeout(timer); live.timers.clear(); live.controller?.abort(); live.controller = live.check = null; }
  running() { return this.items.some(goal => HELPING.has(goal.state) || goal.state === 'waiting'); }
  stop() { for (const goal of this.items) this.quiet(goal); }
}
module.exports = { Goals, MINUTES, OVER };
