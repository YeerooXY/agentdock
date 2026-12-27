'use strict';
// Accounts on the phone: the real app, the real phone app on an Android emulator and the installed
// Claude Code with two invented accounts. A small server on this PC answers instead of Claude and a
// dead proxy keeps everything else offline: no sign-in, no cost.
// How to start it: docs/release-check.md. Usage: node scripts/phone-account-check.cjs <path of claude>
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { AccountProfiles } = require('../electron/account-profiles.cjs');
const { emulator, testProfile, startApp, pair, wait } = require('./fixtures/phone-emulator.cjs'), { OFFLINE, modelServer, testAccount } = require('./fixtures/model-server.cjs');
const claude = process.argv[2];
if (!claude || !fs.existsSync(claude)) throw new Error('Name the installed Claude Code program: node scripts/phone-account-check.cjs <path of claude>');
const phone = emulator(path.join(__dirname, '../artifacts/phone-accounts'));
const { profile, repo, remove } = testProfile('phone-accounts', { consoleDefaults: { provider: 'claude', name: 'Baker' } });

const REPLY = 'Hello from the test server.';
// Claude Code asks every account once, when it starts, whether auto mode should be the default. Other versions may not ask.
// A low console begins with one of the two answers.
const OFFER = /^(Yes, set auto|No, keep manual) mode/, KEEP = /^No, keep manual mode/, offered = () => phone.see(OFFER, 10).then(() => true, () => false);
let app, server;
(async () => {
  server = await modelServer(({ last }) => { const turn = /turn \d/.exec(last); return turn ? `Answer to ${turn[0]}.` : REPLY; });
  const accounts = new AccountProfiles(profile), now = Date.now(), made = ['First', 'Second'].map(label => testAccount(accounts, 'claude', label, server.url, repo));
  const reading = (accountId, day, week) => ({ id: accountId, accountId, provider: 'claude', name: 'Claude Code', source: 'Claude status line', observedAt: now, windows: [{ key: 'five_hour', label: '5-hour', minutes: 300, usedPercent: day, resetsAt: now + 2 * 3600000 }, { key: 'seven_day', label: 'Weekly', minutes: 10080, usedPercent: week, resetsAt: now + 3 * 86400000 }] });
  fs.writeFileSync(path.join(profile, 'limits.json'), JSON.stringify([reading(made[0], 94, 40), reading(made[1], 10, 38)]));
  const env = { ...process.env, ...OFFLINE, PATH: `${path.dirname(claude)}${path.delimiter}${process.env.PATH}` };
  const started = await startApp(profile, env), { call } = started; app = started.app;
  const only = async () => (await call('state')).sessions.find(item => !item.dismissed);
  await pair(phone, call);

  await phone.tap('New console'); await phone.see(/^Claude\nFirst\n/); await wait(800); phone.picture('new-console');
  await phone.see(/^Claude\nFirst\n[\s\S]*\b6% left/); await phone.see(/^Claude\nSecond\n[\s\S]*\b62% left/);
  console.log('PASS a new console lists both accounts with what they have left');
  await phone.tap(/^Claude\nFirst\n/);
  let console1; for (let i = 0; i < 60 && !console1?.draftSupported; i++) { await wait(500); console1 = await only(); }
  assert.equal(console1?.accountId, made[0]); await wait(4000);
  const asked = await offered(), before = server.requests.length;
  await phone.type('hello'); await phone.tap('Send to console');
  if (asked) {
    await phone.see(/Answer or cancel the open question first/); phone.picture('question');
    assert.equal(server.requests.length, before, 'nothing was sent');
    await phone.choose(KEEP); await wait(3500);
    assert.ok(!phone.shows(OFFER), 'the answered question is gone');
    await phone.tap('Send to console');
    console.log('PASS a message waits while Claude Code asks something, and the question is answered on the phone');
  }
  await phone.see(new RegExp(REPLY), 40); phone.picture('answer');
  console.log('PASS the chat starts with the chosen account');

  for (const [turn, [index, name]] of [[1, 'Second'], [0, 'First'], [1, 'Second']].entries()) {
    await phone.tap('More options'); await phone.see(new RegExp(`^Switch to ${name}\n`)); if (index) phone.picture('menu');
    const from = Date.now(); await phone.tap(new RegExp(`^Switch to ${name}\n`)); await wait(300); phone.picture(`switching-${name.toLowerCase()}`);
    let current; for (let i = 0; i < 180; i++) { current = await only(); if (current.accountId === made[index] && !current.switching) break; await wait(500); }
    assert.equal(current.accountId, made[index], `the console runs as ${name}`); const seconds = ((Date.now() - from) / 1000).toFixed(1);
    if (asked && !turn) {
      assert.ok(await offered(), 'the question of the other account opens with the console'); phone.picture('question-after-switch');
      await phone.choose(KEEP);
    }
    await phone.see(turn ? `Answer to turn ${turn}.` : REPLY, 20); await phone.tap('More options'); await phone.see(new RegExp(`^Account, ${name}\n`)); await phone.back(); phone.picture(`as-${name.toLowerCase()}`);
    console.log(`PASS switched to ${name} from the phone in ${seconds} s, the conversation stayed`);
    // The conversation goes on in the folder of the new account, and the chat with it.
    await phone.type(`turn ${turn + 1}`); await phone.tap('Send to console'); await phone.see(`Answer to turn ${turn + 1}.`, 30); await phone.see(`turn ${turn + 1}`); await wait(1000);
  }
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { await app?.close().catch(() => {}); server?.close(); await wait(1000); remove(); });
