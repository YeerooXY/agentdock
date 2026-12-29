'use strict';
// A command that goes on after the reply, seen from the phone: the real app, the real phone app on an Android emulator
// and the installed Claude Code with two invented accounts. A server on this PC answers instead of Claude.
// How to start it: docs/release-check.md. Usage: node scripts/phone-running-check.cjs <path of claude>
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { AccountProfiles } = require('../electron/account-profiles.cjs');
const { emulator, testProfile, startApp, pair, wait } = require('./fixtures/phone-emulator.cjs'), { OFFLINE, modelServer, testAccount } = require('./fixtures/model-server.cjs');
const claude = process.argv[2];
if (!claude || !fs.existsSync(claude)) throw new Error('Name the installed Claude Code program: node scripts/phone-running-check.cjs <path of claude>');
const phone = emulator(path.join(__dirname, '../artifacts/phone-running'));
const { profile, repo, remove } = testProfile('phone-running', { consoleDefaults: { provider: 'claude', name: 'Baker' } });

const JOBS = { bread: [90, 'Read the food pages'], cake: [14, 'Publish the cake'] };
// Claude Code asks every new account whether auto mode should be the default.
const KEEP = /^No, keep /, offered = () => phone.see(/^(Yes, set auto mode|No, keep )/, 10).then(() => true, () => false);
const started = Date.now(), pass = text => console.log(`${((Date.now() - started) / 1000).toFixed(0).padStart(4)} s  PASS ${text}`);
let app, server;
(async () => {
  server = await modelServer(({ last, text }) => {
    // After a switch Claude Code mentions the command that ended with the old program in the next message, so a job comes first.
    const job = JOBS[/bake the (\w+)/.exec(last)?.[1]];
    if (job) return { tool: 'Bash', input: { command: `sleep ${job[0]}; echo finished`, description: job[1], run_in_background: true } };
    return /task-notification/.test(last) ? 'It is finished.' : /bake the/.test(text) ? 'It goes on in the background.' : 'Hello.';
  });
  const accounts = new AccountProfiles(profile), made = ['First', 'Second'].map(label => testAccount(accounts, 'claude', label, server.url, repo));
  for (const id of made) {
    const file = path.join(accounts.getAccount(id, 'claude').configDir, 'settings.json');
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), permissions: { defaultMode: 'bypassPermissions' }, skipDangerousModePermissionPrompt: true }));
  }
  const opened = await startApp(profile, { ...process.env, ...OFFLINE, PATH: `${path.dirname(claude)}${path.delimiter}${process.env.PATH}` }), { call } = opened; app = opened.app;
  const only = async () => (await call('state')).sessions.find(item => !item.dismissed);
  const until = async (test, what, seconds = 40) => { for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(300)) { const value = await only(); if (value && test(value)) return value; } throw new Error(`${what} did not happen: ${JSON.stringify(await only()).slice(0, 600)}`); };
  await pair(phone, call);

  await phone.tap('New console'); await phone.tap(/^Claude\nFirst\n/);
  await until(value => value.draftSupported, 'the start of Claude Code'); await wait(4000);
  if (await offered()) await phone.choose(KEEP);
  await phone.type('bake the bread'); await phone.tap('Send to console');
  await until(value => value.state === 'ready' && value.background?.[0] === JOBS.bread[1], 'a command that goes on after the reply');
  await phone.see(/Still running\n(?:[\s\S]*\n)?Read the food pages/); phone.picture('chat');
  pass('the chat names the command that goes on after the reply');

  const asks = async () => { await phone.tap('More options'); await phone.tap(/^Switch to Second\b/); await phone.see(/^Switch .+ to Second\?$/); await phone.see(/Still running in this chat: Read the food pages\./); };
  await asks(); phone.picture('question'); await phone.tap('Keep running'); await wait(1500);
  const kept = await only(); assert.equal(kept.accountId, made[0]); assert.deepEqual(kept.background, [JOBS.bread[1]]);
  pass('a switch asks first, and Keep running leaves everything as it is');

  await asks(); await phone.tap('Switch account');
  await until(value => value.accountId === made[1] && !value.switching, 'the switch', 90);
  if (await offered()) await phone.choose(KEEP);
  assert.equal((await only()).background, undefined, 'the command has ended with the old program');
  await phone.see('It goes on in the background.'); assert.ok(!phone.shows(/Still running/)); phone.picture('switched');
  pass('after the switch the chat is there and nothing runs');

  await phone.type('bake the cake'); await phone.tap('Send to console');
  await phone.see(/Still running\n(?:[\s\S]*\n)?Publish the cake/, 30);
  await phone.see('It is finished.', 40); await until(value => value.state === 'ready' && !value.background, 'the end of the command'); await wait(1500);
  assert.ok(!phone.shows(/Still running/)); phone.picture('finished');
  pass('the mark leaves with the end of the command');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { await app?.close().catch(() => {}); server?.close(); await wait(1000); remove(); });
