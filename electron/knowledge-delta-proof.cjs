'use strict';
const { createHash } = require('node:crypto');

const SHA256 = /^[a-f0-9]{64}$/, GIT_REVISION = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/;
const INVENTORY_BOUNDS = { maxEntries: 20000, maxDepth: 20 };
const sha = text => createHash('sha256').update(text).digest('hex');

// One relayed operation settles without a model when its task changed no source. That takes both checks below: the
// evidence of the task, and the source itself. Any failed or missing check leaves the operation unsettled.
// Empty touchedPaths alone never prove anything.

/** Why the evidence of a task does not show that it changed nothing, or null. Reads no file. */
function doubt({ job, record }) {
  if (!job || !record || job.id !== record.taskId || job.projectId !== record.projectId) return 'task-mismatch';
  const delta = job.pendingDocDelta;
  if (!delta || delta.operationId !== record.operationId || delta.relayed !== true) return 'delta-mismatch';

  // Terminal success with no live process and a settled merge-back for worktrees.
  if (!['passed', 'accepted'].includes(job.state) || !job.finishedAt || job.processPid) return 'task-not-terminal-success';
  if (job.workflow === 'worktree' && job.mergeBack?.state !== 'completed') return 'merge-back-incomplete';

  // Positive, explicit evidence that the task changed nothing.
  if (!Array.isArray(job.changedFiles) || job.changedFiles.length) return 'changes-listed-or-unknown';
  if (job.diffError !== '' || job.finalDiff !== '' || job.diffStat !== 'No task changes.') return 'diff-not-empty';
  if (!Array.isArray(record.touchedPaths) || record.touchedPaths.length) return 'paths-listed';
  if (job.documentationEvidence !== undefined) {
    const evidence = job.documentationEvidence;
    if (!evidence || evidence.schemaVersion !== 1 || evidence.complete !== true || evidence.omittedCount !== 0 || evidence.changedCount !== 0) return 'enumeration-incomplete';
    const stored = record.deltaEvidence;
    if (!stored || stored.complete !== true || stored.omittedCount !== 0 || stored.changedCount !== 0) return 'delta-evidence-mismatch';
  } else if (record.deltaEvidence !== undefined) return 'delta-evidence-mismatch';

  // The fingerprint and baseline must match the queued delta.
  if (typeof job.fingerprint !== 'string' || !SHA256.test(job.fingerprint) || record.diffHash !== job.fingerprint || delta.diffHash !== job.fingerprint) return 'fingerprint-mismatch';
  if (typeof job.baseline !== 'string' || !GIT_REVISION.test(job.baseline)) return 'baseline-invalid';

  // Both snapshots must be named and belong to the authorized root.
  const documentation = job.documentation;
  if (!documentation?.enabled || documentation.error || documentation.rootId !== record.rootId || record.rootId !== delta.rootId) return 'documentation-root-mismatch';
  if (!SHA256.test(record.baseSnapshot || '') || record.baseSnapshot !== documentation.baseSnapshot || record.baseSnapshot !== delta.baseSnapshot) return 'base-snapshot-missing';
  if (!SHA256.test(record.targetSnapshot || '') || record.targetSnapshot !== delta.targetSnapshot) return 'target-snapshot-missing';
  return null;
}

/** Whether the source still is what it was before the task. Reads and hashes the whole repository, so a worker runs it. */
function compareSource({ record, folder, sources, inventory, safeRead }) {
  const no = reason => ({ proven: false, reason });
  // The base must be complete.
  const base = sources.load(record.projectId, record.baseSnapshot);
  const target = sources.load(record.projectId, record.targetSnapshot);
  if (base.rootId !== record.rootId || target.rootId !== record.rootId) return no('snapshot-root-mismatch');
  if (!base.coverage?.complete || base.coverage.selectionOnly || base.coverage.omittedCount !== 0 || !base.coverage.inventoryId) return no('base-enumeration-incomplete');
  if (target.files.length || target.coverage?.inventoryId !== base.coverage.inventoryId) return no('target-changed');

  // Current source must match the base: same enumerated metadata and the same content hash for every base file.
  const current = inventory(folder, INVENTORY_BOUNDS);
  if (!current.coverage.complete || current.inventoryId !== base.coverage.inventoryId) return no('source-inventory-changed');
  for (const file of base.files) {
    let text;
    try { text = safeRead(folder, file.path); } catch { return no('source-unreadable'); }
    if (sha(text) !== file.contentHash) return no('source-content-changed');
  }

  return { proven: true, receipt: { mode: 'proven-no-change', evidence: record.deltaEvidence ? 'task-evidence' : 'legacy-task', baseSnapshot: record.baseSnapshot,
    targetSnapshot: record.targetSnapshot, inventoryId: current.inventoryId, sourceFiles: base.files.length } };
}

module.exports = { doubt, compareSource, INVENTORY_BOUNDS };
