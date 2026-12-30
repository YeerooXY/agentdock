'use strict';
// The files that a run of "Keep going" changed, like a history in Git: Paddock keeps what the folder looks like before the
// first round and after each one, and compares any two of them. While a round goes on, the folder of this moment is the end.
const fs = require('node:fs/promises');
const path = require('node:path');
const { FolderHistory } = require('./folder-history.cjs');
const { atomicJsonAsync, readJsonAsync } = require('./storage.cjs');

// What goes to the phone: files, lines, characters in a line and in all of them. A view on the PC gets up to LONG of a text.
const SHOWN = 500, LINES = 3000, WIDE = 2000, WHOLE = 500_000, LONG = 1024 * 1024;
const PICTURES = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', webp: 'webp' };
const RUNS = new Set(['working', 'checking', 'waiting']);
const stamp = ({ from = '', to = '' }) => `${from}${to}`.slice(0, 80);
const total = files => ({ files: files.length, added: files.reduce((sum, file) => sum + (file.added || 0), 0), removed: files.reduce((sum, file) => sum + (file.removed || 0), 0) });
const reason = error => error?.code === 'PADDOCK_GIT_MISSING' ? error.message : error?.killed ? 'This folder has too many files to compare.' : 'Paddock could not read the files of this folder.';
const within = (root, folder) => { const way = path.relative(root, folder); return !way || !way.startsWith('..') && !path.isAbsolute(way); };

class GoalChanges {
  /** `cover` hides saved keys in a text, and returns null when the text holds one of its own. */
  constructor(goals, { root, cover = text => text } = {}) { Object.assign(this, { goals, cover, folder: path.join(root, 'goal-changes'), runs: new Map() }); }
  run(goal) {
    if (!this.runs.has(goal.id)) { const store = path.join(this.folder, goal.id); this.runs.set(goal.id, { store, history: new FolderHistory(store, goal.cwd), marks: null, listed: new Map(), problem: '' }); }
    return this.runs.get(goal.id);
  }
  async marks(run) { return run.marks ||= await readJsonAsync(path.join(run.store, 'marks.json'), [], { recoverCorrupt: true }); }

  /** Keeps the folder of this moment: 0 before the first round, the number of a round at its end, and nothing after a
   *  pause, because what the person changed in it belongs to no round. The work goes on when this fails. */
  async mark(goal, round = null) {
    const run = this.run(goal), point = round && goal.now || undefined;
    try {
      const trees = await run.history.take(), marks = await this.marks(run), mark = { at: this.goals.now(), round, trees, ...(point ? { point } : {}) };
      if (round === 0) marks.length = 0; else if (round && marks.at(-1)?.round === round) marks.pop();
      marks.push(mark); run.problem = '';
      await atomicJsonAsync(path.join(run.store, 'marks.json'), marks);
      if (marks.length > 1) this.count(goal, await run.history.compare(marks[0].trees, trees));
    } catch (error) { run.problem = reason(error); }
  }
  /** After a pause: the end of the round before it, when nothing has kept that yet, and the start of the next one. */
  async goOn(goal) {
    const marks = await this.marks(this.run(goal)).catch(() => []);
    if (!marks.length) return;
    if (goal.round && !marks.some(mark => mark.round === goal.round)) await this.mark(goal, goal.round);
    await this.mark(goal);
  }
  count(goal, files) { const now = total(files), { changes } = goal; if (!changes || Object.keys(now).some(key => now[key] !== changes[key])) this.goals.update(goal, { changes: now }); }

  /** Everything between two moments of the run, or of one round. */
  async span(goal, round) {
    const run = this.run(goal); let marks = await this.marks(run), now = null;
    if (!marks.length) throw new Error(run.problem || 'This began before Paddock kept the files of a run, so there is nothing to compare.');
    // Closing Paddock can end a round without its last look at the folder.
    if (!RUNS.has(goal.state) && goal.round && !marks.some(mark => mark.round === goal.round)) await this.mark(goal, goal.round);
    if (RUNS.has(goal.state)) { now = { at: this.goals.now(), round: goal.round, trees: await run.history.take(), ...(goal.now ? { point: goal.now } : {}) }; marks = [...marks.filter(mark => mark.round !== goal.round), now]; }
    const rounds = marks.flatMap((mark, index) => mark.round && index ? [{ round: mark.round, from: marks[index - 1].at, until: mark === now ? null : mark.at, ...(mark.point ? { point: mark.point } : {}) }] : []).reverse();
    const end = round ? marks.findIndex(mark => mark.round === round) : marks.length - 1;
    if (end < 0) throw new Error('This round is not there any more.');
    return { run, rounds, files: await run.history.compare(marks[round ? end - 1 : 0].trees, marks[end].trees) };
  }
  async list({ id, round = null } = {}) {
    const goal = this.goals.get(id);
    try {
      const { run, rounds, files } = await this.span(goal, round);
      run.listed.set(round, files); if (!round) this.count(goal, files);
      const shown = files.slice(0, SHOWN).map(({ part, from, to, ...file }) => ({ ...file, stamp: stamp({ from, to }) }));
      return { round, rounds, files: shown, more: files.length - shown.length, total: total(files), shared: this.shared(goal) };
    } catch (error) { throw error.cmd || error.code ? new Error(reason(error)) : error; }
  }
  /** Whether another console got work in the same folder meanwhile. Nobody can tell its changes from the ones of this run. */
  shared(goal) {
    return [...this.goals.getSessions().items.values()].some(item => (item.consoleKey || item.id) !== goal.consoleKey && !item.kind && !item.remote && typeof item.cwd === 'string' && item.lastInputAt > goal.startedAt && (within(goal.cwd, item.cwd) || within(item.cwd, goal.cwd)));
  }

  /** One file of the last list: its lines as Git writes them, or with `whole` both texts for a view that compares by itself. */
  async file({ id, file, round = null, whole = false } = {}) {
    const goal = this.goals.get(id), run = this.run(goal);
    if (!run.listed.has(round)) await this.list({ id, round });
    const found = run.listed.get(round).find(item => item.file === file); if (!found) throw new Error('This file is the same again.');
    const { part, from, to, ...about } = found, shown = { ...about, stamp: stamp(found) }, type = PICTURES[/\.(\w+)$/.exec(file)?.[1].toLowerCase()];
    if (found.why) return shown;
    try {
      const sides = async () => await Promise.all(['from', 'to'].map(side => run.history.read(found, side)));
      if (type) { const [before, after] = (await sides()).map(data => data && `data:image/${type};base64,${data.toString('base64')}`); return { ...shown, before, after, picture: true }; }
      if (found.binary) return { ...shown, why: 'binary' };
      if (whole) {
        const texts = (await sides()).map(data => data?.toString('utf8') ?? ''), [before, after] = texts.map(text => this.cover(text));
        if (before === null || after === null) return { ...shown, why: 'private' }; if (texts.some(text => text.length > LONG)) return { ...shown, why: 'large' };
        // Where the lines differ, as Git counts them: from which line and how many, before and after.
        const places = (await run.history.patch(found, 0)).matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm);
        return { ...shown, before, after, places: [...places].map(place => place.slice(1).map(value => Number(value ?? 1))) };
      }
      const patch = await run.history.patch(found), lines = this.cover(patch.slice(Math.max(0, patch.indexOf('\n@@') + 1)));
      if (lines === null) return { ...shown, why: 'private' };
      const all = lines.split(/\r?\n/).filter(line => line && !line.startsWith('\\')), some = []; let size = 0;
      for (const line of all) { if (some.length === LINES || (size += Math.min(line.length, WIDE)) > WHOLE) break; some.push(line.length > WIDE ? `${line.slice(0, WIDE)}…` : line); }
      return { ...shown, lines: some, more: all.length - some.length };
    } catch (error) { throw new Error(reason(error)); }
  }

  /** The copies go with the run they belong to. */
  async drop(goal) { const run = this.runs.get(goal.id); this.runs.delete(goal.id); await run?.history.jobs; await fs.rm(path.join(this.folder, goal.id), { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).catch(() => {}); }
  /** Copies of runs that are gone, for example because Paddock was closed while it removed them. */
  async clear() {
    const kept = new Set(this.goals.items.map(goal => goal.id));
    for (const name of await fs.readdir(this.folder).catch(() => [])) if (/^[a-f0-9-]{36}$/.test(name) && !kept.has(name)) await fs.rm(path.join(this.folder, name), { recursive: true, force: true }).catch(() => {});
  }
}
module.exports = { GoalChanges };
