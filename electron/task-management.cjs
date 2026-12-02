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
function closeStale(loop, repo, owns, { olderThanDays = 7, dryRun = true } = {}) {
  if (!Number.isInteger(olderThanDays) || olderThanDays < 1 || olderThanDays > 365) throw Error('Choose an age between 1 and 365 days.');
  if (typeof dryRun !== 'boolean') throw Error('Choose preview or close.');
  const before = loop.now() - olderThanDays * 86400000;
  const eligible = repositoryTasks(loop, repo).filter(job => owns(job) && !job.dismissedAt && job.finishedAt && job.finishedAt <= before &&
    !loop.pending.has(job.id) && !loop.applying.has(job.id) && !loop.cancelling.has(job.id) &&
    (['accepted', 'failed', 'stopped', 'interrupted'].includes(job.state) || (job.supersededBy && VERIFIABLE.has(job.state))));
  const tasks = eligible.slice(0, 50).map(listEntry), closed = [];
  if (!dryRun) for (const task of tasks) {
    if (!loop.dismiss(task.id, { reason: 'Closed as stale.', by: 'agent' })) break;
    closed.push(task.id);
  }
  return { dryRun, tasks, eligibleCount: eligible.length, closed };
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

module.exports = { listTasks, closeStale, supersede };
