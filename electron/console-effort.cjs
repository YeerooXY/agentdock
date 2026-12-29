'use strict';
// Changes how strongly the agent of an open chat thinks, with the keys or the command of its own program. The chat stays
// open and is not read again, so this works while the agent works too. The next message has the new level.
const { settingsAdapter, logNamesModel, noteShownModel } = require('./provider-settings.cjs');
const { readScreen, menuOpen } = require('./terminal-screen.cjs');

// The first one leaves it to the model.
const ORDER = ['default', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
const LIST_AGAIN_MS = 10 * 60000, SOON_MS = 1500, START_TRIES = 20, SEEN_MS = 2500, KEYS_MS = 1000, DRAWN_MS = 300, LOOK_MS = 50, ABOVE = 40, ROUNDS = 3;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const rank = level => ORDER.indexOf(level), named = level => rank(level) > 0;
const spoken = level => level === 'xhigh' ? 'Extra high' : level[0].toUpperCase() + level.slice(1);
// The size of a model's memory stands behind its name and does not change its levels.
const plain = id => String(id || '').replace(/\[[^\]]*\]$/, '');

/** A choice that the agent has not confirmed yet. */
const pending = session => session.requestedSettings?.at > (session.settingsAt || 0) ? session.requestedSettings : null;
const inUse = session => session.modelId || session.model;
const current = session => (pending(session) || session).effort || null;

class ConsoleEffort {
  constructor({ find, write, expectCommand = () => {}, getModels, isBusy = () => false, changed = () => {}, pause = wait, now = Date.now }) {
    Object.assign(this, { find, write, expectCommand, getModels, isBusy, changed, pause, now });
    this.lists = new Map(); this.own = new WeakMap(); this.looks = new WeakMap(); this.deaf = new WeakSet(); this.late = new WeakMap(); this.shown = new Set(); this.running = new Map();
  }

  /** What the program of this console offers for it, see `effort` in providers/strategies/common.cjs. */
  how(session) {
    return session?.alive && session.purpose === 'agent' && !session.remote && !session.taskId ? settingsAdapter(session.provider).effort : null;
  }

  /** The levels that the open chat can change to at once, from the lowest, and the one that its model has by itself. */
  of(session) {
    const how = this.how(session);
    if (!how) return null;
    if (this.shown.has(session.id)) this.learn(session);
    const use = pending(session) || { model: inUse(session) }, names = [use.resolvedModel, use.model].filter(Boolean).map(plain);
    const model = this.known(session)?.models.find(item => [item.resolvedModel, item.id].some(id => id && names.includes(plain(id))));
    const levels = ORDER.filter(level => model?.efforts?.includes(level) && (rank(level) <= rank(how.last || 'ultra') || level === current(session)));
    return levels.length > 1 ? { levels, standard: model.defaultEffort || null, all: model.efforts } : null;
  }

  // A list belongs to an account, or to one console whose program has its own.
  place(session) { return this.how(session)?.models ? [this.own, session] : [this.lists, session.accountId]; }
  known(session) { const [lists, key] = this.place(session); return lists.get(key); }
  keep(session, models) { const [lists, key] = this.place(session); lists.set(key, { at: this.now(), models }); }

  /** A phone shows this console, so its levels should be there before the person asks for them. */
  show(session) {
    if (!this.how(session) || this.shown.has(session.id)) return;
    this.shown.add(session.id);
    this.learn(session);
  }
  // Once for each account, because a program starts for some lists. Nothing starts for one that the person has to ask for.
  learn(session) {
    const how = this.how(session), known = this.known(session);
    if (!known?.models.length && (!how.listed || known && this.now() - known.at < LIST_AGAIN_MS)) return;
    if (!known?.models.length) this.keep(session, []);
    (known?.models.length ? this.follow(session) : this.read(session, how)).catch(() => {});
  }
  async read(session, how) {
    // A program with a list of its own may still be starting.
    for (let tries = how.models ? START_TRIES : 1; tries > 0 && session.alive; tries--) {
      const models = await (how.models ? Promise.resolve(how.models(session)).catch(() => []) : this.getModels(session.provider, session.accountId));
      if (models?.length) { this.keep(session, models); await this.follow(session); return this.changed(); }
      if (how.models) await this.pause(SOON_MS);
    }
  }

  /** Where only the screen names the model and its level, the person can change them there at any time. */
  async follow(session) {
    const seen = this.looks.get(session), how = this.how(session), onScreen = how.models || how.logsLater && !logNamesModel(session);
    if (!onScreen && inUse(session) || seen?.busy) return;
    // With the ID of its conversation a chat loses its model, although its screen stays the same.
    if (seen?.sequence === session.sequence && (inUse(session) || !seen.named)) return;
    this.looks.set(session, { busy: true });
    try {
      if (seen) await this.pause(SOON_MS);
      // A program that has just started names its model a little later.
      for (let tries = START_TRIES; tries > 0 && session.alive; tries--) {
        if (await this.look(session)) return this.changed();
        if (inUse(session)) return;
        await this.pause(SOON_MS);
      }
    } finally { this.looks.set(session, { ...this.looks.get(session), busy: false }); }
  }
  /** Whether the screen names something else than before. */
  async look(session) {
    const { sequence, modelId, effort, settingsAt } = session, { text } = await readScreen(session);
    this.looks.set(session, { ...this.looks.get(session), sequence });
    noteShownModel(session, text, this.known(session)?.models || []);
    Object.assign(this.looks.get(session), { named: !!inUse(session) });
    const changed = session.modelId !== modelId || session.effort !== effort;
    if (!changed) session.settingsAt = settingsAt;
    return changed;
  }

  /** One change after the other in each chat. Returns `{ effort }`, or `{ asks: true }` when the program asks the person first. */
  change(payload = {}) {
    const run = () => this.apply(payload), next = (this.running.get(payload.id) || Promise.resolve()).then(run, run);
    this.running.set(payload.id, next);
    return next.finally(() => { if (this.running.get(payload.id) === next) this.running.delete(payload.id); });
  }

  async apply({ id, launchId, effort } = {}) {
    const open = () => { const item = this.find(id); return item?.alive && !item.dismissed && item.launchId === launchId ? item : null; };
    const session = open(), how = this.how(session);
    if (!session) throw new Error('This chat changed. Open it again, then choose the effort.');
    if (how?.models) await this.look(session);
    const { levels, all } = how && this.of(session) || {};
    const { label } = settingsAdapter(session.provider);
    if (!levels?.includes(effort)) throw new Error(how?.models ? 'The model of this chat does not have that effort.' : 'This chat cannot change to that effort while it is open. The model list has all choices.');
    if (session.switching) throw new Error('Wait until the account change in this chat is finished.');
    if (how.idle && (session.state === 'active' || this.isBusy(id))) throw new Error(`${label} can change its effort when it is done.`);

    const until = this.watch(session, how, () => open() === session && !session.switching), press = data => this.write(id, data, { draft: true });
    const type = data => { this.expectCommand(session); press(data); };
    // The program can answer with a question of its own.
    const reach = (ready, time) => until(now => now.asks || ready(now), time);
    let now = await until(() => true);
    if (session.ask || now.asks) throw new Error('Answer the open question in this chat first, then choose the effort.');
    for (let round = 0; how.up && !this.deaf.has(session) && rank(effort) <= rank(how.keysEnd || 'ultra') && round < ROUNDS && now.level !== effort; round++) {
      const from = now.level || current(session), known = named(from), scale = [...new Set([...levels, from])].sort((a, b) => rank(a) - rank(b));
      // Without a name for the level in use, one step shows where it stands.
      const steps = known ? scale.indexOf(effort) - scale.indexOf(from) : 1, before = now.level;
      press((steps > 0 ? how.up : how.down).repeat(Math.abs(steps)));
      // Where the program has another way too, its keys get less time. A change that comes later does no harm.
      now = await reach(({ level }) => level === effort || !known && named(level), how.command ? KEYS_MS : SEEN_MS);
      if (now.asks && Math.abs(steps) === 1) return { asks: true };
      // The question is about a level in between. The command below asks about the chosen one.
      if (now.asks) { press('\x1b'); now = await until(({ asks }) => !asks); break; }
      if (now.level !== before) continue;
      // The program does not know these keys, or its console has no room for the level. Then the next message tells it.
      if (!now.level && !how.command) now.level = effort; else this.deaf.add(session);
      break;
    }
    if (how.next && now.level && now.level !== effort) {
      press(how.next.repeat((all.indexOf(effort) - all.indexOf(now.level) + all.length) % all.length));
      now = await reach(({ level }) => level === effort);
    }
    if (now.level !== effort && how.command) {
      if (now.draft) throw new Error(`${label} can only change to ${spoken(effort)} from an empty message box. Send or clear the text in its terminal first.`);
      const level = now.level || current(session);
      // A key can get lost, so the slider is moved once more from where it stands then.
      for (let tries = how.slider ? 2 : 0; tries > 0 && now?.level !== effort && !now?.asks; tries--) if (!(now = await this.slide(how.slider, { level: now.level || level, levels, effort, type, until }))) break;
      if (!now || !how.slider) { type(`${how.command(effort)}\r`); now = await reach(({ level }) => level === effort); }
      if (now.asks) return { asks: true };
    }
    if (now.level !== effort) throw new Error(`${label} did not take ${spoken(effort)}. Look at its terminal, then try again.`);
    // Its line can go on naming the old level while it works.
    if (now.shown !== effort) this.late.set(session, { old: now.shown, level: effort }); else this.late.delete(session);
    this.note(session, how, effort);
    return { effort };
  }

  /** Moves the program's own slider to the level and keeps it for this chat. Null when it only knows new chats too. */
  async slide({ open, left, right, at, forChat, keep, took }, { level, levels, effort, type, until }) {
    type(open);
    let now = await until(({ text }) => at(text));
    // Escape would stop the work of an agent that has no slider open.
    if (!at(now.text)) return now;
    now = await until(({ text, whole }) => forChat(text) && levels.includes(at(whole)), DRAWN_MS);
    const known = forChat(now.text), first = at(now.whole), from = levels.indexOf(levels.includes(first) ? first : level), steps = levels.indexOf(effort) - from;
    // In a low console the scale stands above the visible rows, where it stays as it was at first. Then the steps count.
    const key = ({ text }) => known && from >= 0 && (at(text) === effort || !levels.includes(at(text))) && keep(text, effort);
    if (known && from >= 0 && steps) { type((steps > 0 ? right : left).repeat(Math.abs(steps))); now = await until(key); }
    const kept = key(now);
    type(kept || '\x1b');
    now = await until(({ text, asks, level: shown }) => !at(text) && (!kept || asks || shown === effort || took(text, effort)));
    // Nothing else may be typed into an open slider.
    if (at(now.text) && kept) { type('\x1b'); now = await until(({ text }) => !at(text)); }
    if (at(now.text)) throw new Error('The effort list is still open in the terminal of this chat. Close it there with Esc, then try again.');
    return known ? { ...now, level: kept && took(now.text, effort) ? effort : now.level, asks: !!kept && now.asks } : null;
  }

  /** Looks at the console until it is as wanted, asks something, or its time is over. */
  watch(session, how, same) {
    let sequence = -1, seen;
    const look = async () => {
      if (session.sequence !== sequence) {
        sequence = session.sequence;
        const { visible: text, text: whole, draft } = await readScreen(session, { box: true, scrollback: ABOVE });
        seen = { text, whole, shown: how.shown(text), draft, asks: menuOpen(text) };
      }
      const late = this.late.get(session), shown = late && late.old === seen.shown ? late.level : seen.shown;
      return { ...seen, level: shown || !how.logsLater && !how.next && session.effort || null };
    };
    return async (ready, time = SEEN_MS) => {
      for (let left = time; ; left -= LOOK_MS) {
        const now = await look();
        if (!same()) throw new Error('This chat changed. Look at its effort before you go on.');
        if (ready(now) || left <= 0) return now;
        await this.pause(LOOK_MS);
      }
    };
  }

  // Kept for the next start of this chat, and shown until the agent reports the level itself.
  note(session, how, effort) {
    const asked = pending(session), at = this.now(), model = inUse(session);
    if (how.next) return void (Object.assign(session, { effort: effort === 'default' ? null : effort, settingsAt: at }), this.changed());
    session.launchEffort = effort;
    if (asked) session.requestedSettings = { ...asked, effort };
    else if (logNamesModel(session)) session.requestedSettings = { model, resolvedModel: model, effort, at, status: 'awaiting-provider' };
    else Object.assign(session, { effort, settingsAt: at });
    this.changed();
  }
}
module.exports = { ConsoleEffort };
