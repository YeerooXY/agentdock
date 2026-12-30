'use strict';
// A console whose agent does what the test says, a second agent with prepared answers and prepared check results.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { Goals } = require('../../electron/goals.cjs');
const { Results } = require('../../electron/results.cjs');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const tick = (ms = 5) => new Promise(resolve => setTimeout(resolve, ms));
const until = async (check, what) => { for (let i = 0; i < 300; i++) { if (check()) return; await tick(); } assert.fail(`Never happened: ${what || check}`); };
const LIST = { app: { url: 'http://localhost:5173/', start: 'npm run dev' }, points: [{ text: 'The star saves a recipe', check: 'try' }, { text: 'You like how it looks', check: 'you' }, { text: 'Everything old still works', check: 'test', command: 'npm test' }] };

/** With `local` the console runs a model on this PC, which gets one point after the other. Long timers wait in `timers`. */
function fixture(t, { answers = [LIST], checks = [], limits = [], local = false } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-goals-')));
  const f = { root, sent: [], alerts: [], asked: [], checked: [], chats: [], said: [], timers: [], marks: [], signs: null, model: { state: 'idle' }, checks, answers, limits, time: 1_000_000 };
  f.session = { id: 'one', consoleKey: 'key', launchId: 'l1', name: 'Recipe app', provider: 'claude', accountId: 'claude:default', cwd: root, alive: true, terminal: {}, state: 'open', buffer: '\x1b[?2004h> ', cols: 90, rows: 20, ...(local ? { provider: 'opencode', accountId: 'opencode:default', launchModel: 'strata/local' } : {}) };
  f.sessions = Object.assign(new EventEmitter(), { items: new Map([['one', f.session]]), acknowledge: () => {}, newChat: async (id, title) => { f.chats.push(title); },
    write: (id, data) => { if (data === '\r' || data === '\x1b') { f.session.lastInputAt = (f.session.lastInputAt || 0) + 1; f.session.state = data === '\r' ? 'active' : 'open'; if (data === '\x1b') f.sent.push('ESC'); f.sessions.emit('changed'); } else f.sent.push(data.replace(/\x1b\[20[01]~/g, '')); } });
  f.results = new Results(root, { trash: async dir => fs.rmSync(dir, { recursive: true, force: true }) });
  const helper = { ask: async (goal, session, prompt, { read, signal }) => { f.asked.push(prompt); const answer = f.answers.shift(); await tick(); if (signal.aborted) throw new Error('Stopped.'); if (answer instanceof Error) throw answer; return { value: read(answer), by: { label: 'Codex', provider: 'codex' } }; } };
  const check = async ({ points, missing, signal }) => { f.checked.push(points.map(point => point.id)); await tick(); const next = f.checks.shift() || {}; if (next instanceof Error) throw next; if (next.wait) await until(() => signal.aborted, 'the check was stopped');
    // As in the real one, nobody looks at the other points when a test fails.
    const failed = points.some(point => point.check === 'test' && next[point.id]), seen = points.filter(point => !failed || point.check === 'test');
    return { missing: !failed && missing && next.missing || [], results: new Map(seen.flatMap(point => next[point.id] === null ? [] : [[point.id, { ok: next[point.id] === undefined, note: next[point.id] || '', pictures: next.pictures || [], ...(point.check === 'test' && !next[point.id] ? { seconds: 14 } : {}) }]])) }; };
  // What the folder looks like and what the agent does right now have tests of their own.
  const changes = { mark: async (goal, round = null) => { f.marks.push(round); }, goOn: async () => { f.marks.push('on'); }, drop: async () => {} };
  f.options = { changes, signs: async () => f.signs, model: async () => f.model, pulseMs: 0, getSessions: () => f.sessions, getLoop: () => ({ git: async () => 'abc\n', getLimits: () => f.limits }), results: f.results, alerts: { send: item => f.alerts.push(item) }, chat: async () => 'They want stars.', said: async () => f.said, helper, check, pause: async () => {}, settleMs: 5, now: () => f.time };
  f.goals = new Goals(root, f.options); f.sessions.on('changed', () => f.goals.watch());
  if (local) { const after = f.goals.after; f.goals.after = (goal, ms, action) => { if (ms > 1000) f.timers.push({ ms, action }); else after.call(f.goals, goal, ms, action); }; }
  t.after(() => { f.goals.stop(); fs.rmSync(root, { recursive: true, force: true }); });
  f.stop = state => { f.session.state = state || 'ready'; f.sessions.emit('changed'); };
  f.goal = () => f.goals.list()[0];
  /** Lets this much time go by the way it does in the program, with a look at the agent every 15 seconds. */
  f.pass = async (minutes, each = () => {}) => { for (let step = 0; step < minutes * 4; step++) { f.time += 15_000; each(); await f.goals.pulse.tick(); } };
  f.go = async () => { const id = f.goals.start({ consoleId: 'one', text: 'People can save recipes as favourites.' }); await until(() => f.goal().state === 'draft'); await f.goals.begin({ id }); return id; };
  return f;
}

module.exports = { fixture, until, tick, PNG, LIST };
