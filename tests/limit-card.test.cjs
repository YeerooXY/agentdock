'use strict';
// The card of a usage limit, and the models of another limit that the account menu of a console offers.
const test = require('node:test'), assert = require('node:assert/strict');
const HOUR = 3600000, GEMINI = 'gemini-models', OTHERS = 'claude-and-gpt-models', ARGON = 'gemini-4-argon';

const words = html => html.replace(/<svg[^]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/\s+/g, ' ').trim();
const lit = html => html.match(/<i style=/g)?.length ?? 0;

test('a limit is named by its models and its time', async () => {
  const { limitParts } = await import('../src/ui/limit-card.js');
  for (const [label, owner, span] of [['Gemini weekly', 'Gemini', 'Weekly limit'], ['Claude / GPT 5-hour', 'Claude and GPT', '5-hour limit'], ['Gemini 4 Argon weekly', 'Gemini 4 Argon', 'Weekly limit'], ['5-hour', '', '5-hour limit'], ['Weekly', '', 'Weekly limit'], ['12-hour', '', '12-hour limit'], ['Usage window', '', 'Usage window']])
    assert.deepEqual(limitParts(label), { owner, span }, label);
});

test('the card shows each value once and never shows a rest as empty', async () => {
  const { limitCard } = await import('../src/ui/limit-card.js'), card = (left, more = {}, name = 'Work') => limitCard({ left, low: left <= 10, back: '1h 30m', old: false, limit: '5-hour', text: 'x', ...more }, { name });
  assert.equal(words(card(88)), 'Work 88% left 5-hour limit, full again in 1h 30m'); assert.equal(lit(card(88)), 18);
  assert.equal(words(card(0)), 'Work back in 1h 30m 5-hour limit used up'); assert.match(card(0), /limit-low/); assert.equal(lit(card(0)), 1);
  assert.equal(words(card(0, { back: '', old: true })), 'Work Used up 5-hour limit, old reading');
  assert.equal(words(card(.4)), 'Work <1% left 5-hour limit, full again in 1h 30m'); assert.equal(lit(card(.4)), 1);
  assert.equal(words(card(100, { back: '' }, '')), '5-hour limit 100% left', 'without an account name the limit is the title'); assert.equal(lit(card(100)), 20);
  assert.match(card(50, {}, '<b>'), /<strong>&lt;b&gt;<\/strong>/);
});

test('the menu offers the models that still have a limit left', async () => {
  const { accountSwitchMenu } = await import('../src/console/account-menu.js'), { modelLists } = await import('../src/console/other-models.js');
  const now = Date.now(), window = (modelGroup, label, usedPercent) => ({ key: `${modelGroup}-${label}`, modelGroup, label, minutes: 300, usedPercent, resetsAt: now + 4 * HOUR });
  const state = (...windows) => ({ limits: [], usageChecks: [{ accountId: 'agy', status: 'current', lastReadings: [{ windows }] }] });
  const session = { id: 's', launchId: 'one', provider: 'antigravity', accountId: 'agy', switchMethod: 'model', purpose: 'agent', alive: true, draftSupported: true, limitGroup: OTHERS };
  const spent = window(OTHERS, 'Claude / GPT 5-hour', 100), gemini = window(GEMINI, 'Gemini weekly', 27), argon = window(ARGON, 'Gemini 4 Argon weekly', 60);
  const menu = (windows, more = {}) => accountSwitchMenu({ ...session, ...more }, 'panel', () => 'Antigravity', state(...windows)), button = html => /data-action="show-models"[^>]*>(?:<span[^>]*><\/span>)?([^<]+)</.exec(html)?.[1];
  assert.equal(button(menu([spent, gemini])), 'Choose a Gemini model');
  assert.equal(button(menu([spent, gemini, argon])), 'Choose a Gemini model', 'both are Gemini models');
  assert.equal(button(menu([window(GEMINI, 'Gemini weekly', 95), window(OTHERS, 'Claude / GPT 5-hour', 3)], { limitGroup: GEMINI })), 'Choose a Claude or GPT model');
  assert.equal(button(menu([window(GEMINI, 'Gemini weekly', 95), window(OTHERS, 'Claude / GPT 5-hour', 3), argon], { limitGroup: GEMINI })), 'Choose another model');
  assert.equal(button(menu([spent])), 'Choose another model', 'the other limits are unknown');
  assert.equal(button(menu([spent, window(GEMINI, 'Gemini weekly', 100)])), undefined, 'every limit is used up');
  assert.match(menu([spent, gemini], { switchBlock: 'Wait until the current reply is finished.' }), /data-action="show-models"[^>]* disabled[^]*Wait until the current reply is finished\./);

  const models = [['gemini-4-neon', 'Gemini Neon', GEMINI], ['gemini-pro-orchestrator-neon', 'Orchestrator (Neon)', GEMINI], ['gemini-4-argon', 'Gemini 4 Argon', ARGON], ['claude-opus-5-5', 'Claude Opus 5.5', OTHERS], ['new', 'Something new']].map(([id, name, limitGroup]) => ({ id, name, limitGroup }));
  const offered = html => [...html.matchAll(/data-model="([^"]+)"[^>]*aria-label="([^"]+)"[^>]*>([^<]+)</g)].map(match => match.slice(1));
  try {
    modelLists.set('account-menu-s-panel', {}); assert.match(menu([spent, gemini]), /data-action="show-models"[^>]*aria-disabled="true" data-busy><span class="spinner"/);
    modelLists.set('account-menu-s-panel', { models });
    assert.equal(button(menu([spent, gemini])), undefined);
    assert.deepEqual(offered(menu([spent, gemini])), [['gemini-4-neon', 'Gemini Neon', 'Neon'], ['gemini-pro-orchestrator-neon', 'Orchestrator (Neon)', 'Orchestrator Neon']]);
    assert.deepEqual(offered(menu([spent, gemini, argon])).at(-1), ['gemini-4-argon', 'Gemini 4 Argon', 'Argon']);
    assert.deepEqual(offered(menu([spent])).map(([id]) => id), ['gemini-4-neon', 'gemini-pro-orchestrator-neon', 'gemini-4-argon'], 'without readings every model of another limit is listed');
  } finally { modelLists.clear(); }
});

test('a chat whose limit is used up can go on by itself, and the menu says when', async () => {
  const { accountSwitchMenu } = await import('../src/console/account-menu.js'), { nearTime } = await import('../src/ui/format.js');
  const now = Date.now(), state = usedPercent => ({ limits: [], usageChecks: [{ accountId: 'work', status: 'current', lastReadings: [{ windows: [{ key: '5', label: '5-hour', minutes: 300, usedPercent, resetsAt: now + 2 * HOUR }] }] }] });
  const session = { id: 's', launchId: 'one', provider: 'claude', accountId: 'work', accountLabel: 'Work', switchMethod: 'none', purpose: 'agent', alive: true, draftSupported: true, keepGoing: true, said: true };
  const menu = (usedPercent, more) => accountSwitchMenu({ ...session, ...more }, 'panel', () => 'Claude Code', state(usedPercent)), row = html => /data-action="limit-wait"[^>]*data-method="(\w+)"><span>([^<]+)</.exec(html)?.slice(1);
  const title = html => /aria-label="(Account: [^"]+)"/.exec(html)[1], signs = html => html.match(/console-account-left">(.*?)<\/span>/)[1].match(/<svg/g).length;
  const plain = menu(100); assert.deepEqual(row(plain), ['start', 'Go on when it is back']); assert.match(words(plain), /5-hour limit used up Go on when it is back Continue in another agent Manage accounts$/); assert.equal(signs(plain), 1);
  // Something is left, the agent does not report when it is done, or the chat is still empty.
  for (const [used, more] of [[96], [100, { keepGoing: false }], [100, { said: false }]]) assert.equal(row(menu(used, more)), undefined);
  const at = now + 2 * HOUR, says = `This chat goes on by itself ${nearTime(at)}.`, waits = menu(100, { goesOn: { at, reason: '' } });
  assert.deepEqual(row(waits), ['stop', 'Stop waiting']); assert.match(waits, new RegExp(`account-menu-note">${says}<`)); assert.match(title(waits), new RegExp(`^Account: Work, Used up \\(5-hour\\), resets in .*, ${says}$`)); assert.equal(signs(waits), 2);
  // The limit is back, and it waits for the person or begins right now.
  const reason = 'Your unsent text stands in the chat.', back = menu(20, { goesOn: { at: null, reason } });
  assert.deepEqual(row(back), ['stop', 'Stop waiting']); assert.equal(title(back), `Account: Work, 80% left (5-hour), resets in 2h 0m, ${reason}`.replace('2h 0m', title(back).match(/resets in ([^,]+)/)[1]));
  assert.match(words(menu(20, { goesOn: { at: null, reason: '' } })), /This chat goes on now\. Stop waiting/); assert.equal(menu(20, {}), '');
});

test('the window asks for the models of a console and changes its model', async () => {
  const items = new Map([['s', { alive: true, launchId: 'one', provider: 'antigravity', accountId: 'agy' }]]), asked = [], changed = [];
  const { 'session.models': read, 'session.settings': change } = require('../electron/desktop-session-commands.cjs').desktopSessionCommands({ sessions: { items,
    getModels: async (...account) => { asked.push(account); return [{ id: 'gemini-4-neon' }, { id: 'claude-opus-5-5' }]; }, switchSettings: async payload => { changed.push(payload); return 'done'; } } });
  assert.deepEqual(await read({ id: 's', launchId: 'one' }), [{ id: 'gemini-4-neon', limitGroup: GEMINI }, { id: 'claude-opus-5-5', limitGroup: OTHERS }]);
  assert.deepEqual(asked, [['antigravity', 'agy']]);
  await assert.rejects(read({ id: 's', launchId: 'two' }), /This console changed/); await assert.rejects(read({ id: 'gone', launchId: 'one' }), /This console changed/);
  assert.ok((await read('claude')).some(model => model.id === 'opus'), 'a new console still asks by the name of the agent');
  assert.equal(await change({ id: 's', launchId: 'one', model: 'gemini-4-neon', confirmConversationReload: true }), 'done');
  assert.deepEqual(changed, [{ id: 's', launchId: 'one', model: 'gemini-4-neon', confirmConversationReload: true }]);
});
