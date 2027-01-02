'use strict';
// A believable busy workspace for rendered checks: several accounts at different
// limits, running and finished workers, consoles in each state, local models,
// connected and offered tools, skills, keys, Linux hosts and a phone.
// Every name is invented. Times are relative to `now`, so readings never age.
const { definitions } = require('../../electron/integrations.cjs'), { catalog } = require('../../electron/mcp-catalog.cjs');
const { creativeTools } = require('../../electron/creative-tools.cjs'), { guides } = require('../../electron/guides.cjs');
const { migrateRouting, defaults: routingDefaults } = require('../../electron/task-routing.cjs');
const { documentCommands } = require('./sample-document.cjs'), { runNow, runCommands } = require('./goal-run.cjs');
const { scheduleCommands } = require('./sample-schedules.cjs'), { consoleFeaturesFor } = require('../../electron/providers/index.cjs');
const HOUR = 3_600_000, DAY = 24 * HOUR;

function busyState(base, now = Date.now()) {
  const state = structuredClone(base);
  const window = (key, label, minutes, usedPercent, resetsIn) => ({ key, label, minutes, usedPercent, resetsAt: resetsIn ? now + resetsIn : null, scope: 'account', modelGroup: null });
  const models = { claude: ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5'], codex: ['gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-6.1-terra'], copilot: ['gpt-6.1-terra', 'claude-sonnet-5-6'], antigravity: ['gemini-4-pro', 'gemini-4-flash'], kiro: ['claude-sonnet-5-6'] };
  const account = (id, provider, label, extra = {}) => ({ id, provider, label, hasUsage: true, models: models[provider].map(model => ({ id: model, available: true, observedAt: now - HOUR })), ...extra });
  const accounts = [
    account('claude:default', 'claude', 'Claude Code'),
    account('claude-work', 'claude', 'Work', { profile: true, loginCompletedAt: now - 20 * DAY }),
    account('claude-side', 'claude', 'Side projects', { profile: true, loginCompletedAt: now - 9 * DAY }),
    account('codex:default', 'codex', 'Codex'),
    account('copilot:default', 'copilot', 'GitHub Copilot'),
    account('antigravity:default', 'antigravity', 'Antigravity'),
    account('kiro:default', 'kiro', 'Kiro')
  ];
  const readings = {
    'claude:default': { plan: 'Max', windows: [window('five_hour', '5-hour', 300, 96, 1.2 * HOUR), window('seven_day', 'Weekly', 10080, 71, 2.1 * DAY)] },
    'claude-work': { plan: 'Pro', windows: [window('five_hour', '5-hour', 300, 12, 4 * HOUR), window('seven_day', 'Weekly', 10080, 38, 5 * DAY)] },
    'claude-side': { plan: 'Pro', windows: [window('five_hour', '5-hour', 300, 100, 0.6 * HOUR), window('seven_day', 'Weekly', 10080, 64, 3 * DAY)] },
    'codex:default': { plan: 'Plus', windows: [window('primary', '5-hour', 300, 38, 2.4 * HOUR), window('secondary', 'Weekly', 10080, 22, 4.2 * DAY)] },
    'copilot:default': { windows: [{ ...window('chat', 'Chat', null, null, 0), unlimited: true, modelGroup: 'copilot:chat' }, { ...window('premium_interactions', 'Premium interactions', null, 45, 11 * DAY), modelGroup: 'copilot:premium_interactions' }] },
    'antigravity:default': { windows: [{ ...window('gemini', 'Gemini weekly', 10080, 8, 6 * DAY), modelGroup: 'gemini' }] }
  };
  const label = id => accounts.find(item => item.id === id);
  state.accounts = accounts; state.usageAccounts = accounts; state.startsWithWindows = false;
  state.usageChecks = accounts.map(item => {
    const reading = readings[item.id];
    if (!reading) return { accountId: item.id, provider: item.provider, status: 'sign-in', checkedAt: now - 60000, observedAt: null, message: 'Sign in through this CLI, then refresh.', stale: false, staleReason: null, lastReadings: [] };
    return { accountId: item.id, provider: item.provider, status: 'current', checkedAt: now - 90000, observedAt: now - 90000, message: '', stale: false, staleReason: null,
      lastReadings: [{ id: item.id, accountId: item.id, provider: item.provider, source: 'Account service', observedAt: now - 90000, ...reading }] };
  });
  state.limits = state.usageChecks.flatMap(check => check.lastReadings);
  state.accountProviders = [['claude', 'Claude Code', true], ['codex', 'Codex', true], ['antigravity', 'Google Antigravity', true], ['copilot', 'GitHub Copilot', false], ['kiro', 'Kiro', false], ['cursor', 'Cursor', false], ['opencode', 'OpenCode', false]]
    .map(([id, name, namedProfiles]) => ({ id, name, namedProfiles }));
  state.agents = [['codex', 'Codex', true], ['claude', 'Claude Code', true], ['antigravity', 'Google Antigravity', true], ['copilot', 'GitHub Copilot', true], ['opencode', 'OpenCode', true], ['cursor', 'Cursor', false], ['kiro', 'Kiro', true], ['qwen', 'Qwen Code', false], ['kimi', 'Kimi Code', false]]
    .map(([id, name, installed]) => ({ id, name, installed, installable: true, command: id, consoleFeatures: consoleFeaturesFor(id), update: installed ? { version: '2.1.0', latest: '2.1.0', checkable: true, mode: 'notify' } : null }));
  state.projects = [
    { id: 'p-shop', name: 'Corner shop', category: 'Website', color: '#8bd6b0', status: 'active', knowledgeMode: 'read', folders: [{ label: '', path: 'C:\\Projects\\corner-shop' }] },
    { id: 'p-game', name: 'Harbour game', category: 'Game', color: '#f1c27a', status: 'active', knowledgeMode: 'inherit', folders: [{ label: '', path: 'C:\\Projects\\harbour-game' }] },
    { id: 'p-notes', name: 'Lecture notes with a deliberately long project name', category: 'Research', color: '#b79bf0', status: 'planning', knowledgeMode: 'off', folders: [{ label: '', path: 'C:\\Projects\\notes' }] }
  ];
  const targets = current => accounts.filter(item => item.provider === current.provider && item.id !== current.id).map(({ id, label: name }) => ({ id, label: name, ready: true }));
  const console = (slot, provider, accountId, sessionState, name, projectId, extra = {}) => ({
    id: `session-${slot}`, consoleKey: `key-${slot}`, launchId: `launch-${slot}`, slot, width: 1, height: 1, name, provider, cwd: 'C:\\Projects\\corner-shop',
    state: sessionState, alive: true, cols: 80, rows: 24, purpose: 'agent', projectId, accountId, accountLabel: label(accountId)?.label,
    switchMethod: accountId ? 'resume' : 'none', switchTargets: accountId ? targets(label(accountId)) : undefined, draftSupported: true, ...extra
  });
  state.sessions = [
    console(1, 'claude', 'claude:default', 'active', 'Checkout page', 'p-shop'),
    { ...console(2, 'claude', 'claude-work', 'ready', 'Level editor', 'p-game'), background: ['Build the third level', 'Copy the finished pictures of every level to the website of the game'] },
    console(3, 'codex', 'codex:default', 'attention', 'Tests', 'p-shop'),
    console(4, 'claude', 'claude-side', 'open', 'Notes', 'p-notes'),
    console(5, 'shell', null, 'open', 'Shell', 'p-shop')
  ];
  const step = (provider, accountId, model, extra) => ({ provider, accountId, label: label(accountId)?.label || 'Local model', model, ...extra });
  const task = (id, title, taskState, extra = {}) => ({
    id, projectId: 'p-shop', title, state: taskState, workflow: 'worktree', branch: `paddock/${id}`, repo: 'C:\\Projects\\corner-shop', workFolder: 'C:\\Projects\\corner-shop',
    sourceRevision: 'a1b2c3d4e5f6', criteria: 'The page passes its checks on a phone and a desktop.', checks: 'npm test', timeLimitMinutes: 30, maxRounds: 2, startedAt: now - 9 * 60000,
    implementer: step('codex', 'codex:default', 'gpt-6.2-sol'), reviewer: step('claude', 'claude-work', 'sonnet'), why: { implementer: 'Most allowance left.', reviewer: 'A different provider.' },
    unresolved: [], log: ['Reading the page', 'Editing src/cart.js'], rounds: [], ...extra
  });
  const part = (id, title, owns, dependsOn = []) => ({ id: `t-search-${id}`, subtaskId: id, parentId: 't-search', title, criteria: `${title} and cover it with tests.`, owns, dependsOn, size: 'small', state: 'queued',
    implementer: step('codex', 'codex:default', 'gpt-6.2-sol'), assignmentReason: 'Small task. Codex has the most allowance left.', rounds: [], unresolved: [], elapsedMs: 0, finalDiff: '', log: [] });
  const checked = { state: 'failed', outcome: 'failed', elapsedMs: 21000, exitCode: 1, output: 'FAIL tests/pictures.test.js\n  expected 200 KB, received 640 KB' };
  state.tasks = [
    task('t-cart', 'Rebuild the cart summary', 'implementing', { rounds: [{ number: 1, startedAt: now - 9 * 60000, implement: { state: 'running', startedAt: now - 9 * 60000, label: 'Codex', model: 'gpt-6.2-sol' } }] }),
    task('t-copy', 'Shorten the product descriptions', 'queued', { queueReason: 'Waiting for the local model', implementer: { provider: 'opencode', accountId: 'opencode:strata', label: 'Ollama (local)', model: 'strata/local' } }),
    task('t-tax', 'Add tax rates for three countries', 'needs-you', { unresolved: ['Choose the rate to use for shipping.'], elapsedMs: 480000, rounds: [{ number: 1, elapsedMs: 480000, implement: { state: 'done', elapsedMs: 400000, label: 'Codex', model: 'gpt-6.2-sol', summary: 'Added the rates.', changedFiles: ['src/tax.js'] }, check: { state: 'passed', outcome: 'passed', exitCode: 0, elapsedMs: 8000 } }],
      outcome: { type: 'task', taskId: 't-tax', verdict: 'needs-decision', outcome: 'The rates are in. Shipping needs a decision.', changedFiles: { count: 1, top: ['src/tax.js'] }, checks: { status: 'passed', summary: '42 tests passed.' }, unresolved: ['Choose the rate to use for shipping.'] } }),
    task('t-search', 'Add a search to the shop', 'plan-ready', { split: true, parallelLimit: 2, planner: step('claude', 'claude-work', 'sonnet'), planReview: { state: 'done', verdict: 'approve', findings: [] }, planRounds: [],
      plan: { contracts: 'Search keeps the chosen filters and the address of the page.' }, subtasks: [part('index', 'Build the search index', ['src/search/index.js']), part('field', 'Add the search field', ['src/search/field.js'], ['index'])] }),
    task('t-pictures', 'Compress the product pictures', 'failed', { elapsedMs: 300000, error: 'The checks still failed after the last round.', executionHistory: true, diffStat: 'src/pictures.js | 12 +++++++-----', finalDiff: '+const quality = 70;',
      rounds: [{ number: 1, elapsedMs: 300000, implement: { ...step('codex', 'codex:default', 'gpt-6.2-sol'), state: 'done', elapsedMs: 279000, summary: 'Pictures are saved at 70% quality.', usage: { inputTokens: 84000, outputTokens: 5200 } }, check: checked, review: null }],
      outcome: { type: 'task', taskId: 't-pictures', verdict: 'failed-checks', outcome: 'One picture is still larger than 200 KB.', changedFiles: { count: 1, top: ['src/pictures.js'] }, checks: { status: 'failed', summary: '1 of 12 tests failed.' }, unresolved: ['Lower the limit for the banner or cut it to size.'], usage: null } }),
    task('t-old', 'Fix the footer links', 'accepted', { elapsedMs: 120000 })
  ];
  // Ollama runs with a chosen model; LM Studio has one that is not loaded.
  state.localModels = { checkedAt: now, servers: [
    { runtime: 'ollama', name: 'Ollama', url: 'http://127.0.0.1:11434', models: [
      { id: 'qwen3-coder:30b', size: 18556700761, loaded: true, tools: true, context: 65536, maxContext: 262144 },
      { id: 'llama3.2:3b', size: 2019393189, loaded: false, tools: true, context: null, maxContext: 131072 },
      { id: 'hf.co/a-very-long-publisher-name/an-even-longer-model-name-instruct-GGUF:Q4_K_M', size: 9100000000, loaded: false, tools: false, context: null, maxContext: 32768 }] },
    { runtime: 'lmstudio', name: 'LM Studio', url: 'http://127.0.0.1:1234', models: [{ id: 'mistralai/devstral-small-2', size: 14300000000, loaded: false, tools: true, context: null, maxContext: 131072 }] }
  ] };
  state.shared.profiles = [...(state.shared.profiles || []).filter(item => item.id !== 'strata'),
    { id: 'strata', name: 'qwen3-coder:30b (Ollama)', protocol: 'chat', url: 'http://127.0.0.1:11434/v1/chat/completions', keyId: '', runtime: 'ollama', model: 'qwen3-coder:30b', context: 65536 }];
  state.localModel = { readiness: 'ready', context: 65536 };
  state.shared.profiles.push({ id: 'grok', name: 'Grok / xAI', protocol: 'chat', url: 'https://api.x.ai/v1/chat/completions', keyId: 'grok' });
  state.vault = { available: true, entries: [{ id: 'meshy', label: 'Meshy key', savedAt: now - 30 * DAY }, { id: 'grok', label: 'Grok / xAI', savedAt: now - 2 * DAY }] };
  state.shared.connections = [
    { id: 'meshy', name: 'Meshy AI', description: 'Generate, texture, rig and download 3D assets.', type: 'stdio', integration: 'meshy', enabled: true, keyId: 'meshy', policy: { access: 'ask', dailyBudget: 200 }, status: { ok: true, count: 14 } },
    { id: 'playwright', name: 'Playwright', description: 'Open, test and photograph web pages.', type: 'stdio', catalog: 'playwright', command: 'node', args: ['playwright-mcp'], enabled: true, policy: { access: 'allowed' }, status: { ok: true, count: 21 } },
    { id: 'house-rules', name: 'House rules', description: 'Looks up the writing and design rules of the shop.', type: 'stdio', command: 'node', args: ['rules.js'], enabled: false }
  ];
  state.toolLimits = { meshy: { models: ['meshy-5', 'meshy-6'], unit: 'credits' }, playwright: { models: [], unit: 'paid calls' }, 'house-rules': { models: [], unit: 'paid calls' } };
  state.integrations = definitions.map(item => ({ ...item, available: true, ready: item.id === 'meshy', connected: item.id === 'meshy', enabled: true, setupNote: '', projectPath: '', backendUrl: 'http://127.0.0.1:5001', job: null }));
  state.toolCatalog = catalog.map(item => ({ ...item, added: item.id === 'playwright', ready: item.id === 'playwright', job: null }));
  Object.assign(state.shared, { instructions: 'Keep replies short. Run the tests before you finish.', summary: '# Shared instructions\n\nKeep replies short. Run the tests before you finish.\n\nConnected tools:\n- meshy: Generate, texture, rig and download 3D assets.\n- playwright: Open, test and photograph web pages.', summaryPath: 'C:\\Users\\you\\AppData\\Roaming\\Paddock\\shared\\context.md', creativeTools, guides: guides.map((item, index) => ({ ...item, enabled: index === 0 })) });
  const pack = (id, name, group, description, targetState, extra) => ({ id, name, group, description, source: 'included', size: 48000, automatic: false, entryPath: `C:\\Skills\\${id}\\SKILL.md`,
    targets: [{ path: `C:\\Skills\\${id}`, agents: ['Claude Code', 'Codex'], state: targetState }], ...extra });
  state.skills = { busy: false, packs: [
    pack('web-ux-ui', 'Interface design', 'other', 'Design, build and review interfaces.', 'installed', { automatic: true }),
    pack('ponytail', 'Ponytail', 'engineering', 'Reuse existing code and make the smallest complete change.', 'outdated'),
    pack('lecture-notes', 'Lecture notes', 'study', 'Turn lecture slides into notes and questions.', 'not-installed', { source: 'catalog', downloadable: true, setup: 'Needs Python for the slides.' })
  ] };
  state.sshHosts = [
    { id: 'host-build', name: 'Build server', user: 'build', host: 'build.example', port: 22, folder: '/srv/shop', identityFile: '', checkedAt: now - HOUR, agents: ['codex'] },
    { id: 'host-lab', name: 'Lab machine', user: 'student', host: 'lab.example', port: 2222, folder: '/home/student', identityFile: '', checkedAt: null, agents: [] }
  ];
  state.mobile = { enabled: true, name: 'Desk PC', host: '100.64.0.10', port: 47831, interfaces: [{ name: 'Tailscale', address: '100.64.0.10', tailscale: true }], network: {},
    devices: [{ id: 'phone-1', name: 'My phone', connected: true, lastSeen: now }, { id: 'phone-2', name: 'Tablet', connected: false, lastSeen: now - 3 * DAY }] };
  state.workbench.setupRequests = [{ id: 'setup-stripe', kind: 'tool', consoleName: 'Checkout page', config: { id: 'stripe', name: 'Stripe', type: 'http', url: 'https://mcp.stripe.com', keyId: 'stripe' } }];
  Object.assign(state.settings, { routing: migrateRouting(routingDefaults), setupComplete: true, sidebarCollapsed: false, usageShown: [], usageHidden: [], suggestProjects: false, delegationEnabled: true });
  state.mode = 'dashboard'; state.platform = 'win32';
  return state;
}

// What the commands change in this workspace, and their answers.
const without = (list, id) => { const index = list.findIndex(item => item.id === id); if (index >= 0) list.splice(index, 1); return true; };
const changeTask = (state, id, change) => { const task = state.tasks.find(item => item.id === id); return Object.assign(task, change(task)); };
const busyCommands = {
  ...documentCommands,
  'tasks.stop': (state, { id }) => changeTask(state, id, () => ({ state: 'stopped' })),
  'tasks.approveMessage': (state, { id }) => changeTask(state, id, task => ({ state: 'building', progress: Object.fromEntries(task.plan.subtasks.filter(sub => sub.kind !== 'question').map((sub, index) => [sub.id, index ? 'waiting' : 'implementing'])) })),
  'tasks.continueMessage': (state, { id }) => changeTask(state, id, task => ({ state: 'building', error: '', stopped: undefined, progress: { ...task.progress, [task.stopped.itemId]: 'implementing' } })),
  settings(state, { startWithWindows, ...payload }) {
    if (payload.localMemory && state.localModel?.memory) state.localModel.memory.gb = payload.localMemory;
    if (startWithWindows !== undefined) { if (state.windowsRefuses) throw new Error('Windows did not change this.'); state.startsWithWindows = startWithWindows; }
    return Object.assign(state.settings, payload);
  },
  'mobile.configure': (state, payload) => Object.assign(state.mobile, payload),
  'mobile.revoke': (state, id) => without(state.mobile.devices, id),
  'session.create'(state, payload) {
    const { slot = 6 } = payload || {}, created = { ...structuredClone(state.sessions[0]), ...payload, id: `session-${slot}`, consoleKey: `key-${slot}`, launchId: `launch-${slot}`, slot, name: payload?.name || 'New console', state: 'open' };
    state.sessions.push(created); return created;
  },
  'session.end': (state, id) => without(state.sessions, id),
  'tasks.dismiss': (state, { id }) => without(state.tasks, id),
  'tools.remove': (state, id) => without(state.shared.connections, id),
  'profiles.remove': (state, id) => without(state.shared.profiles, id),
  'vault.remove': (state, id) => without(state.vault.entries, id),
  'ssh.remove': (state, id) => without(state.sshHosts, id),
  'projects.remove': (state, id) => without(state.projects, id),
  'projects.knowledgeMode': (state, { id, mode }) => { state.projects.find(project => project.id === id).knowledgeMode = mode; },
  'workbench.setup.dismiss': (state, id) => without(state.workbench.setupRequests, id),
  'workbench.images.preview': (_state, { id }) => ({ image: mockup(id) }),
  ...runCommands, ...scheduleCommands,
  'workbench.goals.start': (state, { consoleId, text }) => { state.workbench.goals = [{ ...shownGoal(state.sessions.find(item => item.id === consoleId), 'asking'), text }]; },
  'workbench.goals.answer': state => { state.workbench.goals = [shownGoal(state.sessions[0], 'draft')]; },
  'workbench.goals.edit': (state, { points }) => { const [goal] = state.workbench.goals; if (points) goal.points = points.map((point, index) => ({ ...(goal.points.find(item => item.id === point.id) || { id: `n${index}`, check: 'try', status: 'wait', note: '', pictures: [] }), text: point.text })); },
  'workbench.goals.checker': (state, { checker }) => { state.workbench.goals[0].checker = checker; },
  'workbench.goals.begin': state => { state.workbench.goals = [shownGoal(state.sessions[0], 'working')]; },
  'workbench.goals.pause': state => { const [goal] = state.workbench.goals; Object.assign(goal, { state: 'paused', left: goal.stopAt && goal.stopAt - Date.now(), stopAt: null, endedAt: Date.now(), pulse: undefined }); },
  'workbench.goals.resume': state => { const [goal] = state.workbench.goals; Object.assign(goal, { state: 'working', stopAt: goal.left && Date.now() + goal.left, endedAt: null, pulse: { at: Date.now() } }); },
  'workbench.goals.change': state => { state.workbench.goals[0].state = 'working'; },
  'workbench.goals.approve': state => { state.workbench.goals[0].state = 'done'; },
  'workbench.goals.close': state => { state.workbench.goals = []; },
  'workbench.previews.close': (state, { id }) => { const set = state.workbench.previews.find(item => item.id === id); if (set) set.state = 'closed'; },
  'workbench.previews.choose': (state, { id, item }) => { const set = state.workbench.previews.find(entry => entry.id === id); Object.assign(set, { state: 'chosen', chosen: item }); return { sent: '' }; }
};
// Start pages as an agent would show them: a calm one, one with a large picture and a phone screen.
const mockups = {
  calm: [640, 400, '#f5f1e8', '<rect x="60" y="40" width="90" height="14" rx="4" fill="#3d3a33"/><rect x="60" y="130" width="230" height="26" rx="5" fill="#3d3a33"/><rect x="60" y="170" width="190" height="12" rx="4" fill="#a49c8a"/><rect x="60" y="214" width="110" height="34" rx="6" fill="#6b8f71"/><circle cx="450" cy="200" r="96" fill="#d9c9a3"/><rect x="60" y="330" width="520" height="2" fill="#d5cdbb"/>'],
  hero: [640, 400, '#14213d', '<rect width="640" height="250" fill="#e07a3f"/><circle cx="500" cy="90" r="50" fill="#ffd166"/><path d="M0 250 150 120l110 90 120-140 260 180z" fill="#7b2d26"/><rect x="40" y="280" width="300" height="28" rx="5" fill="#fff"/><rect x="40" y="326" width="140" height="36" rx="6" fill="#ffd166"/>'],
  phone: [390, 844, '#101624', '<rect x="24" y="60" width="180" height="24" rx="6" fill="#dfe7ff"/><rect x="24" y="110" width="342" height="200" rx="14" fill="#31436f"/><rect x="24" y="330" width="342" height="90" rx="14" fill="#1d2944"/><rect x="24" y="436" width="342" height="90" rx="14" fill="#1d2944"/><rect x="24" y="542" width="342" height="90" rx="14" fill="#1d2944"/><rect x="24" y="750" width="342" height="56" rx="14" fill="#7aa2ff"/>']
};
function mockup(id) {
  const [width, height, fill, shapes] = mockups[id] || mockups.calm;
  return `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${fill}"/>${shapes}</svg>`).toString('base64')}`;
}
// What agents showed: an open choice in one chat, an open result and an earlier choice in another.
const shownPreviews = sessions => [
  { id: 'preview-start', consoleKey: sessions[0].consoleKey, question: 'Which start page fits the corner shop?', choice: true, state: 'open', chosen: null, at: Date.now() - 60000, items: [
    { title: 'Calm and light', image: 'calm', ratio: 1.6, text: 'Warm paper tones and one clear button.' },
    { title: 'Large picture', image: 'hero', ratio: 1.6, text: 'The season sets the picture.\n\n- strongest first impression\n- needs a new photo every month' },
    { title: 'Phone first', image: 'phone', ratio: 0.462, text: 'Built around the phone, then widened.' }] },
  { id: 'preview-icons', consoleKey: sessions[1].consoleKey, question: 'The finished level editor', choice: false, state: 'open', chosen: null, at: Date.now() - 90000, items: [{ title: 'Level editor', image: 'hero', ratio: 1.6 }] },
  { id: 'preview-names', consoleKey: sessions[1].consoleKey, question: 'Which name for the harbour level?', choice: true, state: 'chosen', chosen: 1, at: Date.now() - 900000, items: [{ title: 'Low tide', text: 'Quiet, for the first level.' }, { title: 'Storm warning', text: 'Points at the weather that turns later.' }] }
];
// A console that keeps going, in each of its steps.
const goalPoints = found => [['The star saves a recipe', 'try'], ['It is still saved after a restart', 'try'], ['Favourites have their own page', 'try'], ['It fits small phones, light and dark', 'look'], ['Everything old still works', 'test', 'npm test'], ['You like how it looks', 'you']]
  .map(([text, check, command], index) => ({ id: `p${index + 1}`, text, check, ...(command ? { command } : {}), status: found[index] || 'wait', note: found[index] === 'bad' ? 'The star was empty after a restart.' : '', pictures: !found[index] || command ? [] : found[index] === 'bad' ? [{ id: 'phone', ratio: .462 }, { id: 'phone', ratio: .462 }] : [{ id: index % 2 ? 'calm' : 'hero', ratio: 1.6 }] }));
const shownGoal = (session, state) => ['working', 'checking'].includes(state) ? runNow(goalIn(session, state)) : goalIn(session, state);
const goalIn = (session, state) => ({ id: 'goal-1', consoleKey: session.consoleKey, text: 'People can save recipes as favourites.', state, reason: state === 'paused' ? 'Three rounds brought nothing new.' : state === 'failed' ? 'No account is free for the second agent.' : '', at: Date.now(), minutes: 240, round: 4,
  points: state === 'planning' || state === 'asking' || state === 'failed' ? [] : goalPoints(state === 'draft' ? [] : ['yours', 'done'].includes(state) ? ['ok', 'ok', 'ok', 'ok', 'ok'] : ['ok', 'bad', 'ok', '', 'ok']),
  questions: state === 'asking' ? [{ question: 'Where should favourites show?', options: ['On their own page', 'On top of the recipe list', 'Both'] }, { question: 'Do favourites stay on this phone only?', options: ['Yes, on this phone', 'No, on all my devices'] }] : [],
  app: { url: 'http://localhost:5173/', start: 'npm run dev' }, helper: { label: 'Codex', provider: 'codex' }, checker: '', checkers: [{ id: 'codex:default', label: 'Codex', provider: 'codex' }, { id: 'a1', label: 'Antigravity (Second account)', provider: 'antigravity' }, { id: 'opencode:strata', label: 'Qwen3.8-Flash-Next-125B-Q2 (local)', provider: 'opencode' }], stage: state === 'checking' ? 'app' : '', startedAt: ['planning', 'asking', 'draft', 'failed'].includes(state) ? null : Date.now() - 72 * 60000, stopAt: null, waitUntil: state === 'waiting' ? Date.now() + 3600000 : null, endedAt: null });
// What a check of a text finds, at its usual length.
const FALSE_CLAIMS = { text: 'Every claim and number in the report holds', check: 'claim', pictures: [], note: 'Table 2 names soup as the recipe that is saved most, but results/saved.json counts 3 for soup and 7 for bread. "No recipe is lost" is false: two recipes with the same name overwrite each other. The report says "proved" for the limit of 500 favourites, but only 20 were tried.' };
// The same with a model on this PC: one point after the other, each with notes for the next chat.
const goalSteps = session => ({ ...runNow(goalIn(session, 'working'), 'reads'), now: 'p4', helper: { label: 'Strata', provider: 'opencode' }, points: goalPoints(['ok', 'bad', 'ok', '', 'ok']).map((point, index) => index === 1 ? { ...point, ...FALSE_CLAIMS } : point).map(point => point.status === 'wait' ? point : { ...point,
  wrote: 'src/favourites.js keeps them in one file next to the recipes.\nThe page reads it once and follows its changes.\nRun: npm test -- favourites\nOpen: the star is empty for a second after a restart.' }) });
// News that arrives while a person is looking: other states, readings and running jobs with each step.
function moveOn(state, step, now = Date.now()) {
  const odd = step % 2 === 1, turns = ['active', 'ready', 'attention', 'open'];
  state.sessions.forEach((session, index) => { if (session.provider !== 'shell') session.state = turns[(index + step) % turns.length]; });
  for (const check of state.usageChecks) for (const reading of check.lastReadings) {
    check.checkedAt = reading.observedAt = now;
    for (const window of reading.windows) if (window.usedPercent > 1 && window.usedPercent < 100) window.usedPercent += odd ? 1 : -1;
  }
  state.refreshing = state.skills.busy = odd;
  state.tasks[0]?.log.push(`Step ${step}`);
  const queued = state.tasks.find(task => task.id === 't-copy'); if (queued) queued.state = odd ? 'implementing' : 'queued';
  for (const item of [...state.integrations, ...state.toolCatalog]) if (!item.connected && !item.added) item.job = odd ? { busy: true, message: 'Downloading' } : null;
  const agent = state.agents.find(item => item.id === 'codex'); if (agent) agent.update = { ...agent.update, latest: odd ? '2.2.0' : '2.1.0', target: odd ? '2.2.0' : null };
  state.localModels = { ...state.localModels, checkedAt: now }; state.localModels.servers[0].models[0].loaded = !odd;
  state.mobile.devices.forEach((device, index) => { device.connected = (index + step) % 2 === 0; });
}

// What each console shows. `> ` is a message to the agent.
const you = text => `\x1b[96m> ${text}\x1b[0m\r\n\r\n`, dim = text => `\x1b[90m${text}\x1b[0m`, good = text => `\x1b[92m${text}\x1b[0m`, bad = text => `\x1b[91m${text}\x1b[0m`;
const terminalText = {
  'session-1': you('Show the delivery date on the checkout page') + `The date goes below the address.\r\n\r\n  src/checkout.js         ${good('+18')} ${bad('-4')}\r\n  tests/checkout.test.js  ${good('+12')}\r\n\r\n${dim('Running the tests')}\r\n`,
  'session-2': you('Rotate the selected tile with R') + `R turns the tile, Shift+R turns it back.\r\n${good('31 tests passed')}\r\n`,
  'session-3': you('Run every test') + `${good('42 passed')}, ${bad('1 failed')}: shipping to Norway\r\n\r\nThe rate table says 12, the test expects 15.\r\nWhich one is right?\r\n`,
  'session-4': you('Sum up lecture 7 in ten lines') + dim('Waiting for the allowance to return at 16:40') + '\r\n',
  'session-5': `PS C:\\Projects\\corner-shop> npm run dev\r\n\r\n  ${good('ready')} in 412 ms\r\n  Local: http://localhost:5173/\r\n`
};

module.exports = { busyState, busyCommands, moveOn, terminalText, shownPreviews, shownGoal, goalSteps };
