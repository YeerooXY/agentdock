'use strict';
// Who checks the work of "Keep going".
const test = require('node:test');
const assert = require('node:assert/strict');
const { GoalHelper } = require('../electron/goal-helper.cjs');

const NOW = 1_800_000_000_000, session = { provider: 'opencode', accountId: 'opencode:strata' };
const model = (id, tier) => ({ id, tier, available: true, observedAt: NOW - 1000 });
const cloud = (id, models) => ({ id, provider: id.split(':')[0], label: id, signedIn: true, models });
const ACCOUNTS = [cloud('claude:default', [model('claude-sonnet-5-6', 2)]), cloud('codex:default', [model('gpt-6.1-terra', 2)]), cloud('codex:other', [model('gpt-6.1-terra', 2)]),
  { id: 'opencode:strata', provider: 'opencode', label: 'Qwen (local)', local: true, model: 'strata/local', available: true }];
/** The part of the task loop that a check needs. `unknown` are accounts whose limit nobody has read. */
function helperWith({ routing = {}, unknown = [], replies = [] } = {}) {
  const turns = [], loop = { now: () => NOW, candidates: () => ACCOUNTS, getSettings: () => ({ routing }), dispatcher: null, jobs: new Map(), changed: () => {},
    assignment: ({ accountId, model: chosen }, _role, list) => { const account = list.find(item => item.id === accountId); return { accountId, provider: account.provider, label: account.label, model: chosen, funding: account.local ? 'local' : 'included', allowanceStatus: unknown.includes(accountId) ? 'unknown' : 'current' }; },
    providerTurn: async (job, step, prompt) => { turns.push({ by: step.accountId, prompt, images: job.images }); return { text: replies.shift() ?? '{"fine":true}' }; } };
  return { helper: new GoalHelper({ getLoop: () => loop }), turns };
}
const ids = steps => steps.map(step => step.accountId), goal = { id: 'g', text: 'x', cwd: '.', projectId: null };

test('any agent takes one whose limit is known first, and the model on this PC last', () => {
  assert.deepEqual(ids(helperWith({ unknown: ['claude:default'] }).helper.accounts(session)), ['codex:default', 'codex:other', 'claude:default', 'opencode:strata']);
  assert.deepEqual(helperWith().helper.choices(session).at(-1), { id: 'opencode:strata', provider: 'opencode', label: 'Qwen (local)' });
  assert.deepEqual(new GoalHelper({ getLoop: () => null }).choices(session), []);
});

test('accounts that Settings leaves out of the work do not check either', () => {
  const routing = { discoverAccounts: false, small: [{ accountId: 'codex:default', model: 'x' }], medium: [], large: [], defaultReviewer: null };
  assert.deepEqual(ids(helperWith({ routing }).helper.accounts(session)), ['codex:default', 'opencode:strata']);
  assert.deepEqual(ids(helperWith({ routing: { ...routing, defaultReviewer: { accountId: 'claude:default', model: 'y' } } }).helper.accounts(session)), ['claude:default', 'codex:default', 'opencode:strata']);
});

test('the chosen one checks, and nobody else when it cannot', async () => {
  const { helper, turns } = helperWith({ replies: ['no', 'no'] }), checkers = helper.choices(session);
  await assert.rejects(helper.ask({ ...goal, checker: 'opencode:strata', checkers }, session, 'Look.'), /no usable answer/);
  assert.deepEqual(turns.map(turn => turn.by), ['opencode:strata', 'opencode:strata']);
  await assert.rejects(helper.ask({ ...goal, checker: 'claude:gone', checkers: [{ id: 'claude:gone', label: 'Claude Code (Work)' }] }, session, 'Look.'), /^Error: Claude Code \(Work\) cannot check now\. Look at its limit in Usage, or let another one check\.$/);
});

test('an agent without eyes gets no pictures and hears what to do instead', async () => {
  const { helper, turns } = helperWith(), more = { images: ['a.png'], blind: 'You cannot see pictures here.' };
  const answers = [await helper.ask({ ...goal, checker: 'opencode:strata', checkers: [] }, session, 'Look.', more), await helper.ask(goal, session, 'Look.', more)];
  assert.deepEqual(answers.map(answer => answer.sees), [false, true]);
  assert.deepEqual(turns.map(({ by, prompt, images }) => [by, prompt, images]), [['opencode:strata', 'Look.\n\nYou cannot see pictures here.', []], ['claude:default', 'Look.', ['a.png']]]);
});
