'use strict';
// "Keep going" from the phone: the real app, the real phone app on an Android emulator and the installed agent program.
// The agent says that it is done although the star is forgotten. Paddock finds that in a real hidden browser, sends it
// back, the agent repairs it, and the person has the last word. On the way the person takes the time limit away, sees when
// the agent last did something, and reads what it changed. A small server on this PC answers for the working agent, and
// this file answers for the second one. No account, no cost.
// How to start it: docs/release-check.md. Usage: node scripts/phone-goals-check.cjs <path of claude or codex>
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { AccountProfiles } = require('../electron/account-profiles.cjs');
const { emulator, testProfile, startApp, pair, wait } = require('./fixtures/phone-emulator.cjs'), { OFFLINE, modelServer, testAccount } = require('./fixtures/model-server.cjs');
const program = path.resolve(process.argv[2] || ''), agent = path.basename(program, path.extname(program)).toLowerCase();
if (!process.argv[2] || !fs.existsSync(program) || !['claude', 'codex'].includes(agent)) throw new Error('Name the installed program: node scripts/phone-goals-check.cjs <path of claude or codex>');

const page = kept => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Bakery</title>
<style>body{font:18px sans-serif;margin:20px;background:#fbf6ee;color:#33261a}li{display:flex;justify-content:space-between;padding:10px 0}button{font:26px sans-serif;border:0;background:none;color:#c8791c}</style>
<h1>Bread</h1><ul id="list"></ul><script>
const kept=${kept ? "JSON.parse(localStorage.stars||'[]')" : '[]'},list=document.getElementById('list');
const draw=()=>{list.innerHTML=['Rye','Wheat','Spelt'].map(name=>'<li>'+name+'<button aria-label="'+(kept.includes(name)?'Forget ':'Keep ')+name+'">'+(kept.includes(name)?'★':'☆')+'</button></li>').join('');${kept ? 'localStorage.stars=JSON.stringify(kept);' : ''}};
list.onclick=event=>{const name=event.target.closest('button')?.getAttribute('aria-label').split(' ').pop();if(!name)return;kept.includes(name)?kept.splice(kept.indexOf(name),1):kept.push(name);draw()};draw()</script></html>`;

// Runs inside the app: what the second agent says, from what it is shown.
const secondAgent = ({ electron }, file) => {
  const { GoalHelper } = process.mainModule.require(file);
  GoalHelper.prototype.accounts = () => [{ accountId: 'codex:default', provider: 'codex', label: 'Codex', model: '', effort: 'medium' }];
  GoalHelper.prototype.turn = async (_goal, _account, prompt) => {
    await new Promise(resolve => setTimeout(resolve, 1500));
    const app = { folder: '.' };
    if (prompt.startsWith('You help a person say when')) return JSON.stringify(prompt.includes('The person answered your questions')
      ? { app, points: [{ text: 'The star keeps a bread', check: 'try' }, { text: 'It is still kept after a restart', check: 'try' }, { text: 'You like how it looks', check: 'you' }] }
      : { questions: [{ question: 'Where do people see their breads?', options: ['In the list', 'On their own page'] }] });
    if (!prompt.includes('What was done so far')) return JSON.stringify({ steps: [{ do: 'size', to: 'phone' }, { do: 'press', on: 'Keep Rye' }, { do: 'picture' }, { do: 'restart' }, { do: 'picture' }] });
    const kept = prompt.split('The page now:').pop().includes('Forget Rye');
    return JSON.stringify({ results: [{ id: 'p1', ok: true, note: 'I pressed the star of Rye and it filled.', pictures: [1] }, { id: 'p2', ok: kept, note: kept ? 'The star was still there after a restart.' : 'The star was empty after a restart.', pictures: [1, 2] }].filter(item => prompt.includes(`${item.id} (`)) });
  };
};

let app, server, close = () => {};
(async () => {
  const phone = emulator(path.join(__dirname, `../artifacts/phone-goals/${agent}`)), { profile, repo, remove } = testProfile('phone-goals', { consoleDefaults: { provider: agent, name: 'Baker' } }); close = remove;
  const write = kept => fs.writeFileSync(path.join(repo, 'index.html'), page(kept));
  fs.writeFileSync(path.join(repo, 'index.html'), '<h1>Bread</h1>');
  const rounds = []; let work; const watched = new Promise(resolve => { work = resolve; });
  server = await modelServer(async ({ last }) => {
    await wait(1500);
    if (last.includes('Not true yet')) { rounds.push(last); write(true); return 'The stars are saved in the browser now.'; }
    if (last.includes('It is finished when all of this is true')) { rounds.push(last); await watched; write(false); return 'The star works.'; }
    return 'Fine.';
  });
  const accountId = testAccount(new AccountProfiles(profile), agent, 'Baker', server.url, repo);
  const started = await startApp(profile, { ...process.env, ...OFFLINE, PATH: `${path.dirname(program)}${path.delimiter}${process.env.PATH}` }), { call } = started; app = started.app;
  await app.evaluate(secondAgent, path.join(__dirname, '../electron/goal-helper.cjs'));
  await call('session.create', { provider: agent, cwd: repo, name: 'Baker', accountId, permissions: 'default' });
  await pair(phone, call); await wait(3000);
  if (await phone.see(/^(Yes, set auto|No, keep manual) mode/, 6).catch(() => null)) { await phone.tap(/^No, keep manual mode/); await wait(1500); }

  // The commands of the program, filled in with a tap and sent only by the person.
  const [letters, command] = agent === 'codex' ? ['/si', '/side'] : ['/bt', '/btw'];
  await phone.type(letters); phone.picture('commands'); await phone.tap(new RegExp(`^${command}\\b`));
  assert.equal(phone.nodes().filter(node => node.type === 'android.widget.EditText').at(-1).label.trim(), command); phone.picture('command');
  await phone.type(''); phone.erase(command.length + 1); await wait(500);
  console.log('PASS a slash shows the commands and a tap fills one in');

  await phone.tap('Keep going until finished'); await wait(500); phone.picture('on');
  await phone.type('People can keep breads with a star'); await phone.tap('Send to console');
  await phone.see('Where do people see their breads?'); phone.picture('question');
  await phone.tap('In the list'); await phone.see('Finished when all of this is true'); await phone.see(/It is still kept after a restart/); phone.picture('list');
  assert.equal(rounds.length, 0, 'the agent hears nothing before Start');
  console.log('PASS one sentence, a question and the list on the phone');

  const goal = async () => (await call('state')).workbench.goals[0];
  await phone.tap(/^Stop after/); const { y } = await phone.see(/^Stop after: 4 hours/); await phone.swipe(400, y, 1070, y); await phone.see('No limit'); await wait(600); phone.picture('time');
  assert.equal((await goal()).minutes, 0); await phone.back(); await phone.see(/^Stop after\nNo limit/); console.log('PASS the time limit goes away with one swipe');

  await phone.tap('Start'); await phone.see(/Working on it|Trying it in the app|Checking the work/, 30); phone.picture('working'); assert.equal((await goal()).stopAt, null);
  await phone.tap(/Working on it/); await phone.see(/^Active (just now|\d+ min ago)/m); assert.ok(phone.shows(/^No changed files yet/m)); await wait(800); phone.picture('active'); await phone.back(); work(); console.log('PASS the phone shows when the agent last did something');
  await phone.see(/The star was empty after a restart\./, 60); await wait(1000); phone.picture('sent-back');
  await phone.see(/Ready for you to look at/, 60); phone.picture('ready');
  assert.equal(rounds.length, 2, 'the agent got the list and then what was not true');
  assert.match(rounds[1], /It is still kept after a restart: The star was empty after a restart\./);
  console.log('PASS the forgotten star went back to the agent and was repaired');

  await phone.tap(/Ready for you to look at/); await phone.see('Looks right'); await wait(1500); phone.picture('proof');
  await phone.tap(/^1 changed file/m); await phone.see(/index\.html/); phone.picture('files'); await phone.tap(/index\.html/); await phone.see(/localStorage\.stars=JSON/); await wait(500); phone.picture('changes'); await phone.back();
  await phone.tap(/^Changes/); await phone.tap(/^Round 1, /); await phone.tap(/index\.html/); await phone.see(/const kept=\[\]/); assert.ok(!phone.shows(/localStorage/)); phone.picture('changes-of-a-round'); await phone.back(); await phone.back();
  console.log('PASS the phone shows what changed, since the start and in one round'); await phone.see('Looks right');
  await phone.tap('Looks right'); await phone.see(/^Finished/m); phone.picture('finished');
  await phone.tap('End'); await wait(1500); assert.equal((await call('state')).workbench.goals.length, 0); assert.ok(!phone.shows(/^Finished/m));
  console.log('PASS the person has the last word, and the bar is gone afterwards');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { await app?.close().catch(() => {}); server?.close(); await wait(1000); close(); });
