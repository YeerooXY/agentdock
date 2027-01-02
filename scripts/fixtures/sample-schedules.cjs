'use strict';
// Schedules for rendered checks, kept by the real service, so that the window gets what Paddock sends it. Runs only look
// as if an agent worked: nothing is opened and no time passes by itself.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { Schedules } = require('../../electron/schedules.cjs');

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR, ALL = [0, 1, 2, 3, 4, 5, 6], WEEK = [1, 2, 3, 4, 5];
const services = new WeakMap();
const date = at => new Date(at).toLocaleDateString('sv-SE');

function samples(now) {
  const run = (id, ago, state, more = {}) => ({ id, at: now - ago, state, reason: '', ...(['done', 'failed', 'stopped'].includes(state) ? { endedAt: now - ago + 4 * MINUTE } : {}), ...more });
  const chat = id => ({ consoleKey: `schedule-${id}`, chatId: `chat-${id}`, sent: true });
  const codex = { provider: 'codex', accountId: 'codex:default', permissions: 'default', projectId: 'p-shop' }, work = { provider: 'claude', accountId: 'claude-work', permissions: 'unrestricted', projectId: 'p-shop' };
  return [
    { id: 's-links', proposed: true, by: 'Checkout page', name: 'Check the shop for broken links', when: { kind: 'days', days: [1], time: '08:00' }, launch: codex, chat: 'new',
      text: 'Open every page of the shop and follow each link.\n\nList the broken ones with the page they are on and what they should lead to. Do not change any files.' },
    { id: 's-morning', on: true, name: 'Morning overview', text: 'Look at what changed since yesterday and at what is still open. Tell me in five lines what matters today.', when: { kind: 'days', days: WEEK, time: '09:00' }, launch: { ...work, model: 'claude-opus-5-6', effort: 'high' }, chat: 'same', runs: [
      run('r-m1', 5 * HOUR, 'done', { ...chat('m'), summary: 'Two changes since yesterday: the delivery date on the checkout page and the tax rates. The shipping rate for Norway is still open. All 42 tests pass.' }),
      run('r-m2', 29 * HOUR, 'skipped', { reason: 'The run before it still waited for your answer.', times: 3 }), run('r-m3', 2 * DAY + 5 * HOUR, 'stopped', { ...chat('m3'), reason: 'You stopped it.' }), run('r-m4', 9 * DAY, 'done', { ...chat('m4'), summary: 'Nothing changed.' })] },
    { id: 's-tests', on: true, name: 'Run every test and find the cause when one fails on a phone', text: 'Run all tests.', when: { kind: 'days', days: ALL, time: '00:00', hours: 6, to: '23:59' }, launch: codex, chat: 'new', runs: [
      run('r-t1', 3 * MINUTE, 'working', { ...chat('t'), consoleKey: 'key-3' }), run('r-t2', 6 * HOUR, 'failed', { ...chat('t2'), reason: 'The agent stopped with an error several times.' })] },
    { id: 's-notes', on: true, name: 'Sum up the new lecture notes', text: 'Sum up what is new.', when: { kind: 'days', days: [0, 1, 3], time: '18:30' }, launch: { provider: 'claude', accountId: 'claude-side', permissions: 'default', projectId: 'p-notes' }, chat: 'new', runs: [
      run('r-n1', 20 * MINUTE, 'waiting', { ...chat('n'), consoleKey: 'key-4', until: now + 37 * MINUTE })] },
    { id: 's-local', name: 'Names for the harbour levels', text: 'Think of ten names.', when: { kind: 'once', date: date(now + 2 * DAY), time: '07:15' }, launch: { provider: 'opencode', accountId: 'opencode:strata', permissions: 'default', cwd: 'C:\\Projects\\harbour-game\\a-folder-with-a-deliberately-long-name-for-small-windows' }, chat: 'new', late: false, runs: [] }
  ];
}
/** The saved schedules of this workspace, none of them unless they were shown. The consoles that they name are those of the state. */
function serviceOf(state, saved = []) {
  if (services.has(state)) return services.get(state);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-schedules-'));
  fs.writeFileSync(path.join(root, 'schedules.json'), JSON.stringify({ schedules: saved.map(item => ({ ...item, nextAt: null })) }));
  const service = new Schedules(root, { getSessions: () => ({ items: new Map(state.sessions.map(item => [item.id, item])) }) });
  // What was at work ends with Paddock. Here it goes on.
  for (const raw of saved) { const item = service.get(raw.id); item.runs.forEach((run, index) => Object.assign(run, raw.runs[index])); if (item.on) service.turn({ id: item.id, on: true }); }
  fs.rmSync(root, { recursive: true, force: true }); service.save = () => service.emit('changed');
  services.set(state, service); return service;
}
const show = state => { state.workbench.schedules = serviceOf(state).list(); };
const command = use => (state, payload) => { const service = serviceOf(state); let value; try { value = use(service, payload, state); } finally { show(state); } return value ?? true; };
const scheduleCommands = {
  'workbench.schedules.put': command((service, payload) => service.put(payload)),
  'workbench.schedules.turn': command((service, payload) => service.turn(payload)),
  'workbench.schedules.remove': command((service, payload) => service.remove(payload)),
  'workbench.schedules.cancel': command((service, payload) => service.cancel(payload)),
  'workbench.schedules.run': command((service, { id }) => {
    const item = service.get(id); if (item.runs[0]?.state === 'working') throw new Error('It is running already.');
    service.add(item, { id: `r-${item.runs.length}-${id}`, at: Date.now(), state: 'starting', reason: '' });
  }),
  'workbench.schedules.open': command((service, { id, runId }, state) => {
    const run = service.get(id).runs.find(entry => entry.id === runId), open = state.sessions.find(session => session.consoleKey === run.consoleKey); if (open) return open;
    const again = { ...structuredClone(state.sessions[0]), id: 'session-again', consoleKey: run.consoleKey, launchId: 'launch-again', slot: 6, name: service.get(id).name, state: 'open' }; state.sessions.push(again); return again;
  })
};
module.exports = { showSchedules(state) { serviceOf(state, samples(Date.now())); show(state); }, scheduleCommands };
