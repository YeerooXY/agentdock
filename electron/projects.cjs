'use strict';
const fs = require('node:fs'), path = require('node:path'), { randomUUID } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { readJson, atomicJson } = require('./storage.cjs');
const { normalizeKnowledgeMode } = require('./knowledge-policy.cjs');
const { projectPalette, normalizedColor, openProjectStatus, unusedProjectColor, compareProjects } = require('./project-palette.mjs');
const pngPrefix = 'data:image/png;base64,';
function projectPicture(value) {
  if (value === '') return '';
  if (typeof value !== 'string' || value.length > 100_000 || !value.startsWith(pngPrefix)) throw new Error('Choose a valid project picture.');
  const encoded = value.slice(pngPrefix.length);
  const png = Buffer.from(encoded, 'base64');
  if (png.length < 33 || png.toString('base64') !== encoded ||
    png.toString('hex', 0, 16) !== '89504e470d0a1a0a0000000d49484452' ||
    png.readUInt32BE(16) !== 128 || png.readUInt32BE(20) !== 128) throw new Error('Choose a valid project picture.');
  return value;
}
// The image behind a project's row on the phone: a JPEG of exactly 960 x 180.
const jpegPrefix = 'data:image/jpeg;base64,';
function jpegSize(bytes) {
  for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff;) {
    const marker = bytes[at + 1];
    if (marker >= 0xc0 && marker <= 0xc2) return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)];
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  return [];
}
function projectBanner(value) {
  if (value === '') return '';
  if (typeof value !== 'string' || value.length > 60_000 || !value.startsWith(jpegPrefix)) throw new Error('Choose a valid row image.');
  const encoded = value.slice(jpegPrefix.length), jpeg = Buffer.from(encoded, 'base64'), [width, height] = jpegSize(jpeg);
  if (jpeg.toString('base64') !== encoded || jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || width !== 960 || height !== 180) throw new Error('Choose a valid row image.');
  return value;
}
function projectColor(color, id) {
  const saved = normalizedColor(color);
  if (saved) return saved;
  const index = [...String(id || '')].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0);
  // Keep the original display fallback for records outside the color migration.
  return projectPalette[index % 6][1];
}
const text = (value, max, label) => {
  if (typeof value !== 'string' || value.length > max || value.includes('\0')) throw new Error(`${label} is too long or invalid.`);
  return value.trim();
};
function folder(value) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || !fs.existsSync(value) || !fs.statSync(value).isDirectory()) throw new Error('Choose an existing project folder.');
  return path.resolve(value);
}
class Projects extends EventEmitter {
  constructor(root) {
    super(); this.file = path.join(root, 'projects.json'); this.items = readJson(this.file, []);
    if (this.items.some(project => !project.colorMigrated)) this.migrateColors();
  }
  migrateColors() {
    const open = this.items.filter(openProjectStatus).sort(compareProjects);
    const used = new Set(open.map(project => normalizedColor(project.color)).filter(Boolean));
    const seen = new Set(open.filter(project => project.colorMigrated).map(project => normalizedColor(project.color)));
    const replacements = new Map();
    for (const project of open) {
      if (project.colorMigrated) continue;
      const current = normalizedColor(project.color);
      if (!current || seen.has(current)) {
        const color = unusedProjectColor(used);
        used.add(color);
        replacements.set(project.id, color);
      } else seen.add(current);
    }
    this.commit(this.items.map(project => project.colorMigrated ? project : {
      ...project, colorMigrated: true, ...(replacements.has(project.id) ? { color: replacements.get(project.id) } : {})
    }));
  }
  list({ pictures = false, banners = false } = {}) { return this.items.map(item => this.brief(item.id, { picture: pictures, banner: banners })).sort(compareProjects); }
  get(id) { return this.items.find(x => x.id === id); }
  forFolder(folderPath) {
    if (!folderPath) return null;
    const key = value => { const resolved = path.resolve(value); return process.platform === 'win32' ? resolved.toLowerCase() : resolved; };
    const target = key(folderPath), matches = this.items.flatMap(p => p.folders.map(f => ({ p, folder: key(f.path) }))).filter(x => target === x.folder || target.startsWith(x.folder.endsWith(path.sep) ? x.folder : x.folder + path.sep)).sort((a, b) => b.folder.length - a.folder.length);
    if (!matches.length || matches.some(x => x.folder.length === matches[0].folder.length && x.p.id !== matches[0].p.id)) return null;
    return matches[0].p;
  }
  commit(items) { atomicJson(this.file, items); this.items = items; this.emit('changed'); }
  markOpened(id) {
    const project = this.get(id);
    if (project) this.commit([{ ...project, lastOpenedAt: Date.now() }, ...this.items.filter(item => item !== project)]);
  }
  star(id, starred) {
    const project = this.get(id); if (!project) throw new Error('Project not found.');
    if (typeof starred !== 'boolean') throw new Error('Choose whether the project is a favourite.');
    this.commit(this.items.map(item => item === project ? { ...item, starred } : item));
  }
  /** Pictures change from the phone without moving the project in the list. */
  look(id, { picture, banner }) {
    const project = this.get(id); if (!project) throw new Error('Project not found.');
    const next = { ...project };
    if (picture !== undefined) next.picture = projectPicture(picture);
    if (banner !== undefined) next.banner = projectBanner(banner);
    for (const key of ['picture', 'banner']) if (!next[key]) delete next[key];
    this.commit(this.items.map(item => item === project ? next : item));
  }
  save(raw) {
    const before = raw.id ? this.get(raw.id) : null;
    if (raw.id && !before) throw new Error('Project not found.');
    const name = text(raw.name, 64, 'Name'); if (!name) throw new Error('Give the project a name.');
    if (raw.color !== undefined && !normalizedColor(raw.color)) throw new Error('Choose a valid project color.');
    if (!['planning', 'active', 'paused', 'complete', 'archived'].includes(raw.status || 'active')) throw new Error('Choose a project status.');
    if (!Array.isArray(raw.folders) || raw.folders.length < 1 || raw.folders.length > 20) throw new Error('Add 1 to 20 project folders.');
    const folders = raw.folders.map(x => ({ label: text(x.label || '', 64, 'Folder label'), path: folder(x.path) }));
    const item = { ...before, id: before?.id || randomUUID(), name, category: text(raw.category || '', 60, 'Category'), status: raw.status || 'active', folders, createdAt: before?.createdAt || Date.now(), updatedAt: Date.now() };
    item.knowledgeMode = before?.knowledgeMode || 'inherit';
    item.colorMigrated = true;
    item.color = normalizedColor(raw.color ?? before?.color) || unusedProjectColor(new Set(this.items.filter(openProjectStatus).map(project => normalizedColor(project.color))));
    if (raw.picture !== undefined) {
      const picture = projectPicture(raw.picture);
      if (picture) item.picture = picture;
      else delete item.picture;
    }
    return this.store(item);
  }
  store(item) {
    this.commit([item, ...this.items.filter(x => x.id !== item.id)]);
    return this.list().find(x => x.id === item.id);
  }
  folderPath(id, index = 0) {
    const p = this.get(id); if (!p) throw new Error('Project not found.');
    if (!Number.isInteger(index) || !p.folders[index]) throw new Error('Project folder not found.');
    return folder(p.folders[index].path);
  }
  setKnowledgeMode(id, value) {
    const project = this.get(id); if (!project) throw new Error('Project not found.');
    const mode = normalizeKnowledgeMode(value, { project: true });
    return this.store({ ...project, knowledgeMode: mode, updatedAt: Date.now() });
  }
  remove(id) { if (!this.get(id)) throw new Error('Project not found.'); this.commit(this.items.filter(x => x.id !== id)); }
  brief(id, { picture = false, banner = false } = {}) {
    const item = this.get(id); if (!item) return null;
    return { id: item.id, name: item.name, category: item.category || '', color: projectColor(item.color, item.id), status: item.status || 'active',
      folders: item.folders, knowledgeMode: item.knowledgeMode || 'inherit', createdAt: item.createdAt, updatedAt: item.updatedAt,
      ...(item.starred ? { starred: true } : {}),
      ...(item.lastOpenedAt != null ? { lastOpenedAt: item.lastOpenedAt } : {}),
      ...(picture && item.picture ? { picture: item.picture } : {}),
      ...(banner && item.banner ? { banner: item.banner } : {}) };
  }
  launch(raw) {
    if (!raw?.projectId) return { ...raw, projectId: null };
    const item = this.get(raw.projectId); if (!item) throw new Error('Project not found. Choose it again.');
    const nameMode = raw.nameMode || (raw.name?.trim() && raw.name.trim() !== item.name ? 'custom' : 'project');
    return { ...raw, projectId: item.id, nameMode, name: nameMode === 'project' ? item.name : raw.name?.trim() || item.name, cwd: folder(raw.cwd || item.folders[0].path) };
  }
  chatSummary(session) {
    if (!session) return '';
    const p = this.get(session.projectId);
    const binding = { projectId: p?.id || null, projectName: p?.name || null, chatTitle: session.name || '', launchDirectory: session.cwd || '' };
    return '\n\n## Current chat binding\n' + JSON.stringify(binding, null, 2) + '\n' + (p
      ? 'This is the project explicitly linked to this chat. Use its ID and project context, even when the chat has a custom title. If a request points to a different project, ask the user to change the link before project-specific work. An earlier chat message or title does not override the current binding.\n'
      : 'No saved project is linked. Use the launch directory and explicit user instructions; do not infer a project from the chat title.\n');
  }
  summary(id) {
    const p = this.get(id); if (!p) return '';
    return '\n\n## Current project\n' + JSON.stringify(this.brief(id), null, 2);
  }
}
module.exports = { Projects };
