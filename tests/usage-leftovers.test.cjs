'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const leftovers = require('../electron/usage-leftovers.cjs');
const { buildUsageReaders } = require('../electron/usage-readers.cjs');

function home(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-leftovers-'))); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const put = (file, value) => { const full = path.join(root, file); fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, typeof value === 'string' ? value : JSON.stringify(value)); return full; };
  return { root, put, names: folder => fs.readdirSync(path.join(root, folder)).sort() };
}

test('a Kiro check leaves no chat behind, and every other chat stays', async t => {
  const { root, put, names } = home(t), checks = path.join(root, 'usage-reader', 'kiro'), chats = '.kiro/sessions/cli/';
  const chat = (id, cwd, messages = '') => { put(chats + id + '.json', { session_id: id, cwd }); put(chats + id + '.jsonl', messages); };
  chat('check-1', checks); chat('check-2', checks);
  chat('person', path.join(root, 'project'), '{"kind":"Prompt"}\n'); chat('person-empty', path.join(root, 'project')); chat('asked-there', checks, '{"kind":"Prompt"}\n');
  put(chats + 'damaged.json', '{'); put(chats + 'damaged.jsonl', ''); put(chats + 'person.history', 'x');
  await leftovers.kiro(checks, root);
  assert.deepEqual(names(chats), ['asked-there.json', 'asked-there.jsonl', 'damaged.json', 'damaged.jsonl', 'person-empty.json', 'person-empty.jsonl', 'person.history', 'person.json', 'person.jsonl']);
});

test('a Cursor check leaves no chat and no temporary file behind', async t => {
  const { root, put, names } = home(t), checks = path.join(root, 'usage-reader'), folder = cwd => '.cursor/chats/' + crypto.createHash('md5').update(cwd).digest('hex') + '/';
  put(folder(checks) + 'check/meta.json', { cwd: checks, hasConversation: false }); put(folder(checks) + 'check/prompt_history.json', ['/usage']);
  put(folder(checks) + 'talk/meta.json', { cwd: checks, hasConversation: true }); put(folder(root) + 'person/meta.json', { cwd: root, hasConversation: false });
  const id = crypto.randomUUID(), ended = 2 ** 22 + 4;
  for (const name of [`statsig-cache.json.${ended}.${id}.tmp`, `statsig-cache.json.${process.pid}.${id}.tmp`, `mcp.json.${ended}.${id}.tmp`, 'statsig-cache.json']) put('.cursor/' + name, '{}');
  await leftovers.cursor(checks, root);
  assert.deepEqual(names(folder(checks)), ['talk']); assert.deepEqual(names(folder(root)), ['person']);
  assert.deepEqual(names('.cursor'), ['chats', `mcp.json.${ended}.${id}.tmp`, 'statsig-cache.json', `statsig-cache.json.${process.pid}.${id}.tmp`].sort());
  await leftovers.cursor(checks, path.join(root, 'nobody')); await leftovers.kiro(checks, path.join(root, 'nobody'));
});

test('the checks tidy up after a reading and after a failure, each in its own folder', async () => {
  const seen = [], accounts = { environment: () => ({}), getAccount: () => ({}) };
  const readers = buildUsageReaders({ executable: () => '/bin/x', accounts, usageDirectory: '/usage', codex: async () => [], leftovers: { kiro: folder => seen.push(['kiro', folder]), cursor: folder => seen.push(['cursor', folder]) },
    impl: { readKiroUsage: async () => ['reading'], readCursorUsage: async () => { throw new Error('no answer'); } } });
  assert.deepEqual(await readers.kiro({ id: 'kiro:default', provider: 'kiro' }), ['reading']);
  await assert.rejects(readers.cursor({ id: 'cursor:default', provider: 'cursor' }), /no answer/);
  assert.deepEqual(seen, [['kiro', path.join('/usage', 'kiro')], ['cursor', '/usage']]);
});
