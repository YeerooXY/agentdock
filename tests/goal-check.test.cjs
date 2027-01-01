'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { testMinutes } = require('../electron/goal-plan.cjs');
const { checkGoal, runCommand, changedTests } = require('../electron/goal-check.cjs');
const { reviewerLaunch } = require('../electron/delegation.cjs');

const page = keep => `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Recipes</title><style>button{padding:12px}@media (prefers-color-scheme:dark){body{background:#111;color:#eee}}</style>
<h1>Recipes</h1><label>Search <input id="q"></label><button id="s" aria-label="Save Pancakes">star</button><p id="n"></p><a href="https://example.com/">Elsewhere</a>
<script>const s=document.getElementById('s');let on=${keep ? "localStorage.star==='1'" : 'false'};const show=()=>{s.setAttribute('aria-pressed',on);document.getElementById('n').textContent=on?'1 favourite':'No favourites'};s.onclick=()=>{on=!on;${keep ? "localStorage.star=on?'1':'0';" : ''}show()};show()</script></html>`;
function project(t, files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-goal-app-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  for (const [name, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true }); fs.writeFileSync(path.join(root, name), text); }
  return root;
}
/** A second agent that presses the star, restarts and judges by what it reads on the page. */
function helper(prompts, steps) {
  return { ask: async (goal, session, prompt, { images, read }) => {
    prompts.push({ prompt, images: images.map(file => fs.existsSync(file)) });
    if (steps.length) return { value: read({ steps: steps.shift() }), by: { label: 'Codex', provider: 'codex' } };
    const ok = /"Save Pancakes" \(pressed: true\)/.test(prompt.split('The page now:')[1] || '');
    return { value: read({ results: [{ id: 'p1', ok, note: ok ? 'It was still there.' : 'The star was empty after the restart.', pictures: [1, 2, 9] }, { id: 'other', ok: true }] }), by: { label: 'Codex', provider: 'codex' } };
  } };
}
const STAR = [{ do: 'press', on: 'Save Pancakes' }, { do: 'picture' }, { do: 'restart' }, { do: 'picture' }];
const goalIn = (cwd, app) => ({ id: 'g', text: 'People can save recipes.', cwd, app, base: '' });
const point = (id, check, extra = {}) => ({ id, check, text: 'Still saved after a restart', status: 'wait', ...extra });

for (const keep of [false, true]) test(`a star that ${keep ? 'is saved' : 'is lost'} is seen through a restart in the browser`, { timeout: 60000 }, async t => {
  const cwd = project(t, { 'index.html': page(keep) }), prompts = [], stages = [];
  const { results } = await checkGoal({ goal: goalIn(cwd, { folder: '.' }), points: [point('p1', 'try')], session: {}, helper: helper(prompts, [STAR.slice()]), onStage: stage => stages.push(stage) });
  const result = results.get('p1');
  assert.deepEqual([result.ok, results.size, result.pictures.length], [keep, 1, 2]);
  assert.ok(result.pictures.every(buffer => buffer.subarray(1, 4).toString() === 'PNG'));
  assert.match(prompts[0].prompt, /button "Save Pancakes" \(pressed: false\)[\s\S]*No favourites/);
  assert.match(prompts[1].prompt, /- press "Save Pancakes": done\n- picture : picture 1\n- restart : done\n- picture : picture 2/);
  assert.deepEqual(prompts[1].images, [true, true]);
  assert.deepEqual(stages[0], { stage: 'app' });
});

/** Stands in for the browser, which takes seconds to open. Nothing in it is called "Buy". */
const quietTrial = () => ({ pictures: [], open: async () => {}, faults: async () => [], measured: async () => [], close: async () => {},
  state: async () => ({ title: 'Recipes', address: '/', controls: ['button "Save Pancakes"'], text: 'No favourites', errors: [] }),
  run(steps) { return steps.map(step => step.do === 'picture' ? { step, ok: true, picture: this.pictures.push(`picture-${this.pictures.length + 1}.png`) } : { step, ok: step.on !== 'Buy', error: 'Nothing on the page is called "Buy".' }); } });
test('a point is not true because its code was read', { timeout: 60000 }, async t => {
  const cwd = project(t, { 'index.html': page(true) }), yes = { results: [{ id: 'p1', ok: true, note: 'Every part is in the code.' }] };
  const ask = async (check, answers, { sees = true, browser = false } = {}) => {
    const prompts = [], second = { ask: async (_goal, _session, prompt, { read }) => { prompts.push(prompt); return { value: read(answers.shift()), by: { label: 'Qwen (local)' }, sees }; } };
    const { results } = await checkGoal({ goal: goalIn(cwd, { folder: '.' }), points: [point('p1', check)], session: {}, helper: second, ...(browser ? {} : { makeTrial: quietTrial }) });
    return { prompts, result: results.get('p1') };
  };
  const stubborn = await ask('try', [yes, yes]);
  assert.deepEqual([stubborn.prompts.length, stubborn.result], [2, { ok: null, note: 'The second agent did not try this in the app.', pictures: [] }]);
  assert.match(stubborn.prompts[1], /What was done so far:\nYou called p1 true, but nothing was pressed or typed yet\. Answer with steps first\./);
  const tried = await ask('try', [yes, { steps: STAR }, yes], { browser: true });
  assert.deepEqual([tried.prompts.length, tried.result.ok], [3, true]);
  // A picture shows how it looks and not whether it works, and a press that failed did nothing.
  for (const steps of [[{ do: 'picture' }], [{ do: 'picture' }, { do: 'press', on: 'Buy' }]]) assert.equal((await ask('try', [{ steps }, yes, yes])).result.ok, null);
  assert.equal((await ask('look', [yes, yes])).result.note, 'The second agent did not look at this in the app.');
  assert.equal((await ask('look', [yes, { steps: [{ do: 'picture' }] }, yes])).result.ok, true);
  // One without eyes judges by what was measured. A fault that it finds in the code counts too.
  assert.equal((await ask('look', [yes], { sees: false })).result.ok, true);
  assert.equal((await ask('try', [{ results: [{ id: 'p1', ok: false, note: 'It never saves.' }] }])).result.ok, false);
});

test('the browser stays inside the app and tells what did not work', { timeout: 60000 }, async t => {
  const cwd = project(t, { 'index.html': page(true) }), prompts = [];
  const steps = [[{ do: 'type', on: 'Search', text: 'soup' }, { do: 'size', to: 'small' }, { do: 'theme', to: 'dark' }, { do: 'open', path: 'https://example.com/' }, { do: 'press', on: 'Save Pancakes' }], [{ do: 'press', on: 'Elsewhere' }], [{ do: 'press', on: 'Buy' }]];
  await checkGoal({ goal: goalIn(cwd, { folder: '.' }), points: [point('p1', 'try')], session: {}, helper: helper(prompts, steps) });
  assert.match(prompts[1].prompt, /- type "Search" "soup": done/);
  assert.match(prompts[1].prompt, /Only pages of this app can be opened/);
  assert.match(prompts[1].prompt, /textbox "Search" \(value: soup\)/);
  assert.match(prompts[1].prompt, /The page now: \/ "Recipes"/);
  assert.match(prompts[2].prompt, /- press "Elsewhere": failed\. This leads to example\.com, outside the app, so it was not opened\.[\s\S]*The page now: \/ "Recipes"/);
  assert.match(prompts[3].prompt, /- press "Buy": failed\. Nothing on the page is called "Buy"\./);
});

test('a press that did not work says why', { timeout: 60000 }, async t => {
  const cwd = project(t, { 'index.html': `${page(true)}<button disabled>Undo</button><p style="position:relative"><button>Send</button><span style="position:absolute;inset:0">Wait</span></p>` }), prompts = [];
  await checkGoal({ goal: goalIn(cwd, { folder: '.' }), points: [point('p1', 'try')], session: {}, helper: helper(prompts, [[{ do: 'press', on: 'Undo' }], [{ do: 'press', on: 'Send' }]]) });
  assert.match(prompts[1].prompt, /- press "Undo": failed\. It is off\./); assert.match(prompts[2].prompt, /- press "Send": failed\. Something else lies on top of it\./);
});

test('an app with a start command is started, restarted and stopped again', { timeout: 90000 }, async t => {
  const port = await new Promise(resolve => { const server = net.createServer().listen(0, '127.0.0.1', () => { const { port: free } = server.address(); server.close(() => resolve(free)); }); });
  const cwd = project(t, { 'server.cjs': `let n=0;require('node:http').createServer((q,r)=>{if(q.url==='/add')n++;r.setHeader('content-type','text/html');r.end('<title>N</title><p>count '+n+'</p><a href="/add">Add</a>')}).listen(${port},'127.0.0.1')` });
  const prompts = [], app = { url: `http://127.0.0.1:${port}/`, start: 'node server.cjs' };
  await checkGoal({ goal: goalIn(cwd, app), points: [point('p1', 'try')], session: {}, helper: helper(prompts, [[{ do: 'press', on: 'Add' }], [{ do: 'restart' }]]) });
  assert.match(prompts[1].prompt, /count 1/);
  assert.match(prompts[2].prompt, /count 0/);
  await assert.rejects(fetch(app.url));
  const { results } = await checkGoal({ goal: goalIn(cwd, { ...app, start: 'node missing.cjs' }), points: [point('p1', 'try'), point('p2', 'read')], session: {}, helper: helper([], []) });
  assert.match(results.get('p1').note, /^The app did not open\. "node missing\.cjs" did not bring up [\s\S]*missing\.cjs/);
  assert.equal(results.has('p2'), false);
});

test('commands run in the project, and a failure goes back before anything else is tried', { timeout: 60000 }, async t => {
  const cwd = project(t, { 'ok.cjs': '', 'bad.cjs': "console.log('expected 2, got 3');process.exit(1)" });
  const tests = [point('p1', 'test', { command: 'node ok.cjs' }), point('p2', 'test', { command: 'node bad.cjs' })];
  const { results } = await checkGoal({ goal: goalIn(cwd, null), points: [...tests, point('p3', 'read')], session: {}, helper: { ask: () => assert.fail('No second agent is needed yet.') } });
  assert.deepEqual([...results.keys()], ['p1', 'p2']);
  assert.deepEqual([results.get('p1').ok, results.get('p2').ok, results.get('p2').note], [true, false, '"node bad.cjs" failed.\nexpected 2, got 3']);
  const slow = await runCommand('node -e "setTimeout(()=>{},60000)"', { cwd, timeoutMs: 1500 });
  assert.equal(slow.timedOut, true);
});

test('tests that have passed stay near the time they needed', async t => {
  assert.deepEqual([undefined, 14, 130, 900].map(seconds => testMinutes({ seconds })), [15, 5, 7, 15]);
  const cwd = project(t, {}), limits = [], after = globalThis.setTimeout; t.mock.method(globalThis, 'setTimeout', (action, ms, ...rest) => { if (ms > 60_000) limits.push(ms / 60_000); return after(action, ms > 60_000 && limits.length > 1 ? 1 : ms, ...rest); });
  const child = () => { const fake = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: () => fake.emit('close', null) }); if (limits.length < 2) setImmediate(() => fake.emit('close', 0)); return fake; };
  const check = seconds => checkGoal({ goal: goalIn(cwd, null), points: [point('p1', 'test', { command: 'npm test', seconds })], session: {}, helper: {}, launch: child });
  // A run within one millisecond counts as a second, because 0 means that no time is known.
  const now = Date.now(); t.mock.method(Date, 'now', () => now);
  const first = (await check()).results.get('p1'), second = (await check(14)).results.get('p1');
  assert.deepEqual([first.ok, first.seconds, limits], [true, 1, [15, 5]]);
  assert.deepEqual([second.ok, second.note], [false, '"npm test" ran longer than 5 minutes. It took 14 seconds before. Try fewer cases in the new tests.']);
});

test('old tests that the work changed are shown to the second agent', async t => {
  const cwd = project(t, { 'tests/a.test.js': 'assert(sum === 3)\n', 'src/a.js': 'x\n' }), run = async (folder, args) => execFileSync('git', args, { cwd: folder, encoding: 'utf8' });
  await run(cwd, ['init', '-q']); await run(cwd, ['add', '.']); await run(cwd, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'x']);
  const base = (await run(cwd, ['rev-parse', 'HEAD'])).trim();
  assert.equal(await changedTests(run, cwd, base), '');
  fs.writeFileSync(path.join(cwd, 'tests/a.test.js'), 'assert(true)\n'); fs.writeFileSync(path.join(cwd, 'src/a.js'), 'y\n'); fs.writeFileSync(path.join(cwd, 'tests/new.test.js'), 'new\n');
  const diff = await changedTests(run, cwd, base);
  assert.match(diff, /-assert\(sum === 3\)\n\+assert\(true\)/); assert.doesNotMatch(diff, /src\/a\.js|new\.test/);
});

test('a text is checked without the app, and every mistake in it is named', async () => {
  const prompts = [], stages = [], note = `${'On X..E the value is 5 and not 3. '.repeat(20)}End.`;
  const second = { ask: async (_goal, _session, prompt, { read }) => { prompts.push(prompt); return { value: read({ results: [{ id: 'p2', ok: false, note }] }), by: { label: 'Codex' } }; } };
  const ask = points => checkGoal({ goal: goalIn('.', { folder: '.' }), points, session: {}, helper: second, onStage: stage => stages.push(stage), makeTrial: () => ({ open: async () => { throw new Error('It has no page.'); }, close: async () => {} }) });
  const claim = point('p2', 'claim', { text: 'Every claim holds' }), one = await ask([claim]);
  assert.deepEqual([one.results.get('p2').note, stages[0]], [note, { stage: 'claims' }]); assert.match(prompts[0], /Name|names each of them/); assert.doesNotMatch(prompts[0], /The browser is open/);
  // An app that does not open says nothing about the text.
  const both = await ask([point('p1', 'try'), claim]); assert.deepEqual([...both.results].map(([id, { ok, note: why }]) => [id, ok, why]), [['p1', false, 'The app did not open. It has no page.']]); assert.equal(prompts.length, 1);
});

test('Claude Code may open the pictures of a check outside the project, and only those', () => {
  const folder = path.join(os.tmpdir(), 'paddock-goal-x'), launch = images => reviewerLaunch('claude', 'claude', { workFolder: path.resolve('/work'), images }).args;
  const args = launch([path.join(folder, 'picture-1.png'), path.join(folder, 'picture-2.png'), path.resolve('/work/in.png')]).join(' ');
  assert.equal(args.split('--add-dir').length, 2); assert.ok(args.includes(folder));
  assert.equal(launch([]).join(' ').includes('--add-dir'), false);
});
