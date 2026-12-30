'use strict';
// "Keep going" with a model on this PC, one point after the other. Such a model loses sight of a long list in a long chat,
// and its server reads the whole chat again after each check. So every point gets a share of the time and a chat of its
// own, and Paddock carries over what the next chat needs: what the agent wrote at the end and what the person said.
const plan = require('./goal-plan.cjs');
const { STRATA_MODEL } = require('./local-models.cjs');

const LEAST = 15, MOST = 60, CHECK = 8, TRIES = 3, NOTES = 1200, WORDS = 400, SAID = 10;
const oneByOne = session => session.launchModel === STRATA_MODEL;
const open = goal => goal.points.filter(point => point.check !== 'you' && point.status !== 'ok');
// What a point broke is repaired in the chat of that point, so it is no task of its own.
const tasks = goal => open(goal).filter(point => !plan.breaker(goal.points, point));
// Every point gets a first turn before any gets a second one. Then what worked before comes first, as it is quick to repair.
const place = ({ turn, broke }) => !turn ? 0 : broke ? 0.5 : turn;
const nextPoint = goal => tasks(goal).sort((a, b) => place(a) - place(b))[0] || open(goal)[0];
/** An equal share of the time that is left, first for those that had no turn yet. Its end and the check after it take some too. */
function minutesFor(goal, now) {
  if (goal.stopAt === null) return MOST;
  const all = tasks(goal), first = all.filter(point => !point.turn), count = (first.length ? first : all).length || 1;
  return Math.round(Math.min(MOST, Math.max(LEAST, (goal.stopAt - now) / 60_000 / count - CHECK)));
}

class GoalSteps {
  /** `said` returns what the person and the agent wrote in the chats of this work, in order. */
  constructor(goals, { said = async () => [] } = {}) { Object.assign(this, { goals, said }); }
  /** What a check after a turn looks at: the point of this chat, and the tests that were true. */
  toCheck(goal) { const due = plan.due(goal); return goal.points.filter(point => due.includes(point) || point.check === 'test' && point.status === 'ok'); }
  /** The next point. The first one stays in the open chat, where the person may have explained what they want. */
  async turn(goal, point, { fresh = true } = {}) {
    const { goals } = this, live = goals.state(goal), session = goals.session(goal);
    if (fresh) await this.takeNotes(goal);
    const leaveAt = goals.now() + minutesFor(goal, goals.now()) * 60_000;
    Object.assign(point, { turn: goal.round, broke: false }); Object.assign(live, { tries: 0, leaving: false, cut: false });
    goals.update(goal, { state: 'working', stage: '', reason: '', waitUntil: null, now: point.id, leaveAt });
    // Without a new chat the work goes on in the old one.
    if (fresh && session) await goals.getSessions().newChat(session.id, point.text).catch(() => {});
    if (goal.state !== 'working' || goal.now !== point.id) return;
    await goals.say(goal, plan.stepMessage(goal, goals.now()));
    this.watchTime(goal);
  }
  async go(goal, point) { try { await this.turn(goal, point); } catch (error) { if (goal.state === 'working') this.goals.halt(goal, error.message); } }
  /** The check of a turn is over, and something is still open. */
  next(goal, better) {
    const { goals } = this, live = goals.state(goal), due = plan.due(goal);
    goal.round++;
    // The chat that did the work knows best what to repair, unless its time is over or it goes in circles.
    if (due.length && !live.leaving && goals.now() < goal.leaveAt && ++live.tries < TRIES) return void goals.push(goal, plan.roundMessage(goal));
    goal.fails = better || !due.length ? 0 : (goal.fails || 0) + 1;
    if (goal.fails >= 2 * open(goal).length) return goals.halt(goal, 'Two tries at each open point brought nothing new.');
    void this.go(goal, nextPoint(goal));
  }
  /** The last lines of the chat for the ones after it, and what the person wrote in any of them. */
  async takeNotes(goal) {
    const session = this.goals.session(goal), said = session ? await this.said(session).catch(() => []) : [];
    const own = said.slice(said.findLastIndex(item => item.kind === 'user' && item.text.startsWith(plan.STEP)) + 1);
    const last = own.findLast(item => item.kind === 'assistant')?.text.trim(), point = goal.points.find(item => item.id === goal.now);
    // A chat that was stopped in the middle ends with no such lines.
    if (point && last && !(this.goals.state(goal).cut && point.wrote)) point.wrote = last.length > NOTES ? `${last.slice(0, NOTES)} […]` : last;
    goal.said = said.filter(item => item.kind === 'user' && !plan.isOwn(item.text)).map(item => plan.text(item.text, WORDS)).slice(-SAID);
  }

  watchTime(goal) { const { goals } = this, { leaveAt } = goal; goals.after(goal, leaveAt - goals.now(), () => { if (goal.leaveAt === leaveAt && !goals.state(goal).leaving) void goals.time.timeUp(goal, () => goal.leaveAt === leaveAt); }); }
  /** After a pause the point goes on in its chat, with a new share of the time. Null when that point is true already. */
  again(goal) {
    const { goals } = this;
    if (!plan.due(goal).length) return null;
    Object.assign(goals.state(goal), { tries: 0, leaving: false, cut: false });
    goals.update(goal, { leaveAt: goals.now() + minutesFor(goal, goals.now()) * 60_000 }); this.watchTime(goal);
    return plan.againMessage(goal);
  }
}
module.exports = { GoalSteps, oneByOne, nextPoint, minutesFor };
