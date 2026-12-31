'use strict';
// A console with the model on this PC while that model is off: the real app, the installed OpenCode, and a small server
// that answers for the model. Strata is a stand-in that takes some seconds, like the real one. The console opens at once,
// and a message that comes too early gets its answer without an error in between. Settings stops the model and starts it.
// The RAM that is chosen in the new console, and later in Settings, is what Strata gets, also after a restart.
// A message starts it as well, also in the console that comes back after a restart, and says why when that does not work.
// What works while a person stops the model does not bring it back. Quitting Paddock takes it along. No model runs.
// Pictures go to artifacts/local-start.
// Usage: python scripts/hidden-desktop.py 150 "node scripts/local-start-check.cjs <opencode.exe>"
const assert = require('node:assert/strict'), http = require('node:http');
const fs = require('node:fs'), path = require('node:path');
const { testProfile, startApp, wait } = require('./fixtures/phone-emulator.cjs'), { OFFLINE, modelServer } = require('./fixtures/model-server.cjs');
const program = path.resolve(process.argv[2] || ''), out = path.resolve(__dirname, '../artifacts/local-start'); fs.mkdirSync(out, { recursive: true });
if (!process.argv[2] || !fs.existsSync(program)) throw new Error('Name the installed program: node scripts/local-start-check.cjs <opencode.exe>');
const { profile, repo, remove } = testProfile('local-start', { restoreConsoles: true, consoleDefaults: { provider: 'shell', name: 'Bakery' }, grid: { columns: 2, rows: 2 } });
const strata = path.join(profile, 'strata'), home = path.join(strata, 'terminal', 'current'); fs.mkdirSync(path.join(home, 'python'), { recursive: true });
for (const name of ['python/python.exe', 'strata.py']) fs.writeFileSync(path.join(home, name), '');
fs.mkdirSync(path.join(home, 'data')); fs.writeFileSync(path.join(home, 'data', 'gguf_fingerprints.json'), JSON.stringify({ 'qwen/TEST-MODEL': { arch: 'qwen4exp', expert_bytes: { all: 33 * 2 ** 30 } } }));

// Loaded before the app: the test mode starts no models, so it gets the real class with a stand-in for Strata, the graphics
// card and the memory of the PC. It has to be there before the consoles of the last time come back.
const standIn = ([folder, control, strataFolder, profile]) => {
  const { StrataServer } = require(`${folder}/strata-server.cjs`), { StrataReadiness: { prototype } } = require(`${folder}/local-models.cjs`); let server;
  const ask = async words => { const answer = await fetch(`${control}/${words}`), text = await answer.text(); if (!answer.ok) throw Object.assign(new Error('exit 2'), { stderr: text }); return text; };
  const runner = (program, args) => /nvidia-smi/.test(program) ? Promise.resolve('900, 16303\n') : ask(['--list-presets', '--status', '--stop'].find(option => args.includes(option))?.slice(2) || `start?${args.find(item => item.startsWith('resident-budget-gib'))}`);
  const chosen = () => JSON.parse(require('node:fs').readFileSync(`${profile}/settings.json`, 'utf8')).localMemory;
  Object.defineProperty(prototype, 'server', { set() {}, get() {
    if (!server) { const { alone } = server = new StrataServer({ folder: strataFolder, file: `${profile}/local-server.json`, runner, chosen, freeMemory: () => 35.2 * 2 ** 30, allMemory: () => 61.6 * 2 ** 30, onChange: () => this.onChange() }); server.alone = (_program, _args, options) => alone('curl.exe', ['-s', `${control}/leave`], options); }
    return server;
  } });
};
const started = Date.now(), seconds = () => (Date.now() - started) / 1000, log = (...words) => console.log(seconds().toFixed(1).padStart(5), ...words);
let app, server, control, takes = 9, on = false, fails = ''; const heard = [], ready = [], budgets = [], count = name => heard.filter(item => item === name).length;
(async () => {
  server = await modelServer(async ({ last }) => { const word = /message (\w+)/.exec(last)?.[1]; if (word === 'long') await new Promise(() => {}); return `Answer to ${word || 'something else'}.`; }, { live: () => ({ state: 'idle' }) }); server.gone();
  const { port } = new URL(server.url), running = () => JSON.stringify({ running: on ? [{ name: 'big-256k', port: Number(port), state: 'ready' }] : [] });
  const says = {
    'list-presets': () => JSON.stringify({ presets: [{ name: 'Big 256k', family: 'qwen', model: 'TEST-MODEL', port: Number(port), last_used: '2026-12-30 13:37' }] }), status: running,
    start: async words => { budgets.push(Number(words.split('=')[1])); await wait(takes * 1000); if (fails) throw new Error(fails); await server.back(); on = true; ready.push(seconds()); return 'ready'; },
    // Like the real one: it finishes the answers it works on for a while, and calls it a failure when it had to end one.
    stop: async () => { for (const end = Date.now() + 15000; server.busy() && Date.now() < end;) await wait(50); const cut = server.busy(); server.gone(); on = false; return cut ? 'Could not stop big-256k: server_stop_failed.' : 'Stopped big-256k.'; }, leave: () => ''
  };
  control = http.createServer(async (request, response) => { const [name, words] = request.url.slice(1).split('?'); heard.push(name); try { response.end(await says[name](words)); } catch (error) { response.writeHead(500).end(error.message); } });
  await new Promise(resolve => control.listen(0, '127.0.0.1', resolve));
  const environment = { ...process.env, ...OFFLINE, PATH: `${path.dirname(program)}${path.delimiter}${process.env.PATH}` }, source = path.join(__dirname, '../electron').replaceAll('\\', '/');
  const early = path.join(profile, 'stand-in.cjs'); fs.writeFileSync(early, `(${standIn})(${JSON.stringify([source, `http://127.0.0.1:${control.address().port}`, strata, profile])});`);
  let page, call; const open = async () => { ({ app, page, call } = await startApp(profile, environment, [], ['-r', early])); };
  const state = () => call('state'), first = async () => (await state()).sessions.find(item => item.alive), screen = async () => (await call('session.buffer', (await first()).id)).data;
  const until = async (test, what, limit = 30) => { for (const end = Date.now() + limit * 1000; Date.now() < end;) { const value = await test(); if (value) return value; await wait(100); } await page.screenshot({ path: path.join(out, 'not-found.png') }); throw new Error(`${what} did not happen. ${JSON.stringify((await state()).localModel)} ${heard}`); };
  const picture = name => page.screenshot({ path: path.join(out, `${name}.png`) }), toast = text => page.locator('#toast').filter({ hasText: text }).waitFor({ timeout: 8000 });
  const say = async word => { const { id } = await first(); await call('session.input', { id, data: `message ${word}` }); await wait(300); await call('session.input', { id, data: '\r' }); };
  // The buffer has everything that was ever drawn, so an error line that is gone again counts too.
  const calm = text => assert.doesNotMatch(text, /Cannot connect|ECONNREFUSED|Unable to connect|retrying/i, 'nothing looks broken while the model loads');
  const answered = async (word, limit) => { await until(async () => (await screen()).includes(`Answer to ${word}`), `the answer to ${word}`, limit); log(`"${word}" is answered ${(seconds() - ready.at(-1)).toFixed(1)} s after the model was ready`); };
  // A long line is drawn in parts, with control codes between its words.
  const letters = text => text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/[^\w.:]+/g, '');
  /** The chat gives the reason, its turn is over, and nothing starts the model by itself. */
  const refused = async (words, name, starts) => { await until(async () => letters(await screen()).includes(letters(words)), `"${words}"`, 20); await until(async () => (await first()).state === 'error', 'the end of the turn', 10); await wait(4000); assert.equal(count('start'), starts); await picture(name); log(words); };

  await open(); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1500, 900));
  await call('profiles.save', { id: 'strata', name: 'Test model', protocol: 'chat', url: `${server.url}/v1/chat/completions`, keyId: '', runtime: 'server', model: 'test-model' });
  // The way a person takes: right-click an empty place and choose the model itself.
  const chooser = page.locator('#console-chooser[open]'), trigger = chooser.locator('.shell-picker-trigger'), choice = chooser.locator('.shell-picker-options [data-choice]', { hasText: 'Local model' });
  await page.locator('#consoles-page [data-action="new"]').first().click({ button: 'right' }); await trigger.click();
  if (!await choice.getByText('starts when opened').isVisible()) { await page.keyboard.press('Escape'); await wait(1500); await trigger.click(); }
  await choice.getByText('test-model, starts when opened').waitFor(); await wait(300); await picture('choice'); await choice.click(); await chooser.locator('[name=cwd]').fill(repo);
  // 8 GB stay free until somebody chooses.
  const slider = page.locator('[data-local-memory]:visible'); assert.equal(await slider.inputValue(), '26'); await slider.focus(); await page.keyboard.press('ArrowLeft'); await chooser.getByText('About 80 tokens a second').waitFor(); await chooser.getByText('11 GB stay free').waitFor(); await picture('ram');
  const from = Date.now(); await chooser.getByRole('button', { name: 'Open console' }).click(); await until(first, 'the console', 8); log(`the console is open after ${((Date.now() - from) / 1000).toFixed(1)} s, before its model`);
  assert.deepEqual([(await first()).launchModel, on, (await state()).localModel.starts], ['strata/local', false, 'now']); await toast('The local model is starting. The first answer can take two minutes.'); await picture('starts');
  await until(async () => /ctrl\+p/.test(await screen()), 'the start of OpenCode', 40); await say('one'); await until(async () => (await first()).state === 'active', 'the work on a message', 10); assert.equal(on, false, 'the message comes before the model'); await wait(2500); await picture('waits');
  await answered('one', 45); calm(await screen()); await until(async () => (await first()).state === 'ready', 'the end of the turn', 10); assert.deepEqual(budgets, [16], 'the chosen 24 GB without the 8 beside the weights'); await picture('answered');

  // Settings stops it and starts it again. The button stays under the finger meanwhile.
  await page.locator('.sidebar-bottom [data-page="settings"]').click(); await page.locator('.settings-navigation [data-page="api-settings"]').click(); const card = page.locator('.local-model-current');
  await card.locator('[data-local-end]').click(); await toast('The model is stopped.'); await card.getByText('Not running').waitFor(); assert.deepEqual([count('stop'), on], [1, false]); takes = 3;
  await slider.focus(); for (let press = 0; press < 2; press++) await page.keyboard.press('ArrowLeft'); await card.getByText('15 GB stay free').waitFor(); await until(async () => (await state()).settings.localMemory === 20, 'the new amount', 5); assert.equal(await page.evaluate(() => 'localMemory' in document.activeElement.dataset), true);
  const texts = await card.evaluate(node => { const seen = window.seenTexts = []; new MutationObserver(() => { const text = document.querySelector('[data-local-start]')?.textContent || 'gone'; if (seen.at(-1) !== text) seen.push(text); }).observe(node.closest('.settings-content') || document.body, { childList: true, subtree: true, characterData: true }); return seen.length; }); assert.equal(texts, 0);
  await card.locator('[data-local-start]').focus(); await page.keyboard.press('Enter'); await card.locator('[data-local-start]').getByText('Starting…').waitFor(); await picture('settings-start');
  await card.locator('[data-local-end]').waitFor({ timeout: 15000 }); await card.getByText('Ready', { exact: true }).waitFor(); assert.deepEqual(budgets, [16, 12]); await card.getByText('Counts from the next start').waitFor(); assert.deepEqual(await page.evaluate(() => window.seenTexts.filter(text => text !== 'gone')), ['Starting…'], 'the button does not jump back in between'); assert.notEqual(await page.evaluate(() => document.activeElement.tagName), 'BODY'); await picture('settings-ready'); log('Settings stops and starts it');

  // Somebody stops it in the middle of an answer. Then a message cannot start it, and the next one can.
  await page.keyboard.press('Escape'); await say('long'); await until(() => server.requests.some(({ last }) => last.includes('message long')), 'the long answer', 10); const stopping = Date.now(); await call('models.local.stop'); assert.equal(on, false); assert.ok(Date.now() - stopping < 5000, 'the stop does not wait for the end of the answer'); await refused('The local model was stopped. Send your message again to start it.', 'stopped', 2);
  fails = 'strata: Not enough free memory.'; await say('early'); await refused('The local model could not be started. Strata says: Not enough free memory.', 'cannot-start', 3); fails = '';
  await say('two'); await until(async () => (await state()).localModel.starts === 'now', 'the start by a message', 10); assert.equal(count('start'), 4); await answered('two', 40);
  await app.close(); server.gone(); on = false; log('Paddock and the model are closed');
  await open(); await until(first, 'the console after a restart', 20); await until(async () => /Answer to two/.test(await screen()), 'its chat', 30); assert.equal(count('start'), 4, 'an open console alone starts nothing');
  await say('three'); await until(async () => (await state()).localModel.starts === 'now', 'the start in the console that came back', 10); await toast('The local model is starting.'); assert.equal(count('start'), 5); assert.equal(budgets.at(-1), 12, 'the amount stays after a restart'); await answered('three', 40); calm(await screen()); await picture('after-restart');
  const closed = app.waitForEvent('close', { timeout: 15000 }); await call('quit').catch(() => {}); await closed; await until(() => count('leave') === 1, 'the stop with Paddock', 8); log('it goes with Paddock. passed');
})().catch(error => { console.error(error); process.exitCode = 1; console.log(`Strata heard: ${heard}`); }).finally(async () => { await app?.close().catch(() => {}); server?.close(); control?.close(); control?.closeAllConnections(); await wait(1000); try { remove(); } catch (error) { console.log(error.message); } });
