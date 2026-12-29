'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ChatPreviews } = require('../electron/chat-previews.cjs');
const { Results } = require('../electron/results.cjs');
const { MobileCompanion } = require('../electron/mobile.cjs');
const { mobileContentCommands } = require('../electron/mobile-content-commands.cjs');
const { Sessions } = require('../electron/sessions.cjs');
const { menuOpen, readScreen } = require('../electron/terminal-screen.cjs');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

function fixture(t, { drawPage } = {}) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-previews-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'data'), project = path.join(home, 'project');
  fs.mkdirSync(root); fs.mkdirSync(project);
  const written = [], alerts = [];
  const session = { id: 'one', launchId: 'launch-1', consoleKey: 'key-1', name: 'Website', cwd: project, provider: 'claude', alive: true, terminal: {}, buffer: '\x1b[?2004h> ', cols: 90, rows: 20 };
  const sessions = { items: new Map([['one', session]]), acknowledge: () => {}, write: (id, data) => { written.push([id, data]); if (data === '\r') previews.answered(session.consoleKey); } };
  const results = new Results(root, { trash: async dir => fs.rmSync(dir, { recursive: true, force: true }) });
  const options = { results, getSessions: () => sessions, alerts: { send: item => alerts.push(item) }, pause: async () => {}, drawPage };
  const previews = new ChatPreviews(root, options);
  const picture = name => { const file = path.join(project, name); fs.writeFileSync(file, PNG); return file; };
  const context = { project, projectId: null, sessionId: 'one', consoleKey: 'key-1', consoleName: 'Website' };
  return { root, project, session, sessions, results, previews, picture, context, written, alerts, options };
}
const three = f => [{ title: 'Calm', file: f.picture('a.png') }, { title: 'Wide "hero"\r\x1b[201~', file: 'b.png', text: 'One large picture.\n\n- fast' }, { title: 'Plain', text: 'No picture at all.' }];

test('a choice is stored with its pictures and tells the agent to end its turn', async t => {
  const f = fixture(t); f.picture('b.png');
  const shown = await f.previews.add({ question: 'Which start page?', items: three(f) }, f.session, f.context);
  assert.match(shown.next, /End your turn now/);
  assert.equal(shown.pictures.filter(Boolean).length, 2);
  assert.ok(fs.existsSync(shown.pictures[0]));
  const [set] = f.previews.list();
  assert.deepEqual([set.question, set.choice, set.state, set.chosen], ['Which start page?', true, 'open', null]);
  assert.deepEqual(set.items.map(item => [item.title, !!item.image, item.text || '']), [['Calm', true, ''], ['Wide "hero" [201~', true, 'One large picture.\n\n- fast'], ['Plain', false, 'No picture at all.']]);
  assert.deepEqual(f.results.items.map(item => [item.title, item.kind, item.groupId]).reverse(), [['A. Calm', 'preview', set.id], ['B. Wide "hero" [201~', 'preview', set.id]]);
  assert.deepEqual(f.alerts.map(item => [item.title, item.message, item.kind, item.sessionId]), [['Website needs your choice', 'Which start page?', 'question', 'one']]);
  // A restart keeps it.
  assert.deepEqual(new ChatPreviews(f.root, f.options).list(), f.previews.list());
});

test('the pick is typed as the next message, once, with the note', async t => {
  const f = fixture(t); f.picture('b.png');
  const { id } = await f.previews.add({ question: 'Which?', items: three(f) }, f.session, f.context);
  const [first, second] = await Promise.allSettled([f.previews.choose({ id, item: 1, note: 'but\nwith A\'s colors\x1b[201~\r' }), f.previews.choose({ id, item: 0 })]);
  assert.equal(first.status, 'fulfilled');
  assert.match(second.reason.message, /being sent/);
  assert.deepEqual(f.written, [['one', '\x1b[200~I choose B, "Wide "hero" [201~". but with A\'s colors [201~\x1b[201~'], ['one', '\r']]);
  const [set] = f.previews.list();
  assert.deepEqual([set.state, set.chosen], ['chosen', 1]);
  await f.previews.choose({ id, item: null, note: 'Try blue.' });
  assert.equal(f.written.at(-2)[1], '\x1b[200~None of these. Try blue.\x1b[201~');
  await assert.rejects(f.previews.choose({ id, item: 7 }), /one of the shown items/);
  await assert.rejects(f.previews.choose({ id: 'gone', item: 0 }), /no longer available/);
});

test('a pick never answers an open question, a closed chat or an account change', async t => {
  const f = fixture(t); f.picture('b.png');
  const { id } = await f.previews.add({ question: 'Which?', items: three(f) }, f.session, f.context);
  f.session.buffer = '\x1b[2J\x1b[H Do you want to run this command?\r\n \u276f 1. Yes\r\n   2. No\r\n\r\n Esc to cancel';
  await assert.rejects(f.previews.choose({ id, item: 0 }), /Answer the open question/);
  f.session.buffer = '> '; f.session.switching = true;
  await assert.rejects(f.previews.choose({ id, item: 0 }), /account change/);
  f.session.switching = false; f.session.alive = false;
  await assert.rejects(f.previews.choose({ id, item: 0 }), /chat is closed/);
  assert.deepEqual(f.written, []);
  assert.equal(f.previews.list()[0].state, 'open');
  // The console restarted while the text was on its way: no Enter into the new one.
  f.session.alive = true; f.previews.pause = async () => { f.session.launchId = 'launch-2'; };
  await assert.rejects(f.previews.choose({ id, item: 0 }), /typed but not sent/);
  assert.equal(f.written.length, 1);
});

test('results without a question ask nothing and close with the next message', async t => {
  const f = fixture(t);
  const shown = await f.previews.add({ question: 'New icons', choice: false, items: [{ title: 'Light', file: f.picture('a.png') }, { title: 'Dark', file: f.picture('b.png') }] }, f.session, f.context);
  assert.doesNotMatch(shown.next, /End your turn/);
  assert.deepEqual(f.alerts, []);
  assert.equal(f.previews.announced({ ...f.session, state: 'ready' }), false);
  await assert.rejects(f.previews.choose({ id: shown.id, item: 0 }), /no longer available/);
  f.previews.answered('other'); assert.equal(f.previews.list()[0].state, 'open');
  f.previews.answered('key-1'); assert.equal(f.previews.list()[0].state, 'closed');
  assert.deepEqual(f.results.items.map(item => item.title).sort(), ['Dark', 'Light']);
});

test('only pictures from the project or the agent folders are taken, and a failed set leaves nothing', async t => {
  const f = fixture(t, { drawPage: async (file, { width }) => { assert.equal(width, 390); return PNG; } });
  const add = items => f.previews.add({ question: 'Which?', items }, f.session, f.context);
  f.previews.folders = () => [f.project];
  fs.writeFileSync(path.join(f.root, 'private.png'), PNG);
  await assert.rejects(add([{ title: 'A', file: path.join(f.root, 'private.png') }]), /in this project's folder first/);
  await assert.rejects(add([{ title: 'A', file: f.picture('a.png') }, { title: 'B', file: 'missing.png' }]), /"missing.png" was not found/);
  fs.writeFileSync(path.join(f.project, 'fake.png'), 'plain text');
  await assert.rejects(add([{ title: 'A', file: 'fake.png' }]), /"fake.png" is not a PNG/);
  await assert.rejects(add([{ title: 'A' }]), /Item A needs a picture file or a text/);
  await assert.rejects(add([{ title: ' ', text: 'x' }]), /Item A needs a title/);
  await assert.rejects(add(Array.from({ length: 7 }, () => ({ title: 'A', text: 'x' }))), /one to 6/);
  await assert.rejects(add([{ title: 'A', resultId: 'nope' }]), /saved picture was not found/);
  assert.deepEqual([f.previews.list().length, f.results.items.length], [0, 0]);
  fs.writeFileSync(path.join(f.project, 'mock.html'), '<h1>Hi</h1>');
  const drawn = await add([{ title: 'Phone', file: 'mock.html', width: 390 }]);
  assert.match(drawn.pictures[0], /result\.png$/);
  await assert.rejects(f.previews.add({ question: 'Which?', items: [{ title: 'A', text: 'x' }] }, { ...f.session, taskId: 'job' }, f.context), /agent console/);
});

test('old previews and their pictures are removed, saved results stay', async t => {
  const f = fixture(t);
  const kept = f.results.add({ buffer: PNG, ext: '.png', title: 'Concept', kind: 'concept' }, { trusted: true });
  const report = f.results.add({ buffer: PNG, ext: '.png', title: 'Report', kind: 'report' }, { trusted: true });
  await assert.rejects(f.previews.add({ question: 'First', items: [{ title: 'Private', resultId: report.id }] }, f.session, f.context), /saved picture was not found/);
  await f.previews.add({ question: 'First', items: [{ title: 'Saved', resultId: kept.id }, { title: 'New', file: f.picture('a.png') }] }, f.session, f.context);
  for (let index = 0; index < 12; index++) await f.previews.add({ question: `Set ${index}`, items: [{ title: 'New', file: f.picture('a.png') }] }, f.session, f.context);
  assert.equal(f.previews.sets.length, 12);
  assert.ok(!f.previews.sets.some(set => set.question === 'First'));
  assert.equal(f.results.items.length, 14);
  assert.ok(f.results.items.some(item => item.id === kept.id));
  assert.equal(f.previews.sets.filter(set => set.state === 'open').length, 1);
  f.session.dismissed = true; assert.deepEqual(f.previews.list(), []);
});

test('a waiting choice replaces the ready alert of its own turn only', async t => {
  const f = fixture(t); f.picture('b.png');
  await f.previews.add({ question: 'Which?', items: three(f) }, f.session, f.context);
  assert.equal(f.previews.announced({ ...f.session, state: 'ready' }), true);
  assert.equal(f.previews.announced({ ...f.session, state: 'attention' }), false);
  assert.equal(f.previews.announced({ ...f.session, consoleKey: 'key-2', state: 'ready' }), false);
  f.previews.answered('key-1');
  assert.equal(f.previews.announced({ ...f.session, state: 'ready' }), false);
});

test('unreadable pictures are refused and readable ones keep their proportions', async t => {
  const f = fixture(t);
  f.results.nativeImage = { createFromBuffer: () => ({ getSize: () => f.size }) };
  f.size = { width: 0, height: 0 };
  await assert.rejects(f.previews.add({ question: 'Which?', items: [{ title: 'A', file: f.picture('a.png') }] }, f.session, f.context), /"a.png" could not be read. Save it as PNG or JPEG/);
  f.size = { width: 390, height: 844 };
  await f.previews.add({ question: 'Which?', items: [{ title: 'A', file: f.picture('a.png') }] }, f.session, f.context);
  assert.equal(f.previews.list()[0].items[0].ratio, 0.462);
});

test('the phone gets previews only while the owner allows it', async t => {
  const f = fixture(t); f.picture('b.png');
  let allowed = true;
  const phone = Object.assign(Object.create(MobileCompanion.prototype), { chatPreviews: f.previews, phonePreviews: () => allowed });
  const commands = mobileContentCommands({ results: f.results, chatPreviews: () => allowed ? f.previews : null });
  const { id } = await f.previews.add({ question: 'Which?', items: three(f) }, f.session, f.context);
  const [set] = phone.previewSets();
  assert.deepEqual(Object.keys(set).sort(), ['at', 'choice', 'chosen', 'consoleKey', 'id', 'items', 'question', 'state']);
  assert.deepEqual(set.items.map(item => Object.keys(item)), [['title', 'image'], ['title', 'text', 'image'], ['title', 'text']]);
  // A detailed picture is saved as JPEG until it fits into one phone message.
  const sizes = { 90: 4 * 1024 * 1024, 75: 2 * 1024 * 1024 }, tried = [];
  const image = { isEmpty: () => false, getSize: () => ({ width: 1000, height: 800 }), resize: () => image, toDataURL: () => 'data:image/png;base64,'.padEnd(5 * 1024 * 1024, 'x'), toJPEG: quality => { tried.push(quality); return Buffer.alloc(sizes[quality]); } };
  f.results.nativeImage = { createFromPath: () => image };
  assert.match((await commands['images.preview'](null, { id: set.items[0].image, thumbnail: false })).image, /^data:image\/jpeg;base64,/);
  assert.deepEqual(tried, [90, 75]);
  allowed = false;
  assert.deepEqual(phone.previewSets(), []);
  for (const call of [() => commands['images.preview'](null, { id: set.items[0].image }), () => commands['previews.choose'](null, { id, item: 0 }), () => commands['previews.close'](null, { id })]) await assert.rejects(call(), /Settings, Devices on your PC/);
  allowed = true;
  for (const item of ['0', undefined, 1.5]) await assert.rejects(commands['previews.choose'](null, { id, item }), /one of the shown items/);
  await commands['previews.choose'](null, { id, item: 2, note: 'Larger text.' });
  assert.equal(f.written[0][1], '\x1b[200~I choose C, "Plain". Larger text.\x1b[201~');
  await commands['previews.close'](null, { id });
  assert.equal(f.previews.list()[0].state, 'chosen');
});

test('Enter between turns is a new message, Enter during a turn may answer a question', () => {
  const heard = [], item = { id: 'one', provider: 'claude', alive: true, state: 'ready', turnEvents: true, terminal: { write() {} } };
  const sessions = Object.assign(Object.create(Sessions.prototype), { items: new Map([['one', item]]), eventRuntime: { typed() {} }, emit: (name, value) => { if (name === 'owner-message') heard.push(value.id); } });
  sessions.write('one', 'hello'); assert.deepEqual(heard, []);
  sessions.write('one', '\r'); assert.deepEqual(heard, ['one']);
  sessions.write('one', '\r'); item.state = 'attention'; sessions.write('one', '\r');
  assert.deepEqual(heard, ['one']);
  // Consoles that never report the end of a turn stay active, so every Enter counts.
  item.turnEvents = false; item.state = 'active'; sessions.write('one', '\r');
  assert.deepEqual(heard, ['one', 'one']);
});

test('an open question is told apart from the message box and from work in progress', async () => {
  assert.equal(menuOpen(' Do you want to proceed?\n \u276f 1. Yes\n   2. No\n\n Esc to cancel, Tab to amend'), true);
  assert.equal(menuOpen('\u203a 1. Yes, proceed (y)\n  2. No (n)\n\n  Press enter to confirm or esc to cancel'), true);
  assert.equal(menuOpen(' \u276f 1. first point I wrote\n\n\u25cf Working\n\n\u276f \n  ? for shortcuts'), false);
  assert.equal(menuOpen(' \u276f 1. first point\n Thinking (esc to interrupt)'), false);
  assert.equal(menuOpen('Which colour?\n\n  \u203a 1. Blue   Like the sky\n    2. Green  Like grass\n\n  tab to add notes | enter to submit answer\n  esc to interrupt'), true, 'a question of Codex');
  assert.equal(menuOpen(''), false);
  const line = '─'.repeat(60);
  assert.equal(menuOpen(`${line}\n  Trust this folder?\n  ↑↓ navigate · Enter select · Esc exit\n\n  C:\\bakery\n\n   ❯ Trust and continue\n     Exit\n${line}`), true, 'Kimi Code names the keys above the answers');
  assert.equal(menuOpen(`  ↑↓ navigate · Enter select · Esc exit\n${line}\n❯ my draft\n${line}`), false, 'a message box after such a line');
  // Claude Code's offer at the start has answers without numbers.
  const offer = footer => `Make auto mode your default?\n\n  \u276f Yes, set auto mode as my default\n    permission mode\n    No, keep manual mode\n \u2191 2 more lines\n  ${footer}`;
  assert.equal(menuOpen(offer('enter to confirm \u00b7 esc to decline')), true);
  assert.equal(menuOpen(offer('Not answered yet \u00b7 \u2191/\u2193 to choose \u00b7 esc to decline')), true);
  assert.equal(menuOpen('\u276f a message I sent\n\n\u25cf Working\n\n\u276f\n  esc to int\u2026'), false, 'a narrow status line');
  assert.equal(menuOpen('\u276f a draft\n  Esc again to clear'), false);
  const rule = '\u2500'.repeat(20);
  assert.equal(menuOpen(`${rule}\n\u276f 1. fix it\n  2. press enter or esc to cancel\n${rule}\n  manual mode on`), false, 'a draft that names the keys');
  assert.equal(menuOpen(` Which one?\n \u276f 1. Blue\n   2. Green\n${rule}\n   3. Chat about this\n Enter to select \u00b7 Esc to cancel`), true, 'a line above the last answer');
  // Claude Code 2.1.358 in 47 x 9 characters. Ctrl+G would open the plan as if it were the draft.
  assert.equal(menuOpen(` Ready to code?\n${rule}\n Would you like to proceed?\n \u276f 1. Yes, and use auto mode\n\n ctrl+g to edit in Node.exe \u00b7 \u2026ar-snail.md`), true, 'a plan in a low console');
  assert.equal(menuOpen(`Would you like to proceed?\n${rule}\n\u276f \n${rule}\n  ctrl+g to edit in Node.exe`), false, 'the same words of an agent');
  // In 47 x 12 characters the second answer to a command of several lines hides the marked first one.
  const answers = '      app.js out/pages/app.js commands in\n      C:\\bakery\n   3. Yes, and switch to auto mode\n   4. No\n';
  assert.equal(menuOpen(`${answers} \u2191 13 more lines\n tab to amend \u00b7 esc to cancel`), true, 'the marked answer is above the screen');
  assert.equal(menuOpen(`      app.js commands in C:\\bakery\n esc to cancel\n \u2191 12 more lines`), true, 'the count under the closing line');
  assert.equal(menuOpen(`       the broken rows\n \u2191 7 more lines \u00b7 +4 more options\n  enter to select \u00b7 esc to cancel`), true, 'the marked answer of a question is above the screen');
  assert.equal(menuOpen(`\u25cf Notes\n \u2191 3 more lines\n  esc to interrupt`), false, 'work in a low console');
  assert.equal(menuOpen('/ E X E C / / / /\nnpm run publish\n~\n\u2500\u2500\u2500\u2500 100% \u2500\n \u2191/\u2193 to scroll \u00b7 pgup/pgdn to page\n q close'), true, 'the full request in Codex');
  assert.deepEqual(await readScreen({ buffer: '\x1b[?2004hHel\x1b[1;4Hlo', cols: 40, rows: 5 }), { text: 'Hello', visible: 'Hello', bracketedPaste: true });
  const { text, visible } = await readScreen({ buffer: 'one\r\ntwo\r\nthree', cols: 40, rows: 2 }, { scrollback: 5 }); assert.deepEqual([text, visible], ['one\ntwo\nthree', 'two\nthree'], 'the rows above are not visible');
});
