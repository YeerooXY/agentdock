'use strict';
const { waitUntil } = require('./wait-until.cjs');
const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { Projects } = require('../electron/projects.cjs');
const { openPage } = require('./ui-navigation.cjs');
const root = path.resolve(__dirname, '..'), parent = path.join(root, 'test-data');
fs.mkdirSync(parent, { recursive: true });
const profile = fs.mkdtempSync(path.join(parent, 'project-workspace-'));
const repo = path.join(profile, 'repo'); fs.mkdirSync(repo); fs.writeFileSync(path.join(repo, 'main.py'), 'def launch(): pass\n');
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ setupComplete: true, restoreConsoles: false }));
const projects = new Projects(profile);
const project = projects.save({ name: 'Workspace fixture', goals: 'Project goals', folders: [{ path: repo }] });
const { ProjectKnowledge } = require('../electron/project-knowledge.cjs');
const { ProjectGuides } = require('../electron/project-guide.cjs');
const seed = require('../tests/fixtures/knowledge/sections.json').greenfieldProposed;
new ProjectKnowledge(profile).commit(project.id, { operationId: 'seed', changes: Array.from({ length: 25 }, (_, i) => { const id = `sec_fixture_${String(i).padStart(2, '0')}`; return { id, expectedVersion: 0, section: { ...seed, id, title: `Workspace section ${i}` } }; }) });
const part = (id, kind, title, text, files = [], links = []) => ({ id, kind, title, text, files, links });
const writeGuide = () => new ProjectGuides(profile).save(project.id, { folder: repo, removed: [], update: false, writer: { label: 'Claude', model: '' }, parts: [
  part('overview', 'overview', 'What it does', 'It starts **one** program.\n\n- fast\n- small', [], ['launch']), part('launch', 'part', 'Launching', 'The function `launch` does nothing yet.', ['main.py'])] });
let app;
(async () => {
  app = await electron.launch({ args: [root, '--smoke-test', `--data-dir=${profile}`], timeout: 30000 });
  const page = await app.firstWindow(); page.setDefaultTimeout(15000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.waitForSelector('.session-grid');
  const call = (method, payload) => page.evaluate(async ([method, payload]) => { const r = await window.dock.call(method, payload); if (!r.ok) throw Error(r.error); return r.value; }, [method, payload]);
  const focused = async () => assert.notEqual(await page.evaluate(() => document.activeElement.tagName), 'BODY');
  assert.equal(await page.locator('.sidebar [data-page=tasks], .sidebar [data-page=results], #results-count').count(), 0);
  assert.equal((await call('state')).settings.knowledgeMode, 'off');
  await assert.rejects(call('documents.state', { id: project.id }), /off/);
  const action = name => page.locator(`[data-project-document="${name}"]`), open = async () => { await page.locator(`[data-project-inspect="${project.id}"]`).focus(); await page.keyboard.press('Enter'); await page.locator('#project-workspace-title').waitFor(); await focused(); };
  await openPage(page, 'projects'); await open();
  await page.getByText('Documentation is off', { exact: true }).waitFor();
  await action('on').focus(); await page.keyboard.press('Enter'); await page.getByText('Nothing is written yet').waitFor(); await focused();
  assert.equal((await call('state')).settings.knowledgeMode, 'read');
  const notes = page.locator('[data-project-document-section=notes]');
  await notes.locator('summary').press('Enter'); assert.equal(await notes.locator('.document-part').count(), 25);
  await notes.locator('.document-part').first().press('Enter'); await page.locator('.document-reader[open]').waitFor(); await focused();
  await page.keyboard.press('Escape'); await page.locator('.document-reader').waitFor({ state: 'detached' }); await focused();
  const artifacts = path.join(root, 'artifacts', 'project-workspace'); fs.mkdirSync(artifacts, { recursive: true });
  writeGuide(); await page.locator('[data-project-back]').press('Enter'); await open(); await page.getByText('written by Claude').waitFor();
  assert.equal(await page.locator('.document-contents .document-part').first().locator('strong').innerText(), 'What it does');
  await page.screenshot({ path: path.join(artifacts, 'desktop.png') });
  // The system's own windows stay closed: the test answers for the save dialog and the PDF viewer.
  const target = path.join(profile, 'copy');
  await app.evaluate(({ dialog, shell }, file) => { global.opened = []; shell.openPath = async name => { global.opened.push(name); return ''; }; dialog.showSaveDialog = async (_window, options) => ({ canceled: false, filePath: `${file}.${options.filters[0].extensions[0]}` }); }, target);
  await action('open').press('Enter'); await page.waitForFunction(() => !document.querySelector('[data-project-document=open][data-busy]'), null, { timeout: 90000 }); await focused();
  const [opened] = await app.evaluate(() => global.opened); assert.match(opened, /Workspace fixture documentation\.pdf$/); assert.equal(fs.readFileSync(opened).subarray(0, 5).toString(), '%PDF-');
  for (const format of ['pdf', 'tex']) {
    await action('save').press('Enter'); const copy = page.locator('.document-copy'); await copy.locator('[value=overview]').uncheck(); await copy.locator('[name=format]').selectOption(format);
    await copy.locator('[type=submit]').press('Enter'); await copy.waitFor({ state: 'detached', timeout: 90000 }); await focused();
  }
  assert.equal(fs.readFileSync(target + '.pdf').subarray(0, 5).toString(), '%PDF-');
  const source = fs.readFileSync(target + '.tex', 'utf8'); assert.match(source, /The function/); assert.doesNotMatch(source, /one\} program/);
  fs.writeFileSync(path.join(repo, 'main.py'), 'def launch(): return 1\n');
  await page.locator('[data-project-back]').press('Enter'); await open(); await page.getByText('One part describes code that changed since.').waitFor();
  await page.setViewportSize({ width: 640, height: 900 });
  await page.screenshot({ path: path.join(artifacts, 'narrow.png') });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator('[data-project-document-mode]').selectOption('off'); await page.getByText('Documentation is off for this project').waitFor(); await focused();
  await assert.rejects(call('documents.state', { id: project.id }), /off/);
  await action('on').press('Enter'); await page.getByText('written by Claude').waitFor(); await focused();
  await action('delete').press('Enter'); await action('delete').press('Enter'); await page.getByText('Nothing is written yet').waitFor(); await focused();
  await openPage(page, 'project-settings');
  const choice = page.locator('[data-setting=knowledgeMode]'), knowledgeMode = async () => (await call('state')).settings.knowledgeMode;
  for (const expected of ['automatic', 'off', 'read']) {
    await choice.focus(); await choice.selectOption(expected);
    await waitUntil(page, async value => (await window.dock.call('state')).value.settings.knowledgeMode === value, expected);
    assert.equal(await choice.inputValue(), expected); await focused();
  }
  assert.equal((await call('state')).settings.knowledgeWorker, null, 'Paddock chooses the documentation worker');
  await page.reload(); await page.waitForSelector('.session-grid');
  assert.equal(await knowledgeMode(), 'read');
  assert.deepEqual(errors, []);
  console.log('PASS Project documentation: switch, notes, reading, real PDF, copies, changed code, deleting and keyboard focus');
  await app.close(); app = null;
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (app) await app.close().catch(() => {});
  assert.equal(path.dirname(fs.realpathSync(profile)), fs.realpathSync(parent)); fs.rmSync(profile, { recursive: true, force: true });
});
