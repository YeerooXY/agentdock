'use strict';
// Contracts of the desktop renderer modules that load without a browser.
const test = require('node:test'), assert = require('node:assert/strict');
const panelsModule = import('../src/console/panels.js');
const providersModule = import('../src/ui/providers.js');
const formatModule = import('../src/ui/format.js');

test('desktop messages go directly to the terminal with no queue actions', async () => {
  const writes = [];
  const handlers = require('../electron/desktop-session-commands.cjs').desktopSessionCommands({
    sessions: { write: (id, text) => writes.push([id, text]) }
  });
  assert.deepEqual(Object.keys(handlers).filter(method => method.startsWith('queue.')), []);
  await handlers['session.input']({ id: 'selected', data: 'direct input' });
  assert.deepEqual(writes, [['selected', 'direct input']]);
});

test('account menus follow the served switch capability rather than provider names', async () => {
  const { accountSwitchMenu } = await import('../src/console/account-menu.js');
  const session = { id: 'sample', provider: 'future', switchMethod: 'resume', draftSupported: true,
    switchTargets: [{ id: 'target', label: 'Other account', ready: true }] };
  assert.match(accountSwitchMenu(session, 'panel', () => 'Agent'), /Switch to Other account/);
  assert.equal(accountSwitchMenu({ ...session, provider: 'codex', switchMethod: 'none' }, 'panel', () => 'Codex'), '');
  assert.equal(accountSwitchMenu({ ...session, taskId: 'worker' }, 'panel', () => 'Agent'), '');
  // The default account gets no header label; a named account keeps its label.
  const lone = { ...session, switchTargets: [] };
  assert.equal(accountSwitchMenu({ ...lone, accountId: 'codex:default', accountLabel: 'Default Codex' }, 'panel', () => 'Codex'), '');
  assert.match(accountSwitchMenu({ ...lone, accountId: 'codex:work', accountLabel: 'Work' }, 'panel', () => 'Codex'), />Work</);
  assert.doesNotMatch(accountSwitchMenu({ ...session, accountId: 'codex:default', accountLabel: 'Default Codex' }, 'panel', () => 'Codex'), /Default Codex/);
});

test('account menus show what each account has left, most first', async () => {
  const { accountSwitchMenu } = await import('../src/console/account-menu.js');
  const { accountAllowance } = await import('../src/account-allowance.js');
  const now = Date.now(), check = (accountId, usedPercent, extra = {}) => ({ accountId, status: 'current', ...extra,
    lastReadings: [{ windows: [{ key: 'five_hour', label: '5-hour', minutes: 300, usedPercent, resetsAt: now + 90 * 60000 }] }] });
  const state = { limits: [], usageChecks: [check('codex:default', 96), check('spent', 100), check('fresh', 12), { ...check('reset', 40, { stale: true, staleReason: 'reset-passed' }), lastReadings: [{ windows: [{ key: 'five_hour', label: '5-hour', minutes: 300, usedPercent: 40, resetsAt: now - 1 }] }] }, { accountId: 'out', status: 'sign-in', lastReadings: [] }] };
  assert.equal(accountAllowance(state, 'codex', 'fresh', now).text, '88% left (5-hour), resets in 1h 30m');
  assert.equal(accountAllowance(state, 'codex', 'spent', now).text, 'Used up (5-hour), resets in 1h 30m');
  const { left, low, back, old } = accountAllowance(state, 'codex', 'spent', now); assert.deepEqual({ left, low, back, old }, { left: 0, low: true, back: '1h 30m', old: false });
  assert.equal(accountAllowance(state, 'codex', 'out', now).text, 'Sign in needed');
  // A window that has reset since the reading says nothing about now.
  assert.deepEqual(accountAllowance(state, 'codex', 'reset', now), { left: null, low: false, text: 'Limits not checked yet' });
  assert.equal(accountAllowance(state, 'codex', 'never', now).left, null);
  // Agents whose limits nobody can read, and local models that have none.
  const served = status => accountAllowance({ limits: [], usageChecks: [{ accountId: 'x', status, lastReadings: [] }] }, 'grok', 'x', now).text;
  assert.deepEqual(['unsupported', 'not-isolated', 'no-quota', 'timeout'].map(served), ['Limits unknown', 'Limits unknown', 'No limit', 'Limits not checked yet']);
  const session = { id: 's', provider: 'codex', accountId: 'codex:default', switchMethod: 'resume', draftSupported: true,
    switchTargets: ['spent', 'never', 'fresh'].map(id => ({ id, label: id, ready: true })) };
  const menu = accountSwitchMenu(session, 'panel', () => 'Codex', state);
  assert.deepEqual([...menu.matchAll(/Switch to (\w+)/g)].map(match => match[1]), ['fresh', 'spent', 'never']);
  assert.match(menu, /console-account-left"><svg[^]*?<\/svg>4% left</, 'The header warns once the account is nearly used up');
  assert.match(menu, /Switch to fresh<\/span><b>88% left<\/b><small>5-hour limit, full again in 1h 30m<[^]*Switch to spent<\/span><b class="limit-low">Used up<\/b><small>5-hour limit, back in 1h 30m<[^]*Switch to never<\/span><small>Limits not checked yet</);
  const alone = { ...session, switchTargets: [] };
  assert.match(accountSwitchMenu(alone, 'panel', () => 'Codex', state), />4% left</);
  assert.equal(accountSwitchMenu({ ...alone, accountId: 'codex:default' }, 'panel', () => 'Codex', { ...state, usageChecks: [check('codex:default', 20)] }), '');
  // With no account to switch to, the warning leads to another agent, also for agents without account switching.
  const agent = { ...alone, alive: true, purpose: 'agent' }, kiro = { ...agent, provider: 'kiro', switchMethod: 'none', accountId: 'kiro:default' };
  const lone = accountSwitchMenu(agent, 'panel', () => 'Codex', state);
  assert.match(lone, /data-account-menu-toggle[^]*4% left[^]*data-action="continue-chat"/); assert.doesNotMatch(lone, /Switch to|Set up/);
  assert.match(accountSwitchMenu(kiro, 'panel', () => 'Kiro', { limits: [], usageChecks: [check('kiro:default', 97)] }), /3% left[^]*Continue in another agent/);
  assert.equal(accountSwitchMenu(kiro, 'panel', () => 'Kiro', { limits: [], usageChecks: [check('kiro:default', 50)] }), '');
  assert.match(accountSwitchMenu({ ...session, alive: true, purpose: 'agent' }, 'panel', () => 'Codex', state), /Switch to never[^]*Continue in another agent[^]*Set up fresh/);
});

test('panels: open consoles, grid capacity and covered cells', async () => {
  const { isOpenConsole, isReady, gridSize, gridCapacity, allPanels, coveredSlots, openPanel } = await panelsModule;
  assert.deepEqual(gridSize(undefined), { columns: 3, rows: 3 });
  assert.equal(gridCapacity({ grid: { columns: 4, rows: 2 } }), 8);
  assert.equal(isOpenConsole(null), false);
  assert.equal(isOpenConsole({ alive: true }), true);
  assert.ok(isOpenConsole({ alive: false, restoreError: 'gone' }), 'A failed restore stays open until removed');
  assert.equal(isOpenConsole({ alive: true, dismissed: true }), false);
  assert.equal(isReady({ alive: true, state: 'attention' }), true);
  assert.equal(isReady({ alive: true, state: 'active' }), false);
  const state = {
    grid: { columns: 3, rows: 3 },
    sessions: [{ id: 'wide', slot: 1, width: 2, height: 2, alive: true }, { id: 'hidden', slot: 3, alive: true, hidden: true }, { id: 'ended', slot: 9, alive: false }],
    codePanels: [{ id: 'review', kind: 'review', slot: 7, alive: true }, { id: 'code', kind: 'code', slot: 8, alive: true }]
  };
  assert.deepEqual(allPanels(state).map(item => item.id), ['wide', 'ended', 'review'], 'Hidden sessions and code/web panels stay out of the grid');
  const covered = coveredSlots(state);
  assert.deepEqual([...covered.keys()].sort((a, b) => a - b), [1, 2, 4, 5, 7]);
  assert.equal(covered.get(5).id, 'wide');
  assert.equal(openPanel(state, 'wide').id, 'wide');
  assert.equal(openPanel(state, 'hidden'), null, 'Hiding a console keeps it out of the grid without ending it');
  assert.equal(openPanel(state, 'ended'), null);
});

test('providers: names follow the platform and agent list; legacy limits map to default accounts', async () => {
  const { providerNames, limitAccountId } = await providersModule;
  let state;
  const { providerName, consoleProviders } = providerNames(() => state);
  assert.equal(providerName('shell'), 'PowerShell');
  assert.deepEqual(consoleProviders(), ['codex', 'claude', 'shell', 'custom']);
  state = { platform: 'linux', agents: [{ id: 'kiro', name: 'Kiro' }] };
  assert.equal(providerName('shell'), 'Shell');
  assert.equal(providerName('kiro'), 'Kiro');
  assert.equal(providerName('unknown'), 'unknown');
  assert.deepEqual(consoleProviders(), ['kiro', 'shell', 'custom']);
  assert.equal(limitAccountId({ provider: 'codex', id: 'codex' }), 'codex:default');
  assert.equal(limitAccountId({ provider: 'claude', id: 'claude:account' }), 'claude:default');
  assert.equal(limitAccountId({ provider: 'claude', id: 'claude:other' }), 'claude:other');
  assert.equal(limitAccountId({ provider: 'codex', id: 'x', accountId: 'codex:work' }), 'codex:work');
});

test('format: status badges escape and window labels name their span', async () => {
  const { badge, windowLabel, age, number } = await formatModule;
  assert.match(badge('ready'), />Ready<\/span>$/);
  assert.doesNotMatch(badge('<b>'), /<b>/);
  assert.equal(windowLabel(10080), 'Weekly');
  assert.equal(windowLabel(300), '5-hour');
  assert.equal(windowLabel(120), '2-hour');
  assert.equal(windowLabel(45), '45 min');
  assert.equal(windowLabel(null), 'Usage window');
  assert.equal(age(0), 'Not connected');
  assert.equal(age(Date.now()), 'Just updated');
  assert.equal(number(undefined), '—');
});


test('dates and times read the same on every page, whatever the language of the computer', async () => {
  const { day, clock, dayAndTime } = await formatModule;
  const at = new Date(2026, 11, 26, 19, 5).getTime();
  assert.deepEqual([day(at), clock(at), dayAndTime(at)], ['26 December 2026', '19:05', '26 Dec 2026, 19:05']);
  assert.equal(clock(new Date(2026, 11, 26, 0, 5)), '00:05');
  // A page that asks for the computer's own way would write 7:05 PM next to 19:05.
  const fs = require('node:fs'), path = require('node:path'), folder = path.join(__dirname, '../src');
  const own = fs.readdirSync(folder, { recursive: true }).filter(file => /\.js$/.test(file) && /toLocale\w*String\((\[\]|\))/.test(fs.readFileSync(path.join(folder, file), 'utf8')));
  assert.deepEqual(own.filter(file => file !== 'project-usage.js'), [], 'project-usage.js is not part of the app any more');
});

test('saving settings preserves the desktop stream and reconnects only v2 phones', async () => {
  let settings = { restoreConsoles: false, stateSyncV2: true }, closes = 0;
  const handlers = require('../electron/desktop-settings-commands.cjs').desktopSettingsCommands({
    getSettings: () => settings, persistSettings: next => { settings = next; }, workspace: { setEnabled() {} },
    stateV2Enabled: () => settings.stateSyncV2 !== false, mobile: { clients: [{ v2: true, ws: { close: () => closes++ } }, { v2: false, ws: { close: () => assert.fail('v1 phone stays connected') } }] },
    getMode: () => 'dashboard', publish() {}
  });
  await handlers.settings({ stateSyncV2: false }); assert.equal(closes, 1);
  await handlers.settings({ stateSyncV2: true }); assert.equal(closes, 1);
  await handlers.settings({ restoreConsoles: true }); assert.equal(settings.restoreConsoles, true);
  await handlers.settings({ consoleTextSize: '14' }); assert.equal(settings.consoleTextSize, 14);
  for (const size of [6, 22, 13.5, 'big']) await assert.rejects(async () => handlers.settings({ consoleTextSize: size }), /text size from the list/);
  assert.equal(settings.consoleTextSize, 14);
  await handlers.settings({ localMemory: 24 }); for (const gb of [0, 24.5, 'all', null]) await assert.rejects(async () => handlers.settings({ localMemory: gb }), /with the slider/); assert.equal(settings.localMemory, 24);
  await handlers.settings({ planSteps: 'never' }); assert.equal(settings.planSteps, 'never');
  await handlers.settings({ restoreConsoles: false }); assert.equal(settings.planSteps, 'never', 'other settings leave it alone');
  await handlers.settings({ planSteps: 'sometimes' }); assert.equal(settings.planSteps, 'auto');
});

test('the desktop continues plans and resumes split tasks with other accounts', async () => {
  const calls = [], tasks = { dispatcher: { continue: async args => calls.push(['continue', args]) }, resume: async (...args) => calls.push(['resume', ...args]) };
  const handlers = require('../electron/desktop-task-commands.cjs').desktopTaskCommands({ tasks });
  await handlers['tasks.continueMessage']({ id: 'plan', how: 'other' });
  await handlers['tasks.resume']({ id: 'split' }); await handlers['tasks.resume']({ id: 'split', other: true }); await handlers['tasks.resume']({ id: 'split', other: 'yes' });
  assert.deepEqual(calls, [['continue', { id: 'plan', how: 'other' }], ['resume', 'split', undefined, { other: false }], ['resume', 'split', undefined, { other: true }], ['resume', 'split', undefined, { other: false }]]);
});

test('setup creates the folder it offered, and no other one', async t => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { desktopSessionCommands } = require('../electron/desktop-session-commands.cjs');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-setup-')), offered = path.join(home, 'Projects'); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  let settings = { consoleDefaults: { cwd: home } };
  const commands = desktopSessionCommands({ publish() {}, newFolder: () => fs.existsSync(offered) ? '' : offered, getSettings: () => settings, persistSettings: value => { settings = value; }, cliSetup: { executable: () => null } });
  const choose = cwd => ({ provider: 'shell', cwd, name: '', command: '', launchNow: false });
  await assert.rejects(commands['setup.validate'](choose(path.join(home, 'Projcts'))), /existing project folder/);
  assert.deepEqual(fs.readdirSync(home), []);
  await commands['setup.validate'](choose(offered)); await commands['setup.complete'](choose(offered));
  assert.deepEqual([fs.statSync(offered).isDirectory(), settings.setupComplete, settings.consoleDefaults.cwd], [true, true, offered]);
});

test('checking for agent updates first finds agents installed in another terminal', async () => {
  const order = [], installed = new Set(['claude']);
  const agents = () => [...installed].map(id => ({ id, installed: true, update: { target: null } }));
  const handlers = require('../electron/desktop-settings-commands.cjs').desktopSettingsCommands({
    getSettings: () => ({}), persistSettings() {}, sessions: {}, getCapabilities: () => ({}), setCapabilities() {}, publish: () => order.push('publish'),
    skillPacks: { refresh: async () => order.push('skills') },
    cliSetup: { refresh: () => { installed.add('kiro'); order.push('look'); }, snapshot: agents, updates: { check: async () => order.push('versions') } }
  });
  const list = await handlers['agents.checkUpdates']();
  assert.deepEqual(list.map(agent => agent.id), ['claude', 'kiro'], 'the page receives the list of agents');
  assert.ok(order.indexOf('look') < order.indexOf('versions'), 'a new agent gets its version checked too');
});

test('every help button of the window has its page, and a report names the version', async () => {
  const fs = require('node:fs'), path = require('node:path'), opened = [], root = path.join(__dirname, '..');
  const { docs } = require('../electron/desktop-system-commands.cjs').desktopSystemCommands({
    app: { getVersion: () => '1.2.3-preview.4', getPath: () => path.join('profile', 'Paddock') }, shell: { openExternal: async url => opened.push(url), openPath: async folder => { opened.push(folder); return ''; } }
  });
  const files = fs.readdirSync(path.join(root, 'src'), { recursive: true }).filter(name => name.endsWith('.js')).map(name => fs.readFileSync(path.join(root, 'src', name), 'utf8'));
  const names = new Set(files.flatMap(text => [...text.matchAll(/data-docs="([a-z-]+)"/g)].map(match => match[1])));
  assert.ok(names.has('guide') && names.has('report') && names.has('logs'));
  for (const name of names) await docs(name);
  assert.equal(opened.length, names.size);
  const report = new URL(opened.find(url => url.includes('/issues/new'))), form = fs.readFileSync(path.join(root, '.github/ISSUE_TEMPLATE', report.searchParams.get('template')), 'utf8');
  assert.equal(report.searchParams.get('version'), '1.2.3-preview.4'); assert.match(form, /id: version/, 'the form has this field');
  assert.ok(opened.includes(path.join('profile', 'Paddock', 'logs')));
  await assert.rejects(docs('unknown'), /Unknown documentation link/);
});
