'use strict';
// The model and its effort in the phone app: the real app, the real phone app on an Android emulator and the installed
// Claude Code. A small server on this PC answers instead of a model and sees which one was asked. No account, no cost.
// How to start it: docs/release-check.md. Usage: node scripts/phone-model-check.cjs <path of claude>
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { AccountProfiles } = require('../electron/account-profiles.cjs');
const { emulator, testProfile, startApp, pair, wait } = require('./fixtures/phone-emulator.cjs'), { OFFLINE, modelServer, testAccount } = require('./fixtures/model-server.cjs');
const { execFileSync } = require('node:child_process');
const claude = path.resolve(process.argv[2] || '');
if (!fs.existsSync(claude) || !process.argv[2]) throw new Error('Name the installed program: node scripts/phone-model-check.cjs <path of claude>');
const swipe = (...places) => execFileSync(process.env.PADDOCK_ADB || 'adb', ['-s', process.env.PADDOCK_EMULATOR || 'emulator-5554', 'shell', 'input', 'swipe', ...places.map(String)], { windowsHide: true });

(async () => {
  const phone = emulator(path.join(__dirname, '../artifacts/phone-models')), { profile, repo, remove } = testProfile('phone-models', { consoleDefaults: { provider: 'claude', name: 'Baker' } });
  const asked = [], server = await modelServer(async ({ text, results, asked: { model, output_config: output } }) => {
    asked.push([model, output?.effort]); if (!text.includes('LONGWORK') || results >= 12) return 'Fine.';
    await wait(1500); return { tool: 'Read', input: { file_path: path.join(repo, 'main.py'), offset: 1, limit: results + 1 } };
  });
  let app;
  try {
    const accountId = testAccount(new AccountProfiles(profile), 'claude', 'Baker', server.url, repo);
    const started = await startApp(profile, { ...process.env, ...OFFLINE, PATH: `${path.dirname(claude)}${path.delimiter}${process.env.PATH}` }), { call } = started; app = started.app;
    const { id } = await call('session.create', { provider: 'claude', cwd: repo, name: 'Baker', accountId, permissions: 'default' });
    await pair(phone, call); await wait(3000);
    if (await phone.see(/^No, keep manual mode/, 8).catch(() => null)) await phone.choose(/^No, keep manual mode/);
    const say = async text => { const before = asked.length; await phone.type(text); await phone.tap('Send to console'); for (let i = 0; i < 60 && asked.length === before; i++) await wait(500); assert.ok(asked.length > before, `${text} reached the agent`); await wait(2500); };
    await say('hello'); phone.picture('box');
    console.log(`The agent was asked for ${asked.at(-1)}.`);

    await phone.tap(/^(Model, |Choose model)/); const slider = await phone.see(/Effort/, 40); await wait(700); phone.picture('list');
    // Dragged from the middle beyond the end, which is the strongest level.
    swipe(slider.x, slider.y - 20, 1060, slider.y - 20, 500); await wait(700); phone.picture('strongest');
    const strongest = (await phone.see(/Effort/)).label; assert.match(strongest, /Max|Ultra/);
    const other = (await phone.see(/^Sonnet [\d.]+$/)).label; await phone.tap(other); await wait(500); phone.picture('chosen');
    const launch = async () => (await call('state')).sessions.find(item => item.id === id)?.launchId, before = await launch();
    await phone.tap(new RegExp(`^Use ${other}`));
    for (let i = 0; i < 60 && await launch() === before; i++) await wait(500);
    assert.notEqual(await launch(), before, 'the chat goes on with the new model'); await wait(4000);
    const button = await phone.see(/^Model, /, 30); phone.picture('changed'); assert.match(button.label, new RegExp(`^Model, ${other}`));
    await say('and now'); console.log(`After the change it was asked for ${asked.at(-1)}. The button says "${button.label}".`);
    assert.match(asked.at(-1)[0], /sonnet/);
    console.log('PASS the effort can be slid, another version is used by the next message, and the box shows both');

    // The other half of the button changes the effort in the open chat: at rest to the weakest level, while it works to the strongest.
    const session = async () => (await call('state')).sessions.find(item => item.id === id), scale = /, Effort$/;
    const slide = async (end, level, note) => {
      // The card closes by itself a moment after the change.
      if (!phone.shows(scale)) await phone.tap(/^Effort, /, 40);
      if (note) { await phone.see(note); phone.picture('note'); } const { x, y } = await phone.see(scale); await wait(500); swipe(x, y - 20, end, y - 20, 500); await phone.see(new RegExp(`^Effort, ${level}$`));
      for (let i = 0; i < 40 && (await session()).effort !== level.toLowerCase(); i++) await wait(250); assert.equal((await session()).effort, level.toLowerCase());
    };
    const { launchId } = await session(); await slide(30, 'Low'); phone.picture('open-chat'); await say('hello again'); assert.equal(asked.at(-1)[1], 'low');
    await say('LONGWORK please'); await slide(1060, 'Max', /^Counts from your next message\.$/); phone.picture('while-it-works'); assert.equal((await session()).state, 'active', 'its work goes on');
    for (let i = 0; i < 80 && (await session()).state !== 'ready'; i++) await wait(500); await say('and then'); assert.equal(asked.at(-1)[1], 'max'); assert.equal((await session()).launchId, launchId, 'it is the same chat');
    assert.ok(!phone.shows(/effort level|\/effort|Cancelled/), 'the chat shows no commands'); phone.picture('no-commands');
    console.log('PASS the open chat changes its effort at rest and while it works, and the next message has it');
  } catch (problem) { phone.picture('failed'); throw problem; } finally { await app?.close().catch(() => {}); server.close(); await wait(1000); remove(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
