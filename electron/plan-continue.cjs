'use strict';
// A plan that runs in order waits when one of its tasks stops. The owner gives
// that task to another account, lets the same worker try again, or goes on
// without it. Nothing here starts by itself.
const { redactText } = require('./delegation.cjs');
const { buildOutcome } = require('./task-outcome.cjs');
const { supersede } = require('./task-management.cjs');

const PASSED = ['passed', 'accepted'];
/** The attempt that counts for the plan: one that was given away does not. */
const attemptOf = (job, itemId) => job.dispatchTasks.findLast(entry => entry.itemId === itemId && !entry.replaced);
const waiting = job => job.plan.subtasks.filter(sub => sub.kind !== 'question' && !sub.skipped && !attemptOf(job, sub.id));
const nextItem = job => waiting(job)[0];
const unchanged = child => child?.diffStat === 'No task changes.';
/** Whether a finished task did its part. A worker that changed nothing did it only if a review or the owner says so, or if an earlier worker had already made the changes. */
function done(item, child) {
  if (!PASSED.includes(child?.state)) return false;
  return !unchanged(child) || child.acceptedAt && child.acceptedBy !== 'system' || item.earlier !== undefined ||
    child.rounds.some(round => round.review?.state === 'done' && round.review.verdict === 'approve');
}

/** Where each task of an approved plan stands, for the owner's list. */
function progress(loop, job) {
  if (!job.approvedAt || !job.plan) return undefined;
  const current = job.dispatchTasks.at(-1), child = current && loop.jobs.get(current.taskId), over = { merged: 'done', queued: 'waiting' };
  const state = sub => {
    if (sub.skipped) return 'skipped';
    if (job.executionMode === 'parallel') {
      const lane = child?.subtasks?.find(item => item.subtaskId === sub.id)?.state;
      return job.state === 'accepted' ? 'done' : over[lane] || lane || 'waiting';
    }
    const entry = attemptOf(job, sub.id);
    // The plan only moves on after a task is done.
    if (job.state === 'accepted' || entry && entry !== current) return 'done';
    if (job.stopped?.itemId === sub.id || entry && job.state !== 'building') return 'stopped';
    return !entry ? 'waiting' : child && !PASSED.includes(child.state) ? child.state : 'checking';
  };
  return Object.fromEntries(job.plan.subtasks.filter(sub => sub.kind !== 'question').map(sub => [sub.id, state(sub)]));
}

/** Stop at an item and record what the owner can do about it. */
function hold(dispatcher, job, item, { kind = 'failed', child = null, reason = '' } = {}) {
  const { loop } = dispatcher, worker = child?.implementer || item.implementer, rest = waiting(job).filter(sub => sub.id !== item.id).length;
  const other = kind === 'failed' ? dispatcher.elsewhere(item, worker?.accountId).implementer : null;
  job.stopped = { kind, itemId: item.id, worker: worker?.label || null, other };
  job.state = 'needs-you';
  const said = reason || PASSED.includes(child?.state) && 'The worker changed no files.' || buildOutcome(child)?.outcome || child?.error || 'Look at its result.';
  job.error = redactText(`${kind === 'failed' ? `${item.title}: ` : ''}${said}${rest ? ` ${rest === 1 ? 'One more task waits' : `${rest} more tasks wait`}.` : ''}`);
  loop.changed(job);
}
/** A task that the owner accepted after all lets its plan go on. */
function acceptedLater(job, child) {
  return job.executionMode !== 'parallel' && job.state === 'needs-you' && job.stopped?.kind === 'failed' && !job.dismissedAt &&
    attemptOf(job, job.stopped.itemId)?.taskId === child.id && done(job.plan.subtasks.find(sub => sub.id === job.stopped.itemId), child);
}
function release(job) { Object.assign(job, { state: 'building', error: '', finishedAt: null }); delete job.stopped; }

/** Paddock closed while the plan ran, or the owner stopped it. Its next step is decided when the owner continues. */
function interrupted(job) {
  if (job.executionMode !== 'serial' || !job.approvedAt || !job.plan) return;
  const itemId = job.dispatchTasks.at(-1)?.itemId || nextItem(job)?.id;
  if (itemId) job.stopped = { kind: 'closed', itemId, worker: null, other: null };
}

async function continuePlan(dispatcher, { id, how } = {}) {
  const { loop } = dispatcher, job = loop.jobs.get(String(id)), stopped = job?.stopped;
  if (!['other', 'same', 'skip'].includes(how)) throw Error('Choose how the plan goes on.');
  if (job?.kind !== 'owner-message' || !stopped || job.dismissedAt || !['needs-you', 'interrupted', 'stopped'].includes(job.state)) throw Error('This plan has no task to continue.');
  const item = job.plan.subtasks.find(sub => sub.id === stopped.itemId), entry = attemptOf(job, stopped.itemId), child = entry && loop.jobs.get(entry.taskId);
  // A task that waited in the queue goes on by itself after a restart. The plan only follows it again.
  const running = child && (loop.pending.has(child.id) || ['queued', 'implementing', 'checking', 'reviewing'].includes(child.state));
  if (running && how !== 'same') throw Error('The last task is still running. Stop it first.');
  const before = structuredClone({ state: job.state, error: job.error, finishedAt: job.finishedAt ?? null, stopped, plan: job.plan, dispatchTasks: job.dispatchTasks });
  if (how === 'skip') { item.skipped = true; if (entry) entry.replaced = true; }
  else if (!running && !done(item, child)) {
    if (how === 'other') {
      const found = dispatcher.elsewhere(item, (child?.implementer || item.implementer)?.accountId), offered = stopped.other;
      if (!found.implementer) throw Error('No other account is free for this task. Look at Usage.');
      // The owner agreed to the account that was shown, not to any account.
      if (offered && offered.accountId !== found.implementer.accountId) {
        stopped.other = found.implementer; loop.changed(job);
        throw Error(`${offered.label} is not free any more. ${found.implementer.label} can take the task instead.`);
      }
      Object.assign(item, { implementer: found.implementer, assignmentReason: found.reasons[0], warnings: [],
        reviewer: item.reviewer?.accountId === found.implementer.accountId ? found.reviewer : item.reviewer });
    }
    dispatcher.checkAssignments(item);
    if (child && !unchanged(child)) item.earlier = redactText(buildOutcome(child)?.unresolved.join('\n') || child.error || '').slice(0, 1500);
    if (child) entry.replaced = true;
  }
  release(job);
  if (loop.changed(job) === false) { Object.assign(job, before); throw Error('The plan could not be saved. No work started.'); }
  await dispatcher.advance(job.id);
  // The old attempt leaves the task list. Its report stays in the history.
  if (child && entry.replaced) try {
    const next = attemptOf(job, item.id);
    if (next) supersede(loop, child.id, next.taskId);
    loop.dismiss(child.id, { reason: next ? 'Another attempt replaced it.' : 'Skipped in its plan.' });
  } catch {}
  return loop.view(job);
}
/** Tells a new worker about the attempt before it. */
const earlierBrief = item => item.earlier === undefined ? '' : `An earlier worker stopped on this task. Its changes are still in the work folder. Keep what is right and finish the rest.${item.earlier ? `\nWhat was open:\n${item.earlier}` : ''}`;

module.exports = { done, progress, nextItem, hold, acceptedLater, release, interrupted, continuePlan, earlierBrief };
