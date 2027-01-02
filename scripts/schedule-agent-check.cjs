'use strict';
// Schedules and a used up limit with the installed Claude Code and Codex, in the real window, with the mouse and the
// keyboard. Both work with invented accounts, and a server on this PC answers instead of the providers.
// How to start it: docs/release-check.md. Usage: node scripts/schedule-agent-check.cjs <path of claude> <path of codex>
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { AccountProfiles } = require('../electron/account-profiles.cjs');
const { testProfile, startApp, wait } = require('./fixtures/phone-emulator.cjs'), { OFFLINE, modelServer, testAccount } = require('./fixtures/model-server.cjs');
const [claude, codex] = process.argv.slice(2), out = path.join(__dirname, '../artifacts/schedule-agents');
if (!fs.existsSync(claude || '') || !fs.existsSync(codex || '')) throw new Error('Name both programs: node scripts/schedule-agent-check.cjs <path of claude> <path of codex>');
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const { profile, repo, remove } = testProfile('schedule-agents', { restoreConsoles: true, suggestProjects: false, grid: { columns: 2, rows: 2 }, consoleDefaults: { provider: 'claude' } });
const started = Date.now(), pass = text => console.log(`${((Date.now() - started) / 1000).toFixed(0).padStart(4)} s  PASS ${text}`);
const env = { ...process.env, ...OFFLINE, CLAUDE_CONFIG_DIR: path.join(profile, 'claude-own'), CODEX_HOME: path.join(profile, 'codex-own'), PATH: [path.dirname(claude), path.dirname(codex), process.env.PATH].join(path.delimiter) };
fs.mkdirSync(env.CODEX_HOME);
let app, page, call, server;
const sessions = async () => (await call('state')).sessions.filter(item => !item.dismissed), state = async id => (await sessions()).find(item => item.id === id);
const schedule = async name => (await call('state')).workbench.schedules.find(item => item.name === name), picture = name => page.screenshot({ path: path.join(out, `${name}.png`) });
const card = id => page.locator(`.session-card[data-console-id="${id}"]`), drawn = id => card(id).locator('.xterm-rows').innerText().then(text => text.replace(/\s+/g, ' '), () => '');
const until = async (test, what, seconds = 40) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(200)) { const value = await test(); if (value) return value; }
  await picture('failed'); throw new Error(`${what} did not happen.`);
};
const show = name => page.locator(`.sidebar [data-page="${name}"]`).first().click();
const asked = text => server.requests.filter(request => request.text.includes(text));
const schedulePage = async () => { await show('projects'); await page.locator('[data-schedules-button], .schedule-page').first().waitFor(); const button = page.locator('[data-schedules-button]'); if (await button.isVisible()) await button.click(); await page.locator('.schedule-page').waitFor(); };
/** Makes a schedule in its window, the way a person does. */
async function add({ name, text, account, at, same }) {
  await schedulePage();
  await page.locator('.page-heading [data-action="schedule-new"]').click(); const form = page.locator('#schedule-form');
  await form.locator('[name=text]').fill(text); await form.locator('[name=name]').fill(name);
  await form.locator('.shell-picker-trigger').click(); await wait(300); await form.locator('.shell-picker-options [data-choice]').filter({ hasText: account }).click();
  await form.locator('[name=kind][value=once]').check(); await form.locator('[name=date]').fill(at.slice(0, 10)); await form.locator('[name=time]').fill(at.slice(11, 16));
  if (same) await form.locator('[name=chat][value=same]').check();
  await form.locator('[name=cwd]').fill(repo);
  await picture(`new-${name}`); await form.locator('[type=submit]').click(); await page.locator('#schedule-editor').waitFor({ state: 'hidden' });
  return until(() => schedule(name), `the schedule ${name}`, 8);
}
/** A time of today or tomorrow in the words of the form. */
const clock = ms => { const date = new Date(ms); return new Date(ms - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
const done = (name, runs = 1) => until(async () => { const item = await schedule(name), [run] = item.runs; if (run?.state === 'failed') throw new Error(`${name}: ${JSON.stringify(run)}`); return item.runs.length >= runs && run.state === 'done' && run; }, `the end of ${name}`, 75).catch(async error => { const item = await schedule(name); await show('consoles'); await wait(1500); throw new Error(`${error.message} ${JSON.stringify({ nextAt: item.nextAt, runs: item.runs, now: Date.now() })} ${item.runs[0]?.consoleId ? await drawn(item.runs[0].consoleId) : ''}`); });

(async () => {
  server = await modelServer(({ last }) => { const turn = [...last.matchAll(/turn (\d+)/g)].at(-1); return turn ? `Answer to turn ${turn[1]}.` : 'I went on with the work.'; });
  const accounts = new AccountProfiles(profile), [anna] = ['Anna', 'Berta'].map(label => testAccount(accounts, 'claude', label, server.url, repo)); testAccount(accounts, 'codex', 'Cora', server.url, repo);
  const back = Date.now() + 45_000;
  fs.writeFileSync(path.join(profile, 'limits.json'), JSON.stringify([{ provider: 'claude', accountId: anna, label: 'Anna', source: 'provider', observedAt: Date.now(), windows: [{ key: 'five_hour', label: 'Five hours', minutes: 300, usedPercent: 100, resetsAt: back }] }]));
  ({ app, page, call } = await startApp(profile, env));
  await app.evaluate(({ BrowserWindow }) => { const [window] = BrowserWindow.getAllWindows(); window.unmaximize(); window.setContentSize(1366, 768); });
  // A copy of Paddock for tests leaves the clock of its schedules off, so that it never starts an agent by itself. The first schedule starts it here.
  await app.evaluate((_electron, file) => {
    const { Schedules } = process.mainModule.require(file), { put } = Schedules.prototype;
    Schedules.prototype.put = function (...values) { if (!globalThis.scheduleClock) { globalThis.scheduleClock = true; this.begin(); } return put.apply(this, values); };
  }, path.join(__dirname, '../electron/schedules.cjs'));

  // A chat whose limit is used up.
  await page.locator('.session-card.empty [data-action=new]').first().click({ button: 'right' }); await page.locator('.shell-picker-trigger').click(); await wait(300);
  await page.locator('.shell-picker-options [data-choice]').filter({ hasText: 'Anna' }).click(); await page.getByRole('button', { name: 'Open console', exact: true }).last().click();
  const chat = (await until(async () => (await sessions())[0], 'the console')).id;
  await until(async () => { const item = await state(chat); return item?.draftSupported && !item.switching; }, 'the start of the console', 50); await wait(1800);
  await card(chat).locator('.xterm-screen').click(); await page.keyboard.type('turn 1', { delay: 15 }); await until(async () => (await drawn(chat)).includes('turn 1'), 'the typed text', 12); await page.keyboard.press('Enter');
  await until(async () => (await drawn(chat)).includes('Answer to turn 1.') && ['ready', 'open'].includes((await state(chat)).state), 'the first answer');
  const before = server.requests.length;
  await card(chat).locator('.console-account-toggle').first().click(); await picture('limit-menu'); await page.getByRole('menuitem', { name: 'Go on when it is back' }).click();
  await until(async () => (await state(chat)).goesOn?.at, 'the chat waits', 8); assert.equal(server.requests.length, before, 'nothing was sent yet'); pass('a chat with a used up limit waits');

  // Two schedules, both made in the window.
  const soon = Date.now() + 60_000, timed = await add({ name: 'Morning', text: 'Look after turn 2', account: 'Berta', at: clock(soon) }); assert.ok(timed.on && timed.nextAt > Date.now(), JSON.stringify(timed)); pass('a schedule of Claude Code stands for the next minute');
  await add({ name: 'Plants', text: 'Look after turn 3', account: 'Cora', at: clock(Date.now() + 23 * 3600_000), same: true });
  const now = page.locator('.schedule-card').filter({ hasText: 'Plants' }).locator('[data-action="schedule-run"]'); await now.click();
  const first = await done('Plants'); assert.equal(asked('Look after turn 3').length > 0, true); pass('Run now: Codex got the message, and the run is done');
  await now.click(); const second = await done('Plants', 2); assert.equal(second.consoleKey, first.consoleKey, 'the same chat'); assert.ok((server.requests.at(-1).text.match(/Look after turn 3/g) || []).length >= 2, 'the chat remembers the first run'); pass('the second run goes on in the same chat');

  // In a new account Claude Code asks something of its own first. The run says so, and goes on after the answer.
  const openRun = () => page.locator('.schedule-card').filter({ hasText: 'Morning' }).locator('[data-action="schedule-open"]').first().click();
  const begun = await until(async () => { const [run] = (await schedule('Morning')).runs; return ['asking', 'done'].includes(run?.state) && run; }, 'the start of Morning', 80);
  if (begun.state === 'asking') {
    await picture('asks'); await openRun(); await until(async () => /No, keep manual mode/.test(await drawn(begun.consoleId)), 'the question in the chat of the run', 10);
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); pass('a run that meets a question of Claude Code waits for the answer');
  }
  const run = await done('Morning'); assert.ok(run.at >= timed.nextAt - 1000, 'not too early'); assert.ok(asked('Look after turn 2').length); pass(`the clock started Claude Code ${Math.max(0, Math.round((run.at - timed.nextAt) / 1000))} s after its time, and the run is done`);
  await schedulePage(); await picture('schedules'); await openRun(); await until(async () => /Answer to turn 2/.test((await Promise.all((await sessions()).map(item => drawn(item.id)))).join(' ')), 'the answer in the chat of the run', 15); pass('the run opens its chat');

  await until(async () => !(await state(chat)).goesOn && (await drawn(chat)).includes('I went on with the work.'), 'the chat goes on after its limit', 100); pass(`the chat went on by itself ${Math.round((Date.now() - back) / 1000)} s after its limit was back`);
  await picture('went-on');
})().catch(async error => { await page?.screenshot({ path: path.join(out, 'failed.png') }).catch(() => {}); console.error(error); process.exitCode = 1; }).finally(async () => { await app?.close().catch(() => {}); server?.close(); await wait(1200); remove(); });
