'use strict';
// How long "Keep going" may work, and what it waits for in between: a used up limit, a short failure of a service, or
// the model on this PC. Waiting is no work, so it does not use up the time.
const { accountAllowance } = require('./task-routing.cjs');
const { settingsAdapter } = require('./provider-settings.cjs');
const plan = require('./goal-plan.cjs');

const MINUTE = 60_000, LEAST = 10, MOST = 30 * 24 * 60, WRAP_UP_MS = 10 * MINUTE, RETRY_MS = [MINUTE, 5 * MINUTE, 15 * MINUTE];
const OVER = 'The time is over.', AWAY = 'The model on this PC does not answer. The work goes on by itself once it does.';

class GoalTime {
  constructor(goals) { this.goals = goals; }
  /** Minutes that a person can choose. 0 means that it works until the list is true. */
  checked(minutes) {
    if (!Number.isInteger(minutes) || minutes !== 0 && (minutes < LEAST || minutes > MOST)) throw new Error('Choose between 10 minutes and 30 days, or no limit.');
    return minutes;
  }
  /** When this much work is done. Without a limit there is no such moment. */
  end(minutes, from = this.goals.now()) { return minutes ? from + minutes * MINUTE : null; }
  over({ stopAt }) { return stopAt !== null && this.goals.now() >= stopAt; }
  /** What "Go on" gives after a pause: the rest, and at least an hour or all of a shorter time. */
  left({ stopAt, pausedAt, minutes }) { return stopAt === null ? null : Math.max(stopAt - (pausedAt ?? this.goals.now()), Math.min(minutes || 60, 60) * MINUTE); }
  /** What the screens count: from the start to now, or to the moment in which it stopped. A pause and the waiting are no work. */
  clock(goal) {
    const { state, startedAt, idle = 0, pausedAt, endedAt } = goal; if (!startedAt) return {};
    const until = state === 'paused' ? pausedAt : state === 'waiting' ? this.goals.state(goal).waits?.since : ['yours', 'done'].includes(state) ? endedAt : null;
    return { startedAt: startedAt + idle, endedAt: until ?? null, ...(state === 'paused' ? { left: this.left(goal) } : {}) };
  }
  /** Before the start this is the whole time, and afterwards what is left from now on. */
  choose({ id, minutes } = {}) {
    const { goals } = this, goal = goals.get(id); this.checked(minutes);
    if (['planning', 'asking', 'failed'].includes(goal.state)) throw new Error('The list comes first.');
    const works = ['working', 'checking'].includes(goal.state), from = goal.state === 'waiting' ? goals.state(goal).waits?.since : goal.state === 'paused' ? goal.pausedAt : undefined;
    goals.remember({ minutes });
    goals.update(goal, { minutes, ...(works || ['waiting', 'paused'].includes(goal.state) ? { stopAt: this.end(minutes, from ?? goals.now()) } : {}) });
    if (works) this.watch(goal);
  }

  limitEnds(session) {
    const { goals } = this, loop = goals.getLoop?.(); if (!loop) return null;
    const used = accountAllowance(session.accountId || `${session.provider}:default`, loop.getLimits(), goals.now(), settingsAdapter(session.provider).limitGroup(session));
    if (!used.blocked) return null;
    const ends = used.windows.filter(window => window.status === 'fresh' && window.usedPercent >= 100 && Number.isFinite(window.resetsAt)).map(window => window.resetsAt);
    return Math.max(goals.now() + MINUTE, ends.length ? Math.max(...ends) + MINUTE : goals.now() + 30 * MINUTE);
  }
  /** What a console uses up: its account, and in it the group of its model. */
  uses(session) { return `${session.accountId} ${settingsAdapter(session.provider).limitGroup(session)}`; }
  waitFor(goal, until) {
    const { goals } = this, session = goals.session(goal), waits = goals.state(goal).waits = { since: goals.now(), on: session && this.uses(session) };
    goals.update(goal, { state: 'waiting', stage: '', reason: '', waitUntil: until });
    goals.after(goal, until - waits.since, () => { if (goal.state === 'waiting' && goals.state(goal).waits === waits) this.waited(goal); });
  }
  /** Until the model on this PC answers again, which the pulse notices. `check` means that it went away during a check. */
  waitForModel(goal, { check = false } = {}) {
    const { goals } = this, live = goals.state(goal);
    live.waits = { since: goals.now(), model: true, check };
    if (check) live.check?.abort();
    goals.update(goal, { state: 'waiting', stage: '', reason: AWAY, waitUntil: null });
    goals.alert(goal, `${goals.name(goal)} waits for its model`, AWAY, 'question');
  }
  /** Another model or account can have something left. An open question is the person's. */
  mayGoOn(goal, session) {
    const { waits } = this.goals.state(goal);
    return !waits?.model && ['open', 'ready', 'error'].includes(session.state) && this.uses(session) !== waits?.on && !this.limitEnds(session);
  }
  waited(goal) {
    const { goals } = this, live = goals.state(goal), session = goals.session(goal), again = session && this.limitEnds(session), { since, check } = live.waits, waited = goals.now() - since;
    goal.idle = (goal.idle || 0) + waited;
    if (goal.stopAt !== null) goal.stopAt += waited;
    if (goal.leaveAt) goal.leaveAt += waited;
    if (again) return this.waitFor(goal, again);
    this.watch(goal); if (goal.steps) goals.steps.watchTime(goal);
    if (check) return void goals.look(goal);
    // The program asked its model again by itself, so it is at work already.
    if (session?.state === 'active') { goals.update(goal, { state: 'working', reason: '', waitUntil: null }); Object.assign(live, { active: true, ended: false }); return; }
    void goals.push(goal, plan.againMessage(goal));
  }
  /** The program ended its turn with an error, mostly a short failure of its service. */
  async stumble(goal) {
    const { goals } = this, live = goals.state(goal);
    if (await goals.pulse.modelIsAway(goal)) { if (goal.state === 'working' && live.ended) this.waitForModel(goal); return; }
    if (goal.state !== 'working' || !live.ended) return;
    const delay = RETRY_MS[live.stumbles || 0]; live.stumbles = (live.stumbles || 0) + 1;
    if (!delay) return goals.halt(goal, 'The agent stopped with an error several times.');
    goals.after(goal, delay, () => { if (goal.state === 'working' && live.ended && goals.session(goal)?.state !== 'active') void goals.push(goal, plan.againMessage(goal)); });
  }

  watch(goal) {
    const { goals } = this, { stopAt } = goal, live = Object.assign(goals.state(goal), { leaving: false });
    if (stopAt === null) return;
    goals.after(goal, stopAt - goals.now(), async () => {
      if (goal.stopAt !== stopAt || goal.state !== 'working' || live.leaving || await this.timeUp(goal, () => goal.stopAt === stopAt)) return;
      // A turn that has just ended is checked in a moment. Otherwise nothing works, for example at a question to the person.
      if (!live.ended || goals.session(goal)?.state === 'error') goals.halt(goal, OVER);
    });
  }
  /** The agent hears with its next step that its time is over, and Paddock stops it when it does not come to an end then.
   *  The check afterwards says how far it came. `same` tells whether this still is the time that counts. */
  async timeUp(goal, same) {
    const { goals } = this, live = goals.state(goal), works = () => goal.state === 'working' && same() && goals.session(goal)?.state === 'active';
    live.leaving = true;
    if (!works()) return false;
    await goals.say(goal, plan.timeUpMessage(goal)).catch(() => {});
    goals.after(goal, WRAP_UP_MS, () => { if (works()) { live.cut = true; goals.stopTurn(goals.session(goal)); } });
    return true;
  }
}
module.exports = { GoalTime, OVER, AWAY };
