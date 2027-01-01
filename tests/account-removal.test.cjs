'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { AccountProfiles } = require('../electron/account-profiles.cjs');
const { removeAccount } = require('../electron/account-removal.cjs');

const chat = n => `${String(n).repeat(8)}-1111-4111-8111-111111111111.jsonl`;
const line = (n, text, type = 'user') => JSON.stringify({ type, sessionId: chat(n).slice(0, -6), message: { content: text } });

function fixture(t, provider = 'claude') {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'dock-remove-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const accounts = new AccountProfiles(root, { home: root, env: {} }), work = accounts.create(provider, 'Work');
  const own = accounts.getAccount(`${provider}:default`, provider).configDir, asked = [], ended = [];
  const write = (base, files) => { for (const [name, value] of Object.entries(files)) { const file = path.join(base, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, [].concat(value).join('\n') + '\n'); } };
  const read = name => fs.readFileSync(path.join(own, name), 'utf8').trimEnd().split('\n');
  const items = new Map(); let settings = { slotNames: {} };
  const sessions = { items, list: () => [...items.values()], end: async id => { ended.push(id); Object.assign(items.get(id), { alive: false, dismissed: true }); } };
  const h = { accounts, sessions, accountsOfTasks: () => [], credentialSwitch: { remove: async () => {} }, codexAccounts: new Map(), window: null, worktrees: null, answer: 1,
    dialog: { showMessageBox: async (_window, config) => { asked.push(config); return { response: h.answer }; } }, getSettings: () => settings, persistSettings: value => { settings = value; } };
  const open = (name, more) => items.set(name, { id: name, name, alive: true, slot: items.size + 1, provider, accountId: work.id, ...more });
  return { root, accounts, work, own, asked, ended, write, read, h, open, remove: () => removeAccount(work.id, h), files: () => fs.readdirSync(own, { recursive: true, withFileTypes: true }).filter(x => x.isFile()).map(x => path.relative(own, path.join(x.parentPath, x.name)).replaceAll('\\', '/')).sort() };
}

test('removing an account keeps its chats and notes, and those that were there already', async t => {
  const f = fixture(t), longer = [line(2, 'hello'), line(2, 'hi', 'assistant'), line(2, 'more')];
  f.write(f.own, { [`projects/shop/${chat(2)}`]: longer.slice(0, 2), [`projects/shop/${chat(3)}`]: [line(3, 'a'), line(3, 'b')], [`projects/shop/${chat(4)}`]: [line(4, 'a'), line(4, 'here')],
    'projects/shop/memory/MEMORY.md': ['- [Shop](shop.md) the shop', '- [Same](same.md) the same'], 'projects/shop/memory/shop.md': 'Opens at nine.', 'projects/shop/memory/same.md': 'One.' });
  f.write(f.work.configDir, { [`projects/bakery/${chat(1)}`]: line(1, 'bake'), [`projects/bakery/${chat(1).slice(0, -6)}/subagents/agent-1.jsonl`]: line(1, 'help'),
    [`projects/shop/${chat(2)}`]: longer, [`projects/shop/${chat(3)}`]: line(3, 'a'), [`projects/shop/${chat(4)}`]: [line(4, 'a'), line(4, 'there')],
    'projects/shop/memory/MEMORY.md': ['- [Same](same.md) the same', '- [Shop](shop.md) hours', '- [Oven](oven.md) the oven'], 'projects/shop/memory/shop.md': 'Opens at ten.', 'projects/shop/memory/same.md': 'One.', 'projects/shop/memory/oven.md': 'Hot.',
    '.credentials.json': '{}', 'settings.json': '{}' });
  assert.equal(await f.remove(), true);
  assert.deepEqual(f.files(), [`projects/bakery/${chat(1)}`, `projects/bakery/${chat(1).slice(0, -6)}/subagents/agent-1.jsonl`, `projects/shop/${chat(2)}`, `projects/shop/${chat(3)}`, `projects/shop/${chat(4)}`, `projects/shop/${chat(4).slice(0, -6)}-2.jsonl`,
    ...['MEMORY', 'oven', 'same', 'shop-2', 'shop'].map(name => `projects/shop/memory/${name}.md`)].sort());
  assert.equal(f.read(`projects/shop/${chat(2)}`).length, 3, 'the longer copy of a chat wins');
  assert.equal(f.read(`projects/shop/${chat(3)}`).length, 2, 'also when it was there already');
  assert.match(f.read(`projects/shop/${chat(4)}`)[1], /here/); assert.match(f.read(`projects/shop/${chat(4).slice(0, -6)}-2.jsonl`)[1], /there/);
  assert.deepEqual(f.read('projects/shop/memory/MEMORY.md'), ['- [Shop](shop.md) the shop', '- [Same](same.md) the same', '- [Shop](shop-2.md) hours', '- [Oven](oven.md) the oven']);
  assert.deepEqual([f.read('projects/shop/memory/shop.md'), f.read('projects/shop/memory/shop-2.md')], [['Opens at nine.'], ['Opens at ten.']]);
  assert.match(f.asked[0].detail, /Its 4 chats move to Default Claude, where \/resume opens them\.$/);
  assert.equal(fs.existsSync(f.work.configDir), false); assert.deepEqual(f.accounts.list(), []);
});

test('one question covers the consoles of the account, and keeping it changes nothing', async t => {
  const f = fixture(t); f.open('North'); f.open('South', { alive: false, restoreError: 'Folder missing.' }); f.open('West', { accountId: 'claude:default' });
  f.write(f.work.configDir, { [`projects/bakery/${chat(1)}`]: line(1, 'bake') });
  f.h.answer = 0; assert.equal(await f.remove(), false);
  assert.deepEqual(f.asked[0].buttons, ['Keep account', 'Remove account']); assert.equal(f.asked[0].defaultId, 0); assert.equal(f.asked[0].message, 'Remove Work?');
  assert.match(f.asked[0].detail, /^These consoles end: North, South\./); assert.match(f.asked[0].detail, /Its chat moves to Default Claude, where \/resume opens it\./);
  assert.deepEqual(f.ended, []); assert.equal(f.accounts.list().length, 1); assert.ok(fs.existsSync(path.join(f.work.configDir, 'projects/bakery', chat(1))));
  f.h.answer = 1; assert.equal(await f.remove(), true);
  assert.deepEqual(f.ended, ['North', 'South']); assert.equal(f.asked.length, 2, 'a console asks no question of its own');
});

test('a task of the account goes first, and chats that cannot move keep the account', async t => {
  const f = fixture(t); f.h.accountsOfTasks = provider => provider === 'claude' ? [f.work.id] : [];
  await assert.rejects(f.remove(), /A task is using this account\. Stop it on the Tasks page first\./); assert.equal(f.asked.length, 0);
  f.h.accountsOfTasks = () => []; f.write(f.work.configDir, { [`projects/bakery/${chat(1)}`]: line(1, 'bake') });
  fs.mkdirSync(f.own, { recursive: true }); fs.writeFileSync(path.join(f.own, 'projects'), 'a file in the way');
  await assert.rejects(f.remove(), /The chats of Work could not be moved, so the account stays\./);
  assert.equal(f.accounts.list().length, 1); assert.ok(fs.existsSync(path.join(f.work.configDir, 'projects/bakery', chat(1))));
});

test('Codex keeps its chats too, and the question says when an agent does not', async t => {
  const codex = fixture(t, 'codex'), name = `sessions/2027/01/01/rollout-2027-01-01T10-00-00-${chat(1)}`;
  codex.write(codex.work.configDir, { [name]: '{"type":"session_meta"}', 'auth.json': '{}' }); await codex.remove();
  assert.deepEqual(codex.files(), [name]); assert.match(codex.asked[0].detail, /Its chat moves to Default Codex/);
  const pi = fixture(t, 'pi'); pi.write(pi.work.configDir, { 'sessions/x.jsonl': '{}' }); await pi.remove();
  assert.match(pi.asked[0].detail, /Its chats on this PC are deleted too\.$/);
});

test('a hidden account is only offered while its agent has no other', t => {
  const f = fixture(t); let hidden = ['claude:default'];
  f.accounts.isHidden = id => hidden.includes(id);
  assert.deepEqual(f.accounts.ready('claude'), [{ id: 'claude:default', label: 'Default Claude' }], 'Work is not signed in yet');
  f.accounts.markLoginCompleted(f.work.id, true);
  assert.deepEqual(f.accounts.ready('claude'), [{ id: 'claude:default', label: 'Default Claude', hidden: true }, { id: f.work.id, label: 'Work' }]);
  hidden = []; assert.ok(f.accounts.ready('claude').every(account => !account.hidden));
});
