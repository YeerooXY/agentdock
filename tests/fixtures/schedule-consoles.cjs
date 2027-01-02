'use strict';
// Consoles whose agents do what a test says, and a clock that stands still until the test moves it.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { Schedules } = require('../../electron/schedules.cjs');

const BOX = '\x1b[?2004h> ', QUESTION = '\x1b[?2004hDo you trust the files in this folder?\r\n❯ 1. Yes\r\n  2. No\r\nEnter to confirm, Esc to cancel', MINUTE = 60_000, HOUR = 60 * MINUTE;
const tick = (ms = 2) => new Promise(resolve => setTimeout(resolve, ms));
const until = async (check, what) => { for (let i = 0; i < 400; i++) { if (check()) return; await tick(); } assert.fail(`Never happened: ${what || check}`); };
/** Long enough for everything that would happen at once. */
const quiet = () => tick(60);

/** `screen` is what a new console shows first. Friday, 1 January 2027 at 08:00 is the time at the start. */
function fixture(t, { screen = BOX, saved } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-schedules-')));
  const f = { root, screen, time: new Date(2027, 0, 1, 8).getTime(), opened: [], ended: [], sent: [], alerts: [], limits: [], usageChecks: 0, used: new Set(), projects: [{ id: 'p1', name: 'Recipes', folders: [{ path: root }] }],
    accounts: [{ id: 'claude:default', profile: false }, { id: 'second', profile: true, loginCompletedAt: 1 }, { id: 'signed-out', profile: true, loginCompletedAt: null }] };
  let typedAt = Date.now() - 1_000_000;
  const items = new Map(), sessions = f.sessions = Object.assign(new EventEmitter(), { items, acknowledge: () => {},
    accounts: { choices: provider => provider === 'claude' ? f.accounts : [{ id: `${provider}:default`, profile: false }], getAccount: () => ({ configDir: path.join(root, 'claude') }) },
    projects: { get: id => f.projects.find(entry => entry.id === id), launch: raw => { if (!raw.projectId) return raw; const project = f.projects.find(entry => entry.id === raw.projectId); if (!project) throw new Error('Project not found. Choose it again.'); return { ...raw, cwd: raw.cwd || project.folders[0].path }; } },
    list: () => [...items.values()].map(item => ({ ...item })),
    create: async (raw, options = {}) => {
      if (f.refuse) throw new Error(f.refuse);
      const place = sessions.projects.launch(raw), id = `c${f.opened.length + 1}`;
      const session = { id, consoleKey: raw.consoleKey || randomUUID(), launchId: id, name: raw.name, provider: raw.provider, accountId: options.accountId || `${raw.provider}:default`, launchModel: raw.model || '', permissions: raw.permissions, projectId: raw.projectId || null, cwd: place.cwd,
        slot: raw.slot || items.size + 1, width: raw.width || 1, height: raw.height || 1, state: 'open', alive: true, terminal: {}, buffer: f.screen, cols: 90, rows: 20, providerSessionId: options.resumeId || null };
      f.opened.push({ raw, options }); items.set(id, session); sessions.emit('changed'); return { ...session };
    },
    end: async id => { const item = items.get(id); item.dismissed = true; item.alive = false; f.ended.push(id); items.delete(id); sessions.emit('changed'); },
    write: (id, data) => {
      const item = items.get(id); if (data === '\r' || !data.startsWith('\x1b')) item.lastInputAt = ++typedAt;
      if (data === '\r') { item.state = 'active'; sessions.emit('changed'); } else { f.sent.push({ id, text: data.replace(/\x1b\[20[01]~/g, '') }); }
    } });
  const make = () => {
    f.schedules = new Schedules(root, { getSessions: () => sessions, getLimits: () => f.limits, getPermissions: () => 'default', alerts: { send: item => f.alerts.push(item) }, inUse: session => f.used.has(session.id), now: () => f.time,
      refreshUsage: async () => { f.usageChecks++; f.onRefresh?.(); }, pause: () => tick(0), settleMs: 2, looks: 5 });
  };
  if (saved) fs.writeFileSync(path.join(root, 'schedules.json'), JSON.stringify({ schedules: saved }));
  make(); sessions.on('changed', () => f.schedules.watch());
  t.after(async () => { f.schedules.stop(); await tick(20); fs.rmSync(root, { recursive: true, force: true }); });
  f.restart = () => { f.schedules.stop(); for (const item of items.values()) { delete item.lastInputAt; item.state = 'open'; } make(); };
  f.item = (at = 0) => f.schedules.list()[at];
  f.run = (at = 0) => f.item(at)?.runs[0];
  f.last = () => [...items.values()].at(-1);
  /** The agent of the console opened last reports this. */
  f.reports = (state, fields = {}) => { Object.assign(f.last(), { state, ...fields }); sessions.emit('changed'); };
  f.types = (text, session = f.last()) => sessions.write(session.id, text);
  /** Lets time go by, with a look at the clock every 20 seconds. */
  f.pass = ms => { for (const end = f.time + ms; f.time < end;) { f.time = Math.min(end, f.time + 20_000); f.schedules.tick(); } };
  f.add = (fields = {}) => f.schedules.put({ name: 'Morning report', text: 'What changed since yesterday?', when: { kind: 'days', days: [0, 1, 2, 3, 4, 5, 6], time: '09:00' }, launch: { provider: 'claude', projectId: 'p1' }, ...fields }).id;
  f.usedUp = (hours = 2, accountId = 'claude:default') => { f.limits = [{ accountId, observedAt: f.time, windows: [{ key: 'five', usedPercent: 100, resetsAt: f.time + hours * HOUR }] }]; };
  f.works = () => until(() => f.run()?.state === 'working', 'the agent works');
  f.is = state => until(() => f.run()?.state === state, `the run is ${state}, but it is ${f.run()?.state}: ${f.run()?.reason}`);
  return f;
}
module.exports = { fixture, until, quiet, tick, BOX, QUESTION, MINUTE, HOUR };
