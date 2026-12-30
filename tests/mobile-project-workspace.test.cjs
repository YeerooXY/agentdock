'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { EventEmitter } = require('node:events');
const { project, knowledge } = require('../electron/mobile-project-workspace.cjs');
const { mobileContentCommands } = require('../electron/mobile-content-commands.cjs');
const { MobileCompanion } = require('../electron/mobile.cjs');

test('phone workspace binds legacy folders, rejects foreign explicit IDs and bounds exposed fields', () => {
  const jobs = [{ id: 'legacy', repo: 'folder', title: 'Legacy', criteria: 'Brief', finalDiff: 'PRIVATE' }, { id: 'foreign', projectId: 'other', repo: 'folder', title: 'Foreign' }];
  const h = { sessions: { projects: { get: id => id === 'project' ? { id } : null, forFolder: folder => folder === 'folder' ? { id: 'project' } : null } },
    tasks: () => ({ snapshot: () => jobs, jobs: new Map(jobs.map(job => [job.id, job])), executionHistory: { read: () => 'report' } }),
    results: { list: () => [{ id: 'own', project: 'folder', title: 'Output' }, { id: 'foreign', projectId: 'other', project: 'folder' }] },
    knowledge: { enabled: () => false, directory: () => { throw Error('Off must not read'); } } };
  assert.deepEqual(knowledge(h, 'project'), { mode: 'off', items: [] });
  assert.throws(() => project(h, 'missing'), /not found/);
});

test('the phone reads, writes and stops a documentation and gets its PDF as data', async t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-document-')), file = path.join(folder, 'Bakery documentation.pdf'), calls = [];
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  fs.writeFileSync(file, '%PDF-1.7 bakery');
  const log = (name, answer) => async (...args) => { calls.push([name, ...args]); return answer; };
  const documents = { state: log('state', { parts: [] }), read: log('read', { title: 'Buying bread' }), pdf: log('pdf', { file, name: path.basename(file) }), write: log('write', { state: 'writing' }), stop: log('stop') };
  const h = { sessions: { projects: { get: id => ({ p1: { id: 'p1', status: 'active' }, old: { id: 'old', status: 'archived' } })[id] || null } }, documents }, commands = mobileContentCommands(h);
  assert.deepEqual(await commands['projects.document']({}, { id: 'p1' }), { parts: [] });
  assert.deepEqual(await commands['projects.document.read']({}, { id: 'p1', part: 'buy' }), { title: 'Buying bread' });
  const pdf = await commands['projects.document.pdf']({}, { id: 'p1', ids: ['buy'], files: false });
  assert.deepEqual([pdf.name, Buffer.from(pdf.data, 'base64').toString()], ['Bakery documentation.pdf', '%PDF-1.7 bakery']);
  await commands['projects.document.write']({}, { id: 'p1', accountId: 'claude:default', wish: 'Short', model: 'a-model-the-page-never-offers' });
  assert.equal(await commands['projects.document.stop']({}, { id: 'p1' }), true);
  assert.deepEqual(calls, [['state', 'p1'], ['read', 'p1', 'buy'], ['pdf', 'p1', { ids: ['buy'], files: false }], ['write', 'p1', { accountId: 'claude:default', folderIndex: 0, wish: 'Short', update: false }], ['stop', 'p1']]);

  fs.writeFileSync(file, Buffer.alloc(2 * 1024 * 1024 + 1));
  await assert.rejects(commands['projects.document.pdf']({}, { id: 'p1' }), /too large for the phone/);
  for (const id of ['old', 'missing', undefined, { id: 'p1' }]) await assert.rejects(commands['projects.document']({}, { id }), /not found or archived/);
  h.documents = null; await assert.rejects(commands['projects.document']({}, { id: 'p1' }), /Update Paddock on your PC/);
});

test('phones hear about every change of a documentation, and only then', () => {
  const documents = Object.assign(new EventEmitter(), { epoch: 3, snapshot: () => ({ epoch: 3, writing: ['p2'] }) });
  const phone = Object.assign(Object.create(MobileCompanion.prototype), { config: { host: 'pc', port: 1 }, documents, goals: { list: () => [] }, chatPreviews: null, concepts: null, liveAlerts: [],
    knowledge: { enabled: id => id === 'p1', automatic: () => false }, sessions: { projects: { list: () => [{ id: 'p1', name: 'Bakery' }, { id: 'p2', name: 'Harbour' }], get: () => null } } });
  const { projects, capabilities } = phone.extrasState();
  assert.ok(capabilities.includes('projects.documents'));
  // Without the second one the phone keeps its older choice of times and shows no changed files.
  for (const name of ['console.goals', 'console.goals.v2']) assert.ok(capabilities.includes(name), name);
  assert.deepEqual(projects.map(({ id, knowledgeMode, documentVersion, documentWriting }) => [id, knowledgeMode, documentVersion, documentWriting]), [['p1', 'read', 3, false], ['p2', 'off', 3, true]]);
});
