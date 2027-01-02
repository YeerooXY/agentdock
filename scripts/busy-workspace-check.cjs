'use strict';
// Renders the busy workspace (scripts/fixtures/busy-state.cjs) headlessly and measures it.
// Usage: node scripts/busy-workspace-check.cjs [--profiles=pc,wide,small,laptop,mac,android,iphone,side] [--screens=consoles,usage,...]
// Build the renderer first. Screenshots go to artifacts/busy-workspace. --dist=<folder> checks another build, so that an open
// Paddock keeps the files it loads later (npx vite build --outDir <folder>).
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { chromium, webkit, devices } = require('playwright');
const { slicesFromLegacy } = require('../electron/projections.cjs');
const { busyState, busyCommands, terminalText, shownPreviews, shownGoal, goalSteps } = require('./fixtures/busy-state.cjs');
const { runNow } = require('./fixtures/goal-run.cjs');
const { samplePlan } = require('./fixtures/sample-plans.cjs');
const { showSchedules } = require('./fixtures/sample-schedules.cjs');
const { memoryChoice } = require('../electron/local-memory.cjs');
const { changeDocument, RUN } = require('./fixtures/sample-document.cjs');
const argument = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3).split(',').filter(Boolean);
const root = path.resolve(__dirname, '..'), dist = path.resolve(argument('dist')?.[0] || path.join(root, 'dist')), out = path.join(root, 'artifacts/busy-workspace');

const PROFILES = {
  pc: [chromium, { viewport: { width: 1280, height: 720 } }],
  wide: [chromium, { viewport: { width: 2000, height: 1100 } }],
  // The smallest window Paddock can have (minWidth and minHeight in electron/main.cjs).
  small: [chromium, { viewport: { width: 720, height: 520 } }],
  // The screen of a small laptop, 1366 x 768 at 125%, with the taskbar.
  laptop: [chromium, { viewport: { width: 1093, height: 582 }, deviceScaleFactor: 1.25 }],
  mac: [webkit, { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } }],
  android: [chromium, { ...devices['Pixel 7'], viewport: { width: 360, height: 740 } }],
  iphone: [webkit, devices['iPhone 13']],
  side: [chromium, { ...devices['Pixel 7'], viewport: { width: 740, height: 360 } }]
};
const rail = page => `.sidebar [data-page="${page}"]`;
const settings = page => [['.sidebar-bottom [data-page="settings"]'], [`.settings-navigation [data-page="${page}"]`]];
// Each screen: the clicks that reach it.
const SCREENS = {
  consoles: [],
  'account-switching': [],
  stopped: [],
  'chat-previews': [],
  'chat-preview': [['[data-preview-open="preview-start"]']],
  'chat-preview-ideas': [['[data-preview-open="preview-icons"]'], ['[data-preview="earlier"]']],
  'goal-new': [['[data-console-id="session-1"] .console-more-tools > button'], ['[role="menuitem"]:has-text("Keep going")']],
  'goal-asks': [['[data-goal-open]']], 'goal-list': [['[data-goal-open]']], 'goal-failed': [['[data-goal-open]']], 'goal-planning': [['[data-goal-open]']],
  'goal-bar': [], 'goal-proof': [['[data-goal-open]']], 'goal-yours': [['[data-goal-open]']],
  'goal-quiet': [['[data-goal-open]']], 'goal-paused': [['[data-goal-open]']], 'goal-away': [['[data-goal-open]']], 'goal-asks-you': [['[data-goal-open]']], 'goal-fresh': [['[data-goal-open]']], 'goal-bar-quiet': [],
  'goal-files': [['[data-goal-open]'], ['button.goal-files'], ['[data-file="src/recipe-list.js"]']], 'goal-file-private': [['[data-goal-open]'], ['button.goal-files'], ['[data-file=".env"]']], 'goal-file-picture': [['[data-goal-open]'], ['button.goal-files'], ['[data-file="public/star.svg"]']],
  'goal-steps': [], 'goal-notes': [['[data-goal-open]'], ['.goal-points li:nth-child(2) [data-goal="notes"]']],
  'account-menu': [['[data-console-id="session-1"] [data-account-menu-toggle]']],
  'still-running': [['[data-console-id="session-2"] .panel-status button']],
  'continue-chat': [['[data-console-id="session-1"] [data-account-menu-toggle]'], ['.account-menu-items:popover-open [data-action="continue-chat"]']],
  'more-tools': [['[data-console-id="session-1"] .console-more-tools > button']],
  chooser: [['.session-card.empty [data-action="new"]', { button: 'right' }]],
  'chooser-agents': [['.session-card.empty [data-action="new"]', { button: 'right' }], ['#console-chooser .shell-picker-trigger']],
  'chooser-local': [['.session-card.empty [data-action="new"]', { button: 'right' }], ['#console-chooser .shell-picker-trigger'], ['.shell-picker-options:popover-open [data-choice]:has-text("Local model")']],
  'chooser-ram': [['.session-card.empty [data-action="new"]', { button: 'right' }], ['#console-chooser .shell-picker-trigger'], ['.shell-picker-options:popover-open [data-choice]:has-text("Local model")']],
  search: [['[data-action="open-search"]']],
  usage: [[rail('usage')]],
  'usage-add': [[rail('usage')], ['[data-action="usage-add"]']],
  projects: [[rail('projects')]],
  tasks: [[rail('projects')], ['[data-tasks-button]']],
  schedules: [[rail('projects')], ['[data-schedules-button]']],
  'schedules-empty': [[rail('projects')], ['[data-schedules-button]']],
  'schedules-end': [[rail('projects')], ['[data-schedules-button]'], ['.schedule-note p']],
  'schedule-runs': [[rail('projects')], ['[data-schedules-button]'], ['.schedule-card summary']],
  'schedule-new': [[rail('projects')], ['[data-schedules-button]'], ['.page-heading [data-action="schedule-new"]']],
  'schedule-once': [[rail('projects')], ['[data-schedules-button]'], ['.page-heading [data-action="schedule-new"]'], ['#schedule-form label:has([value=once])']],
  'schedule-edit': [[rail('projects')], ['[data-schedules-button]'], ['[data-action="schedule-edit"][data-id="s-tests"]']],
  'schedule-suggested': [[rail('projects')], ['[data-schedules-button]'], ['[data-action="schedule-edit"][data-id="s-links"]']],
  'plan-ready': [[rail('projects')], ['[data-tasks-button]'], ['[data-task-details="item-store"] summary']],
  'plan-running': [[rail('projects')], ['[data-tasks-button]']],
  'plan-stopped': [[rail('projects')], ['[data-tasks-button]']],
  project: [[rail('projects')], ['[data-project-inspect]']],
  'project-part': [[rail('projects')], ['[data-project-inspect]'], ['[data-part="order"]']],
  'project-copy': [[rail('projects')], ['[data-project-inspect]'], ['[data-project-document=save]']],
  'project-again': [[rail('projects')], ['[data-project-inspect]'], ['[data-project-document-section=again] > summary'], ['[data-project-document-section=notes] > summary']],
  'project-new-document': [[rail('projects')], ['[data-project-inspect="p-game"]']],
  'project-writing': [[rail('projects')], ['[data-project-inspect]']],
  'project-off': [[rail('projects')], ['[data-project-inspect="p-notes"]']],
  'project-new': [[rail('projects')], ['.page-heading [data-project-new]']],
  'plan-message': [[rail('projects')], ['[data-tasks-button]'], ['[data-message-composer] summary']],
  'settings-general': settings('general-settings'),
  'settings-appearance': settings('appearance'),
  'settings-consoles': settings('console-settings'),
  'settings-agents': settings('agent-settings'),
  'settings-accounts': settings('account-settings'),
  'settings-tasks': settings('task-settings'),
  'settings-projects': settings('project-settings'),
  'settings-devices': settings('devices'),
  'settings-tools': settings('tools'),
  'settings-models': settings('api-settings'),
  'settings-ram': settings('api-settings'),
  'settings-instructions': settings('instructions'),
  'settings-previews': settings('previews'),
  'first-run': [],
  'first-run-bare': [],
  'projects-empty': [[rail('projects')]]
};
// Three consoles in the smallest window have no room for these menus; wide ones hide no tools. A phone on its side is lower than the window can be.
const WITHOUT = { small: ['goal-new', 'account-menu', 'continue-chat', 'more-tools'], side: ['goal-new', 'account-menu', 'continue-chat', 'more-tools', 'chooser', 'chooser-agents', 'chooser-local', 'chooser-ram'], wide: ['more-tools', 'goal-new'] };
// Screens that need another state than the busy one.
const withPreviews = state => { state.workbench.previews = shownPreviews(state.sessions); };
const withGoal = step => state => { state.sessions[0].keepGoing = true; if (step) state.workbench.goals = [shownGoal(state.sessions[0], step)]; };
const withSteps = state => { withGoal()(state); state.workbench.goals = [goalSteps(state.sessions[0])]; };
const withRun = look => state => { withGoal('working')(state); state.workbench.goals = [runNow(goalSteps(state.sessions[0]), look)]; };
const withPlan = stage => state => { state.tasks = [samplePlan(stage), ...state.tasks]; };
const documented = run => state => { state.settings.knowledgeMode = 'read'; if (run) changeDocument(state, 'p-shop', { run }); };
// Strata is off on a PC with 62 GB, 35 of them free, and a graphics card with 16 GB.
const withModelOff = state => {
  Object.assign(state.shared.profiles.find(item => item.id === 'strata'), { url: 'http://127.0.0.1:8080/v1/chat/completions', runtime: 'server', model: 'flash-next-125b-iq2_xs', context: 262144 });
  state.localModel = { readiness: 'offline', context: null, starts: 'can', memory: memoryChoice({ weights: 33, card: 15.9, total: 61.6, free: 35.2 }) };
};
// One review runs and one failed.
const withReviews = state => {
  const review = { reviewer: { label: 'Codex, Work account' }, why: 'A different vendor from Claude Code, 62% left, resets in 3 hours.', consoleName: 'A long console name that wraps in a small window', startedAt: Date.now() };
  state.delegations = [{ ...review, id: 'review', state: 'running' }, { ...review, id: 'failed', state: 'failed', error: 'Codex exited with code 1. The reviewer returned no answer.' }];
};
const CHANGES = {
  'chooser-ram': withModelOff, 'settings-ram': withModelOff, 'settings-tasks': withReviews,
  project: documented(), 'project-part': documented(), 'project-copy': documented(), 'project-again': documented(), 'project-new-document': documented(), 'project-off': documented(), 'project-writing': documented({ ...RUN, update: true }),
  'chat-previews': withPreviews, 'chat-preview': withPreviews, 'chat-preview-ideas': withPreviews,
  'goal-new': withGoal(), 'goal-asks': withGoal('asking'), 'goal-list': withGoal('draft'), 'goal-failed': withGoal('failed'), 'goal-planning': withGoal('planning'), 'goal-bar': withGoal('working'), 'goal-proof': withGoal('checking'), 'goal-yours': withGoal('yours'), 'goal-steps': withSteps, 'goal-notes': withSteps,
  'goal-quiet': withRun('quiet'), 'goal-paused': withRun('paused'), 'goal-away': withRun('away'), 'goal-asks-you': withRun('asks'), 'goal-fresh': withRun('fresh'), 'goal-bar-quiet': withRun('quiet'), 'goal-files': withRun(''), 'goal-file-private': withRun(''), 'goal-file-picture': withRun(''),
  projects: showSchedules, schedules: showSchedules, 'schedules-end': showSchedules, 'schedule-runs': showSchedules, 'schedule-new': showSchedules, 'schedule-once': showSchedules, 'schedule-edit': showSchedules, 'schedule-suggested': showSchedules,
  'plan-ready': withPlan('ready'), 'plan-running': withPlan('running'), 'plan-stopped': withPlan('stopped'),
  'first-run': state => { state.settings.setupComplete = false; },
  // A new PC: no Projects folder, no agents and no Git.
  'first-run-bare': state => {
    Object.assign(state, { sessions: [], newFolder: 'C:\\Users\\Alex\\Projects', capabilities: { ...state.capabilities, git: false, codex: false, claude: false }, agents: state.agents.map(agent => ({ ...agent, installed: false, update: null })) });
    Object.assign(state.settings, { setupComplete: false, consoleDefaults: { ...state.settings.consoleDefaults, cwd: 'C:\\Users\\Alex', provider: 'shell' } });
  },
  'projects-empty': state => { Object.assign(state, { projects: [], sessions: [] }); },
  // One agent could not start, a server is out of reach and a saved chat has no folder any more.
  stopped: state => {
    const reasons = ['Claude Code stopped with error code 1.', 'SSH disconnected. The remote session may still be running.', 'The folder seasonal-bakery-website-with-a-long-name was not found.'];
    for (const [index, session] of state.sessions.slice(0, 3).entries()) Object.assign(session, { alive: false, state: 'error', restoreError: reasons[index], ...(index === 1 ? { remote: { hostId: 'server' } } : {}) });
  },
  'account-switching': state => {
    for (const [index, session] of state.sessions.slice(0, 2).entries()) Object.assign(session, { switching: true, switchTitle: index ? 'Changing the model settings' : 'Switching to Work', switchStep: index ? 'Reading the model list' : 'Opening the conversation' });
  },
};

function serve() {
  const types = { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
  const server = http.createServer((request, response) => {
    const name = decodeURIComponent(request.url.split('?')[0]), file = path.join(dist, name === '/' ? 'index.html' : name);
    if (!file.startsWith(dist + path.sep) || !fs.existsSync(file)) { response.writeHead(404); return response.end(); }
    response.setHeader('Content-Type', types[path.extname(file)] || 'text/html'); fs.createReadStream(file).pipe(response);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}
// `delay` answers every command that many milliseconds later, so waiting states can be seen.
async function openWorkspace(browser, options, url, errors, change, delay = 0) {
  const context = await browser.newContext(options), calls = [];
  const state = busyState(JSON.parse(fs.readFileSync(path.join(root, '.paddock/screens/fixture.json'), 'utf8')));
  change?.(state);
  await context.exposeFunction('fixtureStateValues', raw => slicesFromLegacy(raw));
  await context.exposeFunction('fixtureCall', async (method, payload) => {
    calls.push([method, payload]);
    if (delay && method !== 'state') await new Promise(resolve => setTimeout(resolve, delay));
    if (Object.hasOwn(busyCommands, method)) { const value = busyCommands[method](state, payload); await page.evaluate(() => window.fixturePublish()); return { ok: true, value }; }
    const value = { state, 'session.buffer': { data: terminalText[payload?.id ?? payload] || '', sequence: 0, launchId: state.sessions.find(session => session.id === (payload?.id ?? payload))?.launchId },
      'console.skills': { skills: [{ id: 'web-ux-ui', name: 'web-ux-ui', description: 'Design and review interfaces.', insert: '/web-ux-ui ' }], tools: [{ name: 'blender', description: 'Edit a Blender scene.', insert: 'Use the blender tool: ' }] }, 'tasks.candidates': { accounts: [], implementers: [], reviewers: [] }, 'tasks.list': state.tasks, 'mobile.status': state.mobile, 'mobile.check-firewall': state.mobile, 'mobile.invite': { code: 'PADDOCK-SAMPLE', qr: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', expires: Date.now() + 300000 }, 'models.local.find': state.localModels, 'models.local.check': { ...state.localModel, busy: false } }[method];
    return { ok: true, value: value ?? [] };
  });
  await context.addInitScript(() => {
    let receive, slices = [], batch = 0;
    const publish = async raw => { const values = await window.fixtureStateValues(raw); receive({ type: 'changes', epoch: 'f', subscription: 'f', batch: ++batch, changes: slices.map(slice => ({ slice, kind: 'reset', rev: batch, value: values[slice] })) }); };
    window.fixturePublish = async () => publish((await window.fixtureCall('state')).value);
    const transport = {
      async send(message) { if (message.type !== 'hello') return; slices = message.slices; batch = 0; receive({ type: 'welcome', epoch: 'f', subscription: 'f', slices }); await window.fixturePublish(); },
      onMessage(callback) { receive = callback; return () => {}; }
    };
    window.dock = { call: (method, payload) => window.fixtureCall(method, payload), get state() { return transport; }, onOutput() {}, onSelect() {}, onNotice() {} };
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url); await page.locator(`.session-grid .session-card${state.sessions.length ? '[data-console-id]' : ''}`).first().waitFor();
  return { context, page, state, calls };
}
// Sideways scroll, controls off screen or cut off, words broken inside a button, text under 11 px and touch targets under 44 px.
const measure = touch => {
  const width = document.documentElement.clientWidth, found = [];
  const name = element => `${element.tagName.toLowerCase()}.${String(element.className?.baseVal ?? element.className).split(' ')[0]} "${(element.getAttribute('aria-label') || element.textContent || '').trim().slice(0, 28)}"`;
  if (document.documentElement.scrollWidth > width) found.push(`page scrolls sideways by ${document.documentElement.scrollWidth - width}px`);
  const layer = [...document.querySelectorAll('dialog[open]')].at(-1) || document.querySelector('.settings-overlay') || document.body;
  const visible = element => { const box = element.getBoundingClientRect(); return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== 'hidden' && !element.closest('[inert],[hidden],.sr-only') && element.checkVisibility?.({ opacityProperty: true }) !== false; };
  for (const element of layer.querySelectorAll('button,select,input,a,summary')) {
    if (!visible(element) || element.matches('.console-resize,.matrix-cell')) continue;
    const box = element.getBoundingClientRect();
    if (box.right > width + 1 || box.left < -1) found.push(`off screen: ${name(element)}`);
    const target = element.matches('input[type=checkbox],input[type=radio]') ? element.closest('label')?.getBoundingClientRect() || box : box;
    if (touch && (target.height < 43.5 || target.width < 43.5)) found.push(`small target ${Math.round(target.width)}x${Math.round(target.height)}: ${name(element)}`);
    if (element.tagName === 'BUTTON') for (const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT); texts.nextNode();) for (const { 0: word, index } of texts.currentNode.data.matchAll(/[^\s-]+/g)) {
      // A long name may wrap anywhere, a short word may not.
      const range = document.createRange(); range.setStart(texts.currentNode, index); range.setEnd(texts.currentNode, index + word.length);
      if (word.length < 15 && new Set([...range.getClientRects()].filter(line => line.width > 0).map(line => Math.round(line.top))).size > 1) found.push(`broken word: ${name(element)}`);
    }
  }
  for (const element of layer.querySelectorAll('*')) {
    if (![...element.childNodes].some(node => node.nodeType === 3 && node.data.trim()) || !visible(element) || element.closest('.xterm,svg')) continue;
    const size = parseFloat(getComputedStyle(element).fontSize);
    if (size && size < 11) found.push(`text ${size}px: ${name(element)}`);
  }
  // The button that ends a dialog is in view without scrolling.
  const last = layer.matches('dialog') && layer.querySelector('.dialog-footer .primary');
  if (last && visible(last)) { const box = last.getBoundingClientRect(); if (!last.contains(document.elementFromPoint(box.x + box.width / 2, box.bottom - 4))) found.push(`out of view: ${name(last)}`); }
  // A console header always shows a readable name and every control it has.
  for (const header of layer.querySelectorAll('.console-panel-header')) {
    const edge = header.getBoundingClientRect().right, field = header.querySelector('.console-name');
    if (field && visible(field) && field.getBoundingClientRect().width < 60) found.push(`narrow name: ${name(field)}`);
    for (const button of header.querySelectorAll('button:not([popover] *)')) if (visible(button) && button.getBoundingClientRect().right > edge + .5) found.push(`cut off: ${name(button)}`);
  }
  return [...new Set(found)];
};

async function main() {
  const profiles = argument('profiles') || ['pc', 'mac', 'android', 'iphone'], screens = argument('screens') || Object.keys(SCREENS);
  fs.mkdirSync(out, { recursive: true });
  const server = await serve(), url = `http://127.0.0.1:${server.address().port}/`, report = {};
  try {
    // Profiles and screens share nothing, so they run side by side.
    await Promise.all(profiles.map(async profile => {
      const [engine, options] = PROFILES[profile], browser = await engine.launch();
      try {
        const waiting = screens.filter(screen => !WITHOUT[profile]?.includes(screen));
        const worker = async () => { for (let screen; (screen = waiting.shift());) {
          const errors = [], { context, page } = await openWorkspace(browser, options, url, errors, CHANGES[screen]);
          let findings;
          try {
            for (const [selector, click] of SCREENS[screen]) await page.locator(selector).first().click({ timeout: 12000, ...click });
            await page.mouse.move(2, 200); await page.waitForTimeout(450);
            await page.screenshot({ path: path.join(out, `${screen}--${profile}.png`), animations: 'disabled' });
            findings = await page.evaluate(measure, !!options.hasTouch);
          } catch (error) { findings = [`not reached: ${error.message.split('\n')[0]}`]; }
          findings.push(...errors.map(message => `page error: ${message}`));
          if (findings.length) report[`${screen}--${profile}`] = findings;
          await context.close();
        } };
        await Promise.all([worker(), worker(), worker()]);
      } finally { await browser.close(); }
    }));
  } finally { server.close(); }
  // Page errors, unreachable screens and sideways scrolling fail; sizes are listed for a person to judge.
  const fails = line => /^(page error|not reached|page scrolls|off screen|out of view|cut off|narrow name|broken word)/.test(line);
  for (const findings of Object.values(report)) findings.sort((a, b) => fails(b) - fails(a));
  for (const [key, findings] of Object.entries(report).sort()) console.log(`${key}\n${findings.slice(0, 14).map(line => `  ${line}`).join('\n')}${findings.length > 14 ? `\n  and ${findings.length - 14} more` : ''}`);
  if (!Object.keys(report).length) console.log('No findings.');
  if (Object.values(report).flat().some(fails)) process.exitCode = 1;
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { openWorkspace, serve, PROFILES, SCREENS, CHANGES };
