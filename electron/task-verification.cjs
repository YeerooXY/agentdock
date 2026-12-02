'use strict';
const { attemptId, ATTEMPT_SCHEMA_VERSION } = require('./task-contracts.cjs');
const { ownsFile } = require('./task-ownership.cjs');
const { redactText } = require('./delegation.cjs');
const { checkOutcome } = require('./worker-checks.cjs');

const VERIFIABLE = new Set(['passed', 'needs-you', 'needs-verification']);

async function verifyTask(loop, id, waitSeconds = 0) {
  if (!Number.isInteger(waitSeconds) || waitSeconds < 0 || waitSeconds > 45) throw Error('Wait must be between 0 and 45 seconds.');
  const job = loop.jobs.get(String(id));
  if (!job || job.kind || !VERIFIABLE.has(job.state) || job.blocker === 'quota' || job.checkoutAdvancedBy ||
    job.dismissedAt || job.supersededExplicit || loop.closing || loop.pending.has(job.id) || loop.cancelling.has(job.id) ||
    loop.applying.has(job.id) || loop.unconfirmed.has(job.id) || (job.split && job.subtasks.some(sub => sub.state !== 'merged'))) {
    throw Error('Choose a completed task with available files and no active worker.');
  }
  if (!job.checks) throw Error('This task has no configured checks command.');
  const prior = { state: job.state, error: job.error, finishedAt: job.finishedAt };
  const number = job.rounds.length + 1;
  const startedAt = loop.now(), check = { state: 'running', command: job.checks, startedAt };
  job.rounds.push({ number, attemptId: attemptId(job.id, number), schemaVersion: ATTEMPT_SCHEMA_VERSION,
    startedAt, check, coordinator: true, steeringSequenceConsumed: 0 });
  Object.assign(job, { state: 'checking', finishedAt: null, error: '' });
  if (!loop.changed(job)) {
    job.rounds.pop(); Object.assign(job, prior);
    throw Error('The verification could not be saved.');
  }
  const pending = verifyCompletedTask(loop, job, check).finally(() => loop.pending.delete(job.id));
  loop.pending.set(job.id, pending);
  void pending.catch(() => {});
  return loop.status(job.id, job.repo, { waitSeconds });
}

async function verifyCompletedTask(loop, job, check) {
  let checkout;
  try {
    if (job.workflow === 'worktree') await loop.split.assertBranch(job);
    else {
      checkout = await loop.admission.acquire({ id: `${job.id}:verify-checkout`, taskId: job.id, kind: 'checkout', repository: job.repoKey || job.repo, checkout: true });
      if (!checkout || job.state !== 'checking') return;
      if (job.checkoutAdvancedBy || (Object.hasOwn(job, 'checkoutBranch') &&
        (await loop.git(job.workFolder, ['branch', '--show-current'])).trim() !== job.checkoutBranch)) throw Error('The task checkout changed.');
    }
    check.fingerprint = await loop.fingerprint(job);
    const result = await loop.validateTree(job, job.checks, check);
    if (job.state !== 'checking') return;
    Object.assign(check, checkOutcome(result), { exitCode: result.code, output: result.output, timedOut: result.timedOut });
    const after = await loop.fingerprint(job);
    if (job.state !== 'checking') return;
    if (after !== check.fingerprint) Object.assign(check, { state: 'stale', failureClass: 'stale-evidence' });
    job.fingerprint = check.fingerprint;
    job.observedFingerprint = after;
    job.verificationExpired = false;
    const review = [...job.rounds].reverse().find(round => round.review?.verdict)?.review;
    if (review?.fingerprint && review.fingerprint !== after) review.state = 'stale';
    if (job.owns?.length) {
      const changes = await loop.changes(job);
      job.ownershipFindings = [...changes.files, ...changes.untracked].filter(file => !ownsFile(job, file) && !job.includedFiles?.includes(file))
        .map(file => `Outside the declared task scope: ${file}`);
    }
    if (job.state !== 'checking') return;
    const blocker = job.reviewer && !review ? 'Independent review is still pending.' : '';
    const state = ['blocked', 'stale'].includes(check.state) ? 'needs-verification' : blocker || loop.unresolved(job).length ? 'needs-you' : 'passed';
    loop.settle(job, state, blocker);
  } catch (error) {
    if (job.state !== 'checking') return;
    Object.assign(check, { state: 'blocked', outcome: 'blocked', failureClass: 'infrastructure', output: redactText(error.message) });
    loop.settle(job, 'needs-verification', 'Verification could not complete. See the check output.');
  } finally { checkout?.(); }
  await loop.finalize(job, { autoResolve: false });
}

module.exports = { VERIFIABLE, verifyTask };
