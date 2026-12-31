'use strict';
// The last sign of life of a run: when its agent last did something, and what that is. A model on this PC can fall silent
// without an error, and its program waits for ever. So after a while Paddock asks the model's server, sends the task once
// more when nothing comes, and tells the person when that is no help either.
const { oneByOne } = require('./goal-steps.cjs');
const { STRATA_ACCOUNT } = require('./local-models.cjs');
const plan = require('./goal-plan.cjs');

const MINUTE = 60_000, EVERY_MS = 15_000, ASK_MS = 30_000, NEWS_MS = 45_000;
// After how long without a sign the screens say so, and when something is done about it. A command can take its time.
const LIMITS = { local: [2 * MINUTE, 5 * MINUTE], cloud: [10 * MINUTE, 15 * MINUTE], command: [15 * MINUTE, 30 * MINUTE] };
const RUNS = new Set(['working', 'checking', 'waiting']);
const minutes = ms => `${Math.round(ms / MINUTE)} minutes`;

class GoalPulse {
  /** `signs` reads the record of a console: a number that grows with it, and the step that is open. `model` asks the server
   *  of the model on this PC: null when it does not answer, and the state 'starting' while Paddock starts it. */
  constructor(goals, { signs = async () => null, model = async () => undefined, every = EVERY_MS } = {}) { Object.assign(this, { goals, signs, model, every, runs: new Map(), timer: null, looked: 0 }); }
  of(goal) { if (!this.runs.has(goal.id)) this.runs.set(goal.id, { at: this.goals.now(), sign: null, step: null, model: null, last: '', knows: true, quiet: false, asks: false, told: false, tries: 0, away: 0, sent: '', sentAt: 0 }); return this.runs.get(goal.id); }
  /** Something came from the agent or from the check, or Paddock has just sent a message. */
  heard(goal) { Object.assign(this.of(goal), { at: this.goals.now(), model: null, told: false, away: 0 }); this.start(); }
  start() { if (this.every && !this.timer) { this.timer = setInterval(() => void this.tick(), this.every); this.timer.unref?.(); } }
  stop() { clearInterval(this.timer); this.timer = null; this.looked = 0; }
  drop(goal) { this.runs.delete(goal.id); }
  /** What the screens show of it. */
  shown(goal) {
    const { at, step, model, quiet, asks } = RUNS.has(goal.state) && goal.state !== 'waiting' && this.runs.get(goal.id) || {};
    return at ? { at, ...(step ? { step: { name: step.name, summary: step.summary, since: step.since } } : {}), ...(model ? { model } : {}), ...(quiet ? { quiet } : {}), ...(asks ? { asks } : {}) } : null;
  }

  async tick() {
    const { goals } = this, now = goals.now(), pause = this.looked ? now - this.looked : 0, running = goals.items.filter(goal => RUNS.has(goal.state)); this.looked = now;
    if (!running.length) return this.stop();
    for (const goal of running) {
      const pulse = this.of(goal);
      // The PC was asleep, and so was everything on it.
      if (pause > MINUTE + EVERY_MS) pulse.at += pause;
      await this.look(goal, pulse).catch(() => {});
      this.tell(goal, pulse);
    }
  }
  /** The screens count the time by themselves, so they hear only of something new, and once in a while that it goes on. */
  tell(goal, pulse) {
    const { at, step, model, quiet, asks } = pulse, sent = JSON.stringify([step?.id, model, quiet, asks]);
    if (sent === pulse.sent && at - pulse.sentAt < NEWS_MS) return;
    Object.assign(pulse, { sent, sentAt: at }); this.goals.emit('changed');
  }
  async look(goal, pulse) {
    const { goals } = this, session = goals.session(goal), { state } = goal, live = goals.state(goal); if (!session) return;
    if (state === 'waiting') { if (live.waits?.model && !await this.away() && goal.state === 'waiting') goals.time.waited(goal); return; }
    const local = state === 'checking' ? goal.checker === STRATA_ACCOUNT : oneByOne(session);
    if (state === 'working') await this.listen(session, pulse); else Object.assign(pulse, { step: null, asks: false });
    const command = pulse.step && pulse.step.name !== 'Thinking', silent = () => goals.now() - pulse.at;
    if (!local || command) Object.assign(pulse, { model: null, away: 0 });
    else if (pulse.model || silent() >= ASK_MS) await this.askModel(goal, pulse, state);
    // A check has a time limit of its own.
    const [quiet, act] = command || state === 'checking' ? LIMITS.command : local && pulse.knows ? LIMITS.local : LIMITS.cloud;
    pulse.quiet = !pulse.asks && silent() >= quiet;
    if (goal.state === 'working' && state === 'working' && !live.ended && !pulse.asks && !pulse.told && silent() >= act) await this.act(goal, pulse, { session, local: local && !command, command, silent: silent() });
  }
  /** OpenCode says every word on its address. The others write down what is finished. */
  async listen(session, pulse) {
    const now = this.goals.now(), { rev, step } = await this.signs(session) || {}, sign = session.link ? session.link.heard : rev;
    // The first look at a record only says how long it is.
    if (sign !== undefined && sign !== pulse.sign && (session.link ? sign > pulse.at : pulse.sign !== null)) Object.assign(pulse, { at: session.link ? sign : now, model: null, away: 0, told: false, tries: 0 });
    if (sign !== undefined) pulse.sign = sign;
    pulse.step = step ? { ...step, since: pulse.step?.id === step.id ? pulse.step.since : now } : null;
    pulse.asks = session.state === 'attention'; if (pulse.asks) pulse.at = now;
  }
  /** It can read a long chat for minutes before the first word. Then the server knows how far it is. */
  async askModel(goal, pulse, state) {
    const { goals } = this, model = await this.model(); if (goal.state !== state) return;
    if (model === null) { if (++pulse.away > 1) goals.time.waitForModel(goal, { check: state === 'checking' }); return; }
    // The same numbers as before are no sign: the server can be stuck itself.
    const busy = ['reading', 'generating'].includes(model?.state), numbers = busy ? JSON.stringify(model) : '';
    if (numbers && pulse.last && numbers !== pulse.last) pulse.at = goals.now();
    // Most servers cannot say that they are still reading, so their silence means less.
    Object.assign(pulse, { model: busy ? model : null, last: numbers, away: 0, knows: model?.state !== 'there' });
  }
  async modelIsAway(goal, { check = false } = {}) { const session = this.goals.session(goal); return !!(check ? goal.checker === STRATA_ACCOUNT : session && oneByOne(session)) && await this.away(); }
  async away() { const model = await this.model(); return model === null || model?.state === 'starting'; }

  async act(goal, pulse, { session, local, command, silent }) {
    const { goals } = this, name = goals.name(goal), time = minutes(silent);
    pulse.told = true;
    if (!local) return goals.alert(goal, `${name}: nothing new for ${time}`, command ? `It is still at this: ${pulse.step.summary || pulse.step.name}` : 'Look at its console, or pause it and go on.', 'question');
    if (pulse.tries++) { goals.stopTurn(session); return goals.halt(goal, 'The agent got stuck twice in a row, also after Paddock had sent the task again.'); }
    goals.update(goal, { stuck: { at: pulse.at, times: (goal.stuck?.times || 0) + 1 } });
    goals.alert(goal, `${name} was stuck`, `Nothing came for ${time}, so Paddock stopped it and sent the task again.`, 'question');
    this.heard(goal);
    if (session.state !== 'active') return void goals.push(goal, plan.againMessage(goal));
    goals.state(goal).again = true; goals.stopTurn(session);
  }
}
module.exports = { GoalPulse, EVERY_MS };
