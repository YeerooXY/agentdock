'use strict';
// What OpenCode tells on its local address becomes the state of its console. The reports are those of OpenCode 1.19.6.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const { Sessions } = require('../electron/sessions.cjs');
const { reader, follow } = require('../electron/providers/strategies/opencode.cjs');
const { openAsk, answerTo } = require('../electron/providers/strategies/opencode-asks.cjs');
const { settingsAdapter } = require('../electron/provider-settings.cjs');
const { mobileConsoleCommands } = require('../electron/mobile-console-commands.cjs');
const { phoneSession } = require('../electron/projections.cjs');
const { ChatTranscripts } = require('../electron/mobile-chat.cjs');
const { sendMessage } = require('../electron/console-message.cjs');

const status = (chat, type) => ({ type: 'session.status', properties: { sessionID: chat, status: { type } } }), idle = chat => ({ type: 'session.idle', properties: { sessionID: chat } });
const failure = (chat, name) => ({ type: 'session.error', properties: { sessionID: chat, error: { name } } });
const said = (id, role, text) => [{ type: 'message.updated', properties: { sessionID: 'a', info: { id, role } } }, { type: 'message.part.updated', properties: { sessionID: 'a', part: { type: 'text', messageID: id, text } } }];
const states = events => { const seen = []; const read = reader(({ state, text }) => seen.push(text ? `${state}: ${text}` : state)); events.flat().forEach(read); return seen; };

test('a turn starts, ends once and names what the agent said last', () => {
  assert.deepEqual(states([said('m1', 'user', 'Say hello'), status('a', 'busy'), said('m2', 'assistant', 'Hello there.'), status('a', 'busy'), status('a', 'idle'), idle('a')]), ['active', 'ready: Hello there.']);
  assert.deepEqual(states([idle('a'), status('a', 'idle')]), [], 'a program that only starts has nothing to report');
});
test('an error, a stop with Escape and a new try each count as what they are', () => {
  assert.deepEqual(states([status('a', 'busy'), failure('a', 'APIError'), status('a', 'idle'), idle('a'), status('a', 'idle'), idle('a')]), ['active', 'error']);
  assert.deepEqual(states([status('a', 'busy'), failure('a', 'MessageAbortedError'), status('a', 'idle'), idle('a')]), ['active', 'open']);
  assert.deepEqual(states([status('a', 'busy'), { type: 'message.updated', properties: { sessionID: 'a', info: { id: 'm', role: 'assistant', error: { name: 'MessageAbortedError' } } } }, status('a', 'idle'), idle('a')]), ['active', 'open'], 'a stop in the moment when a command ends');
  assert.deepEqual(states([status('a', 'busy'), status('a', 'retry'), status('a', 'busy'), idle('a')]), ['active', 'ready']);
  assert.deepEqual(states([status('a', 'busy'), failure('a', 'APIError'), status('a', 'busy'), idle('a')]), ['active', 'ready'], 'it went on after the error');
});
test('a question and a request for permission wait for the person', () => {
  const ask = { type: 'question.asked', properties: { id: 'q', sessionID: 'a', questions: [{ question: 'Red or blue?' }] } }, permit = { type: 'permission.asked', properties: { id: 'p', sessionID: 'a', permission: 'bash' } };
  assert.deepEqual(states([status('a', 'busy'), ask, status('a', 'busy'), { type: 'question.replied', properties: { sessionID: 'a', requestID: 'q' } }, idle('a')]), ['active', 'attention: Red or blue?', 'active', 'ready']);
  assert.deepEqual(states([status('a', 'busy'), permit, ask, { type: 'permission.replied', properties: { requestID: 'p' } }, { type: 'question.rejected', properties: { requestID: 'q' } }]), ['active', 'attention: Wants to use bash', 'attention: Red or blue?', 'active']);
});
test('the report names the chat, also when the person goes on in another one', () => {
  const seen = [], read = reader(({ state, chat }) => seen.push(`${state} ${chat}`));
  [status('a', 'busy'), { type: 'session.created', properties: { sessionID: 'b', info: { id: 'b', parentID: 'a' } } }, status('b', 'busy'), idle('b'), idle('a'), status('c', 'busy'), idle('c')].forEach(read);
  assert.deepEqual(seen, ['active a', 'ready a', 'active c', 'ready c']);
});
test('the chats of helpers do not end the turn, their questions count', () => {
  const helper = { type: 'session.created', properties: { sessionID: 'b', info: { id: 'b', parentID: 'a' } } };
  assert.deepEqual(states([status('a', 'busy'), helper, status('b', 'busy'), idle('b'), failure('b', 'APIError'), { type: 'permission.asked', properties: { id: 'p', sessionID: 'b', permission: 'edit' } }, { type: 'permission.replied', properties: { requestID: 'p' } }, idle('a')]), ['active', 'attention: Wants to use edit', 'active', 'ready']);
});

test('listening needs the password, survives a cut and stops with the program', async () => {
  const seen = [], asked = []; let visits = 0;
  const server = http.createServer((request, response) => {
    if (request.url !== '/event') return response.writeHead(404).end();
    asked.push(`${request.url} ${Buffer.from(request.headers.authorization.slice(6), 'base64')}`);
    response.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'close' });
    const line = `data: ${JSON.stringify(status('a', 'busy'))}\n\n`;
    // The program ends with its last words. On a slow PC it still hears a third question, which changes nothing.
    if (visits++) { server.close(); return response.end(`data: not json\n\ndata: ${JSON.stringify(idle('a'))}\n\n`); }
    response.write(line.slice(0, 30)); setTimeout(() => response.end(line.slice(30)), 20);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  await follow({ port: server.address().port, password: 'secret', report: item => seen.push(item.state), pause: () => new Promise(resolve => setTimeout(resolve, 1)) });
  assert.deepEqual(seen, ['active', 'ready']); assert.ok(asked.length >= 2, 'it asks again after the cut'); assert.deepEqual([...new Set(asked)], ['/event opencode:secret']);
});

test('a request that never gets an answer is tried again, and what happened in the meantime is asked for', async t => {
  const seen = [], link = {}, last = { info: { id: 'm', role: 'assistant' }, parts: [{ type: 'text', messageID: 'm', text: 'The oven is on.' }] }; let visits = 0, stream;
  const answers = { '/session/status': { a: { type: 'busy' }, b: { type: 'busy' } }, '/session/a': { id: 'a' }, '/session/b': { id: 'b', parentID: 'a' }, '/question': [{ id: 'q', sessionID: 'a', questions: [{ question: 'Red or blue?' }] }], '/permission': [], '/session/a/message?limit=1': [last] };
  const server = http.createServer((request, response) => {
    if (request.url !== '/event') return response.writeHead(answers[request.url] ? 200 : 404).end(JSON.stringify(answers[request.url] || ''));
    if (visits++) { response.writeHead(200, { 'Content-Type': 'text/event-stream' }); stream = response; response.write('data: {"type":"server.connected"}\n\n'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => { server.closeAllConnections(); server.close(); });
  const until = async test => { for (let i = 0; i < 200 && !test(); i++) await new Promise(resolve => setTimeout(resolve, 10)); assert.ok(test()); }, tell = event => stream.write(`data: ${JSON.stringify(event)}\n\n`);
  void follow({ port: server.address().port, password: 'x', link, listenMs: 60, pause: () => new Promise(resolve => setTimeout(resolve, 1)), report: ({ state, chat, text }) => seen.push([state, chat, text || '']) });
  await until(() => seen.length === 2); assert.equal(visits, 2); assert.deepEqual(seen, [['active', 'a', ''], ['attention', 'a', 'Red or blue?']], 'the chat of a helper does not count');
  answers['/question'] = []; tell({ type: 'question.replied', properties: { sessionID: 'a', requestID: 'q' } }); await until(() => seen.length === 3);
  assert.equal(await link.look(), true); assert.equal(seen.length, 3, 'nothing was missed');
  // A sign of life is a word or a step. Its heartbeat and its tries to reach the model again are none, and neither is what the person wrote.
  tell({ type: 'server.heartbeat', properties: {} }); said('m1', 'user', 'Bake').forEach(tell); tell({ type: 'session.status', properties: { sessionID: 'a', status: { type: 'retry', attempt: 2, message: 'Cannot connect to API' } } });
  await new Promise(resolve => setTimeout(resolve, 60)); assert.equal(link.heard, undefined);
  const began = Date.now(); tell({ type: 'message.part.delta', properties: { sessionID: 'a', field: 'text', delta: 'The' } }); await until(() => link.heard >= began); link.heard = 0; tell({ type: 'message.part.updated', properties: { sessionID: 'a', part: { type: 'tool', tool: 'bash', messageID: 'm2' } } }); await until(() => link.heard);
  answers['/session/status'] = {}; assert.equal(await link.look(), false); assert.deepEqual(seen.slice(2), [['active', 'a', ''], ['ready', 'a', 'The oven is on.']]);
  delete answers['/session/status']; assert.equal(await link.look(), null);
});

test('only consoles of a person get an address, and the free port stands in the finished command', async () => {
  const strategy = settingsAdapter('opencode'), base = { provider: 'opencode', cliAgents: new Map([['opencode', { name: 'OpenCode', command: 'opencode' }]]), findProgram: () => 'C:/x/opencode.cmd', firstArgs: ['--prompt', 'Read %PADDOCK_PORT%'] };
  const wrapped = { ...base, programLaunch: (program, args) => ({ executable: 'powershell.exe', args: ['-Command', `& '${program}' ${args.map(arg => `'${arg}'`).join(' ')}`] }) };
  const { args } = strategy.launchArgs({ ...wrapped, purpose: 'agent' }), env = {}, order = [];
  const tracking = strategy.prepareTracking({ args, hold: () => { order.push('held'); return () => order.push('released'); }, options: { env, report: () => {} } });
  assert.deepEqual(order, ['held'], 'the place of the console is kept while a port is looked up');
  assert.equal(await tracking, ''); assert.deepEqual(order, ['held', 'released']);
  assert.match(args[1], /'--port' '\d{4,5}' '--hostname' '127\.0\.0\.1' '--prompt' 'Read %PADDOCK_PORT%'$/); assert.match(env.OPENCODE_SERVER_PASSWORD, /^[a-f0-9-]{36}$/);
  const setup = strategy.launchArgs({ ...wrapped, firstArgs: [], purpose: 'setup' });
  assert.doesNotMatch(setup.args[1], /--port/); assert.equal(strategy.prepareTracking({ args: setup.args, hold: () => assert.fail('nothing to look up') }), '');
});

/** Paddock's consoles with a stand-in for OpenCode, which reports what `tell` says. */
function consoles(t) {
  const parent = path.resolve(__dirname, '../test-data'); fs.mkdirSync(parent, { recursive: true });
  const root = fs.mkdtempSync(path.join(parent, 'opencode-')), launches = [], posts = [], answers = {}; let tell;
  const pty = { spawn(_executable, args, { env }) {
    launches.push(args); tell = null;
    const program = http.createServer((request, response) => {
      assert.equal(request.headers.authorization, `Basic ${Buffer.from(`opencode:${env.OPENCODE_SERVER_PASSWORD}`).toString('base64')}`);
      if (request.method === 'POST') { let body = ''; request.on('data', part => { body += part; }).on('end', () => { posts.push([request.url, JSON.parse(body)]); response.writeHead(request.url.includes('gone') ? 404 : 200).end(request.url === '/session' ? `{"id":"ses_new0000${posts.length}"}` : 'true'); }); return; }
      if (request.url !== '/event') return response.writeHead(answers[request.url] ? 200 : 404).end(JSON.stringify(answers[request.url] || ''));
      response.writeHead(200, { 'Content-Type': 'text/event-stream' }); tell = event => response.write(`data: ${JSON.stringify(event)}\n\n`); tell({ type: 'server.connected', properties: {} });
    }).listen(Number(args[args.indexOf('--port') + 1]), '127.0.0.1');
    return { onData() {}, onExit(fn) { this.exit = fn; }, write() {}, kill() { program.closeAllConnections(); program.close(); this.exit({ exitCode: 0 }); } };
  } };
  const open = () => { const sessions = new Sessions(root, { findProgram: () => process.execPath, pty }); t.after(() => sessions.stop()); return sessions; };
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const until = async test => { for (let i = 0; i < 200 && !test(); i++) await new Promise(resolve => setTimeout(resolve, 20)); assert.ok(test()); };
  return { root, open, launches, posts, answers, until, listens: () => until(() => tell), tell: event => tell(event) };
}
test('after a restart a console of OpenCode goes on with its chat', async t => {
  const { root, open, launches, until, listens, tell } = consoles(t), first = open(), { id } = await first.create({ provider: 'opencode', cwd: root, name: 'Bakery', model: 'strata/local' });
  assert.equal(launches[0].includes('--session'), false); await listens();
  assert.equal(first.savedConsoles()[0].providerSessionId, null, 'nothing was said yet');
  tell(status('ses_d3dc29754ffeFqxSQD3qmjWhY3', 'busy')); await until(() => first.items.get(id).said);
  assert.equal(first.list()[0].chat, true);
  const [saved] = JSON.parse(JSON.stringify(first.savedConsoles())); await first.stop();
  const next = open(), item = await next.restore(saved), [, args] = launches;
  assert.equal(args[args.indexOf('--session') + 1], 'ses_d3dc29754ffeFqxSQD3qmjWhY3'); assert.equal(args[args.indexOf('--model') + 1], 'strata/local');
  assert.equal(item.providerSessionId, 'ses_d3dc29754ffeFqxSQD3qmjWhY3'); assert.equal(item.alive, true);
  const broken = await open().restore({ ...saved, providerSessionId: '--fork' }); assert.match(broken.restoreError, /conversation ID is invalid/); assert.equal(launches.length, 2);
});

test('a longer piece of work gets new chats in the same console, and they stay together', async t => {
  const { root, open, posts, until, listens, tell } = consoles(t), first = open(), { id } = await first.create({ provider: 'opencode', cwd: root, model: 'strata/local' }), item = () => first.items.get(id);
  const [one, two, three, own] = ['ses_first0000', 'ses_new00001', 'ses_new00003', 'ses_other0000']; await listens();
  await first.newChat(id, 'Before anything was said'); assert.equal(item().providerSessionId, two); assert.equal(item().earlierChats, undefined, 'an empty chat is not kept'); posts.length = 0;
  tell(status(one, 'busy')); await until(() => item().providerSessionId === one); tell(idle(one)); await until(() => item().state === 'ready');
  await first.newChat(id, 'The paper has proofs');
  assert.deepEqual(posts, [['/session', { title: 'The paper has proofs' }], ['/tui/select-session', { sessionID: two }]]); assert.deepEqual([item().providerSessionId, item().earlierChats], [two, [one]]);
  posts.push(null); tell(status(two, 'busy')); await until(() => item().state === 'active'); tell(idle(two)); await until(() => item().state === 'ready');
  posts.length = 2; await first.newChat(id, 'The rules'); assert.deepEqual([item().providerSessionId, item().earlierChats], [three, [one, two]]);
  assert.equal(await item().link.stop(three), true); assert.equal(posts.at(-1)[0], `/session/${three}/abort`);
  const [saved] = JSON.parse(JSON.stringify(first.savedConsoles())); await first.stop();
  const next = open(), back = await next.restore({ ...saved, earlierChats: [...saved.earlierChats, '--fork', 7] }); assert.deepEqual(next.items.get(back.id).earlierChats, [one, two], 'also after a restart');
  await listens(); tell(status(own, 'busy')); await until(() => next.items.get(back.id).providerSessionId === own); assert.equal(next.items.get(back.id).earlierChats, undefined, 'the person went to another chat');
});

test('a console of OpenCode takes its state from the reports and can keep going', async t => {
  const { root, open, until: soon, listens, tell } = consoles(t), sessions = open();
  const { id } = await sessions.create({ provider: 'opencode', cwd: root }), item = () => sessions.list().find(entry => entry.id === id);
  const alerts = []; sessions.on('attention', ({ state, summary }) => alerts.push(`${state}: ${summary}`));
  const until = state => soon(() => item().state === state);
  assert.equal(item().keepGoing, true, 'the window shows the button for what this list says');
  await listens();
  tell(status('a', 'busy')); await until('active');
  tell({ type: 'permission.asked', properties: { id: 'p', sessionID: 'a', permission: 'bash' } }); await until('attention');
  tell({ type: 'permission.replied', properties: { requestID: 'p' } }); await until('active');
  for (const event of said('m', 'assistant', 'The oven is on.')) tell(event);
  tell(idle('a')); await until('ready');
  assert.deepEqual(alerts, ['attention: Wants to use bash', 'ready: The oven is on.'], 'what a notification says');
});

test('an Enter that started nothing does not keep a console of OpenCode at work', async t => {
  const { root, open, answers, until, listens, tell } = consoles(t), sessions = open(), alerts = []; sessions.on('attention', ({ state }) => alerts.push(state));
  const { id } = await sessions.create({ provider: 'opencode', cwd: root }), item = sessions.items.get(id); await listens();
  const later = async state => { item.lastInputAt = item.updatedAt = Date.now() - 9000; await sessions.pollEvents(); await until(() => item.state === state); };
  answers['/session/status'] = {}; sessions.write(id, '\r'); assert.equal(item.state, 'active');
  await sessions.pollEvents(); await new Promise(resolve => setTimeout(resolve, 60)); assert.equal(item.state, 'active', 'a turn may still begin');
  await later('open'); assert.equal(item.unsent, item.lastInputAt); assert.deepEqual(alerts, []);
  // A message of several lines is pasted a moment before its Enter.
  sessions.eventRuntime.asked.delete(item); sessions.write(id, '\x1b[200~One\nTwo\x1b[201~'); assert.equal(item.state, 'active'); await sessions.pollEvents(); await new Promise(resolve => setTimeout(resolve, 60)); assert.equal(item.state, 'active');
  // The end of a turn that Paddock did not hear is found the same way.
  tell(status('ses_first0000', 'busy')); await until(() => item.providerSessionId); sessions.eventRuntime.asked.delete(item); await later('ready'); assert.deepEqual(alerts, ['ready']);
});

const colours = { id: 'que_1', sessionID: 'a', questions: [{ question: 'Red or blue?', header: 'Colour', options: [{ label: 'Red', description: 'Like bricks' }, { label: 'Blue' }] }, { question: 'Which rooms?', header: 'Rooms', multiple: true, custom: false, options: [{ label: 'Kitchen' }, { label: 'Hall' }] }] };
test('a question goes to the phone in full, and its answer back to OpenCode', async t => {
  const { root, open, posts, until, listens, tell } = consoles(t), sessions = open();
  const { id, launchId } = await sessions.create({ provider: 'opencode', cwd: root }), item = () => sessions.list().find(entry => entry.id === id);
  const chat = new ChatTranscripts({ redact: text => text.replace('bricks', '[hidden]') }), client = { selected: id }, phone = { sessions, chat, authorized: () => true };
  const { 'console.question': question, 'console.answer': answer } = mobileConsoleCommands(phone), give = value => answer(client, { id, launchId, ...value });
  await listens(); tell(status('a', 'busy'));
  await until(() => item().state === 'active'); await assert.rejects(give({ request: 'que_1', answers: [['Red'], []] }), /already answered/);
  tell({ type: 'question.asked', properties: colours }); await until(() => item().ask === 'que_1');
  assert.equal(phoneSession(item()).ask, 'que_1'); assert.equal('link' in item(), false, 'the way back to OpenCode stays on the PC');
  const asked = await question(client, { id, launchId });
  assert.deepEqual(asked, { request: null, questions: [{ question: 'Red or blue?', header: 'Colour', multiple: false, typed: true, options: [{ label: 'Red', description: 'Like [hidden]' }, { label: 'Blue', description: '' }] },
    { question: 'Which rooms?', header: 'Rooms', multiple: true, typed: false, options: [{ label: 'Kitchen', description: '' }, { label: 'Hall', description: '' }] }] });
  sessions.write(id, '\r'); assert.equal(item().state, 'attention', 'only OpenCode knows whether a key answered it');
  await assert.rejects(sendMessage(sessions, () => sessions.items.get(id), 'go on'), /Answer the open question/);
  for (const wrong of [undefined, [['Red']], [['Red', 'Blue'], []], [['Red'], ['Cellar']], [['  '], []], [[7], []]]) await assert.rejects(give({ request: 'que_1', answers: wrong }), /Answer every question first/);
  await assert.rejects(answer({ selected: 'other' }, { id, launchId, request: 'que_1', answers: [['Red'], []] }), /current console/);
  assert.deepEqual(posts, []);
  await give({ request: 'que_1', answers: [['rather green'], ['Hall', 'Kitchen']] });
  assert.deepEqual(posts, [['/question/que_1/reply', { answers: [['rather green'], ['Hall', 'Kitchen']] }]]);
  tell({ type: 'question.replied', properties: { requestID: 'que_1' } }); await until(() => item().state === 'active'); assert.equal(item().ask, undefined);
});
test('wishes to use a tool come one after the other, and nothing else counts as a yes', async t => {
  const { root, open, posts, until, listens, tell } = consoles(t), sessions = open(), alerts = [];
  const { id, launchId } = await sessions.create({ provider: 'opencode', cwd: root }), item = () => sessions.list().find(entry => entry.id === id);
  sessions.on('attention', ({ summary }) => alerts.push(summary));
  const { 'console.question': question, 'console.answer': answer } = mobileConsoleCommands({ sessions, chat: new ChatTranscripts(), authorized: () => true }), client = { selected: id }, give = (request, reply) => answer(client, { id, launchId, request, reply });
  const about = async () => (await question(client, { id, launchId })).request;
  await listens(); tell(status('a', 'busy'));
  tell({ type: 'permission.asked', properties: { id: 'per_1', sessionID: 'a', permission: 'bash', patterns: ['npm test'], metadata: { command: 'npm test -- --quick' }, always: ['npm test *'] } });
  tell({ type: 'permission.asked', properties: { id: 'gone', sessionID: 'a', permission: 'edit', patterns: ['menu.txt'], metadata: { diff: '-bread\n+cake' }, always: ['*'] } });
  await until(() => item().ask === 'per_1');
  assert.deepEqual(await about(), { id: 'per_1', title: 'Run this command?', text: 'npm test -- --quick', always: 'npm test *' });
  for (const wrong of [undefined, 'yes', 'cancel']) await assert.rejects(give('per_1', wrong), /Choose one of the answers/);
  await give('per_1', 'once'); assert.deepEqual(posts, [['/permission/per_1/reply', { reply: 'once' }]]);
  tell({ type: 'permission.replied', properties: { requestID: 'per_1', reply: 'once' } }); await until(() => item().ask === 'gone'); assert.equal(item().state, 'attention');
  assert.deepEqual(await about(), { id: 'gone', title: 'Change this file?', text: 'menu.txt\n\n-bread\n+cake', always: '*' }); assert.deepEqual(alerts, ['Wants to use bash', 'Wants to use edit']);
  await assert.rejects(give('gone', 'reject'), /did not take the answer/);
  tell(idle('a')); await until(() => item().state === 'ready'); assert.equal(item().ask, undefined, 'the end of the turn takes the question away'); assert.equal(await about(), null);
});
test('a report right after another one counts, also when both files get the same time or cannot be read', async t => {
  const { root, open, until, listens, tell } = consoles(t), sessions = open(), { id } = await sessions.create({ provider: 'opencode', cwd: root }), item = () => sessions.list().find(entry => entry.id === id);
  await listens(); const { statSync, readFileSync } = fs, events = /[\\/]events[\\/]/;
  t.mock.method(fs, 'statSync', (file, ...rest) => events.test(file) ? { mtimeMs: 1000 } : statSync(file, ...rest));
  t.mock.method(fs, 'readFileSync', (file, ...rest) => { if (events.test(file)) throw Object.assign(new Error('held by a virus scanner'), { code: 'EBUSY' }); return readFileSync(file, ...rest); });
  tell(status('a', 'busy')); tell({ type: 'permission.asked', properties: { id: 'per_1', sessionID: 'a', permission: 'bash', patterns: ['npm test'], metadata: {}, always: ['*'] } }); await until(() => item().ask === 'per_1');
  tell({ type: 'permission.replied', properties: { requestID: 'per_1', reply: 'once' } }); tell(idle('a')); await until(() => item().state === 'ready');
});
test('a question can be cancelled, and a tool without a name of its own is asked for by its name', () => {
  assert.deepEqual(answerTo(openAsk(colours), { reply: 'cancel' }), ['question/que_1/reject', {}]);
  assert.equal(openAsk({ id: 'p', permission: 'paddock_dock_call', patterns: ['*'] }).title, 'Use paddock_dock_call?');
  assert.deepEqual(answerTo(openAsk({ id: 'a/b', permission: 'read', patterns: ['x'] }), { reply: 'always' }), ['permission/a%2Fb/reply', { reply: 'always' }]);
});
