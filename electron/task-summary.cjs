'use strict';
const fields = ['id', 'title', 'state', 'error', 'startedAt', 'finishedAt', 'elapsedMs', 'workFolder',
  'originConsoleKey', 'originConsoleId', 'diffError', 'queueReason', 'queuePosition', 'branch', 'checkoutBranch',
  'sourceRevision', 'resultRevision', 'blocker', 'supersededBy', 'dismissedAt'];
const pick = (source, keys) => Object.fromEntries(keys.filter(key => source[key] !== undefined).map(key => [key, source[key]]));
const short = (value, limit = 400) => typeof value === 'string' ? value.slice(0, limit) : value;

function taskSummary(view) {
  const summary = pick(view, fields);
  if (summary.error) summary.error = short(summary.error);
  const files = view.changedFiles || view.files || [];
  summary.changedFiles = files.slice(0, 25).map(file => short(file, 300));
  summary.changedFileCount = files.length;
  summary.unresolved = (view.unresolved || []).slice(0, 8).map(item => short(item));
  if (view.outcome) {
    summary.outcome = pick(view.outcome, ['verdict', 'outcome', 'checks', 'changedFiles']);
    if (view.outcome.lowFindings?.length) summary.outcome.lowFindings = view.outcome.lowFindings.slice(0, 3).map(item => short(item));
  }
  const rounds = view.rounds || [], round = rounds.at(-1);
  summary.roundCount = rounds.length;
  summary.rounds = round ? [{ ...pick(round, ['number', 'elapsedMs']) }] : [];
  if (round) for (const role of ['implement', 'check', 'review', 'visualReview']) {
    if (!round[role]) continue;
    summary.rounds[0][role] = pick(round[role], ['state', 'elapsedMs', 'exitCode', 'failureClass', 'verdict', 'reason', 'timedOut']);
    if (round[role].summary) summary.rounds[0][role].summary = short(round[role].summary);
  }
  if (view.subtasks?.length) summary.subtasks = view.subtasks.slice(0, 12).map(task => pick(task, ['id', 'title', 'state', 'subtaskId']));
  if (view.usageSummary) summary.usageSummary = view.usageSummary;
  return summary;
}

function listEntry(job) {
  return { ...pick(job, ['id', 'title', 'state', 'startedAt', 'finishedAt', 'blocker', 'supersededBy', 'dismissedAt']),
    changedFileCount: (job.changedFiles || []).length, revision: job.mergeBack?.merged || job.resultRevision || job.sourceRevision || null };
}

module.exports = { taskSummary, listEntry };
