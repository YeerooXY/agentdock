'use strict';
// "Keep going" with a model on this PC: the real app, the installed OpenCode as agent and as second agent, and a small
// server that answers for the model. The agent says that it is done although a test fails, Paddock sends it back, it asks
// the person something, repairs the file and is finished. Then the phone's chat has all of it, and after a restart the
// console goes on with the same chat. No model runs. Pictures go to artifacts/local-goal.
// Usage: python scripts/hidden-desktop.py 100 "node scripts/local-goal-check.cjs <opencode.exe>"
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { testProfile, startApp, wait } = require('./fixtures/phone-emulator.cjs'), { OFFLINE, modelServer } = require('./fixtures/model-server.cjs');
const program = path.resolve(process.argv[2] || ''), out = path.resolve(__dirname, '../artifacts/local-goal'); fs.mkdirSync(out, { recursive: true });
if (!process.argv[2] || !fs.existsSync(program)) throw new Error('Name the installed program: node scripts/local-goal-check.cjs <opencode.exe>');
const { profile, repo, remove } = testProfile('local-goal', { restoreConsoles: true, consoleDefaults: { provider: 'opencode', name: 'Bakery' }, grid: { columns: 2, rows: 2 } });
fs.writeFileSync(path.join(repo, 'check.cjs'), "const bread = require('./bread.cjs'); if (bread(2, 3) !== 6) { console.error('2 breads for 3 cost ' + bread(2, 3)); process.exit(1); }\n");
const file = path.join(repo, 'bread.cjs'), write = sign => ({ tool: 'write', input: { filePath: file, content: `module.exports = (count, price) => count ${sign} price;\n` } });

// Runs inside the app. The test mode offers no accounts, so the model on this PC is named here.
const onlyLocal = (_electron, [folder, executable]) => {
  const { GoalHelper } = process.mainModule.require(`${folder}/goal-helper.cjs`), { strataTaskCandidates } = process.mainModule.require(`${folder}/local-models.cjs`), accounts = GoalHelper.prototype.accounts;
  GoalHelper.prototype.accounts = function (session) { const loop = this.getLoop(); loop.candidates = () => strataTaskCandidates(executable, loop.getProfiles(), { available: true, readiness: 'ready' }); return accounts.call(this, session); };
};
const chatOf = (_electron, [folder, session]) => new (process.mainModule.require(`${folder}/mobile-chat.cjs`).ChatTranscripts)().read(session).then(({ items = [] }) => items);
const started = Date.now(), log = (...words) => console.log(((Date.now() - started) / 1000).toFixed(1).padStart(5), ...words);
let app, server; const asked = [];
(async () => {
  server = await modelServer(async ({ last, text, results, asked: { messages, max_tokens, reasoning_budget_tokens } }) => {
    assert.deepEqual([max_tokens, reasoning_budget_tokens], [24576, 12288], 'a long file fits into a reply after the thoughts');
    const mine = messages.filter(message => message.role === 'user').map(message => JSON.stringify(message.content)).join('\n'); await wait(700);
    if (mine.includes('You help a person say when')) return JSON.stringify({ app: null, points: [{ text: 'Two breads for 3 cost 6', check: 'test', command: 'node check.cjs' }, { text: 'The price is worked out in one place', check: 'read' }] });
    if (mine.includes('You check whether a piece of work')) return JSON.stringify({ results: [{ id: 'p2', ok: true, note: 'bread.cjs is the only place.' }] });
    if (last.includes('Not true yet')) { asked.push(last); return { tool: 'question', input: { questions: [{ question: 'Do prices have cents?', header: 'Prices', options: [{ label: 'No', description: 'Whole numbers' }, { label: 'Yes', description: 'Two places' }] }] } }; }
    if (text.includes('Not true yet')) return results > 2 ? 'The price is right now.' : write('*');
    if (last.includes('It is finished when all of this is true')) { asked.push(last); return write('+'); }
    return 'Everything is finished.';
  });
  const environment = { ...process.env, ...OFFLINE, PATH: `${path.dirname(program)}${path.delimiter}${process.env.PATH}` }, source = path.join(__dirname, '../electron').replaceAll('\\', '/');
  const opened = await startApp(profile, environment); app = opened.app;
  let { page, call } = opened; const state = async () => call('state'), goal = async () => (await state()).workbench.goals[0], shown = async () => (await state()).sessions[0].state;
  const until = async (test, what, seconds = 30) => { for (const end = Date.now() + seconds * 1000; Date.now() < end;) { const value = await test(); if (value) return value; await wait(150); } await page.screenshot({ path: path.join(out, 'not-found.png') }); throw new Error(`${what} did not happen. ${JSON.stringify(await goal())} ${await shown()}`); };
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1500, 900));
  await app.evaluate(onlyLocal, [source, program]);
  await call('profiles.save', { id: 'strata', name: 'Test model', protocol: 'chat', url: `${server.url}/v1/chat/completions`, keyId: '' });
  const { id } = await call('session.create', { provider: 'opencode', cwd: repo, name: 'Bakery', model: 'strata/local' });
  await until(async () => /ctrl\+p/.test((await call('session.buffer', id)).data), 'the start of OpenCode', 15); await until(() => page.getByRole('button', { name: 'Keep going until finished in Bakery' }).isVisible(), 'the button', 5); log('OpenCode is open');

  await call('workbench.goals.start', { consoleId: id, text: 'Work out what several breads cost.' });
  const draft = await until(async () => { const now = await goal(); if (now.state === 'failed') throw new Error(now.reason); return now.state === 'draft' && now; }, 'the list', 40);
  assert.deepEqual(draft.points.map(point => point.check), ['test', 'read']); assert.equal(asked.length, 0, 'the agent hears nothing before the start'); log('the model wrote the list');
  await call('workbench.goals.begin', { id: draft.id });
  await until(async () => await shown() === 'active', 'the first turn', 10); log('it works');
  await until(async () => await shown() === 'attention', 'the question of the agent', 40); assert.match(asked[1], /Two breads for 3 cost 6/); assert.match(asked[1], /2 breads for 3 cost 5/); log('the failed test went back, and the agent asks the person');
  await wait(500); await page.screenshot({ path: path.join(out, 'question.png') });
  await call('session.input', { id, data: '\r' });
  const end = await until(async () => { const now = await goal(); if (now.state === 'paused') throw new Error(now.reason); return now.state === 'done' && now; }, 'the end', 40);
  assert.equal(end.round, 2); assert.equal(asked.length, 2); assert.ok(end.points.every(point => point.status === 'ok')); assert.equal(await shown(), 'ready'); assert.match(fs.readFileSync(file, 'utf8'), /\*/);
  await until(() => page.locator('.goal-bar').getByText('Finished').isVisible(), 'the end in the window', 5); await page.screenshot({ path: path.join(out, 'finished.png') }); log('it is finished');

  const chat = async () => { const [{ id: open, launchId, providerSessionId }] = (await state()).sessions; return app.evaluate(chatOf, [source, { id: open, launchId, providerSessionId, provider: 'opencode', purpose: 'agent', cwd: repo, createdAt: 0 }]); };
  const before = await chat(), said = before.map(item => item.kind === 'tool' ? `${item.name} ${item.status}` : `${item.kind}: ${item.text.split('\n')[0]}`); log(said.join(' | '));
  assert.match(said[0], /^user: Work out what several breads cost/); assert.deepEqual(said.filter(line => /^(Write|Question|assistant)/.test(line)), ['Write done', 'assistant: Everything is finished.', 'Question done', 'Write done', 'assistant: The price is right now.']); assert.ok(said.includes('user: No'));
  const { providerSessionId } = (await state()).sessions[0]; await app.close();
  ({ app, page, call } = await startApp(profile, environment));
  const same = await until(async () => (await state()).sessions.find(item => item.alive), 'the console after a restart', 20); assert.equal(same.providerSessionId, providerSessionId);
  await until(async () => /The price is right now/.test((await call('session.buffer', same.id)).data), 'the old chat in the console', 15); assert.equal((await chat()).length, before.length);
  await page.screenshot({ path: path.join(out, 'after-restart.png') }); log('passed');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { await app?.close().catch(() => {}); server?.close(); await wait(1000); try { remove(); } catch (error) { console.log(`Test folder left behind: ${error.message}`); } });
