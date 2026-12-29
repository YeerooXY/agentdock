'use strict';
// The second agent of a goal: it reads, looks at pictures and answers in JSON. It never does the work itself.
const { randomUUID } = require('node:crypto');
const { selectModel } = require('./routing-models.cjs');
const { redactText } = require('./delegation.cjs');
const { jsonOf, ANSWER } = require('./goal-plan.cjs');
const { STRATA_MODEL } = require('./local-models.cjs');

const SEES = new Set(['claude', 'codex', 'antigravity']);
// A model on this PC reads and writes more slowly.
const MINUTES = 10, LOCAL_MINUTES = 40, KEEP_ROUNDS = 40;

class GoalHelper {
  constructor({ getLoop }) { this.getLoop = getLoop; this.jobs = new Map(); }
  /** Accounts that can take this, best first: another program than the one that works, so that it judges with other eyes. */
  accounts(session) {
    const loop = this.getLoop(), now = loop.now(), candidates = loop.candidates();
    const ready = candidates.flatMap(account => {
      const { model, blocked } = account.local ? { model: account.model } : selectModel(account, { size: 'medium', now });
      if (blocked) return [];
      try { const step = loop.assignment({ accountId: account.id, model }, 'second agent', candidates); return step.funding === 'metered' ? [] : [{ step, local: account.local === true }]; }
      catch { return []; }
    });
    const best = loop.dispatcher?.route('medium', {}, entry => SEES.has(entry.provider || entry.accountId.split(':')[0]) && entry.accountId.split(':')[0] !== session.provider).implementer?.accountId;
    const rank = ({ step, local }) => (SEES.has(step.provider) ? 0 : 8) + (local ? 4 : 0) + (step.provider === session.provider ? 2 : 0) + (step.accountId === session.accountId ? 1 : 0) - (step.accountId === best ? 0.5 : 0);
    return ready.sort((a, b) => rank(a) - rank(b)).map(item => item.step);
  }
  job(goal, step) {
    const loop = this.getLoop();
    let job = this.jobs.get(goal.id);
    if (!job) {
      job = { id: randomUUID(), kind: 'goal', projectId: goal.projectId, title: `Checks of ${goal.text.slice(0, 80)}`, criteria: '', repo: goal.cwd, workFolder: goal.cwd, images: [], workflow: 'current', state: 'planning',
        startedAt: loop.now(), rounds: [], log: [], unresolved: [], maxRounds: 1, timeLimitMinutes: MINUTES, reviewer: null, automaticResolution: false };
      this.jobs.set(goal.id, job); loop.jobs.set(job.id, job);
    }
    Object.assign(job, { state: 'planning', error: '', finishedAt: null, implementer: step });
    job.rounds = [...job.rounds.slice(-KEEP_ROUNDS), { number: (job.rounds.at(-1)?.number || 0) + 1, startedAt: loop.now(), implement: step }];
    return job;
  }
  /** Asks one question and returns what `read` makes of the answer. A useless answer gets one more try, a full account the next one. */
  async ask(goal, session, prompt, { images = [], read = value => value, signal } = {}) {
    let failure, tries = 0;
    for (const account of this.accounts(session).slice(0, 3)) {
      let asked = prompt;
      for (let round = 0; round < 2; round++) {
        if (signal?.aborted) throw new Error('Stopped.');
        let reply;
        try { reply = await this.turn(goal, account, asked, images, signal); }
        catch (error) { if (signal?.aborted) throw new Error('Stopped.'); failure = error; break; }
        try { return { value: read(jsonOf(reply)), by: { label: account.label, provider: account.provider } }; }
        catch (error) { failure = error; asked = `${prompt}\n\nYour last answer cannot be used: ${error.message} ${ANSWER}`; }
      }
      tries++;
    }
    throw new Error(tries ? `The second agent gave no usable answer. ${redactText(String(failure?.message || ''))}`.trim().slice(0, 300) : 'No account is free for the second agent. Look at Usage or sign in to another agent.');
  }
  async turn(goal, account, prompt, images, signal) {
    const loop = this.getLoop(), minutes = account.model === STRATA_MODEL ? LOCAL_MINUTES : MINUTES;
    if (!loop || loop.closing) throw new Error('Paddock is closing.');
    const step = { ...account, role: 'planner', state: 'running', startedAt: loop.now() }, job = this.job(goal, step);
    job.images = images; loop.changed(job);
    const stop = () => { loop.cancel(job, 'stopped', 'The check was stopped.').catch(() => {}); };
    const timer = setTimeout(() => { loop.cancel(job, 'failed', `The second agent took longer than ${minutes} minutes.`).catch(() => {}); }, minutes * 60000); timer.unref?.();
    signal?.addEventListener('abort', stop, { once: true });
    try {
      const reply = await loop.providerTurn(job, step, prompt, true);
      if (job.state !== 'planning') throw new Error(job.error || 'The check was stopped.');
      Object.assign(step, { state: 'done', usage: reply.usage || step.usage });
      this.end(job, 'passed');
      return reply.text || '';
    } catch (error) { if (job.state === 'planning') { step.state = 'failed'; this.end(job, 'failed', redactText(error.message)); } throw error; }
    finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
  }
  end(job, state, error = '') { const loop = this.getLoop(); Object.assign(job, { state, error, finishedAt: loop.now() }); job.rounds.at(-1).elapsedMs = job.finishedAt - job.rounds.at(-1).startedAt; loop.changed(job); }
  forget(goal) { this.jobs.delete(goal.id); }
}
module.exports = { GoalHelper };
