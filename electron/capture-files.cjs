'use strict';
// Generated dependencies and Paddock's own metadata are not project edits.
const generatedPath = /(^|\/)(\.git|\.agentdock|\.local|\.deps|__pycache__|node_modules|\.dart_tool|\.build|build|dist|release|vendor|\.gradle|\.idea|\.next|coverage|\.venv|venv)(\/|$)/i;
const localArtifactsPathspec = ':(exclude,top).local/**';
// Start with a wildcard so git add does not treat the ignored directory as explicitly named.
const localArtifactsAddExclusions = [':(exclude,top,icase)[.]local', ':(exclude,top,icase)[.]local/*'];
const ignoredCaptureFile = file => generatedPath.test(String(file || '').replaceAll('\\', '/'));
const captureChanges = changes => Array.isArray(changes) ? changes.filter(change => !ignoredCaptureFile(change.file)) : [];
const sameSnapshotFile = (before, after) => !!before && !!after && (
  before.signature != null && after.signature != null
    ? before.signature === after.signature
    : before.metadata != null && before.metadata === after.metadata
);
module.exports = { ignoredCaptureFile, captureChanges, sameSnapshotFile, localArtifactsPathspec, localArtifactsAddExclusions };
