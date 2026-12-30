'use strict';
// What a folder looked like at a moment. Every snapshot is a Git tree, but its index and its files are Paddock's own, so the
// person's repository gets no staged change, no commit and no new object. A folder without Git works the same way, and so
// does one with several repositories in it.
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { withGit } = require('./git-program.cjs');
const { isPrivate } = require('./code-panel.cjs');
const { atomicJsonAsync, readJsonAsync } = require('./storage.cjs');

const MAX_SIZE = 1024 * 1024, MAX_FILES = 2000, MAX_BYTES = 16 * 1024 * 1024, MAX_REPOSITORIES = 80, AT_ONCE = 4, TIMEOUT_MS = 60_000;
// At the start these are only remembered by size and time. The ones that come later are copied, so that a new picture can be shown.
const NO_TEXT = /\.(png|jpe?g|gif|webp|avif|bmp|ico|heic|psd|mp3|m4a|wav|ogg|flac|mp4|mov|mkv|webm|avi|pdf|docx?|xlsx?|pptx?|zip|7z|rar|gz|tgz|xz|tar|jar|apk|aab|exe|dll|so|dylib|lib|pdb|bin|dat|db|sqlite3?|woff2?|ttf|otf|eot|glb|gltf|fbx|blend|pyc|class|o|safetensors|gguf|onnx|npy|npz|pt|pkl|parquet)$/i;
// Only for folders without Git. A repository says by itself what is generated.
const GENERATED = ['node_modules', '__pycache__', '.venv', 'venv', '.dart_tool', '.build', 'build', 'dist', 'release', 'vendor', '.gradle', '.idea', '.next', 'coverage', '.agentdock', '.local', '.deps'];
const SETTINGS = ['core.fsmonitor=false', 'core.splitIndex=false', 'core.untrackedCache=false', 'core.safecrlf=false', 'core.longpaths=true', 'diff.suppressBlankEmpty=false'].flatMap(value => ['-c', value]);
const OTHERS = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name)));
const split = output => output.toString('utf8').split('\0').filter(Boolean);

/** Runs the jobs a few at a time and keeps their order. */
async function each(items, count, work) {
  const results = []; let next = 0;
  await Promise.all(Array.from({ length: Math.min(count, items.length) }, async () => { while (next < items.length) { const index = next++; results[index] = await work(items[index], index); } }));
  return results;
}
const git = (cwd, args, { env = {}, input } = {}) => withGit(() => new Promise((resolve, reject) => {
  const child = execFile('git', [...SETTINGS, ...args], { cwd, env: { ...OTHERS, ...env }, encoding: 'buffer', windowsHide: true, maxBuffer: 64 * 1024 * 1024, timeout: TIMEOUT_MS }, (error, stdout) => error ? reject(error) : resolve(stdout));
  child.stdin.on('error', () => {}); child.stdin.end(input);
}), { folder: cwd });

/** `:mode mode from to M`, its names, and then the lines of each file as `added removed name`, all of it between zero bytes. */
function changed(output) {
  const parts = output.toString('utf8').split('\0'), files = new Map(); let at = 0;
  for (; parts[at]?.startsWith(':'); at++) {
    const [, , from, to, how] = parts[at].split(' '), was = parts[++at], name = /^[RC]/.test(how) ? parts[++at] : was;
    files.set(name, { name, kind: { A: 'added', D: 'removed', R: 'renamed', C: 'added' }[how[0]] || 'changed', ...(how[0] === 'R' ? { was } : {}), from, to });
  }
  for (; parts[at]; at++) {
    const [, added, removed, name] = /^(\S+)\t(\S+)\t([^]*)$/.exec(parts[at]) || [], file = files.get(name || (at += 2, parts[at]));
    if (file) Object.assign(file, added === '-' ? { binary: true } : { added: Number(added), removed: Number(removed) });
  }
  return [...files.values()];
}

class FolderHistory {
  /** `store` is the folder for the copies, `cwd` the one that is watched. */
  constructor(store, cwd) { Object.assign(this, { store, cwd, file: path.join(store, 'history.json'), parts: null, jobs: Promise.resolve() }); }
  /** The repositories in the folder, also after a restart of Paddock. */
  known() { return this.loading ||= readJsonAsync(this.file, [], { recoverCorrupt: true }).then(parts => this.parts = parts); }
  /** Two snapshots at once would share an index. */
  alone(work) { const job = this.jobs.then(work); this.jobs = job.catch(() => {}); return job; }
  git(part, args, input) {
    const own = path.join(this.store, String(part.id));
    return git(part.top, ['-c', `core.hooksPath=${own}`, ...(part.objects ? [] : ['-c', 'core.autocrlf=false']), ...args], { input, env: part.objects ? { GIT_INDEX_FILE: path.join(own, 'index'), GIT_OBJECT_DIRECTORY: path.join(own, 'objects'), GIT_ALTERNATE_OBJECT_DIRECTORIES: part.objects } : { GIT_DIR: path.join(own, 'git'), GIT_WORK_TREE: part.top } });
  }
  /** One repository, or the folder around it when there is none. `under` is the place of its files in the watched folder. */
  async part(folder, under) {
    const id = this.parts.length, own = path.join(this.store, String(id)), part = { id, under, top: folder };
    this.parts.push(part);
    await fs.mkdir(path.join(own, 'objects'), { recursive: true });
    let found = await git(folder, ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-path', 'index', '--git-path', 'objects']).then(output => output.toString('utf8').trim().split(/\r?\n/), error => { if (error.code === 'PADDOCK_GIT_MISSING') throw error; return null; });
    // A folder that the repository around it leaves out has no history there.
    if (found && await git(folder, ['check-ignore', '-q', '.']).then(() => true, () => false)) found = null;
    if (found) {
      Object.assign(part, { top: found[0], objects: found[2] });
      // With the index of the person nothing has to be read again that Git knows already.
      await fs.copyFile(found[1], path.join(own, 'index')).catch(() => {});
    } else {
      await git(folder, ['init', '--quiet', '--bare', '--template=', path.join(own, 'git')]);
      await fs.mkdir(path.join(own, 'git', 'info'), { recursive: true });
      await fs.writeFile(path.join(own, 'git', 'info', 'exclude'), GENERATED.map(name => `${name}/\n`).join(''));
    }
    part.empty = (await this.git(part, ['mktree'], '')).toString('utf8').trim();
    return part;
  }
  /** What the folder looks like now, one tree for each repository in it. */
  take() {
    return this.alone(async () => {
      if (!(await this.known()).length) await this.part(this.cwd, '');
      const mark = [], known = this.parts.length;
      for (let from = 0; from < this.parts.length;) {
        const some = this.parts.slice(from); from = this.parts.length;
        mark.push(...await each(some, AT_ONCE, part => this.snapshot(part)));
      }
      if (known !== this.parts.length || this.changed) { await atomicJsonAsync(this.file, this.parts); this.changed = false; }
      return mark;
    });
  }
  async snapshot(part) {
    if (!await fs.stat(part.top).then(info => info.isDirectory(), () => false)) { if (!part.under) throw Object.assign(new Error('The folder is gone.'), { code: 'ENOENT' }); return { tree: part.empty, gone: true }; }
    const listed = new Map(split(await this.git(part, ['ls-files', '-z', '-t', '-m', '-d', '-o', '--exclude-standard'])).map(line => [line.slice(2), line[0]]));
    for (const name of listed.keys()) if (name.endsWith('/')) { listed.delete(name); await this.nested(part, name); }
    const first = !part.left, before = part.left || {}; for (const name of Object.keys(before)) if (!listed.has(name)) listed.set(name, '?');
    const left = {}, names = [], copies = [];
    await each([...listed], 100, async ([name, tag]) => {
      const info = await fs.lstat(path.join(part.top, name)).catch(() => null);
      if (!info) { if (tag !== '?') names.push(name); return; }
      if (!info.isFile()) return;
      const stamp = `${tag === '?' ? '?' : ''}${info.size}:${Math.round(info.mtimeMs)}`;
      // What was not copied at the start has nothing to compare with later.
      if (isPrivate(name) || info.size > MAX_SIZE || name in before || first && NO_TEXT.test(name)) left[name] = stamp; else copies.push({ name, stamp, size: info.size, at: info.mtimeMs });
    });
    // In a folder with too many files the ones of the last days matter most.
    copies.sort((a, b) => b.at - a.at); let bytes = 0;
    for (const { name, stamp, size } of copies) if (names.length < MAX_FILES && (bytes += size) < MAX_BYTES) names.push(name); else left[name] = stamp;
    for (const name of await this.copy(part, names)) { const known = copies.find(item => item.name === name); if (known) left[name] = known.stamp; }
    if (names.length || !part.tree) { part.tree = (await this.git(part, ['write-tree'])).toString('utf8').trim(); this.changed = true; }
    if (first) { part.left = left; this.changed = true; }
    const news = Object.fromEntries([...new Set([...Object.keys(left), ...Object.keys(part.left)])].filter(name => left[name] !== part.left[name]).map(name => [name, left[name] || null]));
    return { tree: part.tree, ...(Object.keys(news).length ? { left: news } : {}) };
  }
  /** Copies files into the own index. One that cannot be read must not keep the others out, so they are tried in halves. */
  async copy(part, names) {
    if (!names.length) return [];
    // Without line endings to convert, all files go into one pack, which is ten times as fast as a file for each.
    try { await this.git(part, [...(part.objects ? [] : ['-c', 'core.bigFileThreshold=1']), 'update-index', '-z', '--add', '--remove', '--replace', '--stdin'], `${names.join('\0')}\0`); return []; }
    catch (error) {
      if (error.code === 'PADDOCK_GIT_MISSING' || error.killed) throw error;
      if (names.length === 1) return names;
      const half = names.length >> 1; return [...await this.copy(part, names.slice(0, half)), ...await this.copy(part, names.slice(half))];
    }
  }
  /** A repository inside this one keeps its files for itself, also one that the agent has just made. */
  async nested(part, name) {
    const under = `${part.under}${name}`;
    if (this.parts.length >= MAX_REPOSITORIES || this.parts.some(item => item.under === under)) return;
    await this.part(path.join(part.top, name), under);
  }

  /** The files that differ between two snapshots, with their lines. */
  async compare(from, to) {
    await this.known();
    const found = await each(this.parts.filter(part => (from[part.id]?.tree || part.empty) !== (to[part.id]?.tree || part.empty) || from[part.id]?.left || to[part.id]?.left), AT_ONCE, async part => {
      const a = from[part.id] || { tree: part.empty }, b = to[part.id] || { tree: part.empty };
      // A repository that is gone took the older versions of its files with it.
      if (b.gone) return a.gone ? [] : [{ file: part.under, kind: 'removed', why: 'folder', part: part.id }];
      const files = a.tree === b.tree ? [] : changed(await this.git(part, ['diff-tree', '-r', '-z', '-M', '--raw', '--numstat', '--no-abbrev', a.tree, b.tree])), names = new Set(files.map(file => file.name));
      const stamp = (mark, name) => mark.left && name in mark.left ? mark.left[name] : part.left?.[name];
      for (const name of Object.keys({ ...a.left, ...b.left })) {
        const was = stamp(a, name), is = stamp(b, name);
        if (was !== is && is !== undefined && !names.has(name)) files.push({ name, kind: is === null ? 'removed' : !was && is.startsWith('?') ? 'added' : 'changed', why: isPrivate(name) ? 'private' : 'large' });
      }
      return files.map(({ name, was, ...file }) => ({ file: part.under + name, ...(was ? { was: part.under + was } : {}), ...file, part: part.id }));
    });
    return found.flat().sort((a, b) => a.file < b.file ? -1 : 1);
  }
  /** One side of a changed file. */
  async read({ part, from, to }, side) { const id = side === 'from' ? from : to; return !id || /^0+$/.test(id) ? null : this.git(this.parts[part], ['cat-file', 'blob', id]); }
  /** The lines that differ, with some lines around each place. */
  async patch({ part, from, to }, around = 3) {
    const empty = async () => (await this.git(this.parts[part], ['hash-object', '-w', '--stdin'], '')).toString('utf8').trim(), [a, b] = await Promise.all([from, to].map(id => /^0+$/.test(id) ? empty() : id));
    return (await this.git(this.parts[part], ['diff', '--no-color', '--no-ext-diff', '--no-textconv', `-U${around}`, a, b])).toString('utf8');
  }
}
module.exports = { FolderHistory };
