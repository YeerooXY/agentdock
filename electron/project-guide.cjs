'use strict';
// The documentation of a project that is written for people: one file per project on this PC.
// An agent writes it as plain text with one marked line before each part.
const fs = require('node:fs'), path = require('node:path');
const { createHash } = require('node:crypto');
const { atomicJson, readJson } = require('./storage.cjs');
const { safeRead } = require('./source-snapshots.cjs');
const { privateText } = require('./project-document.cjs');
const MAX_PARTS = 24, MAX_TEXT = 12000, MAX_FILES = 24;
const HEAD = /^@@\s*(overview|flow|part|remove|end)\b[ \t]*(?:\|\s*([^|\n]*?)\s*)?(?:\|\s*(.*?)\s*)?$/gim;
const FORMAT = `Answer with the parts of the documentation as plain text. Before each part comes one line that starts with @@:
@@ overview | overview | Title of the overview
@@ flow | short-id | Title of something that happens step by step
@@ part | short-id | Title of one area of the project
The next lines may be "files: path, path" with the code files the part describes, relative to the project folder, and "see: short-id, short-id" with related parts. Then comes the text in Markdown. After the last part comes a line with only "@@ end".
There is one overview. An id has lowercase letters, digits and hyphens. A part has at most ${MAX_TEXT} characters.`;

const list = value => [...new Set(String(value || '').split(',').map(item => item.replace(/[`"']/g, '').trim()).filter(Boolean))];
const cleanPath = value => value.replaceAll('\\', '/').replace(/^\.\//, '');
/**
 * Reads the parts out of an agent's answer.
 * @param options.exists says whether a path is a file of the project
 * @param options.update whether the answer changes a documentation that is there already
 * @returns the parts, the IDs to remove and what has to be corrected
 */
function parseGuide(answer, { exists = () => true, update = false } = {}) {
  const text = String(answer || '').replaceAll('\r\n', '\n'), heads = [...text.matchAll(HEAD)], parts = [], removed = [], problems = [];
  for (const [index, head] of heads.entries()) {
    const kind = head[1].toLowerCase(), id = String(head[2] || '').toLowerCase(), title = String(head[3] || '').replace(/[*_`#]+/g, '').trim();
    if (kind === 'end') continue;
    if (!/^[a-z0-9][a-z0-9-]{0,47}$/.test(id)) { problems.push(`"${head[0].trim().slice(0, 80)}" needs an id with lowercase letters, digits and hyphens.`); continue; }
    if (kind === 'remove') { removed.push(id); continue; }
    if (parts.some(part => part.id === id)) { problems.push(`Two parts have the id "${id}".`); continue; }
    const body = text.slice(head.index + head[0].length, heads[index + 1]?.index).trim().split('\n'), about = {};
    while (/^(files|see):/i.test(body[0] || '')) { const [, key, value] = /^(files|see):(.*)$/i.exec(body.shift()); about[key.toLowerCase()] = list(value); while (body[0] === '') body.shift(); }
    const named = (about.files || []).map(cleanPath), files = named.filter(exists).slice(0, MAX_FILES), part = { id, kind, title: title.slice(0, 120), text: privateText(body.join('\n').trim()), files, links: about.see || [] };
    if (!title) problems.push(`The part "${id}" has no title.`);
    if (!part.text) problems.push(`The part "${id}" has no text.`);
    if (part.text.length > MAX_TEXT) problems.push(`The part "${id}" has ${part.text.length} characters. At most ${MAX_TEXT} fit.`);
    if (named.length && !files.length) problems.push(`The part "${id}" names files that are not in the project: ${named.slice(0, 3).join(', ')}.`);
    parts.push(part);
  }
  if (!heads.length) problems.push('No line starts with @@, so there are no parts.');
  else if (heads.at(-1)[1].toLowerCase() !== 'end') problems.push('The answer stops before the line "@@ end".');
  const overviews = parts.filter(part => part.kind === 'overview').length;
  if (heads.length && (overviews > 1 || !overviews && !update)) problems.push(`There are ${overviews || 'no'} overviews. One is needed.`);
  if (parts.length > MAX_PARTS) problems.push(`There are ${parts.length} parts. At most ${MAX_PARTS} fit.`);
  return { parts, removed, problems };
}

const ORDER = ['overview', 'flow', 'part'], byKind = (a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind);
const sha = text => createHash('sha256').update(text).digest('hex');
/** The text of a file as it was when a part about it was written. */
function hashOf(folder, file) { try { return sha(safeRead(folder, file)); } catch { return null; } }
function projectFile(root, file) {
  const target = path.resolve(root, file), relative = path.relative(root, target);
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) return false;
  try { return fs.statSync(target).isFile(); } catch { return false; }
}

class ProjectGuides {
  constructor(root, { now = Date.now } = {}) { this.dir = path.join(root, 'documents'); this.now = now; }
  folder(projectId) {
    if (typeof projectId !== 'string' || !/^[\w-]{1,64}$/.test(projectId)) throw new Error('Unknown project.');
    return path.join(this.dir, projectId);
  }
  read(projectId) {
    const guide = readJson(path.join(this.folder(projectId), 'documentation.json'), null);
    return guide?.version === 1 && Array.isArray(guide.parts) && guide.parts.length ? guide : null;
  }
  /**
   * Saves new parts. An update keeps the parts it does not name.
   * @param options.checked IDs of kept parts that were compared with today's code and are still right
   */
  save(projectId, { parts, removed = [], folder, update = false, checked = new Set(), wish, writer }) {
    const root = fs.realpathSync(folder), before = update ? this.read(projectId) : null, at = this.now(), hashes = new Map();
    const hash = file => { if (!hashes.has(file)) hashes.set(file, hashOf(root, file)); return hashes.get(file); }, seen = files => files.map(file => ({ path: file, hash: hash(file) }));
    const written = parts.map(({ id, kind, title, text, files, links }) => ({ id, kind, title, text, at, links, files: seen(files) }));
    const kept = (before?.parts || []).filter(part => !removed.includes(part.id)).map(part => written.find(item => item.id === part.id)
      || (checked.has(part.id) ? { ...part, files: seen(part.files.map(file => file.path)) } : part));
    const all = [...kept, ...written.filter(part => !kept.includes(part))].sort(byKind).slice(0, MAX_PARTS);
    const guide = { version: 1, updatedAt: at, folder: root, wish: String(wish ?? before?.wish ?? '').slice(0, 1000), writer: writer || before?.writer || null, parts: all };
    fs.mkdirSync(this.folder(projectId), { recursive: true });
    atomicJson(path.join(this.folder(projectId), 'documentation.json'), guide);
    return guide;
  }
  /** The files that changed or disappeared since they were described, and the IDs of the parts that describe them. */
  async changes(guide) {
    const now = new Map(), parts = new Set(), files = new Set();
    for (const part of guide?.parts || []) for (const file of part.files) {
      // Reading many files must not hold up the windows.
      if (!now.has(file.path)) { now.set(file.path, hashOf(guide.folder, file.path)); if (now.size % 16 === 0) await new Promise(resolve => setImmediate(resolve)); }
      if (now.get(file.path) !== file.hash) { parts.add(part.id); files.add(file.path); }
    }
    return { parts, files: [...files].sort() };
  }
  remove(projectId) { fs.rmSync(this.folder(projectId), { recursive: true, force: true }); }
}
module.exports = { ProjectGuides, parseGuide, projectFile, FORMAT };
