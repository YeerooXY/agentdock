'use strict';
const { realRoot } = require('./platform.cjs');
const { listEntry } = require('./task-summary.cjs');
const { ACTIVE } = require('./task-plan.cjs');
const { VERIFIABLE } = require('./task-verification.cjs');

const folderKey = folder => process.platform === 'win32' ? realRoot(folder).toLowerCase() : realRoot(folder);
function listTasks(loop, repo, { offset = 0, limit = 20, includeClosed = false } = {}) {
  if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 50) throw Error('Use an offset of zero or more and a limit of 1 to 50.');
  const jobs = repositoryTasks(loop, repo).filter(job => includeClosed || !job.dismissedAt);
  const selected = jobs.slice(offset, offset + limit).map(listEntry);
  return { tasks: selected, nextOffset: offset + selected.length < jobs.length ? offset + selected.length : null };
}
function repositoryTasks(loop, repo) {
  const key = repo && folderKey(repo);
  if (!key || !loop.repositories().some(choice => folderKey(choice.path) === key)) throw Error('Choose a project folder or an open local console folder.');
  return [...loop.jobs.values()].filter(job => !job.kind && !job.parentId && job.repo && folderKey(job.repo) === key)
    .sort((a, b) => b.startedAt - a.startedAt || a.id.localeCompare(b.id));
}
const DAY = 86400000;
const ended = (loop, job) => !job.dismissedAt && job.finishedAt && !loop.pending.has(job.id) && !loop.applying.has(job.id) && !loop.cancelling.has(job.id);
function closeStale(loop, repo, owns, { olderThanDays = 7, dryRun = true } = {}) {
  if (!Number.isInteger(olderThanDays) || olderThanDays < 1 || olderThanDays > 365) throw Error('Choose an age between 1 and 365 days.');
  if (typeof dryRun !== 'boolean') throw Error('Choose preview or close.');
  const before = loop.now() - olderThanDays * DAY;
  const eligible = repositoryTasks(loop, repo).filter(job => owns(job) && ended(loop, job) && job.finishedAt <= before &&
    (['accepted', 'failed', 'stopped', 'interrupted'].includes(job.state) || (job.supersededBy && VERIFIABLE.has(job.state))));
  const tasks = eligible.slice(0, 50).map(listEntry), closed = [];
  if (!dryRun) for (const task of tasks) {
    if (!loop.dismiss(task.id, { reason: 'Closed as stale.', by: 'agent' })) break;
    closed.push(task.id);
  }
  return { dryRun, tasks, eligibleCount: eligible.length, closed };
}
// The owner clears the Tasks page in one press: everything that has ended leaves it, in every project. Results of the last
// week that still wait for the owner stay. Without `confirm` it only counts.
const WAITING = new Set(['needs-you', 'needs-verification', 'passed', 'interrupted']);
async function closeFinished(loop, { confirm = false } = {}) {
  const lastWeek = loop.now() - 7 * DAY, waits = job => WAITING.has(job.state) && job.finishedAt > lastWeek && !job.acknowledgedAt && !job.supersededBy;
  const over = loop.listed().filter(job => job.state !== 'plan-ready' && ended(loop, job)), finished = over.filter(job => !waits(job));
  if (!confirm) return { finished: finished.length, waiting: over.length - finished.length };
  let closed = 0;
  try {
    for (const job of finished) {
      // Each one is saved on its own. Consoles stay usable in between, so a task can also go on meanwhile.
      await new Promise(setImmediate);
      if (!ended(loop, job)) continue;
      if (!loop.dismiss(job.id, { notify: false })) throw Error('The tasks could not be closed. Check the free space on the PC, then try again.');
      closed++;
    }
  } finally { if (closed) loop.emit('changed', {}); }
  return { closed };
}
function supersede(loop, id, replacementId) {
  const job = loop.jobs.get(id), replacement = loop.jobs.get(replacementId);
  if (!job || !replacement || id === replacementId || !job.finishedAt || ACTIVE.has(job.state) || job.repoKey !== replacement.repoKey ||
    job.dismissedAt || replacement.dismissedAt || replacement.supersededExplicit || loop.applying.has(id) || loop.pending.has(id)) throw Error('Choose a finished task and an open replacement in the same repository.');
  if (job.supersededExplicit && job.supersededBy !== replacementId) throw Error('This task already has a replacement.');
  if (!job.supersededExplicit) {
    const prior = job.supersededBy;
    job.supersededBy = replacementId;
    job.supersededExplicit = true;
    if (!loop.changed(job)) { job.supersededBy = prior; delete job.supersededExplicit; throw Error('The replacement could not be saved.'); }
  }
  return { id, supersededBy: replacementId };
}

module.exports = { listTasks, closeStale, closeFinished, supersede };
