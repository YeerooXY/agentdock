'use strict';
// A project's documentation as something to print: which parts it has, their order and their names.
const os = require('node:os');
const { firstLine } = require('./document-markup.cjs');

const GROUPS = [['overview', ''], ['flow', 'How it works'], ['part', 'Parts'], ['goal', 'Goals'], ['note', 'Notes from agents']];
const RANK = Object.fromEntries(GROUPS.map(([kind], index) => [kind, index]));

/** Takes private keys, access tokens and the name of the person's own folder out of a text. */
function privateText(text, home = os.homedir()) {
  let value = String(text ?? '');
  for (const spelling of home ? new Set([home, home.replaceAll('\\', '/')]) : []) value = value.replace(new RegExp(spelling.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '~');
  return value.replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[removed]')
    .replace(/\b(?:sk-[\w-]{16,}|gh[pousr]_\w{16,}|github_pat_\w{16,}|Bearer\s+[\w.~+/-]{16,}=*)/g, '[removed]')
    .replace(/\b(password|api[_-]?key|access[_-]?token|client[_-]?secret)(["']?\s*[:=]\s*)(["'])[^"'\r\n]+\3/gi, '$1$2$3[removed]$3');
}

// The file scan writes its own entries. They list files and have nothing to read.
const written = entry => !entry.deleted && !/^(?:initialize|inventory|area):/.test(entry.section.provenance.reference);
const kindOf = section => section.kind === 'intent' ? 'goal' : section.id.startsWith('sec_overview_') ? 'overview'
  : section.provenance.reference.startsWith('documentation:flow:') ? 'flow' : 'part';
/**
 * The notes agents keep about a project, as parts of a document.
 * @param options.paths Map of source ID to file path
 * @param options.changed Set of note IDs whose code changed since they were written
 * @param options.appendix whether they follow a documentation that was written for people
 */
function noteParts(snapshot, { paths = new Map(), changed = new Set(), appendix = false } = {}) {
  const entries = snapshot.entries.filter(written), linked = new Map(), saved = new Map(), prefix = id => `note:${id}`;
  // The overview names the other notes in the order that makes sense to a reader.
  for (const entry of entries.filter(item => kindOf(item.section) === 'overview')) for (const id of entry.section.flowRefs) if (!linked.has(id)) linked.set(id, linked.size);
  for (const receipt of snapshot.journal) for (const item of receipt.versions) saved.set(item.id, receipt.updatedAt);
  return entries.map(({ id, section }) => ({ id: prefix(id), kind: kindOf(section), order: linked.get(id) ?? Infinity, title: section.title.trim(), text: section.summary, at: saved.get(id) || 0,
    changed: changed.has(id), links: section.flowRefs.map(prefix), files: [...new Set(section.sourceRefs.map(ref => paths.get(ref)).filter(Boolean))].sort() }))
    .sort((a, b) => RANK[a.kind] - RANK[b.kind] || a.order - b.order || a.title.localeCompare(b.title, 'en', { numeric: true }))
    .map(({ order, ...part }) => ({ ...part, kind: appendix && part.kind !== 'goal' ? 'note' : part.kind }));
}

// The title is printed above the text already.
const withoutTitle = (text, title) => text.replace(/^\s*#{1,6}\s+(.+?)\s*#*\s*(?:\n|$)/, (all, heading) => heading.toLowerCase() === title.toLowerCase() ? '' : all).trim();
/**
 * @param options.parts all parts: { id, kind, title, text, at, changed, files, links }
 * @param options.ids the chosen ones, all when left out
 * @param options.files whether to list the code files of each part
 */
function documentOf({ name, parts, ids, files = true }) {
  const chosen = parts.filter(part => !ids || ids.includes(part.id)).sort((a, b) => RANK[a.kind] - RANK[b.kind]);
  if (!chosen.length) throw new Error('Choose at least one part of the documentation.');
  const printed = chosen.map((part, index) => {
    const title = privateText(part.title), text = withoutTitle(privateText(part.text), title);
    return { ...part, number: index + 1, title, text, line: firstLine(text) };
  });
  for (const part of printed) part.links = [...new Set(part.links)].map(id => printed.find(item => item.id === id)).filter(item => item && item !== part);
  return { name: privateText(name).trim() || 'Project', updatedAt: Math.max(...printed.map(part => part.at)), files, parts: printed };
}

/** Files of the document by folder, each with the parts that describe it. */
function folders(parts) {
  const found = new Map();
  for (const part of parts) for (const file of part.files) {
    const cut = file.lastIndexOf('/'), folder = cut < 0 ? '' : file.slice(0, cut), name = file.slice(cut + 1);
    if (!found.has(folder)) found.set(folder, new Map());
    found.get(folder).set(name, [...(found.get(folder).get(name) || []), part]);
  }
  return [...found].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([folder, names]) => ({ folder,
    files: [...names].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([name, list]) => ({ name, parts: list })) }));
}
const dateText = at => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
module.exports = { GROUPS, noteParts, documentOf, folders, dateText, privateText };
