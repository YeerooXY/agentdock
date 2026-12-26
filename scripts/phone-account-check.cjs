'use strict';
// Accounts on the phone: the real app, the real phone app on an Android emulator and the installed
// Claude Code with two invented accounts. A small server on this PC answers instead of Claude and a
// dead proxy keeps everything else offline: no sign-in, no cost.
// How to start it: docs/release-check.md. Usage: node scripts/phone-account-check.cjs <path of claude>
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { AccountProfiles } = require('../electron/account-profiles.cjs');
const { emulator, testProfile, startApp, pair, wait } = require('./fixtures/phone-emulator.cjs');
const claude = process.argv[2];
if (!claude || !fs.existsSync(claude)) throw new Error('Name the installed Claude Code program: node scripts/phone-account-check.cjs <path of claude>');
const phone = emulator(path.join(__dirname, '../artifacts/phone-accounts'));
const { profile, repo, remove } = testProfile('phone-accounts', { consoleDefaults: { provider: 'claude', name: 'Baker' } });

const REPLY = 'Hello from the test server.';
const server = http.createServer(async (request, response) => {
  let body = ''; for await (const chunk of request) body += chunk;
  if (!/\/v1\/messages$/.test(request.url.split('?')[0])) { response.writeHead(404, { 'Content-Type': 'application/json' }); return response.end('{"type":"error","error":{"type":"not_found_error","message":"no"}}'); }
  const asked = JSON.parse(body || '{}'), message = { id: 'msg_1', type: 'message', role: 'assistant', model: asked.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } };
  if (!asked.stream) { response.writeHead(200, { 'Content-Type': 'application/json' }); return response.end(JSON.stringify({ ...message, content: [{ type: 'text', text: REPLY }], stop_reason: 'end_turn' })); }
  response.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const send = (type, data) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  send('message_start', { message }); send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }); send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: REPLY } });
  send('content_block_stop', { index: 0 }); send('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 8 } }); send('message_stop', {}); response.end();
});
let app;
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const accounts = new AccountProfiles(profile), now = Date.now(), key = path.join(profile, 'key.cjs'); fs.writeFileSync(key, "console.log('not-a-real-key-000000000000')");
  const made = ['First', 'Second'].map(label => {
    const account = accounts.create('claude', label), folder = accounts.getAccount(account.id, 'claude').configDir; accounts.markLoginCompleted(account.id, true);
    fs.writeFileSync(path.join(folder, 'settings.json'), JSON.stringify({ apiKeyHelper: `node "${key.replaceAll('\\', '/')}"`, env: { ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1' } }));
    fs.writeFileSync(path.join(folder, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, theme: 'dark', numStartups: 5, projects: { [repo.replaceAll('\\', '/')]: { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true } } }));
    return account.id;
  });
  const reading = (accountId, day, week) => ({ id: accountId, accountId, provider: 'claude', name: 'Claude Code', source: 'Claude status line', observedAt: now, windows: [{ key: 'five_hour', label: '5-hour', minutes: 300, usedPercent: day, resetsAt: now + 2 * 3600000 }, { key: 'seven_day', label: 'Weekly', minutes: 10080, usedPercent: week, resetsAt: now + 3 * 86400000 }] });
  fs.writeFileSync(path.join(profile, 'limits.json'), JSON.stringify([reading(made[0], 94, 40), reading(made[1], 10, 38)]));
  const env = { ...process.env, PATH: `${path.dirname(claude)}${path.delimiter}${process.env.PATH}`, HTTPS_PROXY: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9', NO_PROXY: '127.0.0.1,localhost', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1' };
  const started = await startApp(profile, env), { call } = started; app = started.app;
  const only = async () => (await call('state')).sessions.find(item => !item.dismissed);
  await pair(phone, call);

  await phone.tap('New console'); await phone.see('Account'); await wait(800); phone.picture('new-console');
  await phone.see(/^First\n6% left/); await phone.see(/^Second\n62% left/);
  console.log('PASS a new console lists both accounts with what they have left');
  await phone.tap(/^First\n/); await phone.tap('Open');
  let console1; for (let i = 0; i < 60 && !console1?.draftSupported; i++) { await wait(500); console1 = await only(); }
  assert.equal(console1?.accountId, made[0]); await wait(4000);
  await phone.type('hello'); await phone.tap('Send to console'); await phone.see(new RegExp(REPLY), 40); phone.picture('answer');
  console.log('PASS the chat starts with the chosen account');

  for (const [index, name] of [[1, 'Second'], [0, 'First'], [1, 'Second']]) {
    await phone.tap('More options'); await phone.see(new RegExp(`^Switch to ${name}\n`)); if (index) phone.picture('menu');
    const from = Date.now(); await phone.tap(new RegExp(`^Switch to ${name}\n`)); await wait(300); phone.picture(`switching-${name.toLowerCase()}`);
    let current; for (let i = 0; i < 180; i++) { current = await only(); if (current.accountId === made[index] && !current.switching) break; await wait(500); }
    assert.equal(current.accountId, made[index], `the console runs as ${name}`); const seconds = ((Date.now() - from) / 1000).toFixed(1);
    await phone.see(new RegExp(REPLY), 20); await phone.tap('More options'); await phone.see(new RegExp(`^Account, ${name}\n`)); await phone.back(); phone.picture(`as-${name.toLowerCase()}`);
    console.log(`PASS switched to ${name} from the phone in ${seconds} s, the conversation stayed`);
    await phone.type('again'); await phone.tap('Send to console'); await wait(4000);
  }
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { await app?.close().catch(() => {}); server.close(); server.closeAllConnections(); await wait(1000); remove(); });
