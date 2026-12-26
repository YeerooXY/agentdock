'use strict';
// A project's documentation as the PC, the phone and agents use it: reading and writing it,
// the PDF, and the copy the owner may give to somebody else. Everything stays on this PC.
const fs = require('node:fs'), path = require('node:path');
const { createHash } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { noteParts, documentOf } = require('./project-document.cjs');
const { firstLine } = require('./document-markup.cjs');
const { latexDocument } = require('./document-latex.cjs');
const { findLatex, documentPdf } = require('./document-pdf.cjs');
const { ProjectGuides, parseGuide, projectFile } = require('./project-guide.cjs');
const { DocumentWriter } = require('./document-writer.cjs');
const { evidenceFiles } = require('./knowledge-authoring.cjs');
const LETTER = new Set(['US', 'CA', 'MX', 'PH', 'CO', 'CL', 'VE']), KEEP = 4;

const fileName = (doc, type) => `${(doc.parts.length === 1 ? `${doc.name}, ${doc.parts[0].title}` : `${doc.name} documentation`)
  .replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90).replace(/[. ]+$/, '')}.${type}`;

class ProjectDocuments extends EventEmitter {
  constructor(root, { access, getProjects, getLoop, alerts, print, country = () => '', find = findLatex, make = documentPdf }) {
    super();
    Object.assign(this, { root, access, getProjects, print, country, find, make, epoch: 0, making: new Map(), latex: null });
    this.guides = new ProjectGuides(root);
    this.writer = new DocumentWriter({ getLoop, guides: this.guides, alerts, getName: id => this.getProjects().get(id).name, onChange: () => this.changed() });
  }
  changed() { this.epoch++; this.emit('changed'); }
  snapshot() { return { epoch: this.epoch, writing: this.writer.running() }; }
  project(id) {
    const project = this.getProjects()?.get(id);
    if (!project || project.status === 'archived') throw new Error('Project not found.');
    if (!this.access.enabled(id)) throw new Error('Documentation is off for this project.');
    return project;
  }
  /** What agents noted, with the files each note is about. Notes do not say themselves whether their code changed. */
  async notes(id, appendix) {
    const snapshot = this.access.store.snapshot(id);
    return noteParts(snapshot, { appendix, ...await evidenceFiles(this.access, id, snapshot.entries.filter(entry => !entry.deleted).map(entry => entry.section)) });
  }
  /** Every part there is: the documentation first, then what agents noted for themselves. */
  async parts(id) {
    this.project(id);
    const guide = this.guides.read(id), changes = (await this.guides.changes(guide)).parts;
    const written = (guide?.parts || []).map(part => ({ ...part, changed: changes.has(part.id), files: part.files.map(file => file.path) }));
    return { guide, parts: [...written, ...await this.notes(id, !!guide)] };
  }
  async state(id) {
    const project = this.project(id), { guide, parts } = await this.parts(id), { list, suggested } = this.writer.writers();
    // Automatic keeps the agents' notes current. When that waits for something, the owner sees for what.
    const upkeep = this.access.automatic(id) ? this.access.upkeep?.status(id)?.waitingReason || null : null;
    return { upkeep, written: guide ? { updatedAt: guide.updatedAt, by: guide.writer?.label || '', wish: guide.wish } : null, run: this.writer.run(id), writers: list, suggested,
      folders: project.folders.map((folder, index) => ({ index, label: folder.label || path.basename(folder.path) })),
      parts: parts.map(({ id: part, kind, title, text, changed }) => ({ id: part, kind, title, line: firstLine(text), changed })) };
  }
  async read(id, part) {
    const { parts } = await this.parts(id), found = parts.find(item => item.id === part);
    if (!found) throw new Error('This part is not in the documentation any more.');
    const [printed] = documentOf({ name: '', parts, ids: [part] }).parts;
    return { id: part, title: printed.title, text: printed.text, files: found.files, changed: found.changed, links: parts.filter(item => found.links.includes(item.id)).map(item => ({ id: item.id, title: item.title })) };
  }
  /** The chosen parts as a document. Without a choice it is the documentation, or the agents' notes while nothing else is written. */
  async document(id, { ids, files = true } = {}) {
    if (ids !== undefined && (!Array.isArray(ids) || ids.length > 500 || ids.some(item => typeof item !== 'string'))) throw new Error('Choose parts of the documentation.');
    const { guide, parts } = await this.parts(id);
    return documentOf({ name: this.project(id).name, parts: ids || !guide ? parts : parts.filter(part => part.kind !== 'note'), ids, files: files !== false });
  }
  paper() { return LETTER.has(String(this.country()).toUpperCase()) ? 'Letter' : 'A4'; }
  async source(id, options) {
    const doc = await this.document(id, options);
    return { name: fileName(doc, 'tex'), text: latexDocument(doc, { paper: this.paper() === 'Letter' ? 'letterpaper' : 'a4paper' }) };
  }
  /** Makes the PDF, or finds the one made earlier from the same text. */
  async pdf(id, options) {
    const doc = await this.document(id, options), paper = this.paper();
    this.latex ||= await this.find();
    const key = createHash('sha256').update(JSON.stringify([1, doc, paper, this.latex?.program || ''], (name, value) => name === 'links' ? value.map(part => part.number) : value)).digest('hex').slice(0, 16);
    const folder = path.join(this.guides.folder(id), 'pdf'), target = path.join(folder, key, fileName(doc, 'pdf'));
    if (fs.existsSync(target)) return { file: target, name: path.basename(target) };
    if (!this.making.has(target)) this.making.set(target, this.build(doc, paper, target).finally(() => this.making.delete(target)));
    await this.making.get(target);
    this.tidy(folder, key);
    return { file: target, name: path.basename(target) };
  }
  async build(doc, paper, target) {
    const temp = path.join(this.root, 'task-temp'); fs.mkdirSync(temp, { recursive: true });
    const work = fs.mkdtempSync(path.join(temp, 'document-'));
    try {
      const { pdf } = await this.make(doc, { latex: this.latex, print: this.print, folder: work, paper });
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, pdf);
    } finally { fs.rm(work, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }, () => {}); }
  }
  // A PDF that is open in a viewer cannot be deleted. It goes the next time.
  tidy(folder, current) {
    const older = fs.readdirSync(folder).filter(name => name !== current).map(name => ({ name, at: fs.statSync(path.join(folder, name)).mtimeMs })).sort((a, b) => b.at - a.at).slice(KEEP - 1);
    for (const { name } of older) fs.rm(path.join(folder, name), { recursive: true, force: true }, () => {});
  }
  folder(id, index = 0) {
    const folder = this.project(id).folders[index];
    if (!Number.isInteger(index) || !folder || !fs.existsSync(folder.path)) throw new Error('The project folder is missing. Choose it again on the Projects page.');
    return folder.path;
  }
  async write(id, { folderIndex, accountId, model, wish, update = false } = {}) {
    const guide = this.guides.read(id), folder = update && guide && fs.existsSync(guide.folder) ? guide.folder : this.folder(id, folderIndex);
    const notes = update ? [] : await this.notes(id, false);
    return this.writer.start(id, { folder, accountId, model, wish: wish ?? guide?.wish ?? '', update, notes });
  }
  stop(id) { return this.writer.stop(id); }
  /** An agent in a chat writes parts itself. It keeps what it does not name. */
  fromAgent(id, { text, folderIndex } = {}, writer) {
    const folder = this.folder(id, folderIndex);
    if (this.writer.running().includes(id)) throw new Error('This documentation is being written by another agent. Try again when it is finished.');
    const update = !!this.guides.read(id), answer = parseGuide(text, { update, exists: file => projectFile(folder, file) });
    if (answer.problems.length) throw new Error(`Nothing was saved. ${answer.problems.slice(0, 12).join(' ')}`);
    const guide = this.guides.save(id, { ...answer, folder, update, writer });
    this.changed();
    return { parts: guide.parts.map(part => ({ id: part.id, kind: part.kind, title: part.title })), note: 'Saved. The owner reads it on the project\'s page in Paddock and decides there about a PDF or a copy for others.' };
  }
  remove(id) {
    this.project(id);
    if (this.writer.running().includes(id)) throw new Error('Stop the writing first.');
    this.guides.remove(id); this.changed();
  }
  /** A deleted project takes its documentation and its PDFs with it. */
  async forget(id) {
    if (this.writer.running().includes(id)) await this.writer.stop(id);
    this.guides.remove(id); this.changed();
  }
}
module.exports = { ProjectDocuments };
