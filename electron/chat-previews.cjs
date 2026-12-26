'use strict';
// Pictures and ideas an agent shows in its chat. Several items are a choice: the owner picks one on
// the PC or the phone, and the pick reaches the agent as the next message in that console.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { atomicJson, readJson } = require('./storage.cjs');
const { imageType } = require('./image-generation.cjs');
const { inside, viewable } = require('./results.cjs');
const { readScreen, menuOpen } = require('./terminal-screen.cjs');

const MAX_ITEMS = 6, KEEP = 100, KEEP_PER_CHAT = 12, KEEP_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_BYTES = 20 * 1024 * 1024;
const pages = new Set(['.html', '.htm', '.svg']);
const letter = index => String.fromCharCode(65 + index);
// Titles and notes are typed back into a terminal, so control characters never survive.
const line = (value, max) => String(value ?? '').replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, max);
const prose = (value, max) => String(value ?? '').replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '').trim().slice(0, max);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

class ChatPreviews extends EventEmitter {
  constructor(root, { results, getSessions, getProject = () => null, alerts, drawPage = null, pause = wait } = {}) {
    super();
    this.file = path.join(root, 'chat-previews.json'); this.root = root;
    this.results = results; this.getSessions = getSessions; this.getProject = getProject; this.alerts = alerts;
    this.drawPage = drawPage; this.pause = pause; this.sending = new Set();
    const saved = readJson(this.file, [], { recoverCorrupt: true });
    this.sets = Array.isArray(saved) ? saved.filter(set => set?.id && set.consoleKey && Array.isArray(set.items)) : [];
  }
  save(next) { atomicJson(this.file, next); this.sets = next; this.emit('changed'); }
  update(id, fields) { this.save(this.sets.map(set => set.id === id ? { ...set, ...fields } : set)); }
  session(consoleKey) {
    return [...(this.getSessions?.()?.items.values() || [])].find(item => (item.consoleKey || item.id) === consoleKey && item.alive && !item.dismissed && !item.kind && !item.taskId) || null;
  }
  // Newest first. Only chats that are open now; earlier ones come back with their chat.
  list(limit = KEEP_PER_CHAT) {
    const open = new Set([...(this.getSessions?.()?.items.values() || [])].filter(item => !item.dismissed).map(item => item.consoleKey || item.id));
    const count = new Map();
    return this.sets.filter(set => {
      if (!open.has(set.consoleKey)) return false;
      const used = count.get(set.consoleKey) || 0; count.set(set.consoleKey, used + 1);
      return used < limit;
    });
  }
  // An open choice sent its own alert; the end of the same turn needs no second one.
  announced(session) { return session.state === 'ready' && this.sets.some(set => set.consoleKey === (session.consoleKey || session.id) && set.choice && set.state === 'open'); }

  async add(args, session, context) {
    if (!session?.consoleKey || session.taskId || session.kind || !session.terminal) throw new Error('Previews appear in an agent console. Open one in Paddock first.');
    const question = line(args.question, 300), raw = Array.isArray(args.items) ? args.items : [];
    if (!question) throw new Error('Add the question or a short title for the preview.');
    if (!raw.length || raw.length > MAX_ITEMS) throw new Error(`Show one to ${MAX_ITEMS} items.`);
    const id = crypto.randomUUID(), choice = raw.length > 1 && args.choice !== false;
    // Read every picture first, so a wrong path leaves nothing behind.
    const ready = [];
    for (const [index, item] of raw.entries()) {
      const title = line(item?.title, 80), text = prose(item?.text, 1500);
      if (!title) throw new Error(`Item ${letter(index)} needs a title.`);
      const picture = item.file || item.resultId ? await this.picture(item, session) : null;
      if (!picture && !text) throw new Error(`Item ${letter(index)} needs a picture file or a text.`);
      ready.push({ title, text, picture });
    }
    const items = [], stored = [];
    try {
      for (const [index, { title, text, picture }] of ready.entries()) {
        let resultId = picture?.resultId || null;
        if (picture?.buffer) {
          resultId = this.results.add({ buffer: picture.buffer, ext: picture.ext, title: choice ? `${letter(index)}. ${title}` : title, kind: 'preview', groupId: id },
            { project: context.project, projectId: context.projectId, sessionId: context.sessionId, consoleKey: session.consoleKey, consoleName: context.consoleName, trusted: true }).id;
          stored.push(resultId);
        }
        items.push({ title, ...(text ? { text } : {}), ...(resultId ? { image: resultId, ...(picture.ratio ? { ratio: picture.ratio } : {}) } : {}) });
      }
    } catch (error) { await this.results.remove(stored).catch(() => {}); throw error; }
    // A newer preview replaces the open one of the same chat.
    const set = { id, consoleKey: session.consoleKey, question, choice, items, own: stored, at: Date.now(), state: 'open', chosen: null };
    this.save([set, ...this.sets.map(old => old.consoleKey === set.consoleKey && old.state === 'open' ? { ...old, state: 'closed' } : old)]);
    await this.trim();
    if (choice) this.alerts?.send({ key: `preview:${id}`, title: `${session.name} needs your choice`, message: question, sessionId: session.id, kind: 'question' });
    return { id, shown: true, pictures: items.map(item => item.image ? this.results.path(item.image) : null),
      next: choice ? 'End your turn now. The owner picks on the PC or phone and the pick arrives as the next message.' : 'The owner sees it in this chat.' };
  }
  async picture(item, session) {
    if (item.resultId) {
      const found = this.results.list().find(result => result.id === item.resultId);
      if (!found?.image || !viewable(found)) throw new Error('This saved picture was not found.');
      return { resultId: found.id, ratio: this.results.ratio(found.id) };
    }
    let file = String(item.file);
    const mounted = process.platform === 'win32' && /^\/mnt\/([a-z])\/(.+)$/i.exec(file);
    if (mounted) file = `${mounted[1]}:\\${mounted[2].replaceAll('/', '\\')}`;
    if (!path.isAbsolute(file)) file = path.join(session.cwd, file);
    const name = path.basename(file);
    let source; try { source = fs.realpathSync(file); } catch { throw new Error(`"${name}" was not found. Use the full path of a saved file.`); }
    if (!this.folders(session).some(folder => inside(folder, source))) throw new Error(`Save "${name}" in this project's folder first, then show it.`);
    const stat = fs.statSync(source);
    if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error(`"${name}" is larger than 20 MB. Save a smaller version.`);
    if (pages.has(path.extname(source).toLowerCase())) {
      if (!this.drawPage) throw new Error('Paddock cannot draw pages here. Save a PNG picture instead.');
      const drawn = await this.drawPage(source, { width: item.width });
      return { buffer: drawn, ext: '.png', ratio: this.results.ratio(drawn) };
    }
    const buffer = fs.readFileSync(source);
    let ext; try { ext = imageType(buffer).ext; } catch { throw new Error(`"${name}" is not a PNG, JPEG, SVG or HTML file.`); }
    const ratio = this.results.ratio(buffer);
    if (ratio === null) throw new Error(`"${name}" could not be read. Save it as PNG or JPEG.`);
    return { buffer, ext, ratio };
  }
  // The project, the agent's own temporary folders and the folder Codex saves generated pictures in.
  folders(session) {
    const project = session.projectId ? this.getProject(session.projectId) : null;
    return [session.cwd, ...(project?.folders || []).map(folder => folder.path), path.join(this.root, 'sessions'), os.tmpdir(),
      session.accountConfigDir && path.join(session.accountConfigDir, 'generated_images')]
      .flatMap(folder => { try { return folder ? [fs.realpathSync(folder)] : []; } catch { return []; } });
  }
  async trim() {
    const count = new Map(), now = Date.now(), keep = [], drop = [];
    for (const set of this.sets) {
      const used = count.get(set.consoleKey) || 0; count.set(set.consoleKey, used + 1);
      (keep.length < KEEP && used < KEEP_PER_CHAT && now - set.at < KEEP_MS ? keep : drop).push(set);
    }
    if (!drop.length) return;
    this.save(keep);
    await this.results.remove(drop.flatMap(set => set.own || [])).catch(() => {});
  }

  close({ id } = {}) {
    const set = this.sets.find(item => item.id === id);
    if (set?.state === 'open') this.update(id, { state: 'closed' });
  }
  // The owner wrote to this chat, so its open preview is answered or out of date.
  answered(consoleKey) {
    if (this.sets.some(set => set.consoleKey === consoleKey && set.state === 'open') && !this.sending.has(consoleKey)) {
      this.save(this.sets.map(set => set.consoleKey === consoleKey && set.state === 'open' ? { ...set, state: 'closed' } : set));
    }
  }
  // item is the position of the pick, or null for "none of these".
  async choose({ id, item = null, note = '' } = {}) {
    const set = this.sets.find(entry => entry.id === id);
    if (!set?.choice) throw new Error('This choice is no longer available. Ask the agent to show it again.');
    if (item !== null && !set.items[item]) throw new Error('Choose one of the shown items.');
    if (this.sending.has(set.consoleKey)) throw new Error('A choice is being sent to this chat.');
    const extra = line(note, 1000);
    const text = `${item === null ? 'None of these.' : `I choose ${letter(item)}, "${set.items[item].title}".`}${extra ? ` ${extra}` : ''}`;
    this.sending.add(set.consoleKey);
    try { await this.type(set.consoleKey, text); this.update(id, { state: 'chosen', chosen: item }); }
    finally { this.sending.delete(set.consoleKey); }
    return { sent: text };
  }
  async type(consoleKey, text) {
    const session = this.session(consoleKey), sessions = this.getSessions();
    if (!session) throw new Error('This chat is closed. Open it again, then choose.');
    if (session.switching) throw new Error('Wait until the account change in this chat is finished.');
    const screen = await readScreen(session);
    if (menuOpen(screen.text)) throw new Error('Answer the open question in this chat first, then choose.');
    const launchId = session.launchId;
    sessions.acknowledge(session.id);
    sessions.write(session.id, screen.bracketedPaste ? `\x1b[200~${text}\x1b[201~` : text);
    // The CLI takes in the text before Enter.
    await this.pause(150);
    if (this.session(consoleKey) !== session || session.launchId !== launchId || session.switching) throw new Error('Your choice was typed but not sent. Check this chat.');
    sessions.write(session.id, '\r');
  }
}
module.exports = { ChatPreviews, letter };
