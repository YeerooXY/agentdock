'use strict';
// Workers in the real phone app on an Android emulator, connected to the real app on this PC: a task that a console
// handed out shows its worker below that console, with its mark, and opens like a chat. No agent starts.
// How to start it: docs/release-check.md.
const assert = require('node:assert/strict'), path = require('node:path');
const { emulator, testProfile, startApp, pair } = require('./fixtures/phone-emulator.cjs');

// Runs inside the app: two workers get their consoles the way the task loop opens them.
const openWorkers = async (_electron, { file, repo, consoleKey }) => {
  const { TaskLoop } = process.mainModule.require(file), { listed } = TaskLoop.prototype;
  const loop = await new Promise(resolve => { TaskLoop.prototype.listed = function () { TaskLoop.prototype.listed = listed; resolve(this); return listed.call(this); }; });
  for (const [id, title, key, provider, model] of [['cart', 'Rebuild the cart summary', consoleKey, 'codex', 'gpt-6.2-sol'], ['start', 'Measure the start on an old phone', 'closed-long-ago', 'claude', 'sonnet']]) {
    const step = { provider, model, accountId: null, state: 'running' };
    const job = { id, title, repo, workFolder: repo, state: 'implementing', originConsoleKey: key, startedAt: Date.now(), criteria: '', checks: [], log: [], unresolved: [],
      rounds: [{ attemptId: `${id}-1`, implement: step }], maxRounds: 2, implementer: { ...step, label: provider }, reviewer: null };
    loop.jobs.set(id, job);
    loop.workers.open(job, step).state = 'active';
    loop.changed(job);
  }
};

const phone = emulator(path.join(__dirname, '../artifacts/phone-workers')), { profile, repo, remove } = testProfile('phone-workers');
let app;
(async () => {
  const started = await startApp(profile), { call } = started; app = started.app;
  for (const name of ['Baker', 'Notes']) await call('session.create', { provider: 'shell', cwd: repo, name });
  const { consoleKey } = (await call('state')).sessions.find(item => item.name === 'Baker');
  await pair(phone, call);
  await Promise.all([app.evaluate(openWorkers, { file: path.resolve(__dirname, '../electron/task-loop.cjs'), repo, consoleKey }), new Promise(resolve => setTimeout(resolve, 300)).then(() => call('state'))]);

  await phone.tap(/^Baker\n/); await phone.tap(/^All consoles/);
  await phone.tap(/^4\nAll$/);
  const top = async name => (await phone.see(name)).y;
  const baker = await top(/\nBaker\n/), cart = await top(/Rebuild the cart summary\n/), notes = await top(/\nNotes\n/), start = await top(/Measure the start on an old phone\n/);
  phone.picture('all-consoles');
  assert.ok(baker < cart && cart < notes && notes < start, 'the worker stands below its console, and the one without a console at the end');
  console.log('PASS workers stand below the console that started them');

  await phone.tap(/Rebuild the cart summary\n/); await phone.see(/^Rebuild the cart summary\n/); phone.picture('worker');
  await phone.tap(/^Rebuild the cart summary\n/); await phone.see(/Worker for Baker/); phone.picture('menu');
  console.log('PASS a worker opens and names its console in the menu');
})().catch(error => { console.error(error); phone.picture('failed'); process.exitCode = 1; }).finally(async () => { await app?.close().catch(() => {}); remove(); });
