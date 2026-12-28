'use strict';
// Antigravity counts its Gemini models and its Claude and GPT models apart. A console must show, wait for and leave the
// limit of the model that it uses.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { limitGroup, usedUpLimit, limitThatStopped, limitMenu, withUsedUp, limitNotice } = require('../electron/providers/strategies/antigravity-limits.cjs');
const { SubscriptionUsage } = require('../electron/subscription-usage.cjs');
const { accountAllowance: taskAllowance } = require('../electron/task-routing.cjs');
const { phoneUsageAccounts } = require('../electron/projections.cjs');
const { sendMessage } = require('../electron/console-message.cjs');

const GEMINI = 'gemini-models', OTHERS = 'claude-and-gpt-models', HOUR = 3600000;
const CHAT = '9eb0c0da-d0a0-4763-9f2a-977516087e23';
const THIRD = '5-hour third-party usage limit reached. Switch to Gemini models or wait for your limit to reset. Resets in 4h13m19s.';
const window = (group, span, usedPercent, resetsAt, extra = {}) => ({ key: `${group}-${span}`, modelGroup: group, label: `${group === GEMINI ? 'Gemini' : 'Claude / GPT'} ${span === 'weekly' ? 'weekly' : '5-hour'}`, minutes: span === 'weekly' ? 10080 : 300, usedPercent, resetsAt, resetLabel: null, ...extra });
const reading = (at, windows) => ({ id: 'agy', accountId: 'agy', provider: 'antigravity', name: 'Google Antigravity', observedAt: at, windows });

test('a model belongs to the group whose allowance it uses, by its id and by its name on the screen', () => {
  assert.deepEqual(['gemini-4-neon', 'Gemini Neon', 'gemini-pro-orchestrator-neon', 'Orchestrator', 'claude-sonnet-5-5', 'GPT-OSS 120B', 'Gemini 4 Argon', '⚑ 1 needs you', '', null].map(limitGroup),
    [GEMINI, GEMINI, GEMINI, GEMINI, OTHERS, OTHERS, 'gemini-4-argon', null, null, null]);
});

test('both messages of a used-up limit are understood, and nothing else', () => {
  const at = 1_000_000, reset = (4 * 3600 + 13 * 60 + 19) * 1000;
  assert.deepEqual(usedUpLimit(THIRD, { at }), { group: OTHERS, span: 'five-hour', resetsAt: at + reset });
  assert.deepEqual(usedUpLimit('5-hour usage limit reached. Resets in 12m', { at, model: 'gemini-4-neon' }), { group: GEMINI, span: 'five-hour', resetsAt: at + 720000 });
  // A helper with a Gemini model can run out in a chat with a Claude model.
  assert.equal(usedUpLimit('5-hour usage limit reached. Resets in 12m', { at, model: 'claude-sonnet-5-5' }).group, GEMINI);
  assert.deepEqual(usedUpLimit('Weekly third-party usage limit reached. Resets in 3d 4h', { at }), { group: OTHERS, span: 'weekly', resetsAt: at + 76 * HOUR });
  // This one does not say which limit it is.
  assert.deepEqual(usedUpLimit('Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 3h58m47s.', { at, model: 'gemini-4-hydrogen' }), { group: GEMINI, span: null, resetsAt: at + 14327000 });
  for (const other of ['step limit reached', 'Rate limit reached. Resets in 3s', 'connection reset', 'quota reached', '', null]) assert.equal(usedUpLimit(other, { at }), null, String(other));
});

function logs(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-agy-log-')), folder = path.join(home, '.gemini/antigravity-cli/log');
  fs.mkdirSync(folder, { recursive: true }); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const two = value => String(value).padStart(2, '0');
  const line = (at, text, kind = 'E') => { const d = new Date(at); return `${kind}${two(d.getMonth() + 1)}${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.123456   45937 errorreport.go:271] ${text}\n`; };
  const add = (startedAt, text) => { const d = new Date(startedAt); fs.appendFileSync(path.join(folder, `cli-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}_${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}.log`), text); };
  return { home, line, add };
}
const failed = text => `agent executor error: generating and executing: transport error (ResourceExhausted, HTTP 429): ${text}: RESOURCE_EXHAUSTED (code 429): ${text} user=someone@example.com`;

test('the limit that ended a turn comes from the log of exactly this console', async t => {
  const { home, line, add } = logs(t), now = Math.floor(Date.now() / 1000) * 1000, started = now - HOUR;
  const session = { createdAt: started + 300, providerSessionId: CHAT };
  const stopped = (more = {}) => limitThatStopped({ home, session, model: 'claude-sonnet-5-5', since: now - 60000, now, ...more });
  assert.equal(await stopped(), null, 'no log and nothing on the screen');
  assert.deepEqual(await stopped({ screen: `● Working\n${'─'.repeat(20)}\n│ 5-hour third-party usage limit reached. │\n│ Resets in 1h. │` }), { group: OTHERS, span: 'five-hour', resetsAt: now + HOUR }, 'then the screen has to say it');
  // Another console started in the same minute and ran into the weekly limit.
  add(started + 5000, line(started, 'conversation 11111111-1111-4111-8111-111111111111', 'I') + line(now - 1000, failed('Weekly usage limit reached. Resets in 2d')));
  add(started, line(started, `conversation ${CHAT}`, 'I') + line(now - HOUR / 2, failed('5-hour usage limit reached. Resets in 9m')));
  assert.equal(await stopped(), null, 'the failure of an earlier turn');
  add(started, line(now - 2000, failed(THIRD)) + line(now - 1000, 'http_helpers.go URL', 'I'));
  assert.deepEqual(await stopped(), { group: OTHERS, span: 'five-hour', resetsAt: now - 2000 + (4 * 3600 + 13 * 60 + 19) * 1000 });
  add(started, line(now - 500, 'agent executor error: connection lost'));
  assert.equal(await stopped(), null, 'the turn went on after the limit and failed for another reason');
});

test('the menu that the program opens at a limit is known by its own words', () => {
  const menu = ' Quota limit reached\n\n You\'ve reached your 5-hour limit.\n\n  > 1. Use AI credits\n    2. Switch model\n    3. Not now\n\n ↑/↓ navigate · enter select · esc dismiss';
  assert.equal(limitMenu(menu), true);
  assert.equal(limitMenu(`${menu}\n> \n${'─'.repeat(20)}\n? for shortcuts      accept-edits · Gemini Neon · high`), false, 'the message box is open again');
  assert.equal(limitMenu('The text says "Quota limit reached".\n> '), false);
  assert.equal(limitMenu(''), false);
});

test('a message for the agent closes that menu first, and an Enter never lands in it', async () => {
  const menu = '\x1b[?2004h\x1b[2J\x1b[H Quota limit reached\r\n\r\n > 1. Use AI credits\r\n   2. Switch model\r\n   3. Not now\r\n';
  const written = [], session = { id: 'one', provider: 'antigravity', launchId: 'l', alive: true, cols: 90, rows: 20, buffer: menu };
  const send = closes => sendMessage({ write: (_, data) => { written.push(data); if (closes && data === '\x1b') session.buffer += '\x1b[2J\x1b[H> '; }, acknowledge() {} }, () => session, 'Go on', { pause: async () => {} });
  await assert.rejects(send(false), /Answer the open question/); assert.deepEqual(written, ['\x1b']);
  written.length = 0; await send(true);
  assert.deepEqual(written, ['\x1b', '\x1b[200~Go on\x1b[201~', '\r']);
});

test('a limit without a name is the known one that resets then', () => {
  const at = 5_000_000, limit = { group: GEMINI, span: null, resetsAt: at + 4 * HOUR };
  const key = known => withUsedUp(known, limit, { id: 'agy', at }).at(-1).windows[0];
  // A free plan has the weekly limit alone, and its last hours look like a short one.
  assert.equal(key([reading(at, [window(GEMINI, 'weekly', 80, at + 4.1 * HOUR)])]).key, 'gemini-models-weekly');
  assert.equal(key([reading(at, [window(GEMINI, 'weekly', 80, at + 90 * HOUR), window(GEMINI, 'five-hour', 97, at + 4.1 * HOUR), window(OTHERS, 'weekly', 1, at + 4 * HOUR)])]).key, 'gemini-models-five-hour');
  assert.deepEqual(key([]), { key: 'gemini-models-limit', modelGroup: GEMINI, label: 'Gemini', minutes: null, usedPercent: 100, resetsAt: at + 4 * HOUR, resetLabel: null });
});

test('a used-up limit is stored with the account, and the other limits keep their own age', async () => {
  const { accountAllowance, consoleAllowance, otherLimits } = await import('../src/account-allowance.js');
  const { accountSwitchMenu } = await import('../src/console/account-menu.js');
  let now = Date.now(); const saved = [], account = { id: 'agy', provider: 'antigravity', label: 'Student' }, before = now;
  const usage = new SubscriptionUsage({ now: () => now, onReading: (which, values) => saved.push([which.id, values]) });
  usage.seed([reading(now, [window(GEMINI, 'weekly', 27, now + 90 * HOUR), window(GEMINI, 'five-hour', 1, now + 0.4 * HOUR), window(OTHERS, 'weekly', 49, now + 90 * HOUR), window(OTHERS, 'five-hour', 97.7, now + 5 * HOUR)])]);
  const state = () => ({ limits: [], usageChecks: usage.snapshot() });
  const session = { id: 's', provider: 'antigravity', accountId: 'agy', switchMethod: 'model', purpose: 'agent', alive: true, limitGroup: OTHERS };
  now += 0.5 * HOUR;
  usage.usedUp(account, usedUpLimit(THIRD, { at: now })); usage.usedUp(account, usedUpLimit(THIRD, { at: now }));
  const [check] = usage.snapshot();
  assert.deepEqual(check.lastReadings.map(({ observedAt, staleReason, windows }) => [observedAt, staleReason, windows.map(({ key, usedPercent }) => [key, usedPercent])]), [
    [before, 'age', [['gemini-models-weekly', 27], ['gemini-models-five-hour', 1], ['claude-and-gpt-models-weekly', 49]]], [now, null, [['claude-and-gpt-models-five-hour', 100]]]]);
  assert.deepEqual([check.status, saved.length, saved.at(-1)[1].length], ['stale', 2, 2]);
  // The console uses a Claude model. Without its group the menu showed what Gemini had left.
  assert.equal(consoleAllowance(state(), session, now).text, 'Used up (Claude / GPT 5-hour), resets in 4h 14m');
  assert.equal(otherLimits(state(), session, now)[0].text, '73% left (Gemini weekly), resets in 3d 17h, old reading', 'the 5-hour limit of Gemini has reset and says nothing any more');
  const phone = phoneUsageAccounts({ usageAccounts: [account], usageChecks: usage.snapshot() }).byId.agy.windows;
  assert.deepEqual(phone.map(item => [item.key, item.staleReason]).slice(1, 4), [['gemini-models-five-hour', 'age'], ['claude-and-gpt-models-weekly', 'age'], ['claude-and-gpt-models-five-hour', null]]);

  usage.states.clear(); usage.seed([reading(now - 60000, [window(GEMINI, 'weekly', 27, now + 90 * HOUR), window(OTHERS, 'weekly', 49, now + 90 * HOUR)])]);
  usage.usedUp(account, usedUpLimit(THIRD, { at: now }));
  assert.equal(otherLimits(state(), session, now)[0].text, '73% left (Gemini weekly), resets in 3d 18h');
  assert.equal(accountAllowance(state(), 'antigravity', 'agy', now, GEMINI).text, '73% left (Gemini weekly), resets in 3d 18h');
  const menu = accountSwitchMenu(session, 'panel', () => 'Antigravity', state());
  assert.match(menu, /console-account-left"><svg[^]*?<\/svg>4h \d+m</, 'the header says when the limit is back');
  assert.match(menu, /aria-label="Claude and GPT, Used up \(Claude \/ GPT 5-hour\), resets in 4h \d+m"[^]*back in <b>4h \d+m<[^]*5-hour limit used up[^]*aria-label="Gemini, 73% left \(Gemini weekly\), resets in 3d 18h"[^]*Weekly limit, full again in 3d 18h[^]*data-action="show-models"[^]*Choose a Gemini model<[^]*Continue in another agent/);
  assert.equal(accountSwitchMenu({ ...session, limitGroup: GEMINI }, 'panel', () => 'Antigravity', state()), '', 'with a Gemini model nothing is used up');
  assert.equal(consoleAllowance(state(), session, now + 5 * HOUR).text, '51% left (Claude / GPT weekly), resets in 3d 13h', 'after the reset the weekly limit is what counts');

  // Tasks: a used-up group leaves the models of the other one.
  const limits = saved.at(-1)[1].map(item => ({ ...item, accountId: 'agy' }));
  assert.deepEqual([OTHERS, GEMINI, null].map(group => taskAllowance('agy', limits, now + 1, group).blocked), [true, false, false]);
  assert.equal(taskAllowance('agy', limits, now + 1, GEMINI).remainingPercent, 73);
  usage.usedUp(account, usedUpLimit('5-hour usage limit reached. Resets in 1h', { at: now, model: 'gemini-4-neon' }));
  assert.equal(taskAllowance('agy', saved.at(-1)[1], now + 1).blocked, true, 'every group is used up');
});

test('the message about it names the models, the time and what to do', () => {
  const now = new Date(2026, 11, 28, 15, 34, 25).getTime(), session = { id: 'one', name: 'Smart home' };
  const notice = limitNotice(session, usedUpLimit(THIRD, { at: now }), now);
  assert.equal(notice.title, 'Smart home reached its limit');
  assert.equal(notice.message, 'Claude / GPT models are used up until 19:47. Choose another model to go on now.');
  assert.equal(limitNotice(session, usedUpLimit(THIRD.replace('4h13m19s', '4h12m57s'), { at: now + 22000 }), now).key, notice.key, 'the same limit is told once');
  assert.match(limitNotice(session, { group: GEMINI, span: 'weekly', resetsAt: now + 50 * HOUR }, now).message, /^Gemini models are used up until Wednesday,? (?:at )?17:34\./);
});
