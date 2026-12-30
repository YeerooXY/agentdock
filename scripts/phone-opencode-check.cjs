'use strict';
// OpenCode with a model on this PC, seen from the phone: the real app, the real phone app on an Android emulator and the
// installed OpenCode. A server on this PC answers instead of the model. Its thoughts, steps and answers are a chat, its
// questions and its wishes to run a command are answered with a tap, and after a restart of Paddock the phone has the
// same chat.
// How to start it: docs/release-check.md. Usage: node scripts/phone-opencode-check.cjs <path of opencode.exe>
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { emulator, testProfile, startApp, pair, wait } = require('./fixtures/phone-emulator.cjs'), { OFFLINE, modelServer } = require('./fixtures/model-server.cjs');
const program = path.resolve(process.argv[2] || '');
if (!process.argv[2] || !fs.existsSync(program)) throw new Error('Name the installed program: node scripts/phone-opencode-check.cjs <opencode.exe>');
const phone = emulator(path.join(__dirname, '../artifacts/phone-opencode'));
const { profile, repo, remove } = testProfile('phone-opencode', { restoreConsoles: true, consoleDefaults: { provider: 'opencode', name: 'Baker' } });
fs.writeFileSync(path.join(repo, 'menu.txt'), 'bread\ncake\n');
fs.writeFileSync(path.join(repo, 'opencode.json'), JSON.stringify({ permission: { bash: 'ask' } }));

const THOUGHT = 'The menu has the list, so I read it first.\n\n## What I look for\n- The **names** of the things it bakes.\n- Prices are in `prices.txt`, which nobody asked about.';
const started = Date.now(), pass = text => console.log(`${((Date.now() - started) / 1000).toFixed(0).padStart(4)} s  PASS ${text}`);
let app, server;
(async () => {
  server = await modelServer(async ({ last, asked }) => {
    await wait(600);
    const wish = JSON.stringify(asked.messages.findLast(message => message.role === 'user')), done = last.includes('"role":"tool"');
    if (/bake something/.test(wish)) return done ? 'It is in the oven.' : { think: 'There are two things to bake.', tool: 'question', input: { questions: [{ question: 'What do you want?', header: 'Baking', options: [{ label: 'Bread', description: 'Takes an hour' }, { label: 'Cake', description: 'Takes two' }] }] } };
    if (/is it cool/.test(wish)) return done ? 'It is cool now.' : { think: 'I feel the rack.', tool: 'bash', input: { command: 'echo cool', description: 'Feel the rack' } };
    return done ? { think: 'Both are there.', text: 'It bakes **bread** and cake.' } : { think: THOUGHT, tool: 'read', input: { filePath: path.join(repo, 'menu.txt') } };
  }, { live: () => ({ state: 'idle' }) });
  const environment = { ...process.env, ...OFFLINE, PATH: `${path.dirname(program)}${path.delimiter}${process.env.PATH}` };
  let { call, ...opened } = await startApp(profile, environment); app = opened.app;
  const only = async () => (await call('state')).sessions.find(item => item.alive);
  // What the console shows, without colours and moves of the cursor.
  const screen = async id => (await call('session.buffer', id)).data.replace(/\x1b(?:\[[\d;?<>=]*[ -\/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-_])/g, ' ').replace(/\s+/g, ' ').slice(-600);
  const until = async (test, what, seconds = 30) => { for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(300)) { const value = await only(); if (value && await test(value)) return value; } phone.picture('not-found'); const { id, state } = await only(); throw new Error(`There is no ${what}. The console is ${state} and shows: ${await screen(id)}`); };
  const send = async text => { await phone.type(text); await phone.tap('Send to console'); };
  await call('profiles.save', { id: 'strata', name: 'Test model', protocol: 'chat', url: `${server.url}/v1/chat/completions`, keyId: '' });
  await pair(phone, call);
  // The model itself is the choice. While its server is off, a tap says what to do, and the next one looks again.
  server.gone(); await phone.tap('New console'); await phone.see(/^Local model\nStrata, not running/); await phone.tap(/^Local model/); await phone.see(/Start its server on the PC, then try again/); phone.picture('model-off');
  await server.back(); await phone.tap(/^Local model/);
  const { id, launchModel } = await until(() => true, 'console', 20); assert.equal(launchModel, 'strata/local'); await until(async () => /\/status/.test(await screen(id)), 'start of OpenCode', 20);
  await phone.see('No messages yet.'); phone.picture('start'); pass('the local model is a choice of its own, and it opens when its server answers');

  await send('what does it bake'); await until(value => value.state === 'ready' && value.providerSessionId, 'end of the reply', 40);
  await phone.see(/It bakes bread and cake/); phone.picture('chat'); await phone.tap('3 steps'); await phone.see(/^Read, menu\.txt, done$/); phone.picture('steps');
  await phone.tap(/^Thinking, The menu has the list/); await phone.see(/What I look for/); await phone.see(/names of the things it bakes/); phone.picture('thought');
  pass('messages, steps and answers are a chat, and a thought opens to its text');

  await send('bake something'); await until(value => value.state === 'attention', 'question', 40);
  await phone.see(/^Cake/); await wait(800); phone.picture('question');
  await phone.tap(/^Bread/); await until(value => value.state === 'ready', 'end after the answer', 40);
  await phone.see(/It is in the oven/); await phone.see('Bread'); assert.ok(!phone.shows(/^Cake/), 'the answers are gone'); phone.picture('answered');
  pass('a question counts as "needs you", and a tap answers it');

  await send('is it cool'); await until(value => value.state === 'attention', 'wish to run a command', 40);
  await phone.see('Allow once'); await wait(800); phone.picture('wish');
  await send('yes'); await phone.see(/Answer or cancel the open question first/); assert.equal((await only()).state, 'attention', 'a message is no yes'); phone.erase(5);
  await phone.tap('Reject'); await until(value => value.state === 'ready', 'end after the no', 40); await wait(1500); phone.picture('rejected');
  await send('is it cool'); await phone.tap('Allow once', 40); await until(value => value.state === 'ready', 'end after the yes', 40);
  await phone.see(/It is cool now/); phone.picture('allowed');
  pass('a command waits for a tap, and a message never allows it');

  const { providerSessionId } = await only(); await app.close(); await wait(1500);
  ({ call, ...opened } = await startApp(profile, environment)); app = opened.app;
  // Paddock turns the phone connection on by itself, except in a test.
  const { host, port } = (await call('state')).mobile; await call('mobile.configure', { enabled: true, host, port });
  assert.equal((await until(value => value.provider === 'opencode', 'console after the restart')).providerSessionId, providerSessionId);
  await phone.see(/It is in the oven/, 40); await wait(3000); await send('what does it bake'); await until(value => value.state === 'ready', 'reply after the restart', 40);
  assert.ok(server.requests.at(-1).text.includes('bake something'), 'the program still knows what was said before'); await wait(1500); phone.picture('after-restart');
  pass('after a restart the phone has the same chat, and it goes on');
})().catch(error => { phone.picture('not-found'); console.error(error, phone.nodes().map(node => node.label.replaceAll('\n', ' / ')).filter(Boolean).join(' | ').slice(0, 900)); process.exitCode = 1; }).finally(async () => { await app?.close().catch(() => {}); server?.close(); await wait(1000); try { remove(); } catch (error) { console.log(`Test folder left behind: ${error.message}`); } });
