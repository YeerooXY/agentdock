'use strict';
// The real app on this PC and the real phone app on an Android emulator, with test data only:
// pairing, a project's documentation as text and PDF, and a choice an agent asks for with previews.
// How to start it: docs/release-check.md.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { Projects } = require('../electron/projects.cjs');
const { ProjectGuides } = require('../electron/project-guide.cjs');
const { emulator, testProfile, startApp, pair, wait } = require('./fixtures/phone-emulator.cjs');
const shell = require('./shell-commands.cjs');
const phone = emulator(path.join(__dirname, '../artifacts/phone-emulator'));
const { profile, repo, remove } = testProfile('phone-emulator', { knowledgeMode: 'read' });
const project = new Projects(profile).save({ name: 'Bakery', folders: [{ path: repo }] });
const part = (id, kind, title, text, links = []) => ({ id, kind, title, text, files: ['main.py'], links });
new ProjectGuides(profile).save(project.id, { folder: repo, writer: { label: 'Claude', model: '' }, parts: [
  part('overview', 'overview', 'What the bakery does', 'People order **bread** on the web and collect it.\n\n| State | Meaning |\n| --- | --- |\n| open | Still in the basket |', ['buy']),
  part('buy', 'flow', 'From the basket to the order', '1. The page sends the basket.\n2. The server saves the order.', ['overview'])] });
let app;
(async () => {
  const started = await startApp(profile), { call } = started; app = started.app;
  const session = await call('session.create', { provider: 'shell', cwd: repo, name: 'Baker', projectId: project.id });
  await pair(phone, call); await phone.see('Projects'); phone.picture('console');
  console.log('PASS paired, the code was the same on both screens');

  await phone.tap('Projects'); await phone.tap(/^Bakery/); await phone.tap('Documentation');
  await phone.see(/written by Claude/); phone.picture('documentation');
  await phone.tap(/^From the basket to the order/); await phone.see(/The server saves the order\./); phone.picture('part');
  await phone.tap('What the bakery does'); await phone.see(/collect it\./); phone.picture('linked-part');
  await phone.back(); await phone.see(/The server saves the order\./); await phone.back();
  await phone.tap('Open PDF');
  const viewer = await phone.opens(/^(?!com\.yeeroo)./); await wait(4000); phone.picture('pdf');
  console.log(`PASS reading, links and the PDF in ${viewer.split('/')[0]}`);
  await phone.back(); await phone.opens(/^com\.yeeroo/);
  await phone.tap('Share a copy'); await phone.tap('Names of the code files'); phone.picture('share'); await phone.tap('Choose an app');
  const chooser = await phone.opens(/^(?!com\.yeeroo)./); await wait(1500); phone.picture('share-apps');
  console.log(`PASS sharing asks ${chooser.split('/')[0]}`);
  await phone.back(); await phone.opens(/^com\.yeeroo/);
  fs.appendFileSync(path.join(repo, 'main.py'), 'launch()\n'); await phone.back(); await phone.tap('Documentation');
  await phone.see(/2 parts describe code that changed since\./); phone.picture('changed');
  console.log('PASS changed code is marked');

  // The console's own tool connection, as an agent in it would use it.
  const file = path.join(profile, 'bridge.json'); await call('session.input', { id: session.id, data: `${shell.saveBridge(file)}\r` });
  let grant; for (let i = 0; i < 40 && !grant; i++) { await wait(300); try { grant = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch {} }
  fs.writeFileSync(path.join(repo, 'a.html'), '<body style="margin:0;background:#f5efe2"><h1 style="font:700 60px sans-serif;padding:60px">Fresh bread</h1></body>');
  fs.writeFileSync(path.join(repo, 'b.html'), '<body style="margin:0;background:#30261c;color:#fff"><h1 style="font:700 60px serif;padding:60px">Fresh bread</h1></body>');
  const answer = await (await fetch(grant.url, { method: 'POST', headers: { Authorization: `Bearer ${grant.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'dock_call', arguments: { tool: 'dock/show_preview',
    arguments: { question: 'Which start page?', items: [{ title: 'Light', file: 'a.html' }, { title: 'Dark', file: 'b.html' }, { title: 'Only text', text: 'No picture at all.' }] } } }) })).json();
  assert.ok(!answer.isError, JSON.stringify(answer).slice(0, 400));
  await phone.back(); await phone.back(); await phone.tap('Console');
  await phone.see('Which start page? Choose A, B or C'); await wait(1500); phone.picture('choice');
  await phone.tap('Which start page? Choose A, B or C'); await phone.see(/Light/); await wait(1500); phone.picture('preview');
  await phone.up(); await phone.up(); await phone.tap('Choose B'); await phone.tap('Send'); await wait(1500); phone.picture('chosen');
  let typed = ''; for (let i = 0; i < 40 && !/B/.test(typed); i++) { await wait(300); typed = (await call('session.buffer', session.id)).data.split('bridge.json').at(-1); }
  assert.match(typed.replace(/\x1b\[[0-?]*[ -/]*[@-~]|\s+/g, ' '), /B.{0,20}Dark/s);
  console.log('PASS three previews from an agent, the choice on the phone arrives in the console');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { await app?.close().catch(() => {}); remove(); });
