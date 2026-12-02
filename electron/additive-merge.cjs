'use strict';
const { diffLines } = require('diff');

function insertions(base, updated) {
  const result = new Map();
  let position = 0;
  for (const part of diffLines(base, updated)) {
    if (part.removed) return null;
    if (part.added) result.set(position, part.value);
    else position += part.value.length;
  }
  return result;
}

function additiveMerge(base, target, worker) {
  if ([base, target, worker].some(value => !value || value.includes('\0') || value.includes('\ufffd') || !value.endsWith('\n'))) return null;
  const left = insertions(base, target), right = insertions(base, worker);
  if (!left || !right) return null;
  for (const [position, added] of right) {
    const existing = left.get(position);
    if (existing === added) continue;
    if (existing) {
      const lines = new Set(existing.trimEnd().split(/\r?\n/).map(line => line.trim()));
      if (added.trimEnd().split(/\r?\n/).some(line => lines.has(line.trim()))) return null;
    }
    left.set(position, (existing || '') + added);
  }
  let result = '', offset = 0;
  for (const [position, added] of [...left].sort((a, b) => a[0] - b[0])) {
    result += base.slice(offset, position) + added;
    offset = position;
  }
  return result + base.slice(offset);
}

module.exports = { additiveMerge };
