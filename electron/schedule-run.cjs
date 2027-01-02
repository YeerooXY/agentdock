'use strict';
// One run of a schedule: it opens the chat, sends the message once the agent takes one, and follows the work to its end.
const fs = require('node:fs');
const { readScreen, menuOpen } = require('./terminal-screen.cjs');
const { sendMessage } = require('./console-message.cjs');
const { localLaunch } = require('./local-models.cjs');
const { reopenChat } = require('./console-handoff.cjs');
const { limitEnds } = require('./limit-ends.cjs');

const MINUTE = 60_000, LOOK_MS = 1000, BOX_LOOKS = 120, SETTLE_MS = 5000, RETRY_MS = [MINUTE, 5 * MINUTE, 15 * MINUTE], AWAKE_MS = 6 * 60 * MINUTE;
const OPEN = new Set(['waiting', 'starting', 'working', 'asking']);
const isOpen = run => OPEN.has(run?.state);
// A program that has just started shows no text of a chat yet, so a marked number is a choice, such as a sign-in.
const CHOICE = /^[\s│┃]*[❯›>●]\s*\d{1,2}[.)]\s/m;
// A narrow console breaks the sentence into several lines.
const LIMIT = /\b(?:limit|quota)\b.{0,80}\b(?:reached|hit|resets?|exceeded|used up)\b|\b(?:reached|hit|exceeded|used up)\b.{0,80}\b(?:limit|quota)\b/i;
const GO_ON = 'Go on with the task where you stopped. If it is finished already, say so in one sentence.';
const BUSY = 'It starts once the chat is free.', DRAFT = 'Your unsent text stands in the chat. The message goes out once that is gone.';

class ScheduleRuns {
  constructor(schedules, { refreshUsage = async () => {}, pause = ms => new Promise(resolve => { setTimeout(resolve, ms).unref?.(); }), settleMs = SETTLE_MS, looks = BOX_LOOKS } = {}) {
    Object.assign(this, { schedules, refreshUsage, pause, settleMs, looks });
    // What only this run of Paddock knows, and the line in which chats open: two at the same time would want the same place.
    this.live = new WeakMap(); this.line = Promise.resolve();
  }
  get sessions() { return this.schedules.getSessions(); }
  state(run) { if (!this.live.has(run)) this.live.set(run, {}); return this.live.get(run); }
  change(run, fields) { Object.assign(run, fields); this.schedules.save(); }
  session(consoleKey) { return consoleKey && [...this.sessions.items.values()].find(item => item.consoleKey === consoleKey && item.alive && !item.dismissed) || null; }
  limitEnds(chat) { return limitEnds(chat, this.schedules.getLimits(), this.schedules.now()); }

  // Opening the chat
  begin(item, run) {
    const turn = this.line.then(() => isOpen(run) && !this.schedules.closed && this.open(item, run));
    this.line = turn.catch(() => {});
    return turn;
  }
  async open(item, run) {
    try {
      const until = this.limitEnds(item.launch);
      if (until) return this.change(run, { state: 'waiting', until });
      this.change(run, { state: 'starting', until: null, launch: item.launch });
      const session = item.chat === 'same' && await this.sameChat(item, run) || await this.newChat(item);
      if (item.last?.consoleKey !== session.consoleKey) item.last = { consoleKey: session.consoleKey, name: item.name, launch: item.launch };
      this.change(run, { consoleKey: session.consoleKey });
      void this.deliver(item, run);
    } catch (error) { this.end(item, run, 'failed', error.message); }
  }
  /** What opening needs, asked before the last chat makes room for the new one. */
  check(launch) {
    const { provider, accountId, projectId, cwd } = localLaunch({ ...launch }), { accounts, projects } = this.sessions, folder = projectId && projects ? projects.launch({ projectId, cwd }).cwd : cwd;
    if (!folder || !fs.existsSync(folder)) throw new Error('The folder of this schedule was not found. Choose it again.');
    if (accountId && accounts && !accounts.choices(provider).some(choice => choice.id === accountId && (!choice.profile || choice.loginCompletedAt))) throw new Error('The account of this schedule is not signed in. Choose another one or sign in again.');
  }
  async newChat(item) {
    const { accountId, ...launch } = localLaunch({ ...item.launch }), raw = { ...launch, name: item.name, nameMode: 'custom' }, options = accountId ? { accountId } : undefined;
    this.check(item.launch);
    const place = item.chat === 'new' && await this.leave(item);
    if (place) try { return await this.sessions.create({ ...raw, ...place }, options); } catch { /* Somebody else took the place, or it fails once more below. */ }
    return this.sessions.create(raw, options);
  }
  /** The chat of the last run, open or opened again. Null when there is none to go on with. */
  async sameChat(item, run) {
    const { consoleKey, chatId, launch } = item.last || {};
    if (!consoleKey || JSON.stringify(launch) !== JSON.stringify(item.launch)) return null;
    const open = this.session(consoleKey); if (open) { run.known = true; return open; }
    if (!chatId) return null;
    this.check(item.launch);
    const again = await reopenChat(this.sessions, { ...item.launch, chatId, consoleKey, name: item.name }).catch(() => null);
    run.known = !!again;
    return again;
  }
  /** Ends the chat of the last run, and says which place that leaves. A chat that the person uses stays. */
  async leave(item) {
    const { last } = item, session = this.session(last?.consoleKey);
    if (!session || this.touched(item) || session.name !== last.name || ['active', 'attention'].includes(session.state) || session.switching || session.background?.length) return null;
    if (this.schedules.inUse(session) || last.chatId && session.providerSessionId !== last.chatId) return null;
    const { slot, width, height } = session;
    await this.sessions.end(session.id);
    return { slot, width, height };
  }
  /** Whether the person typed something into the last chat besides the answers to what its run asked. */
  touched(item) {
    const { last } = item, session = last && !last.touched && !item.runs.some(run => isOpen(run) && run.consoleKey === last.consoleKey) && this.session(last.consoleKey);
    if (session && (session.lastInputAt || 0) > (last.rest || 0)) { last.touched = true; this.schedules.save(); }
    return !!last?.touched;
  }

  // Sending the message
  async deliver(item, run) {
    const live = this.state(run); if (live.delivering) return;
    live.delivering = true;
    try { await this.send(item, run); } catch (error) { this.end(item, run, 'failed', error.message); } finally { live.delivering = false; }
  }
  async send(item, run) {
    const live = this.state(run), find = () => this.session(run.consoleKey), known = run.known || run.sent, early = () => ['starting', 'asking'].includes(run.state) && !this.schedules.closed;
    for (let looks = 0, ready = 0; early(); looks++) {
      await this.pause(looks < BOX_LOOKS ? LOOK_MS : 5 * LOOK_MS);
      const session = find(); if (!early()) return;
      if (!session) { if (this.gone(item, run)) return; continue; }
      if (session.switching) continue;
      if (this.yields && session.state === 'active') return this.end(item, run, 'stopped', '', { quiet: true });
      const screen = await readScreen(session, { box: true }); if (!early()) return;
      if (session.ask || session.state === 'attention' || menuOpen(screen.text) || !known && CHOICE.test(screen.text)) { ready = 0; this.ask(item, run, 'It asks a question before it can start.'); continue; }
      if (!screen.bracketedPaste || session.state === 'active' || known && screen.draft) {
        const reason = !known ? '' : screen.draft && session.state !== 'active' ? DRAFT : BUSY; ready = 0;
        if (!known && looks >= this.looks) this.ask(item, run, 'Its message box did not open. Look at the chat.');
        else if (run.state !== 'starting' && known || run.state === 'starting' && run.reason !== reason) {
          this.change(run, { state: 'starting', reason });
          if (reason === DRAFT) this.schedules.alert(run, `${item.name} waits for you`, DRAFT, 'question', session.id);
        }
        continue;
      }
      ready ||= Date.now();
      // The keys before that answered a question. Now the person writes a message of their own.
      if (!known && session.lastInputAt > ready) return this.end(item, run, 'stopped', 'You wrote in the chat before it began.');
      if (Date.now() - session.lastOutputAt < 1000) continue;
      try { await sendMessage(this.sessions, find, run.sent ? GO_ON : item.text, { pause: this.pause, then: 'then run it again' }); }
      catch (error) { if (find() && menuOpen((await readScreen(session)).text)) continue; return this.end(item, run, 'failed', error.message); }
      if (!isOpen(run)) return;
      Object.assign(live, { ended: null, presses: 0, delivering: false }); Object.assign(item.last, { rest: session.lastInputAt, touched: false });
      this.change(run, { state: 'working', sent: true, reason: '' });
      return this.follow(item, run);
    }
  }
  /** It cannot start before the person did something. They hear of it once. */
  ask(item, run, reason) {
    if (run.state === 'asking') return;
    this.change(run, { state: 'asking', reason });
    this.schedules.alert(run, `${item.name} needs you`, reason, 'question', this.session(run.consoleKey)?.id);
  }

  // Following the work
  /** A chat reported something. `ready` and `error` end a turn, "open" after work means that the person stopped it. */
  follow(item, run) {
    if (!['working', 'asking'].includes(run.state) || !run.sent) return;
    const session = this.session(run.consoleKey), live = this.state(run), { last } = item; if (!session) return this.gone(item, run);
    if (session.switching) return;
    const chatId = session.providerSessionId || null;
    if (chatId && (chatId !== run.chatId || chatId !== last.chatId)) { last.chatId = chatId; this.change(run, { chatId }); }
    if (session.state === 'active') {
      clearTimeout(live.timer); live.timer = live.ended = null;
      if (run.state === 'asking') { last.rest = session.lastInputAt; this.change(run, { state: 'working' }); }
    } else if (session.state === 'attention') {
      live.ended = null;
      if (run.state !== 'asking') this.change(run, { state: 'asking', reason: '' });
    } else if (live.delivering) {
      // Its message is still to come, so this is how an earlier turn ended.
    } else if (live.ended || ['ready', 'error'].includes(session.state)) {
      if (session.state !== 'open') live.ended = session.state;
      // What still runs in the chat is part of the work, and its end brings the next look.
      if (!session.background?.length) { live.timer ||= setTimeout(() => { live.timer = null; void this.look(item, run); }, this.settleMs); live.timer.unref?.(); }
    } else if (run.state === 'working') {
      if (session.unsent && session.unsent === last.rest) void this.press(item, run, session); else this.end(item, run, 'stopped', 'You stopped it.');
    }
  }
  /** Nothing worked after the Enter of the message, so it still stands in the message box. One more Enter sends it. */
  async press(item, run, session) {
    const live = this.state(run), enter = item.last.rest; if (live.pressing) return;
    live.pressing = true;
    const again = (live.presses = (live.presses || 0) + 1) < 3 && !menuOpen((await readScreen(session)).text); live.pressing = false;
    if (run.state !== 'working' || session.lastInputAt !== enter || session.state !== 'open') return;
    if (!again) return this.end(item, run, 'failed', 'The message was typed but not sent. Send it in the chat.');
    this.sessions.write(session.id, '\r'); item.last.rest = session.lastInputAt;
  }
  async look(item, run) {
    const live = this.state(run), now = () => this.schedules.now(), rests = () => {
      const session = this.session(run.consoleKey);
      return !this.schedules.closed && live.ended && ['working', 'asking'].includes(run.state) && session && session.state !== 'active' && !session.background?.length ? session : null;
    };
    if (!rests()) return;
    const how = live.ended, until = await this.usedUp(rests()); if (!rests() || live.ended !== how) return;
    if (until) return this.change(run, { state: 'waiting', until });
    if (how === 'ready') return this.end(item, run, 'done');
    // Mostly a short failure of the service.
    const tries = run.tries || 0;
    if (tries < RETRY_MS.length) return this.change(run, { state: 'waiting', until: now() + RETRY_MS[tries], tries: tries + 1, reason: 'The agent stopped with an error.' });
    this.end(item, run, 'failed', 'The agent stopped with an error several times.');
  }
  /** When the limit ends that stopped this turn. The chat has to name one, because a turn can also use the last bit of a limit. */
  async usedUp(session) {
    const named = session.state === 'error' || session.stoppedBy || LIMIT.test((await readScreen(session)).text.split('\n').slice(-25).join(' ').replace(/\s+/g, ' '));
    if (!named) return null;
    const until = this.limitEnds(session); if (until) return until;
    // The last reading can be a few minutes old.
    await Promise.resolve(this.refreshUsage()).catch(() => {});
    return this.limitEnds(session);
  }
  /** The PC stays awake for what begins soon. A weekly limit is too long for that. */
  soon(run) { return run.state === 'starting' || run.state === 'waiting' && run.until - this.schedules.now() < AWAKE_MS; }
  /** The wait is over. Another limit can be used up now. */
  again(item, run) {
    const session = this.session(run.consoleKey), until = this.limitEnds(session || item.launch);
    if (until) return this.change(run, { state: 'waiting', until, reason: '' });
    this.change(run, { state: 'starting', until: null, reason: '', ...(session ? {} : { consoleKey: null, sent: false, known: false }) });
    if (session) void this.deliver(item, run); else void this.begin(item, run);
  }
  /** A question that the person closed without an answer leaves a chat that rests. No program reports that. */
  async settle(item, run) {
    const rests = () => { const session = run.state === 'asking' && run.sent && this.session(run.consoleKey); return session?.state === 'open' && !session.ask ? session : null; };
    const session = rests(); if (!session) return;
    const screen = await readScreen(session);
    if (rests() === session && screen.bracketedPaste && !menuOpen(screen.text)) this.end(item, run, 'stopped', 'You stopped it.');
  }
  /** True when the chat of this run is really closed. Its program is also gone for a moment while it changes the account. */
  gone(item, run) {
    const left = [...this.sessions.items.values()].find(entry => entry.consoleKey === run.consoleKey && !entry.dismissed);
    if (this.schedules.closed || left?.switching) return false;
    // Paddock tells of a program that stopped by itself already.
    this.end(item, run, left?.restoreError ? 'failed' : 'stopped', left?.restoreError || 'The chat was closed.', { quiet: true });
    return true;
  }
  end(item, run, state, reason = '', { quiet = false } = {}) {
    if (!isOpen(run)) return;
    clearTimeout(this.state(run).timer); this.live.delete(run);
    this.change(run, { state, reason, until: null, endedAt: this.schedules.now() });
    if (state === 'failed' && !quiet) this.schedules.alert(run, `${item.name} ${run.sent ? 'stopped' : 'did not run'}`, reason, 'error', this.session(run.consoleKey)?.id);
  }
}
module.exports = { ScheduleRuns, isOpen };
