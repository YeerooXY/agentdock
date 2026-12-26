'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { EventEmitter } = require('node:events');
const { TaskLoop } = require('../electron/task-loop.cjs');
const { KnowledgeAccess } = require('../electron/knowledge-access.cjs');
const { ProjectKnowledge } = require('../electron/project-knowledge.cjs');
const { ProjectDocuments } = require('../electron/project-documents.cjs');
const { ProjectGuides, parseGuide } = require('../electron/project-guide.cjs');
const { desktopDocumentCommands } = require('../electron/desktop-document-commands.cjs');
const { desktopProjectCommands } = require('../electron/desktop-project-commands.cjs');
const { strataTaskCandidates, STRATA_ACCOUNT } = require('../electron/local-models.cjs');

const claude = { id: 'claude:default', provider: 'claude', label: 'Claude', executable: '/fake/claude.exe', installed: true, signedIn: true, funding: 'included', available: true, models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'].map(id => ({ id, available: true, funding: 'included', observedAt: Date.now() })) };
const codex = { id: 'codex:default', provider: 'codex', label: 'Codex', executable: '/fake/codex.exe', installed: true, signedIn: false, models: [] };
const LOCAL = { id: 'strata', protocol: 'chat', url: 'http://127.0.0.1:8080/v1/chat/completions', keyId: '' };
const GUIDE = `Here is the documentation.

@@ overview | overview | What the shop does
files: README.md, src/app.js
see: order, server

A **shop** for one bakery.

@@ flow | order | From the basket to the order
files: src/app.js, server/db.js
see: server

1. The customer picks bread.
2. The server saves the order.

@@ part | server | Server
files: \`./server/db.js\`, server/gone.js

Answers the shop.

@@ end`;

function fixture(t, script = [], { candidates = [claude, codex], mode = 'read', folders = 1 } = {}) {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-documents-'))), root = path.join(temp, 'data'), shop = path.join(temp, 'shop'), spawned = [], errors = [], alerts = [], opened = [], printed = [];
  for (const [name, text] of Object.entries({ 'README.md': '# Shop', 'src/app.js': 'start();', 'server/db.js': 'save();' })) { fs.mkdirSync(path.dirname(path.join(shop, name)), { recursive: true }); fs.writeFileSync(path.join(shop, name), text); }
  fs.mkdirSync(path.join(temp, 'tools'));
  const settings = { knowledgeMode: mode }, projects = new Map([['p1', { id: 'p1', name: 'Bakery', status: 'active', knowledgeMode: 'inherit', folders: [{ path: shop, label: 'Shop' }, { path: path.join(temp, 'tools'), label: '' }].slice(0, folders) }]]);
  const spawnProcess = (executable, args, options) => {
    const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.kill = () => child.emit('close', null);
    const call = { executable, args, options, prompt: '' }; spawned.push(call);
    child.stdin = { on() {}, end(text) { call.prompt = text || fs.readFileSync(args[args.indexOf('-f') + 1], 'utf8'); queueMicrotask(() => {
      const action = script.shift(); if (!action) return;
      try { action.inspect?.(call); } catch (error) { errors.push(error); }
      const reply = action.reply ?? action;
      child.stdout.emit('data', executable === claude.executable ? JSON.stringify({ type: 'result', result: reply, usage: { input_tokens: 900, output_tokens: 80 }, is_error: false }) + '\n'
        : [{ type: 'text', part: { text: reply } }, { type: 'step_finish', part: { reason: action.reason || 'stop' } }].map(event => JSON.stringify(event)).join('\n') + '\n');
      child.emit('close', 0);
    }); } };
    return child;
  };
  const options = { candidates: () => candidates, getProfiles: () => [LOCAL], getSettings: () => settings,
    getLimits: () => [{ accountId: claude.id, observedAt: Date.now(), funding: 'included', windows: [{ key: 'weekly', usedPercent: 20 }] }], environment: () => ({}), spawnProcess, killProcess: child => child.kill(), repositories: () => [] };
  const loop = new TaskLoop(root, options), access = new KnowledgeAccess({ store: new ProjectKnowledge(root), getSettings: () => settings, getProjects: () => projects });
  const documents = new ProjectDocuments(root, { access, getProjects: () => projects, getLoop: () => loop, alerts: { send: item => alerts.push(item) }, find: async () => null,
    print: async file => { printed.push(fs.readFileSync(file, 'utf8')); return Buffer.from('%PDF-page'); } });
  t.after(async () => { loop.interruptAll(); await Promise.all([...loop.pending.values(), ...loop.cancellations.values()]); await new Promise(resolve => setTimeout(resolve, 20)); fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
  const finished = async () => { await Promise.all(loop.pending.values()); assert.deepEqual(errors, []); };
  return { loop, options, documents, access, projects, settings, root, shop, temp, spawned, alerts, opened, printed, finished, edit: (name, text) => fs.writeFileSync(path.join(shop, name), text) };
}

test('an answer is read part by part, and what is wrong with it is named', () => {
  const exists = file => ['README.md', 'src/app.js', 'server/db.js'].includes(file), read = (text, options) => parseGuide(text, { exists, ...options });
  const guide = read(GUIDE.replaceAll('\n', '\r\n'));
  assert.deepEqual(guide.problems, []);
  assert.deepEqual(guide.parts.map(({ id, kind, title, files, links }) => ({ id, kind, title, files, links })), [
    { id: 'overview', kind: 'overview', title: 'What the shop does', files: ['README.md', 'src/app.js'], links: ['order', 'server'] },
    { id: 'order', kind: 'flow', title: 'From the basket to the order', files: ['src/app.js', 'server/db.js'], links: ['server'] },
    { id: 'server', kind: 'part', title: 'Server', files: ['server/db.js'], links: [] }]);
  assert.equal(guide.parts[1].text, '1. The customer picks bread.\n2. The server saves the order.');
  assert.deepEqual(read('Sorry, I cannot do that.').problems, ['No line starts with @@, so there are no parts.']);
  assert.match(read(GUIDE.replace('@@ end', '')).problems.join(), /stops before the line "@@ end"/);
  assert.match(read(GUIDE.replace('@@ part | server |', '@@ part | order |')).problems.join(), /Two parts have the id "order"/);
  assert.match(read(GUIDE.replace('@@ part | server | Server', '@@ part | The Server!')).problems.join(), /needs an id/);
  assert.match(read(GUIDE.replace('Answers the shop.', '')).problems.join(), /"server" has no text/);
  assert.match(read(GUIDE.replace('files: `./server/db.js`, server/gone.js', 'files: a.js, b.js')).problems.join(), /"server" names files that are not in the project: a\.js, b\.js/);
  assert.match(read('@@ part | server | Server\nText.\n@@ end').problems.join(), /There are no overviews/);
  assert.deepEqual(read('@@ part | server | Server\nText.\n@@ end', { update: true }).problems, []);
  assert.deepEqual(read('@@ remove | server\n@@ end', { update: true }), { parts: [], removed: ['server'], problems: [] });
  assert.deepEqual(read('@@ end', { update: true }).problems, []);
  assert.equal(read(`@@ overview | overview | A\nUse ghp_${'a1B2'.repeat(9)} here.\n@@ end`).parts[0].text, 'Use [removed] here.');
});

test('one read-only agent writes the documentation, and the page has its parts, writer and state', async t => {
  const f = fixture(t, [{ reply: GUIDE, inspect({ args, options, prompt }) {
    assert.equal(args[args.indexOf('--tools') + 1], 'Read,Grep,Glob'); assert.equal(args[args.indexOf('--model') + 1], 'claude-sonnet-5-5');
    assert.equal(options.cwd, f.shop);
    assert.match(prompt, /Write the documentation of the project "Bakery"/); assert.match(prompt, /The owner asks for this:\nIn Hungarian, please\./); assert.match(prompt, /@@ overview \| overview \| Title/);
    assert.match(prompt, /Never include passwords/); assert.doesNotMatch(prompt, /Shared task guidance/);
  } }]);
  const before = await f.documents.state('p1');
  assert.deepEqual([before.written, before.run, before.parts, before.suggested, before.upkeep], [null, null, [], claude.id, null]);
  assert.deepEqual(before.writers.map(({ accountId, model, local }) => [accountId, model, local]), [[claude.id, 'claude-sonnet-5-5', false]], 'a signed-out account cannot write');
  const run = await f.documents.write('p1', { wish: ' In Hungarian, please. ' });
  assert.deepEqual([run.state, run.by, run.model, run.update], ['writing', 'Claude', 'claude-sonnet-5-5', false]);
  assert.deepEqual(f.documents.snapshot().writing, ['p1']);
  await assert.rejects(f.documents.write('p1'), /being written already/); assert.throws(() => f.documents.remove('p1'), /Stop the writing first/);
  assert.equal(f.loop.snapshot().length, 0, 'the run has its place on the project page and not in the task list');
  assert.equal(f.loop.occupying().length, 0, 'it takes no place from tasks');
  await f.finished();
  const state = await f.documents.state('p1');
  assert.equal(state.run, null); assert.deepEqual([state.written.by, state.written.wish], ['Claude', 'In Hungarian, please.']);
  assert.deepEqual(state.parts, [{ id: 'overview', kind: 'overview', title: 'What the shop does', line: 'A shop for one bakery.', changed: false }, { id: 'order', kind: 'flow', title: 'From the basket to the order', line: '', changed: false },
    { id: 'server', kind: 'part', title: 'Server', line: 'Answers the shop.', changed: false }]);
  assert.deepEqual(await f.documents.read('p1', 'server'), { id: 'server', title: 'Server', text: 'Answers the shop.', files: ['server/db.js'], changed: false, links: [] });
  assert.deepEqual(f.alerts.map(({ title, message, destination }) => ({ title, message, destination })), [{ title: 'The documentation of Bakery is ready', message: 'It has 3 parts.', destination: 'projects' }]);
  const job = [...f.loop.jobs.values()][0]; assert.equal(job.state, 'passed'); assert.equal(job.rounds[0].implement.usage.inputTokens, 900);
});

test('an answer that cannot be used gets one correction with the exact problems, and a second one ends the run', async t => {
  const f = fixture(t, [GUIDE.replace('@@ end', ''), { reply: GUIDE, inspect({ prompt }) { assert.match(prompt, /Your last answer cannot be used yet:\n- The answer stops before the line "@@ end"\./); assert.match(prompt, /The last answer was:\n\nHere is the documentation\./); } }, 'No.', 'Still no.']);
  await f.documents.write('p1'); await f.finished();
  assert.equal((await f.documents.state('p1')).parts.length, 3); assert.equal(f.spawned.length, 2);
  await f.documents.write('p1'); await f.finished();
  const state = await f.documents.state('p1');
  assert.equal(state.run.state, 'failed'); assert.match(state.run.error, /The answer could not be used\. No line starts with @@.* Choose another account or try again\./);
  assert.equal(state.parts.length, 3, 'the earlier documentation stays'); assert.equal(f.alerts.length, 2);
  assert.equal(f.alerts[1].title, 'The documentation of Bakery could not be written'); assert.match(f.alerts[1].message, /The answer could not be used/);
  f.loop.now = () => Date.now() + 25 * 3600000; assert.equal((await f.documents.state('p1')).run, null, 'an old failure is no news');
});

test('changed code marks its parts, and an update asks only for them', async t => {
  const f = fixture(t, [GUIDE, { reply: '@@ part | server | Server\nfiles: server/db.js\n\nAnswers the shop and sends mail.\n@@ part | mail | Mail\nfiles: server/mail.js\n\nSends mail.\n@@ end', inspect({ prompt }) {
    assert.match(prompt, /Update the documentation/); assert.match(prompt, /These files changed since:\nserver\/db\.js\n\n/); assert.match(prompt, /@@ flow \| order \|[\s\S]*The server saves the order/); assert.match(prompt, /The other parts:\noverview \| overview \| What the shop does/);
    assert.doesNotMatch(prompt, /A \*\*shop\*\* for one bakery/, 'an unchanged part is only named');
  } }, '@@ end', '@@ remove | mail\n@@ end']);
  await assert.rejects(f.documents.write('p1', { update: true }), /no documentation to update/);
  await f.documents.write('p1', { wish: 'Short.' }); await f.finished();
  f.edit('server/db.js', 'save(); mail();'); f.edit('server/mail.js', 'mail();');
  const changed = async () => (await f.documents.state('p1')).parts.filter(part => part.changed).map(part => part.id);
  assert.deepEqual(await changed(), ['order', 'server']);
  await f.documents.write('p1', { update: true }); await f.finished();
  assert.deepEqual(await changed(), [], 'the part that was left out was checked and is still right');
  const state = await f.documents.state('p1');
  assert.deepEqual(state.parts.map(part => part.id), ['overview', 'order', 'server', 'mail']); assert.equal(state.written.wish, 'Short.');
  assert.equal(f.alerts.at(-1).message, '2 parts were updated.');
  fs.rmSync(path.join(f.shop, 'server/mail.js')); assert.deepEqual(await changed(), ['mail']);
  await f.documents.write('p1', { update: true }); await f.finished(); assert.equal(f.alerts.at(-1).message, 'Every part was still right.');
  await f.documents.write('p1', { update: true }); await f.finished(); assert.deepEqual((await f.documents.state('p1')).parts.map(part => part.id), ['overview', 'order', 'server']);
});

test('stopping keeps the documentation, and a run that Paddock closed on says so after the restart', async t => {
  const f = fixture(t, [GUIDE]);
  await f.documents.write('p1'); await f.finished();
  await f.documents.write('p1'); await new Promise(resolve => setTimeout(resolve, 20));
  await f.documents.stop('p1');
  let state = await f.documents.state('p1');
  assert.deepEqual([state.run.state, state.run.error, state.parts.length], ['stopped', 'You stopped the writing. The documentation was not changed.', 3]); assert.equal(f.alerts.length, 1, 'stopping it oneself is no news');
  await assert.rejects(f.documents.stop('p1'), /Nothing is being written/);
  const run = await f.documents.write('p1'), job = [...f.loop.jobs.values()].find(item => item.startedAt === run.startedAt && item.state === 'planning');
  const saved = JSON.parse(fs.readFileSync(path.join(f.loop.dir, `${job.id}.json`), 'utf8')); await f.documents.stop('p1');
  saved.startedAt += 5; fs.writeFileSync(path.join(f.loop.dir, `${job.id}.json`), JSON.stringify(saved));
  const again = new TaskLoop(f.root, f.options); f.documents.writer.getLoop = () => again;
  state = await f.documents.state('p1');
  assert.deepEqual([state.run.state, state.run.error], ['interrupted', 'Paddock closed while this documentation was written.']);
  assert.equal(again.snapshot().length, 0);
  again.interruptAll();
});

test('an account whose models are not known writes with its default model, and what is paid per use stands last', async t => {
  const copilot = { id: 'copilot:default', provider: 'copilot', label: 'GitHub Copilot', executable: '/fake/copilot.exe', installed: true, models: [] };
  const old = { ...claude, models: claude.models.map(model => ({ ...model, observedAt: Date.now() - 3600000 })) }, small = { ...codex, signedIn: true, models: [{ id: 'gpt-5.4-mini', available: true, observedAt: Date.now() - 1000 }] };
  const paid = { ...claude, id: 'claude:paid', label: 'Claude (paid)', funding: 'metered', models: [] }, local = strataTaskCandidates('/fake/opencode.exe', [LOCAL], { readiness: 'ready', available: true });
  const f = fixture(t, [{ reply: GUIDE, inspect({ args }) { assert.ok(!args.includes('--model'), 'the program chooses'); } }], { candidates: [paid, copilot, ...local, small, old] });
  const { writers, suggested } = await f.documents.state('p1');
  assert.deepEqual([writers.map(writer => [writer.accountId, writer.model, writer.funding]), suggested], [[[claude.id, '', 'included'], [copilot.id, '', 'unknown'], [codex.id, 'gpt-5.4-mini', 'unknown'], [STRATA_ACCOUNT, 'strata/local', 'local'], ['claude:paid', '', 'metered']], claude.id]);
  assert.equal((await f.documents.write('p1')).model, ''); await f.finished();
  assert.equal((await f.documents.state('p1')).parts.length, 3);
  await assert.rejects(f.documents.write('p1', { accountId: 'claude:gone' }), /This account cannot write now\. Choose another one\./);
});

test('the model on this PC writes too, without a Git repository, and a cut answer is not saved', async t => {
  const local = strataTaskCandidates('/fake/opencode.exe', [LOCAL], { readiness: 'ready', available: true, context: 64000 });
  const f = fixture(t, [{ reply: GUIDE, inspect({ prompt }) { assert.match(prompt, /Write 4 to 7 parts/); } }, { reply: GUIDE, reason: 'length' }], { candidates: local });
  const { writers, suggested } = await f.documents.state('p1');
  assert.deepEqual([writers.map(writer => [writer.accountId, writer.local]), suggested], [[[STRATA_ACCOUNT, true]], STRATA_ACCOUNT]);
  await f.documents.write('p1'); await f.finished();
  assert.equal((await f.documents.state('p1')).parts.length, 3);
  await f.documents.write('p1'); await f.finished();
  assert.match((await f.documents.state('p1')).run.error, /output limit/);
});

test('nothing is read, written or printed while documentation is off', async t => {
  const f = fixture(t, [GUIDE]);
  await f.documents.write('p1'); await f.finished();
  for (const turnOff of [() => { f.settings.knowledgeMode = 'off'; }, () => { f.settings.knowledgeMode = 'automatic'; f.projects.get('p1').knowledgeMode = 'off'; }]) {
    turnOff();
    for (const call of [() => f.documents.state('p1'), () => f.documents.read('p1', 'server'), () => f.documents.pdf('p1'), () => f.documents.write('p1'), async () => f.documents.fromAgent('p1', { text: GUIDE })]) await assert.rejects(call, /Documentation is off for this project/);
  }
  f.projects.get('p1').knowledgeMode = 'inherit'; assert.equal((await f.documents.state('p1')).parts.length, 3, 'turning it on again shows what was written');
  await assert.rejects(f.documents.state('p2'), /Project not found/);
});

test('the PDF is made once for the same text, for all or chosen parts, and older ones go', async t => {
  const f = fixture(t, [GUIDE]);
  await f.documents.write('p1'); await f.finished();
  const [first, same] = await Promise.all([f.documents.pdf('p1'), f.documents.pdf('p1')]);
  assert.equal(first.file, same.file); assert.equal(f.printed.length, 1); assert.equal(first.name, 'Bakery documentation.pdf'); assert.equal(fs.readFileSync(first.file, 'utf8'), '%PDF-page');
  const one = await f.documents.pdf('p1', { ids: ['server'] });
  assert.equal(one.name, 'Bakery, Server.pdf'); assert.match(f.printed[1], /server\/db\.js/); assert.doesNotMatch(f.printed[1], /bread/);
  await f.documents.pdf('p1', { ids: ['server'], files: false }); assert.doesNotMatch(f.printed[2], /db\.js/);
  await assert.rejects(f.documents.pdf('p1', { ids: 'server' }), /Choose parts/); await assert.rejects(f.documents.pdf('p1', { ids: ['gone'] }), /at least one part/);
  for (const ids of [['order'], ['overview'], ['order', 'server']]) await f.documents.pdf('p1', { ids });
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(fs.readdirSync(path.join(f.root, 'documents', 'p1', 'pdf')).length, 4);
  f.documents.remove('p1'); assert.equal((await f.documents.state('p1')).written, null);
});

test('an agent in a chat writes or changes parts itself, and nothing is saved from an unusable text', async t => {
  const f = fixture(t, [], { folders: 2 });
  assert.throws(() => f.documents.fromAgent('p1', { text: 'Some text.' }), /Nothing was saved\. No line starts with @@/);
  const saved = f.documents.fromAgent('p1', { text: GUIDE }, { label: 'Shop chat' });
  assert.deepEqual(saved.parts.map(part => part.id), ['overview', 'order', 'server']); assert.match(saved.note, /The owner reads it on the project's page/);
  f.documents.fromAgent('p1', { text: '@@ part | server | The server\nNew text.\n@@ end' });
  const state = await f.documents.state('p1');
  assert.deepEqual(state.parts.map(part => part.title), ['What the shop does', 'From the basket to the order', 'The server']);
  assert.equal(state.written.by, 'Shop chat'); assert.deepEqual(state.folders, [{ index: 0, label: 'Shop' }, { index: 1, label: 'tools' }]);
  assert.throws(() => f.documents.fromAgent('p1', { text: GUIDE, folderIndex: 5 }), /project folder is missing/);
});

test('the owner opens the PDF and chooses where a copy goes', async t => {
  const f = fixture(t, [GUIDE]); await f.documents.write('p1'); await f.finished();
  const dialogs = [], opened = [], target = path.join(f.temp, 'copy'); let answer = { canceled: true }, problem = '';
  const commands = desktopDocumentCommands({ app: { getPath: () => f.temp }, getWindow: () => null, workbench: { documents: f.documents }, shell: { openPath: async file => { opened.push(file); return problem; } }, dialog: { showSaveDialog: async (_window, options) => { dialogs.push(options); return answer; } } });
  assert.deepEqual(await commands['documents.open']({ id: 'p1' }), { name: 'Bakery documentation.pdf' }); assert.ok(opened[0].startsWith(path.join(f.root, 'documents', 'p1')));
  problem = 'No application'; await assert.rejects(commands['documents.open']({ id: 'p1' }), /No app on this PC opens PDF files\. Save a copy/);
  assert.equal(await commands['documents.save']({ id: 'p1', format: 'pdf' }), null, 'closing the dialog saves nothing');
  answer = { canceled: false, filePath: target + '.pdf' }; assert.deepEqual(await commands['documents.save']({ id: 'p1', ids: ['server'], format: 'pdf' }), { name: 'copy.pdf' }); assert.equal(fs.readFileSync(target + '.pdf', 'utf8'), '%PDF-page');
  answer = { canceled: false, filePath: target + '.tex' }; await commands['documents.save']({ id: 'p1', ids: ['server'], files: false, format: 'tex' });
  const source = fs.readFileSync(target + '.tex', 'utf8'); assert.match(source, /\\section\*\{Server\}/); assert.doesNotMatch(source, /db\.js/);
  assert.deepEqual(dialogs.map(({ defaultPath, filters }) => [path.basename(defaultPath), filters[0].extensions[0]]), [['Bakery documentation.pdf', 'pdf'], ['Bakery, Server.pdf', 'pdf'], ['Bakery, Server.tex', 'tex']]);
});

test('deleting a project deletes its documentation, also while an agent writes it', async t => {
  const f = fixture(t, [GUIDE]), kept = path.join(f.root, 'documents', 'p1');
  const remove = desktopProjectCommands({ projects: { remove: id => f.projects.delete(id) }, sessions: Object.assign(new EventEmitter(), { items: new Map() }), publish: () => {}, workbench: { documents: f.documents } })['projects.remove'];
  await f.documents.write('p1'); await f.finished(); await f.documents.pdf('p1');
  assert.ok(fs.existsSync(path.join(kept, 'documentation.json')) && fs.existsSync(path.join(kept, 'pdf')));
  await f.documents.write('p1', { update: true }); assert.deepEqual(f.documents.snapshot().writing, ['p1']);
  await remove('p1'); await f.finished();
  assert.equal(fs.existsSync(kept), false); assert.deepEqual(f.documents.snapshot().writing, []); assert.ok(fs.existsSync(path.join(f.shop, 'README.md')), 'the project files stay');
});
test('a saved documentation from another version of the file is left alone', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-guides-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const guides = new ProjectGuides(root); fs.mkdirSync(guides.folder('p1'), { recursive: true });
  fs.writeFileSync(path.join(guides.folder('p1'), 'documentation.json'), JSON.stringify({ version: 2, parts: [{}] }));
  assert.equal(guides.read('p1'), null); assert.throws(() => guides.folder('../x'), /Unknown project/);
});
