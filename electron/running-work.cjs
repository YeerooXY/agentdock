'use strict';
// What stops when consoles end: for the dialogs that ask before it, and for the script that restarts Paddock.
const path = require('node:path');
const { atomicJson } = require('./storage.cjs');

const MOST = 8;
const background = session => (session.background || []).map(name => name || 'a command in the background').join(', ');

/** What a console does now, in a few words, or '' when it does nothing that could be lost. A console on another computer goes on without Paddock. */
function workOf(session) {
  if (!session?.alive || session.dismissed || session.remote) return '';
  if (session.state === 'active') return session.taskId ? 'working on its task' : 'writing a reply';
  return session.state === 'attention' ? 'waiting for your answer' : background(session);
}

/** The detail of a dialog that ends all consoles: who still works, then `stops` and `rest`. Without work only `rest`. */
function endingAll(sessions, stops, rest = '') {
  const lines = sessions.map(session => [session.name, workOf(session)]).filter(([, work]) => work).map(([name, work]) => `${name}: ${work}`);
  if (!lines.length) return rest;
  const more = lines.length - MOST;
  return `Still working:\n${lines.slice(0, MOST).join('\n')}${more > 0 ? `\nand ${more} more` : ''}\n\n${[stops, rest].filter(Boolean).join(' ')}`;
}

/** Asks before a change that starts the program of a chat again, when something still runs in it. True to go on. */
async function mayRestart(session, { dialog, getWindow, question, button }) {
  const running = session && !session.remote ? background(session) : '';
  if (!running) return true;
  const { response } = await dialog.showMessageBox(getWindow(), { type: 'question', buttons: ['Keep running', button], defaultId: 0, cancelId: 0, noLink: true,
    message: question(session.name), detail: `Still running in this chat: ${running}.\n\nThe chat starts again for this, and what runs in it stops.` });
  return response === 1;
}

/** Keeps `running.json` in the data folder: the chats that still work, with the number of their program. */
class RunningNote {
  constructor(root, sessions) { this.file = path.join(root, 'running.json'); this.sessions = sessions; this.written = null; this.update = this.update.bind(this); sessions.on('changed', this.update); this.update(); }
  update() {
    const chats = this.sessions.list().filter(workOf).map(session => ({ name: session.name, pid: this.sessions.items.get(session.id)?.terminal?.pid || null, state: ['active', 'attention'].includes(session.state) ? session.state : 'background' }));
    const text = JSON.stringify(chats);
    if (text === this.written) return;
    this.written = text;
    try { atomicJson(this.file, { paddock: process.pid, chats }); } catch { this.written = null; }
  }
  dispose() { this.sessions.off('changed', this.update); }
}

module.exports = { workOf, endingAll, mayRestart, RunningNote };
