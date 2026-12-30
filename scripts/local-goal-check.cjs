'use strict';
// "Keep going" with a model on this PC: the real app, the installed OpenCode as agent and as second agent, and a small
// server that answers for the model. The list has two points, and each gets a chat of its own in the same console. The
// agent says that the first is done although a test fails, Paddock sends it back, it asks the person something and
// repairs the file. In the second chat Pause stops it in the middle of its work, it goes on, and it comes to an end when
// it hears that its time is over. Then the phone's chat has both chats, and after a restart the console goes on with
// them. No model runs. Pictures go to artifacts/local-goal.
// Usage: python scripts/hidden-desktop.py 120 "node scripts/local-goal-check.cjs <opencode.exe>"
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { testProfile, startApp, wait } = require('./fixtures/phone-emulator.cjs'), { OFFLINE, modelServer } = require('./fixtures/model-server.cjs');
const program = path.resolve(process.argv[2] || ''), out = path.resolve(__dirname, '../artifacts/local-goal'); fs.mkdirSync(out, { recursive: true });
if (!process.argv[2] || !fs.existsSync(program)) throw new Error('Name the installed program: node scripts/local-goal-check.cjs <opencode.exe>');
const { profile, repo, remove } = testProfile('local-goal', { restoreConsoles: true, consoleDefaults: { provider: 'opencode', name: 'Bakery' }, grid: { columns: 2, rows: 2 } });
fs.writeFileSync(path.join(repo, 'check.cjs'), "const bread = require('./bread.cjs'); if (bread(2, 3) !== 6) { console.error('2 breads for 3 cost ' + bread(2, 3)); process.exit(1); }\n");
const file = path.join(repo, 'bread.cjs'), write = sign => ({ tool: 'write', input: { filePath: file, content: `module.exports = (count, price) => count ${sign} price;\n` } });
const ONE = 'Two breads for 3 cost 6', TWO = 'The price is worked out in one place', task = text => `Your task in this chat:\\n${text}`;

// These run inside the app. The test mode offers no accounts, so the model on this PC is named here.
const prepare = (_electron, [folder, executable]) => {
  const load = name => process.mainModule.require(`${folder}/${name}.cjs`), { GoalHelper } = load('goal-helper'), { strataTaskCandidates } = load('local-models'), accounts = GoalHelper.prototype.accounts;
  GoalHelper.prototype.accounts = function (session) { const loop = this.getLoop(); loop.candidates = () => strataTaskCandidates(executable, loop.getProfiles(), { available: true, readiness: 'ready' }); return accounts.call(this, session); };
  for (const [name, file] of [['Sessions', 'sessions'], ['Goals', 'goals']]) { const { prototype } = load(file)[name], { list } = prototype; prototype.list = function () { globalThis[`check${name}`] = this; return list.call(this); }; }
};
// What OpenCode reports, for the message of a step that did not happen.
const record = () => {
  const load = globalThis.fetch, from = Date.now(), lines = globalThis.checkReports = [], note = (...words) => { lines.push([((Date.now() - from) / 1000).toFixed(1), ...words].join(' ')); };
  globalThis.fetch = async (url, options) => {
    if (!String(url).endsWith('/event')) return load(url, options);
    const response = await load(url, options).catch(error => { if (!/refused|before|ECONN/i.test(`${error.cause?.code}`)) note('no answer', error.cause?.code || error.message); throw error; }); note('listens', response.status); const [body, mine] = response.body.tee();
    void (async () => { let rest = ''; for await (const part of mine) { rest += Buffer.from(part); const blocks = rest.split('\n\n'); rest = blocks.pop(); for (const block of blocks) { const { type, properties: { sessionID = '', status } = {} } = JSON.parse(block.replace(/^data:/, '')); if (/^session\.(status|idle|error|created)|\.asked|\.replied/.test(type)) note(type, status?.type || '', sessionID.slice(-4)); } } note('end'); })().catch(error => note('cut', error.message));
    return { ok: response.ok, body };
  };
};
const chatOf = (_electron, [folder, id]) => new (process.mainModule.require(`${folder}/mobile-chat.cjs`).ChatTranscripts)().read(globalThis.checkSessions.items.get(id)).then(({ items = [] }) => items);
const timeUp = () => { const goals = globalThis.checkGoals; return goals.timeUp(goals.items[0], () => true); };
const started = Date.now(), log = (...words) => console.log(((Date.now() - started) / 1000).toFixed(1).padStart(5), ...words);
let app, server; const tasks = [], rounds = [];
(async () => {
  server = await modelServer(async ({ last, text, results, asked: { messages, max_tokens, reasoning_budget_tokens } }) => {
    assert.deepEqual([max_tokens, reasoning_budget_tokens], [24576, 12288], 'a long file fits into a reply after the thoughts');
    const mine = messages.filter(message => message.role === 'user').map(message => JSON.stringify(message.content)).join('\n'); await wait(500);
    if (mine.includes('You help a person say when')) return JSON.stringify({ app: null, points: [{ text: ONE, check: 'test', command: 'node check.cjs' }, { text: TWO, check: 'read' }] });
    if (mine.includes('You check whether a piece of work')) return JSON.stringify({ results: [{ id: 'p2', ok: true, note: 'bread.cjs is the only place.' }] });
    if (last.includes('Your task in this chat:')) tasks.push(JSON.parse(last).content);
    if (text.includes(task(TWO))) {
      if (text.includes('The time for this task is over.')) return 'It is only in bread.cjs.';
      await wait(700); return { tool: 'bash', input: { command: `echo look ${results}`, description: 'Look around' } };
    }
    if (last.includes(task(ONE))) return write('+');
    if (last.includes('Not true yet')) { rounds.push(last); return { tool: 'question', input: { questions: [{ question: 'Do prices have cents?', header: 'Prices', options: [{ label: 'No', description: 'Whole numbers' }, { label: 'Yes', description: 'Two places' }] }] } }; }
    if (text.includes('Not true yet')) return results > 2 ? 'The price is right now.\nRun node check.cjs.' : write('*');
    return 'Everything is finished.';
  });
  const environment = { ...process.env, ...OFFLINE, PATH: `${path.dirname(program)}${path.delimiter}${process.env.PATH}` }, source = path.join(__dirname, '../electron').replaceAll('\\', '/');
  const opened = await startApp(profile, environment); app = opened.app;
  let { page, call } = opened; const state = async () => call('state'), goal = async () => (await state()).workbench.goals[0], shown = async () => (await state()).sessions[0].state;
  const until = async (test, what, seconds = 30) => { for (const end = Date.now() + seconds * 1000; Date.now() < end;) { const value = await test(); if (value) return value; await wait(150); } await page.screenshot({ path: path.join(out, 'not-found.png') }); throw new Error(`${what} did not happen. ${JSON.stringify(await goal())} ${await shown()}`); };
  const picture = name => page.screenshot({ path: path.join(out, `${name}.png`) });
  const reaches = (wanted, what) => until(async () => { const now = await goal(); if (['failed', 'paused'].includes(now.state)) throw new Error(now.reason); return now.state === wanted && now; }, what, 40);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1500, 900));
  await app.evaluate(prepare, [source, program]); await app.evaluate(record);
  await call('profiles.save', { id: 'strata', name: 'Test model', protocol: 'chat', url: `${server.url}/v1/chat/completions`, keyId: '' });
  const { id } = await call('session.create', { provider: 'opencode', cwd: repo, name: 'Bakery', model: 'strata/local' });
  await until(async () => /ctrl\+p/.test((await call('session.buffer', id)).data), 'the start of OpenCode', 40); await until(() => page.getByRole('button', { name: 'Keep going until finished in Bakery' }).isVisible(), 'the button', 5); log('OpenCode is open');

  await call('workbench.goals.start', { consoleId: id, text: 'Work out what several breads cost.' });
  const draft = await reaches('draft', 'the list');
  assert.deepEqual(draft.points.map(point => point.check), ['test', 'read']); assert.equal(tasks.length, 0, 'the agent hears nothing before the start'); log('the model wrote the list');
  await call('workbench.goals.begin', { id: draft.id });
  await until(async () => await shown() === 'active', 'the first turn', 10); const first = (await state()).sessions[0].providerSessionId; log('it works on the first point');
  await until(async () => await shown() === 'attention', 'the question of the agent', 40); assert.match(rounds[0], /Two breads for 3 cost 6/); assert.match(rounds[0], /2 breads for 3 cost 5/); log('the failed test went back to the same chat, and the agent asks the person');
  await wait(400); await picture('question'); await call('session.input', { id, data: '\r' });

  await until(() => tasks.length > 1, 'the second point', 40); const second = (await state()).sessions[0].providerSessionId; assert.notEqual(second, first, 'a chat of its own');
  assert.match(tasks[1], /Already true, so keep it that way:\n- Two breads for 3 cost 6/); assert.match(tasks[1], /\(checked and true\)\nThe price is right now\.\nRun node check\.cjs\./); log('the second point has a chat of its own, with the notes of the first');
  await until(() => server.requests.filter(request => request.text.includes(task(TWO))).length > 2, 'its work', 20); assert.equal((await goal()).now, 'p2'); await picture('second-point');
  await call('workbench.goals.pause', { id: draft.id }); await wait(1500); const { length } = server.requests; await wait(3000);
  assert.deepEqual([server.requests.length, (await goal()).state, await shown()], [length, 'paused', 'open'], 'Pause really stops it'); await picture('paused'); log('Pause stops it in the middle of its work');
  await call('workbench.goals.resume', { id: draft.id }); await until(() => server.requests.length > length + 2, 'more of its work', 20);
  assert.equal(await app.evaluate(timeUp), true); const from = server.requests.length;
  const end = await reaches('done', 'the end');
  assert.ok(server.requests.length < from + 5, 'it hears with its next step that its time is over'); assert.equal(rounds.length, 1); assert.ok(end.points.every(point => point.status === 'ok')); assert.equal(await shown(), 'ready'); assert.match(fs.readFileSync(file, 'utf8'), /\*/);
  await until(() => page.locator('.goal-bar').getByText('Finished').isVisible(), 'the end in the window', 5); await picture('finished'); log(`it is finished after ${end.round} rounds`);

  const chat = open => app.evaluate(chatOf, [source, open]), line = item => item.kind === 'tool' ? `${item.name} ${item.status}` : `${item.kind}: ${item.text.split('\n').slice(0, 2).join(' ')}`;
  const before = (await chat(id)).map(line); log(before.join(' | '));
  assert.deepEqual(before.filter(text => !/^Shell/.test(text)), [`user: Your task in this chat: ${ONE}`, 'Write done', 'assistant: Everything is finished.', `user: Paddock checked the work. Not true yet: - ${ONE}: "node check.cjs" failed.`, 'Question done', 'user: No',
    'Write done', 'assistant: The price is right now. Run node check.cjs.', `user: Your task in this chat: ${TWO}`, `user: Go on with this until all of it is true: 1. ${TWO}`, before.find(text => /^user: The time for this task is over/.test(text)), 'assistant: It is only in bread.cjs.']);
  await app.close();
  ({ app, page, call } = await startApp(profile, environment)); await app.evaluate(prepare, [source, program]);
  const same = await until(async () => (await state()).sessions.find(item => item.alive), 'the console after a restart', 20); assert.equal(same.providerSessionId, second);
  await until(async () => /It is only in bread/.test((await call('session.buffer', same.id)).data), 'the old chat in the console', 15); assert.deepEqual((await chat(same.id)).map(line), before, 'both chats are still there');
  await picture('after-restart'); log('passed');
})().catch(async error => { console.error(error); process.exitCode = 1; console.log('Keep going:', await app?.evaluate(() => JSON.stringify(globalThis.checkGoals?.items[0])).catch(() => '')); console.log('OpenCode reported:', (await app?.evaluate(() => globalThis.checkReports).catch(() => []))?.slice(-40).join('\n')); }).finally(async () => { await app?.close().catch(() => {}); server?.close(); await wait(1000); try { remove(); } catch (error) { console.log(`Test folder left behind: ${error.message}`); } });
