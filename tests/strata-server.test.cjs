'use strict';
// Starting and stopping the model on this PC from Paddock. Strata, Windows and the graphics card are stand-ins.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { StrataServer } = require('../electron/strata-server.cjs'), { StrataReadiness } = require('../electron/local-models.cjs');

const presets = [{ name: 'Old', family: 'qwen', model: 'IQ2_XS', port: 8080, last_used: '2026-10-30 13:41' }, { name: 'Big "256k"', family: 'qwen', model: 'IQ2_XS', port: 8080, last_used: '2026-12-30 13:37' }, { name: 'Elsewhere', model: 'IQ2_XS', port: 9000, last_used: '2026-12-31' }];
const saved = (more = {}) => ({ id: 'strata', name: 'Strata', protocol: 'chat', url: 'http://127.0.0.1:8080/v1/chat/completions', keyId: '', ...more });
const bare = ({ memory, ...rest }) => rest;
const settled = (time = 5) => new Promise(resolve => setTimeout(resolve, time));
function setup(t, { card = '1200, 16303\n' } = {}) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-strata-')), home = path.join(folder, 'terminal', 'current'); t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  fs.mkdirSync(path.join(home, 'python'), { recursive: true }); fs.writeFileSync(path.join(home, 'python', 'python.exe'), ''); fs.writeFileSync(path.join(home, 'strata.py'), '');
  fs.mkdirSync(path.join(home, 'data')); fs.writeFileSync(path.join(home, 'data', 'gguf_fingerprints.json'), JSON.stringify({ 'qwen/IQ2_XS': { arch: 'qwen4exp', expert_bytes: { Q2_0: 13 * 2 ** 30, IQ2_S: 20 * 2 ** 30 } }, 'qwen36/UD': { arch: 'qwen35moe', expert_bytes: { Q4: 20 * 2 ** 30 } } }));
  const pc = { card, presets, on: false, running: [], state: 'idle', starts: [], stops: [], left: [], free: 40, chosen: null, answers: [], lists: 0, time: 1e12, logs: [], problems: [], shown: [], profiles: [saved()], finish: null, slow: 0, whileStopping: null, stopSays: 'Stopped big-256k.' };
  const runner = async (program, args) => {
    const name = path.basename(program); if (name === 'nvidia-smi') return pc.card;
    if (args.includes('--list-presets')) { pc.lists++; return JSON.stringify({ presets: pc.presets }); }
    if (args.includes('--status')) { pc.shown.push(models.summary().starts); return pc.silent ? 'Traceback' : JSON.stringify({ running: pc.on ? [{ name: 'big-256k', port: 8080, state: 'ready' }] : pc.running }); }
    if (args.includes('--stop')) { pc.stops.push(args.at(-1)); await pc.whileStopping?.(); if (pc.stopSays.startsWith('Stopped')) pc.on = false; return pc.stopSays; }
    pc.starts.push(args.slice(2));
    await new Promise((resolve, reject) => { pc.finish = error => { if (error) reject(error); else { pc.on = true; resolve(); } }; }); return '';
  };
  const file = path.join(folder, 'started.json'), make = () => new StrataServer({ file, folder, runner, alone: (program, args) => { pc.left.push(args.slice(1)); }, chosen: () => pc.chosen, freeMemory: () => pc.free * 2 ** 30, allMemory: () => 64 * 2 ** 30, now: () => pc.time, log: line => pc.logs.push(line) });
  const fetcher = async url => { const { on } = pc; if (pc.slow) await settled(pc.slow); if (!on) throw new Error('refused'); return { ok: true, status: 200, json: async () => url.endsWith('/metrics') ? { live: { state: pc.state }, requests: pc.answers } : { data: [{ id: 'qwen-iq2_xs' }] } }; };
  const server = make(), models = new StrataReadiness({ getProfiles: () => pc.profiles, fetcher, now: () => pc.time, onProblem: message => pc.problems.push(message), server });
  // A minute at a time, the way Paddock looks after it.
  const pass = async (minutes, needed) => { for (; minutes > 0; minutes--) { pc.time += 60_000; await models.refresh(); await models.rest(needed); } };
  const start = async options => { await models.start(options); pc.finish(); await settled(); };
  return { pc, server, models, make, pass, start, consoles: (...states) => { models.heard(states.map((state, index) => ({ id: `c${index}`, alive: true, launchModel: 'strata/local', state }))); return settled(); } };
}

test('a new console starts the model that is off, once, and does not wait for it', async t => {
  const { pc, models, server } = setup(t);
  assert.deepEqual([(await models.check()).problem, models.choice().starts, bare(models.summary())], [null, 'can', { readiness: 'offline', context: null, starts: 'can' }]);
  await Promise.all([models.mustAnswer(), models.mustAnswer()]); await models.mustAnswer();
  assert.deepEqual(pc.starts, [['--preset', 'Big "256k"', '--set', 'mmap-experts=on', '--set', 'resident-experts=off', '--set', 'resident-budget-gib=24', '--set', 'conversation-cache-mib=2048', '--no-tui', '--yes']]);
  assert.deepEqual([models.choice().starts, models.choice().problem, models.snapshot().available], ['now', null, false], 'tasks wait until it answers');
  await assert.rejects(models.stop(), /still starting/);
  pc.slow = 15; void models.refresh(); pc.finish(); await settled(80); pc.slow = 0;
  assert.deepEqual([bare(models.summary()), server.starting, pc.problems], [{ readiness: 'ready', context: null, stops: true }, null, []], 'a look that began before it answered does not count');
});

test('while it is off, Strata is asked for its saved setups once', async t => {
  const { pc, models, pass } = setup(t); await pass(20); assert.deepEqual([pc.lists, models.choice().starts], [1, 'can']);
  pc.on = true; await models.refresh(); pc.on = false; await pass(3); assert.equal(pc.lists, 2, 'another setup may have run in between');
  const none = setup(t); none.pc.presets = []; await none.pass(12); assert.ok(none.pc.lists <= 3); assert.match(none.models.choice().problem, /Start its server/);
  none.pc.presets = presets; await none.pass(6); assert.equal(none.models.choice().starts, 'can', 'a setup that was saved later is found');
});

test('it does not start beside a game, without a saved setup, or twice', async t => {
  const { pc, models } = setup(t, { card: '15700, 16303\n' });
  await assert.rejects(models.mustAnswer(), /uses 15 GB of graphics memory\. Close it/); assert.deepEqual([pc.starts, models.choice().starts], [[], 'can'], 'it can be tried again');
  pc.running = [{ name: 'big-256k', port: 8080, state: 'starting' }]; await models.mustAnswer(); assert.deepEqual([pc.starts, [...new Set(pc.shown)]], [[], ['can']], 'the console waits for the one that Strata starts already, and nobody is told that Paddock does');
  await assert.rejects(models.start(), /already runs this model/); pc.running = [];
  pc.card = '15700, 16303\n900, 16303\n'; await models.mustAnswer(); assert.equal(pc.starts.length, 1, 'a second card is free'); pc.finish(); await settled(); pc.on = false;
  for (const other of [{ url: 'http://127.0.0.1:8081/v1/chat/completions' }, { model: 'llama.gguf', runtime: 'server' }, { model: 'qwen-iq2_xs', runtime: 'ollama' }]) {
    pc.profiles = [saved(other)]; await assert.rejects(models.mustAnswer(), /not running\. Start its server/, JSON.stringify(other));
  }
  pc.profiles = [saved({ model: 'qwen-iq2_xs', runtime: 'server' })]; await models.refresh(); assert.equal(models.choice().starts, 'can');
});

test('a start that fails gives the reason and can be repeated', async t => {
  const { pc, models, make } = setup(t); await models.mustAnswer(); pc.finish(Object.assign(new Error('exit 2'), { stdout: 'Loading\n', stderr: 'strata: Not enough free memory: 38 GB are needed.\n' })); await settled();
  assert.equal(models.summary().problem, 'The local model could not be started. Strata says: Not enough free memory: 38 GB are needed.'); assert.deepEqual([models.summary().starts, pc.problems.length, make().started], ['can', 1, null]);
  await models.mustAnswer(); assert.equal(models.summary().problem, undefined); pc.finish(); await settled();
  assert.equal(models.summary().readiness, 'ready');
});

test('it stops when its consoles are closed or rest for long, and not while something uses it', async t => {
  const { pc, models, make, pass, start, consoles } = setup(t); await consoles('open'); await start({ auto: true });
  await pass(25); await consoles('active'); await pass(90); await consoles('ready'); await pass(28); assert.deepEqual(pc.stops, [], 'an open console keeps it for a while');
  await pass(3); assert.deepEqual([pc.stops, models.choice().readiness, make().started], [['Big "256k"'], 'offline', null]);
  await start({ auto: true }); await consoles(); await pass(1); await consoles('open'); await pass(5); await consoles(); await pass(1); assert.equal(pc.stops.length, 1, 'a console that opens soon after another finds it');
  await pass(60, true); pc.state = 'generating'; await pass(60); pc.state = 'idle'; await pass(1); assert.equal(pc.stops.length, 1, 'tasks and checks keep it');
  models.server = make(); await pass(1); assert.equal(pc.stops.length, 1, 'a restart of Paddock is no reason to stop at once'); await pass(2); assert.equal(pc.stops.length, 2);
});

test('a model that a person started stays, one from elsewhere is never touched, and Paddock takes its own along when it quits', async t => {
  const { pc, models, server, make, pass, start } = setup(t);
  pc.on = true; await pass(120); server.leave(); assert.deepEqual([pc.stops, pc.left, models.summary().stops], [[], [], undefined]); await assert.rejects(models.stop(), /did not start this model/); pc.on = false;
  await start(); await pass(120); assert.deepEqual([pc.stops, models.summary().stops], [[], true]);
  pc.stopSays = 'Could not stop big-256k: busy.'; await assert.rejects(models.stop(), /could not be stopped/); pc.whileStopping = () => { pc.on = false; }; pc.silent = true; await assert.rejects(models.stop(), /could not be stopped/); assert.equal(make().started.name, 'Big "256k"', 'nobody knows whether it still runs');
  // Strata says this too when it had to end an answer, and then the model is gone.
  pc.silent = false; await models.stop(); assert.deepEqual([make().started, models.summary().readiness], [null, 'offline']); pc.stopSays = 'Stopped big-256k.'; pc.whileStopping = null; pc.stops.length = 0; await start();
  server.leave(); assert.deepEqual(pc.left, [['launch', '--stop', '--preset', 'Big "256k"']]);
  pc.profiles = [saved({ model: 'llama3', runtime: 'ollama', url: 'http://127.0.0.1:11434/v1/chat/completions' })]; await pass(1); assert.equal(models.summary().stops, undefined, 'the button is about the chosen model');
  await pass(3); assert.equal(pc.stops.length, 1, 'nobody could stop it any more after another model was chosen');
  pc.profiles = [saved()]; await start(); pc.on = false; pc.running = [{ name: 'big-256k', port: 8080 }]; await pass(5); assert.ok(make().started, 'it only answers late'); pc.running = []; await pass(5); assert.deepEqual([pc.stops.length, make().started], [1, null], 'it was stopped in Strata');
});

test('a message to a model that is off starts it, and gets the reason when that does not work', async t => {
  const { pc, models, pass, start, consoles } = setup(t, { card: '15700, 16303\n' }), want = (origin = 'http://127.0.0.1:8080') => models.wanted(origin).then(() => 'ask again', ({ message }) => message);
  await consoles('open', 'active'); assert.equal(pc.starts.length, 0, 'a console alone needs no model'); assert.match(await want(), /graphics memory/); pc.card = '900, 16303\n';
  // OpenCode asks for the answer and for a title at once.
  const both = Promise.all([want(), want()]); await settled(); assert.deepEqual([models.summary().starts, await models.activity()], ['now', { state: 'starting' }]); pc.finish(); assert.deepEqual([await both, pc.starts.length], [['ask again', 'ask again'], 1]);
  pc.on = false; await models.refresh(); const failed = want(); await settled(); pc.finish(Object.assign(new Error('exit 2'), { stderr: 'strata: No room.\n' })); assert.match(await failed, /Strata says: No room\./);
  assert.match(await want('http://127.0.0.1:9000'), /not running\. Start its server/, 'another model was chosen since');
  // What works with a model that somebody stops does not bring it back. The next message does, in any console.
  await models.consoleProfiles(); const [relay] = models.relays.values(); t.after(() => relay.server.close()); let cuts = 0; relay.cut = () => cuts++;
  await start(); await consoles('active', 'ready'); relay.had(); pc.slow = 15; void models.refresh(); let held; pc.whileStopping = async () => { await settled(1); held = relay.stopping(); }; await Promise.all([models.stop(), models.stop()]); pc.slow = 0;
  assert.deepEqual([pc.stops.length, models.summary().readiness, cuts, held, relay.stopping()], [1, 'offline', 2, true, false]); await assert.rejects(models.stop(), /did not start/); assert.equal(cuts, 2);
  await consoles('active', 'ready'); assert.match(await want(), /was stopped\. Send your message again/); assert.equal(pc.starts.length, 3);
  await consoles('active', 'active'); const next = want(); await settled(); pc.finish(); assert.deepEqual([await next, pc.starts.length], ['ask again', 4]);
  relay.had(); pc.on = false; await models.refresh(); assert.match(await want(), /was stopped/, 'it was stopped in Strata'); await consoles('ready', 'active'); assert.equal(models.served, true); await consoles('ready', 'ready'); assert.equal(models.served, false); pc.on = true; await models.refresh();
  let late; await consoles('ready'); pc.whileStopping = async () => { await settled(1); late = want(); await settled(20); }; await pass(31); await settled(); pc.finish(); assert.deepEqual([await late, pc.stops.length, pc.starts.length, models.summary().stops], ['ask again', 2, 5, true], 'a message in the moment it stops');
});

test('a console reaches a model that Paddock can start through Paddock, and any other server directly', async t => {
  const { pc, models } = setup(t), [{ url, ...rest }] = await models.consoleProfiles(), { url: direct, ...known } = saved(); t.after(() => models.relays.forEach(relay => relay.server.close()));
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/v1\/chat\/completions$/); assert.notEqual(url, direct); assert.deepEqual(rest, known); assert.equal((await models.consoleProfiles())[0].url, url, 'one address for all of them'); assert.equal(pc.profiles[0].url, direct);
  for (const other of [{ model: 'llama3', runtime: 'ollama' }, { url: 'http://127.0.0.1:8081/v1/chat/completions' }, { protocol: 'responses' }]) { pc.profiles = [saved(other)]; assert.deepEqual(await models.consoleProfiles(), pc.profiles, JSON.stringify(other)); }
});

test('it gets the RAM that was chosen, as far as that is free, and real answers correct the expected speed', async t => {
  const { pc, server, models, make, start } = setup(t), limit = () => Number(/resident-budget-gib=(\d+)/.exec(pc.starts.at(-1).join(' '))?.[1]) || null;
  const again = async (free, chosen) => { Object.assign(pc, { on: false, free, chosen }); await models.refresh(); return models.summary().memory; };
  const speed = ({ steps }, gb) => steps.find(([amount]) => amount === gb)[1];
  let memory = await again(40, null); assert.deepEqual([memory.gb, memory.free, memory.fits, memory.steps.at(0)[0], memory.steps.at(-1)[0], speed(memory, 24)], [32, 40, 34, 12, 34, 81], 'without a choice 8 GB stay free');
  memory = await again(40, 24); assert.equal(memory.gb, 24); await start(); assert.equal(limit(), 16); assert.deepEqual(Object.keys(models.summary().memory), ['gb', 'steps'], 'while it runs, the choice is for the next start');
  // Half as fast as expected. The real server also lists answers of one word, without a speed.
  const pace = () => make().paces['qwen/IQ2_XS'].toFixed(2); pc.answers = [{ time: 6, output_tokens: 1, decode_tok_s: null }, { time: 5.5, output_tokens: 20, decode_tok_s: 5 }, { time: 5, output_tokens: 2000, decode_tok_s: 40.5 }]; await models.rest(); await models.rest();
  assert.equal(pace(), '0.75', 'a long answer counts, a short one hardly'); pc.answers.unshift({ time: 7, output_tokens: 2000, decode_tok_s: 40.5 }); await models.rest(); await models.rest();
  memory = await again(22, 24); assert.deepEqual([memory.gb, memory.fits, speed(memory, 24), pace()], [24, 18, 50, '0.62'], 'each answer counts once'); await start(); assert.equal(limit(), 10, 'it takes what is free');
  memory = await again(15, 24); assert.equal(memory.fits, 0); await assert.rejects(models.mustAnswer(), /Only 15 GB of memory are free, and the local model needs 16/);
  // An engine without such a limit starts the way it was saved.
  pc.presets = [{ name: 'Own', family: 'qwen36', model: 'UD', port: 8080 }]; server.presets = null; assert.equal(await again(40, 24), undefined); await start(); assert.deepEqual(pc.starts.at(-1), ['--preset', 'Own', '--no-tui', '--yes']);
});

test('what the model itself takes says nothing about its next start', async t => {
  const { pc, models } = setup(t); await models.mustAnswer(); const { starts, memory } = models.summary(); pc.free = 14; await models.refresh();
  assert.deepEqual([starts, memory.gb, Object.keys(memory), models.summary().memory], ['now', 32, ['gb', 'steps'], memory], 'while it loads');
  pc.finish(); await settled(); await models.refresh(); assert.deepEqual(models.summary().memory, memory, 'and while it runs');
  pc.on = false; await models.refresh(); assert.equal(models.summary().memory.fits, 0);
});
