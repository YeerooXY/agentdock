'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { Projects } = require('../electron/projects.cjs');
const { projectPalette } = require('../electron/project-palette.mjs');
const { Sessions } = require('../electron/sessions.cjs');
const { cells, occupied, planOpening, planLayout, planGrid } = require('../electron/console-layout.cjs');
const { MessageUsage, apiMessages, codexMessages, claudeMessage } = require('../electron/message-usage.cjs');
const { runApi } = require('../electron/api-run.cjs');
const temp = t => { const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dock-project-test-')); t.after(() => fs.rmSync(root, { recursive: true, force: true })); return root; };

test('new projects use the first free swatch and keep explicitly chosen colors', t => {
  const root = temp(t), projects = new Projects(root), folders = [{ path: root }];
  const colors = projectPalette.map(([, color]) => color);
  assert.ok(new Set(colors).size >= 12);
  projects.save({ name: 'Archived', status: 'archived', color: colors[0], folders });
  for (const [index, color] of colors.entries()) {
    assert.equal(projects.save({ name: `Project ${index}`, status: index === 1 ? 'planning' : 'active', folders }).color, color);
  }
  const extra = projects.save({ name: 'Extra', folders });
  assert.match(extra.color, /^#[\da-f]{6}$/);
  assert.ok(!colors.includes(extra.color));
  assert.equal(projects.save({ ...extra, color: '#AABBCC' }).color, '#aabbcc');
  assert.equal(projects.save({ id: extra.id, name: extra.name, folders }).color, '#aabbcc');
});

test('legacy color migration keeps the most recently opened duplicate and runs once', t => {
  const root = temp(t), file = path.join(root, 'projects.json');
  const legacy = [
    { id: 'older', color: '#7ED6D0', updatedAt: 50, lastOpenedAt: 10 },
    { id: 'recent', color: '#7ed6d0', status: 'planning', updatedAt: 20, lastOpenedAt: 40 },
    { id: 'unique', color: '#89b4ff', updatedAt: 25 },
    { id: 'missing', updatedAt: 30 },
    { id: 'archived', status: 'archived', color: '#7ed6d0', updatedAt: 100 },
  ].map(item => ({ name: item.id, createdAt: 1, status: 'active', folders: [{ path: root }], ...item }));
  fs.writeFileSync(file, JSON.stringify(legacy));
  const projects = new Projects(root);
  assert.deepEqual(projects.list().map(project => [project.id, project.color]), [
    ['recent', '#7ed6d0'], ['missing', '#f19cda'], ['unique', '#89b4ff'], ['older', '#8bd6b0'], ['archived', '#7ed6d0'],
  ]);
  assert.equal(projects.get('older').updatedAt, 50);
  projects.save({ ...projects.get('older'), color: '#7ed6d0' });
  assert.equal(new Projects(root).get('older').color, '#7ed6d0');
});

test('a successful console launch records the matching folder without binding the chat', async t => {
  const root = temp(t), child = path.join(root, 'child'), other = path.join(root, 'other');
  fs.mkdirSync(child); fs.mkdirSync(other);
  const projects = new Projects(root);
  const parent = projects.save({ name: 'Parent', folders: [{ path: root }] });
  const nested = projects.save({ name: 'Nested', folders: [{ path: child }] });
  const selected = projects.save({ name: 'Selected', folders: [{ path: other }] });
  projects.markOpened(selected.id);
  assert.equal(projects.list()[0].id, selected.id);
  let canSpawn = false;
  const sessions = new Sessions(root, { projects, pty: { spawn() {
    if (!canSpawn) throw new Error('Could not launch');
    return { onData() {}, onExit() {} };
  } } });
  await assert.rejects(sessions.create({ provider: 'shell', cwd: child }), /Could not launch/);
  assert.equal(projects.get(nested.id).lastOpenedAt, undefined);
  canSpawn = true;
  const opened = await sessions.create({ provider: 'shell', cwd: child });
  assert.equal(opened.projectId, null);
  assert.equal(projects.get(parent.id).lastOpenedAt, undefined);
  assert.equal(projects.get(nested.id).updatedAt, nested.updatedAt);
  const [first, second] = new Projects(root).list();
  assert.equal(first.id, nested.id);
  assert.equal(second.id, selected.id);
  assert.ok(first.lastOpenedAt >= second.lastOpenedAt);
});

test('project configuration and multiple folders persist without progress; deletion leaves files', t => {
  const root = temp(t), other = path.join(root, 'website'), sub = path.join(other, 'src'); fs.mkdirSync(sub, { recursive: true });
  const projects = new Projects(root);
  const p = projects.save({ name: 'Robonslaught', category: 'Game', goals: 'Ship a playable demo', nextStep: 'Build the arena', folders: [{ path: root }, { label: 'Site', path: other }], milestones: [{ text: 'Arena', done: false }] });
  const launched = projects.launch({ projectId: p.id, cwd: sub, name: '' }); assert.equal(launched.name, p.name); assert.equal(launched.cwd, sub);
  const saved = new Projects(root).list()[0]; assert.equal(saved.folders.length,2); assert.equal(saved.category,'Game');
  assert.equal(saved.goals,undefined); assert.equal(saved.progress,undefined); assert.equal(saved.lastActiveAt,undefined);
  assert.throws(() => projects.save({ ...saved, folders: [{ path: path.join(root, 'missing') }] }));
  projects.remove(p.id); assert.ok(fs.existsSync(sub)); assert.deepEqual(new Projects(root).list(), []);
});
test('linking a live chat preserves its PTY, folder, buffer and exact resume ID; invalid links leave it intact', async t => {
  const root = temp(t), projects = new Projects(root), launches = [];
  const p = projects.save({ name: 'Existing game', goals: 'Ship a demo', folders: [{ path: root }] });
  const make = () => new Sessions(root, { projects, nativeCodex: () => 'codex.exe', findProgram: () => process.execPath, prepareCodexSession: async () => [], pty: {
    spawn(executable, args) { const terminal = { onData() {}, onExit() {}, write() { assert.fail('Linking must not send terminal input'); }, kill() { assert.fail('Linking must not stop the process'); } }; launches.push({ args, terminal }); return terminal; }
  } });
  const sessions = make(), resumeId = '9c656179-0272-492b-9073-c56e3c091dbb';
  const s = await sessions.create({ provider: 'codex', cwd: root, name: 'Old conversation' }, { resumeId });
  const live = sessions.items.get(s.id); live.buffer = 'Existing output'; const before = { ...live };
  sessions.assignProject(s.id, p.id);
  assert.equal(launches.length, 1); assert.deepEqual(live, { ...before, projectId: p.id });
  for (const invalid of [undefined, 42, {}, 'missing-project']) assert.throws(() => sessions.assignProject(s.id, invalid), /existing project/);
  assert.equal(live.projectId, p.id);
  const restored = make(); await restored.restore(sessions.savedConsoles()[0]);
  const resumeIndex = launches[1].args.indexOf('resume');
  assert.deepEqual(launches[1].args.slice(resumeIndex, resumeIndex + 2), ['resume', resumeId]); assert.equal(restored.list()[0].projectId, p.id);
  sessions.assignProject(s.id, null); assert.deepEqual(live, { ...before, projectId: null });
  live.alive = false; assert.throws(() => sessions.assignProject(s.id, p.id), /no longer open/);
});

test('a full three-row layout shrinks one panel; the tenth console grows the grid without replacing any console', () => {
  const wide = [1,4,7].map((slot,i) => ({ id: ''+i, slot, width: 3, height: 1, alive: true }));
  const opening = planOpening(wide);
  assert.equal(opening.slot, 9); assert.deepEqual(opening.plan.map(x => x.width), [3,3,2]);
  assert.equal(wide[2].width, 3, 'planning never mutates live panels');
  const full = Array.from({ length: 9 }, (_,i) => ({ id: ''+i, slot: i+1, alive: true }));
  const tenth = planOpening(full); assert.equal(tenth.slot, 10); assert.deepEqual(tenth.grid, { columns:3, rows:4 });
  assert.equal(tenth.plan.length, 9); assert.equal(new Set(tenth.plan.flatMap(x => cells(x, tenth.grid))).size, 9);
  const sixteen = planGrid(full, { columns:3, rows:3 }, { columns:4, rows:4 });
  assert.deepEqual(sixteen.plan.map(x=>x.slot), [1,2,3,5,6,7,9,10,11]);
  assert.throws(() => planGrid(wide, { columns:3, rows:3 }, { columns:2, rows:2 }));
  assert.throws(() => planGrid([{id:'edge',slot:3,alive:true}], {columns:3,rows:3}, {columns:2,rows:3}), /before reducing/, 'an excluded column must not wrap into another row');
  assert.throws(() => planOpening(full, { slot:9 }), /already open/);
  const moved = planLayout([...full, { id:'10', slot:10, alive:true }], { id:'10', slot:12 }, tenth.grid);
  assert.equal(moved.find(x=>x.id==='10').slot,12);
});
test('hidden workers without grid slots do not block opening owner consoles', () => {
  const grid = { columns: 2, rows: 2 };
  const items = [
    { id: 'owner', slot: 1, width: 2, height: 1, alive: true },
    { id: 'restore', slot: 3, alive: false, restoreError: 'Retry available' },
    { id: 'worker', slot: null, width: 1, height: 1, alive: true, hidden: true }
  ];
  const before = structuredClone(items);
  assert.deepEqual([...occupied(items, grid)], [1, 2, 3]);
  const opening = planOpening(items, {}, grid);
  assert.equal(opening.slot, 4);
  assert.deepEqual(opening.grid, grid);
  assert.deepEqual(opening.plan.map(x => x.id), ['owner', 'restore']);
  assert.deepEqual(items, before, 'layout calculation must preserve owner and worker state');
  assert.throws(() => occupied([{ id: 'invalid', slot: null, alive: true }], grid), /inside the console grid/);
});

test('Codex per-turn counters include all tool steps, deduplicate updates and leave truncated baselines unknown', () => {
  const at = '2026-10-18T12:00:00Z', event = payload => ({ type:'event_msg', timestamp:at, payload });
  const tokens = (input,output) => event({ type:'token_count', info:{ total_token_usage:{ input_tokens:input, output_tokens:output, cached_input_tokens:0 } } });
  const lines = [event({type:'task_started',turn_id:'first'}),tokens(20,5),tokens(20,5),tokens(35,10),event({type:'task_complete',turn_id:'first'}),event({type:'task_started',turn_id:'second'}),tokens(50,15),event({type:'task_complete',turn_id:'second'})];
  assert.deepEqual(codexMessages(lines,{complete:true}).map(x=>x.usage.total),[45,20]);
  const partial = codexMessages(lines); assert.equal(partial[0].usage,null); assert.equal(partial[1].usage.total,20);
  const reset = codexMessages([tokens(200,100),...lines]); assert.equal(reset[0].usage,null);
});
test('Claude message totals include tool rounds and cache tokens once without retaining transcript text', async t => {
  const root=temp(t), file=path.join(root,'transcript.jsonl'), at=new Date().toISOString();
  const user = id => ({type:'user',uuid:id,timestamp:at,message:{role:'user',content:'PRIVATE_PROMPT'}});
  const assistant = (id, output) => ({type:'assistant',message:{id,model:'test-model',content:[{type:'text',text:'PRIVATE_ANSWER'}],usage:{input_tokens:10,output_tokens:output,cache_read_input_tokens:4,cache_creation_input_tokens:2}}});
  const lines=[user('old'),assistant('old',100),user('new'),assistant('a',1),assistant('a',3),{type:'user',message:{role:'user',content:[{type:'tool_result',content:'PRIVATE_TOOL'}]}},assistant('b',5)];
  fs.writeFileSync(file,lines.map(x=>JSON.stringify(x)).join('\n'));
  const result=claudeMessage(file); assert.equal(result.id,'new'); assert.equal(result.usage.input,32); assert.equal(result.usage.output,8); assert.equal(result.usage.total,40); assert.ok(!JSON.stringify(result).includes('PRIVATE_'));
  const store = new MessageUsage(root), session = { id: 's', provider: 'claude', name: 'Trader' };
  store.record(session, [result, result]);
  assert.equal(store.items.length, 1);
  await store.flush();
  assert.equal(new MessageUsage(root).items.length, 1);
});
test('API model/tool rounds share one message and unknown billing never becomes zero', async () => {
  let calls=0;
  const result=await runApi({model:'test',prompt:'PRIVATE_PROMPT'},'FAKE_TEST_KEY', {input:1,output:2}, {profile:{id:'mock',protocol:'responses',url:'https://example.com/v1/responses'},hub:{summary:()=>'',invoke:async()=>({content:[{type:'text',text:'done'}]})},fetcher:async()=>({ok:true,json:async()=> ++calls===1 ? {usage:{input_tokens:10,output_tokens:5},output:[{type:'function_call',call_id:'1',name:'dock_context',arguments:'{}'}]} : {usage:{input_tokens:20,output_tokens:10},output_text:'Done'}})});
  assert.equal(result.entries.length,2); assert.equal(new Set(result.entries.map(x=>x.messageId)).size,1);
  const rows=apiMessages(result.entries); assert.equal(rows.length,1); assert.equal(rows[0].usage.total,45); assert.equal(rows[0].steps,2); assert.ok(Math.abs(rows[0].estimatedCost - 0.00006) < 1e-12); assert.ok(!JSON.stringify(rows).includes('PRIVATE_'));
  assert.equal(apiMessages([{id:'unpriced',at:1,usage:null,estimatedCost:null,status:'unknown'}])[0].estimatedCost,null);
});
