'use strict';
const test = require('node:test'), assert = require('node:assert/strict');

const load = async () => ({ ...await import('../src/pages/project-workspace.js'), escape: (await import('../src/html-escape.js')).escapeHtml });
const project = (more = {}) => ({ id: 'p1', name: 'Bakery', knowledgeMode: 'inherit', ...more });
const writer = (accountId, more = {}) => ({ accountId, model: 'claude-sonnet-5-5', label: 'Claude', provider: 'claude', local: false, ...more });
const data = (more = {}) => ({ written: null, run: null, upkeep: null, writers: [writer('claude:default'), writer('opencode:strata', { label: 'qwen3 (local)', local: true })], suggested: 'claude:default', folders: [{ index: 0, label: 'Shop' }], parts: [], ...more });
const part = (id, kind, more = {}) => ({ id, kind, title: `Title of ${id}`, line: `About ${id}.`, changed: false, ...more });
const written = { updatedAt: Date.UTC(2026, 11, 26, 12), by: 'Claude', wish: '' };
const view = async (values = {}) => { const { renderProjectWorkspace, escape } = await load(); return renderProjectWorkspace({ project: project(), appMode: 'read', data: data(), escape, icon: () => '', ...values }); };
const actions = html => [...html.matchAll(/data-project-document="([a-z]+)"/g)].map(match => match[1]);

test('while documentation is off the page only offers to turn it on, for all projects or for this one', async () => {
  const everywhere = await view({ appMode: 'off', data: data({ written, parts: [part('a', 'part')] }) });
  assert.match(everywhere, /Documentation is off<\/h2>/); assert.match(everywhere, /Turn on for all projects/); assert.deepEqual(actions(everywhere), ['on']); assert.doesNotMatch(everywhere, /Title of a/);
  const here = await view({ project: project({ knowledgeMode: 'off' }) });
  assert.match(here, /off for this project/); assert.match(here, /Turn on for this project/);
});
test('nothing written: one form names who writes, what is left there and how long it can take', async () => {
  const html = await view({ percent: () => 62.4 });
  assert.match(html, /Claude, claude-sonnet-5-5, 62% left<\/option>/); assert.match(html, /qwen3 \(local\)<\/option>/); assert.match(html, /up to 20 minutes and counts toward the usage of this account/);
  assert.doesNotMatch(html, /name="folderIndex"/, 'one folder needs no choice'); assert.deepEqual(actions(html), []);
  const local = await view({ draft: { accountId: 'opencode:strata', wish: 'In <Hungarian>' }, data: data({ folders: [{ index: 0, label: 'Shop' }, { index: 1, label: 'Tools' }] }) });
  assert.match(local, /up to 45 minutes\./); assert.match(local, /In &lt;Hungarian&gt;<\/textarea>/); assert.match(local, /name="folderIndex"/);
  assert.match(await view({ data: data({ writers: [] }) }), /No agent can write now[\s\S]*data-page="account-settings"/);
  const paid = await view({ data: data({ writers: [writer('claude:default', { model: '', funding: 'metered' })] }) });
  assert.match(paid, /Claude, its default model<\/option>/); assert.match(paid, /up to 20 minutes and is paid per use on this account\./);
});
test('a written documentation is a table of contents in reading order, with the parts that need an update', async () => {
  const parts = [part('server', 'part', { changed: true }), part('buy', 'flow'), part('overview', 'overview'), part('note:goal', 'goal'), part('note:x', 'note')], html = await view({ data: data({ written, parts }) });
  assert.match(html, /26 December 2026, written by Claude/); assert.match(html, /One part describes code that changed since\./); assert.match(html, /Update with Claude/);
  const order = ['Overview', 'Title of overview', 'How it works', 'Title of buy', 'Parts', 'Title of server', 'Goals', 'Title of note:goal', 'Notes from agents (1)', 'Title of note:x'].map(text => html.indexOf(`${text}`));
  assert.ok(order.every((at, index) => at > (order[index - 1] ?? -1)), order.join());
  assert.deepEqual([...new Set(actions(html))], ['save', 'open', 'update', 'read', 'delete']);
  assert.doesNotMatch(await view({ data: data({ written, parts: [part('a', 'part')] }) }), /changed since/);
  assert.match(await view({ data: data({ written, parts, writers: [] }) }), /changed since\.<\/p><p class="field-hint">To update it, sign in to an agent/);
  assert.match(await view({ data: data({ written, parts, writers: [writer('claude:default', { funding: 'metered' })] }) }), /changed since\. The update is paid per use\.<\/p>/);
});
test('a running, stopped or failed run says so, and nothing else can start meanwhile', async () => {
  const run = { state: 'writing', update: true, startedAt: Date.now(), by: 'Claude', model: 'claude-sonnet-5-5', error: '' };
  const writing = await view({ data: data({ written, parts: [part('a', 'part', { changed: true })], run }) });
  assert.match(writing, /Claude is updating the documentation/); assert.ok(actions(writing).includes('stop')); assert.doesNotMatch(writing, /data-project-document-form|data-project-document="(update|delete)"/);
  assert.doesNotMatch(await view({ data: data({ run }) }), /data-project-document-form/);
  assert.match(writing, /<small>claude-sonnet-5-5, since \d\d:\d\d\. You can leave this page\.<\/small>/); assert.match(await view({ data: data({ run: { ...run, model: '' } }) }), /<small>Since \d\d:\d\d\. You can/);
  const failed = await view({ data: data({ run: { ...run, state: 'failed', error: 'The answer <could> not be used.' } }) });
  assert.match(failed, /The answer &lt;could&gt; not be used\./); assert.match(failed, /data-project-document-form/);
});
test('notes from agents make a PDF of their own while nothing is written', async () => {
  const html = await view({ data: data({ parts: [part('note:a', 'flow')], upkeep: 'This project had four attempts this hour.' }) });
  assert.match(html, /Nothing is written yet/); assert.match(html, /Open notes as PDF/); assert.match(html, /automatic update is waiting: This project had four attempts this hour\./);
});
test('a project offers only the modes that work with the app setting', async () => {
  const modes = async (appMode, knowledgeMode) => [...(await view({ appMode, project: project({ knowledgeMode }) })).matchAll(/<option value="(inherit|off|read|automatic)"( selected)?>([^<]*)/g)].map(match => `${match[1]}${match[2] ? '*' : ''} ${match[3]}`);
  assert.deepEqual(await modes('read'), ['inherit* As in Settings: when I ask', 'off Off']);
  assert.deepEqual(await modes('automatic', 'read'), ['inherit As in Settings: automatic', 'off Off', 'read* When I ask']);
  assert.deepEqual(await modes('read', 'automatic'), ['inherit As in Settings: when I ask', 'off Off', 'automatic* Automatic when Settings allow it']);
});
test('the chosen account writes while it can, else the suggested one', async () => {
  const { chosenWriter } = await load(), all = data();
  assert.equal(chosenWriter(all, {}).accountId, 'claude:default'); assert.equal(chosenWriter(all, { accountId: 'opencode:strata' }).accountId, 'opencode:strata');
  assert.equal(chosenWriter(all, { accountId: 'codex:gone' }).accountId, 'claude:default'); assert.equal(chosenWriter({ ...all, writers: [] }, {}), undefined);
});
test('names and texts from a project cannot add markup', async () => {
  const bad = '<img src=x onerror=bad()>"', html = await view({ project: project({ name: bad }), data: data({ written: { ...written, by: bad }, parts: [part(bad, 'part', { title: bad, line: bad })], writers: [writer(bad, { label: bad, model: bad })] }) });
  assert.doesNotMatch(html, /<img/); assert.match(html, /&lt;img/);
});
