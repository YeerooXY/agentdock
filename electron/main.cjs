'use strict';
// Paddock started from inside an agent session must not pass that session's markers to its consoles and workers.
require('./agent-env.cjs').stripInheritedSessionEnv(process.env);
const { app, BrowserWindow, ipcMain, dialog, screen, systemPreferences, globalShortcut, safeStorage, Tray, Menu, nativeImage, Notification, shell, powerSaveBlocker, clipboard } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { Vault, readJson, atomicJson, atomicJsonAsync } = require('./storage.cjs');
const { SshHosts } = require('./ssh-hosts.cjs');
const { CodexAccount, RecentCodex, findProgram, nativeCodex, findClaude, searchWslClaude } = require('./adapters.cjs');
const { findGit } = require('./git-program.cjs');
const { STRATA_MODEL, strataTaskCandidates, StrataReadiness } = require('./local-models.cjs');
const { StrataServer } = require('./strata-server.cjs');
const { CHECK_EVERY_MS, BACKGROUND_CHECK_MS } = require('./usage-reading.cjs');
const { runtimeFiles } = require('./runtime.cjs');
const { initialSettings } = require('./settings.cjs');
const { openCodeSignedIn } = require('./opencode-auth.cjs');
const { moveSlotTrims } = require('./console-appearance.cjs');
const { CliSetup } = require('./cli-setup.cjs');
const { CliUpdates } = require('./cli-updates.cjs');
const { prepareAntigravityWorkerMcp } = require('./cli-launch.cjs');
const { cells: consoleCells } = require('./console-layout.cjs');
const { Sessions, validateConsoleDefaults } = require('./sessions.cjs');
const { Workspace } = require('./workspace.cjs');
const { Projects } = require('./projects.cjs');
const { MessageUsage, apiMessages } = require('./message-usage.cjs');
const { Updates } = require('./updates.cjs');
const { loginPath } = require('./platform.cjs');
const { KnowledgeQueue } = require('./knowledge-queue.cjs');
const { KnowledgeUpkeep } = require('./knowledge-upkeep.cjs');
const { Workbench } = require('./workbench.cjs');
const { Delegation, REVIEWERS } = require('./delegation.cjs');
const { TaskLoop } = require('./task-loop.cjs');
const { WorkerSessions } = require('./worker-sessions.cjs');
const { OwnerConsoles } = require('./owner-consoles.cjs');
const { CapacityReservations } = require('./capacity-reservations.cjs');
const { registryFromRouting } = require('./worker-registry.cjs');
const { Turns } = require('./turns.cjs');
const { MobileCompanion } = require('./mobile.cjs');
const { DockNotifications } = require('./notifications.cjs');
const { hideWindow, showWindow } = require('./window-visibility.cjs');
const { completionNotice } = require('./completion-notice.cjs');
const { limitNotice } = require('./providers/strategies/antigravity-limits.cjs');
const { WorkPower } = require('./power.cjs');
const { SharedHub } = require('./shared.cjs');
const { ContinuedChats } = require('./chat-text.cjs');
const { ToolIntegrations, runProgram } = require('./integrations.cjs');
const { McpCatalog } = require('./mcp-catalog.cjs');
const { known: policyLimits, budgetUnit } = require('./tool-policy.cjs');
const { ManagedDownloads } = require('./managed-downloads.cjs');
const { SkillPacks, claudeSkillProfiles } = require('./skill-packs.cjs');
const { taskGuidance } = require('./task-guidance.cjs');
const { ledgerSummary } = require('./domain.cjs');
const { APP_ID, taskbarIcon, developmentShortcuts } = require('./windows-identity.cjs');
const { SignInStart } = require('./sign-in-start.cjs');
const { CodePanel } = require('./code-panel.cjs');
const { Screenshots, clipboardReader } = require('./screenshots.cjs');
const { endMobileSession } = require('./session-end.cjs');
const { endingAll, RunningNote } = require('./running-work.cjs');
const { Worktrees } = require('./worktrees.cjs');
const { PromptLibrary } = require('./prompt-library.cjs');
const { isLocal } = require('./web-preview.cjs');
const { userDataPath } = require('./user-data.cjs');
const { AccountProfiles, defaultId } = require('./account-profiles.cjs');
const { CredentialSwitch } = require('./credential-switch.cjs');
const { DraftBridge } = require('./draft-bridge.cjs');
const { accountIdForLimit, isDefaultAccountLimit, limitsForProfiles } = require('./account-switching-policy.cjs');
const { readAntigravityModels, groupAntigravityModels } = require('./antigravity-usage.cjs');
const { SubscriptionUsage, usageEnvironment, stopUsageReaders } = require('./subscription-usage.cjs');
const backgroundReaders = require('./usage-background.cjs');
const { buildUsageReaders } = require('./usage-readers.cjs');
const { createTaskAccounts } = require('./task-accounts.cjs');
const { clineRoute } = require('./native-account-route.cjs');
const { consoleFeaturesFor } = require('./providers/index.cjs');
const { CrashReport, diagnose, redact, guardStartup } = require('./crash-report.cjs');
const { loadPage } = require('./page-load.cjs');
const { SLICES, toCollection } = require('./state-protocol.cjs');
const { StateStore, jsonEqual } = require('./state-store.cjs');
const { desktopProjection, phoneProjection, slicesFromLegacy, legacySnapshot, ephemeralFromLegacy } = require('./projections.cjs');
const { ProjectionHistory, StateConnection } = require('./state-sync.cjs');
const { courseFromArgs, profileFromArgs, openCourseConsole } = require('./course-launch.cjs');
const { createDesktopCommands } = require('./desktop-commands.cjs');
const { NO_VALUE } = require('./command-result.cjs');
app.setName('Paddock');
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
const testMode = process.argv.includes('--smoke-test');
// Restart preflight validates an isolated copy without presenting a test window.
const startupCheck = testMode && process.argv.includes('--startup-check');
const testDir = process.argv.find(x => x.startsWith('--data-dir='))?.slice(11);
// Playwright starts Electron with --password-store=basic, which Paddock rejects.
// Linux test runs with an unlocked keyring opt back in to it explicitly.
if (testMode && process.platform === 'linux' && /^(gnome-libsecret|kwallet[56]?)$/.test(process.env.PADDOCK_TEST_PASSWORD_STORE || '')) app.commandLine.appendSwitch('password-store', process.env.PADDOCK_TEST_PASSWORD_STORE);
if (testMode && testDir) app.setPath('userData', testDir);
else app.setPath('userData', userDataPath(app.getPath('appData'), app.getPath('userData')));
// A second launch hands over to the running Paddock; it must not count as a failed start.
const secondInstance = !app.requestSingleInstanceLock() && !testMode;
if (secondInstance) app.quit();
let knowledgeUpkeep, consoleServers, window, tray, vault, sessions, workspace, projects, messageUsage, updates, account, root, settings, ledger, notifications, hub, integrations, mcpCatalog, workbench, cliSetup, skillPacks, turns, mobile, workPower, ssh, screenshots, accounts, draftBridge;
let codePanel, worktrees, prompts, tasks, localModels;
let ownerConsoles, capacityReservations;
let mode = 'dashboard', quitting = false, refreshing = false, lastRefresh = 0, apiBusy = false, subscriptionUsage, usageRefresh, usageRefreshBackground = false, credentialSwitch;
let modeTarget = null, modeTask, modeSequence = 0, transitioning = false;
let dashboardRestore = null;
let trayHidden = false, windowDrag = null, hiddenPlacement = null, windowMaximized = false;
let limits = [], recent = [], accountError = null, capabilities = {}, storageError = null, workspaceError = null, shortcutAvailable = false, signInStart = null;
let pollingSessionEvents = null, startupSkills, consoleRestore, startConsoleRestore;
const crash = new CrashReport(app.getPath('userData'));
const stallProfiler = secondInstance ? null : require('./stall-profiler.cjs').startStallProfiler(crash.root, message => crash.log('INFO', message));
const responsiveness = new (require('./responsiveness.cjs').Responsiveness)({
  log: message => { crash.log('WARN', message); if (message.startsWith('Responsiveness: main-loop ')) void stallProfiler?.stall(); },
  onTick: () => stallProfiler?.tick()
});
app.on('child-process-gone', (_, details) => {
  crash.log('WARN', `Child process gone: type=${details.type} reason=${details.reason} exitCode=${details.exitCode}`);
});
let safeMode = false, windowReady = false, crashing = false, openCodeAvailable = testMode;
const isStudyLaunch = arg => arg.startsWith('--study-course=') || arg.startsWith('--study-subject=');
let pendingStudyArgs = process.argv.filter(arg => isStudyLaunch(arg) || arg.startsWith('--study-data-dir='));
async function openStudyCourse(args) {
  if (!args.some(isStudyLaunch)) return;
  if (!windowReady || !sessions || !settings) { pendingStudyArgs = args; return; }
  await consoleRestore;
  if (quitting) return;
  try {
    const semesterRoot = path.join(process.env.OneDrive || path.join(os.homedir(), 'OneDrive'), 'Dokumentumok', '2026_27_1');
    const course = courseFromArgs(args, semesterRoot);
    if (!course) throw new Error('The course could not be found.');
    const item = await openCourseConsole(course, { sessions, defaults: settings.consoleDefaults,
      permissions: settings.agentPermissions, dataDirectory: profileFromArgs(args) });
    await setMode('dashboard');
    window.webContents.send('dock:select', { id: item.id, textSize: 'largest' });
  } catch (error) {
    crash.log('ERROR', `Study course: ${error?.message || error}`);
    if (window && !window.isDestroyed()) void dialog.showMessageBox(window, { type: 'error', title: 'Course console', message: 'Paddock could not open the course console.', detail: String(error?.message || error) });
  }
}
async function startupStep(name, fn, options = {}) {
  if (crashing) throw new Error('Startup stopped.');
  const before = crash.notices.length;
  const result = await crash.startupStep(name, () => responsiveness.time(name, fn), { ...options, safeMode });
  if (crashing) throw new Error('Startup stopped.');
  if (windowReady && crash.notices.length > before) { try { publish(); } catch {} }
  return result;
}
function restart(safe, immediate = false) {
  const args = process.argv.slice(1).filter(arg => !['--safe-mode', '--in-tray'].includes(arg) && !isStudyLaunch(arg) && !arg.startsWith('--study-data-dir='));
  if (safe) args.push('--safe-mode');
  app.relaunch({ args }); quitting = true;
  if (immediate) app.exit(1); else app.quit();
}
async function startupCrash(error) {
  if (crashing) return;
  crashing = true;
  crash.log('ERROR', `${crash.step}: ${error?.stack || error}`);
  let report;
  try { report = crash.report(error, { version: app.getVersion(), electron: process.versions.electron, node: process.versions.node, install: app.getAppPath() }); }
  catch { if (!startupCheck) dialog.showErrorBox("Paddock couldn't start", 'Paddock could not save a crash report. Check access to its data folder.'); app.exit(1); return; }
  if (startupCheck) { app.exit(1); return; }
  const detail = `${redact(error?.message || error, crash.home).replace(/[\r\n]+/g, ' ').slice(0, 500)}\nA report was saved to ${report.folder}.`;
  while (true) {
    const { response } = await dialog.showMessageBox({ type: 'error', title: "Paddock couldn't start", message: report.summary, detail, buttons: ['Diagnose with AI', 'Start in safe mode', 'Open report folder', 'Quit'], defaultId: 0, cancelId: 3, noLink: true });
    if (response === 0) {
      try { await diagnose(report.folder, { root: crash.root, dialog, shell }); }
      catch (failure) { crash.log('ERROR', `diagnosis: ${failure?.stack || failure}`); await dialog.showMessageBox({ type: 'error', message: 'The AI agent could not be opened.', detail: 'Open the report folder to view the report.', buttons: ['OK'] }); }
    } else if (response === 1) { restart(true, true); return; }
    else if (response === 2) { await shell.openPath(report.folder); }
    else { app.exit(1); return; }
  }
}
function unexpected(error) {
  if (!windowReady) { void startupCrash(error); return; }
  crash.log('ERROR', `background work: ${error?.stack || error}`);
  const message = 'A background task failed. Details are in the log.';
  if (!crash.notices.includes(message)) crash.notices.push(message);
  try { publish(); } catch {}
}
process.on('uncaughtException', unexpected);
process.on('unhandledRejection', unexpected);
const codexAccounts = new Map();
const recentReader = new RecentCodex();
const entryFile = path.join(__dirname, '..', 'dist', 'index.html');
const entryUrl = pathToFileURL(entryFile).href;
const projectsFolder = path.join(os.homedir(), 'Projects');
const defaultFolder = fs.existsSync(projectsFolder) && fs.statSync(projectsFolder).isDirectory() ? projectsFolder : os.homedir();
// Without a Projects folder, setup offers to create one: a console should not start in the whole home folder.
const newFolder = () => settings && !settings.setupComplete && settings.consoleDefaults.cwd === os.homedir() && !fs.existsSync(projectsFolder) ? projectsFolder : '';
// State store (protocol 2). Until each service writes its own slice, main reads
// the services and writes every slice through that slice's single writer handle;
// the desktop snapshot is then rebuilt from the store. See docs/state-protocol.md.
const stateStore = new StateStore({ policy: testMode ? 'throw' : 'strip',
  onSecret: (slice, paths) => crash.log('WARN', `State slice ${slice} dropped private fields: ${paths.slice(0, 5).join(', ')}`) });
const stateWriters = Object.fromEntries(Object.entries(SLICES).filter(([slice]) => slice !== 'alerts').map(([slice, { writer }]) => [slice, stateStore.claim(slice, writer)]));
const desktopState = desktopProjection(stateStore), phoneState = phoneProjection(stateStore);
// Protocol 2 is on by default. It turns off with the stateSyncV2 setting set to
// false or PADDOCK_STATE_V2=0; --state-v2 or PADDOCK_STATE_V2=1 force it on.
// The switch controls phone compatibility; the desktop always uses protocol 2.
const desktopHistory = new ProjectionHistory(desktopState), phoneHistory = new ProjectionHistory(phoneState);
const stateV2Off = process.env.PADDOCK_STATE_V2 === '0';
const stateV2Flag = !stateV2Off && (process.argv.includes('--state-v2') || process.env.PADDOCK_STATE_V2 === '1');
const stateV2Enabled = () => !stateV2Off && (stateV2Flag || settings?.stateSyncV2 !== false);
let desktopV2 = null;
const taskVerifiedAt = new Map();
function verifyTasks(repo = null) {
  const key = repo || '*', now = Date.now();
  if (!tasks || now - (taskVerifiedAt.get(key) || 0) < 30000) return;
  taskVerifiedAt.set(key, now); void tasks.verifyRepository(repo);
}
function endDesktopV2() { const connection = desktopV2; desktopV2 = null; connection?.dispose(); }
const stateFailures = new Set();
function stateFailure(slice, error) {
  const message = `State slice ${slice}: ${error?.message || error}`;
  if (testMode) throw new Error(message);
  if (!stateFailures.has(message)) { stateFailures.add(message); crash.log('ERROR', message); }
}
function syncState(includeTasks = false) {
  const raw = serviceSnapshot(includeTasks);
  const values = slicesFromLegacy(raw, stateFailure);
  if (tasks) delete values.tasks;
  stateStore.transaction(() => {
    for (const [slice, value] of Object.entries(values)) {
      try { stateWriters[slice].set(value); } catch (error) { stateFailure(slice, error); }
    }
  });
  stateStore.commit();
  return raw;
}
function snapshot() {
  const raw = syncState(true);
  const built = legacySnapshot(desktopState.state(), ephemeralFromLegacy(raw));
  // Parity check for the legacy adapter: tests fail if the store changes what the renderer sees.
  if (testMode && !jsonEqual(built, raw)) {
    const fields = Object.keys(raw).filter(key => !jsonEqual(built[key], raw[key]));
    throw new Error(`Legacy snapshot differs from the services: ${fields.join(', ')}`);
  }
  return built;
}
function usageHistorySnapshot() {
  const entries = ledger || [];
  const messages = [...(messageUsage?.items || []), ...apiMessages(entries)].sort((a, b) => b.at - a.at).slice(0, 200);
  return { recent, messages, ledger: entries, summary: ledgerSummary(entries) };
}
function publishUsageHistory(includeSessions = false) {
  stateStore.transaction(() => {
    try { stateWriters.usageHistory.set(usageHistorySnapshot()); }
    catch (error) { stateFailure('usageHistory', error); }
    if (includeSessions) {
      try { stateWriters.sessions.set(toCollection(sessions.list())); }
      catch (error) { stateFailure('sessions', error); }
    }
  });
  stateStore.commit();
}
function serviceSnapshot(includeTasks) {
  return { platform: process.platform, mode, transitioning, trayHidden, sessions: sessions?.list() || [], codePanels: sessions?.codePanels() || [], queues: {}, prompts: prompts?.list() || [], codeRevision: codePanel?.revision || 0, limits, accounts: accounts?.allChoices() || [], accountProviders: accounts?.providers() || [], accountError, refreshing, lastRefresh, agents: (cliSetup?.snapshot() || []).map(agent => ({ ...(agent.id === 'opencode' && !openCodeAvailable ? { ...agent, installed: false } : agent), consoleFeatures: consoleFeaturesFor(agent.id) })), agentSetupBusy: !!cliSetup?.running, skills: skillPacks?.snapshot() || { packs: [], busy: false },
    usageAccounts: usageAccounts(), usageChecks: subscriptionUsage?.snapshot() || [], delegations: workbench?.delegation?.snapshot() || [],
    ...(includeTasks && { tasks: tasks?.snapshot() || [] }),
    sshHosts: ssh?.list() || [], capabilities, projects: projects?.list({ pictures: true }) || [], mobile: mobile?.snapshot(), workbench: workbench?.snapshot(), vault: { available: vault?.available() || false, entries: vault?.list() || [] },
    ...usageHistorySnapshot(), shared: hub?.snapshot(), updates: updates?.snapshot(), grid: sessions?.grid || settings?.grid, settings, storageError, workspaceError, shortcutAvailable, startsWithWindows: signInStart?.on ?? null, safeMode, startupNotices: crash.notices,
    integrations: integrations?.snapshot(hub?.config.connections || [], vault?.list() || []), toolCatalog: mcpCatalog?.snapshot(hub?.config.connections || []) || [],
    toolLimits: Object.fromEntries((hub?.config.connections || []).map(x => [x.id, { models: policyLimits[x.id]?.models?.order || [], unit: budgetUnit(x.id) }])), localModel: localModels?.summary(), newFolder: newFolder(), version: app.getVersion(), screenshot: screenshots?.snapshot() || null };
}
// Tools set to Ask me first: the user approves each call. Tests always deny.
async function confirmToolCall({ connection, tool, args }) {
  if (testMode || !window) return false;
  if (!window.isVisible()) window.show();
  const preview = JSON.stringify(args, null, 1);
  const { response } = await dialog.showMessageBox(window, { type: 'question', buttons: ['Allow once', 'Deny'], defaultId: 1, cancelId: 1, noLink: true, title: 'Allow tool call?', message: `An agent wants to use ${connection}: ${tool}`, detail: preview.length > 1500 ? preview.slice(0, 1500) + '…' : preview });
  return response === 0;
}
function publish() { syncState(); }
function updatePower() { workPower?.update({ enabled: settings?.keepAwakeWhileWorking === true, sessions: sessions?.list() || [], apiBusy: apiBusy || workbench?.running() === true }); }
function persistSettings(next) { atomicJson(path.join(root, 'settings.json'), next); settings = next; updatePower(); }
function revealWindow() {
  if (startupCheck) return;
  if (!window || window.isDestroyed()) return;
  const placement = hiddenPlacement;
  trayHidden = false; hiddenPlacement = null;
  showWindow(window, placement, windowMaximized);
  publish();
}
function hideToTray() {
  if (!tray) { window.minimize(); return; }
  if (trayHidden) return;
  ++modeSequence; modeTarget = null; modeTask = null; transitioning = false; windowDrag = null;
  trayHidden = true; hiddenPlacement = hideWindow(window, windowMaximized); publish();
}
function dragWindow(action, point) {
  if (!['start', 'move', 'end'].includes(action)) throw new Error('Invalid window action.');
  if (action === 'end') { windowDrag = null; publish(); return; }
  if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y) || Math.abs(point.x) > 100000 || Math.abs(point.y) > 100000) throw new Error('Invalid window position.');
  if (action === 'start') {
    ++modeSequence; modeTarget = null; modeTask = null; transitioning = false;
    const before = window.getBounds();
    if (window.isFullScreen() || window.isMaximized()) {
      const area = screen.getDisplayMatching(before).workArea;
      const width = Math.min(1240, area.width - 40), height = Math.min(840, area.height - 40);
      window.setFullScreen(false); window.unmaximize();
      window.setBounds({ x: Math.round(point.x - Math.max(0, Math.min(1, (point.x - before.x) / before.width)) * width), y: Math.round(point.y - 22), width, height });
      mode = 'dashboard';
    }
    windowDrag = { point, bounds: window.getBounds() }; publish();
  } else if (windowDrag) {
    window.setPosition(Math.round(windowDrag.bounds.x + point.x - windowDrag.point.x), Math.round(windowDrag.bounds.y + point.y - windowDrag.point.y));
  }
}
function setMode(next) {
  if (startupCheck) return Promise.resolve();
  if (!window || window.isDestroyed() || quitting || !['dashboard', 'fullscreen'].includes(next)) return Promise.resolve();
  if (modeTarget === next) return modeTask;
  if (!modeTarget && mode === next && window.isFullScreen() === (next === 'fullscreen')) { revealWindow(); return Promise.resolve(); }
  hiddenPlacement = null;
  const sequence = ++modeSequence;
  modeTarget = next;
  modeTask = moveWindow(next, sequence).finally(() => {
    if (sequence !== modeSequence) return;
    transitioning = false; modeTarget = null; modeTask = null; publish();
  });
  return modeTask;
}
// macOS animates full screen changes, and setBounds is ignored until they finish.
function fullScreen(on) {
  if (window.isFullScreen() === on) return Promise.resolve();
  // Report the change as unfinished until the native animation ends.
  if (!transitioning) { transitioning = true; publish(); }
  return new Promise(resolve => {
    const event = on ? 'enter-full-screen' : 'leave-full-screen';
    const done = () => { clearTimeout(timer); window.off(event, done); resolve(); };
    const timer = setTimeout(done, 2000);
    window.on(event, done);
    window.setFullScreen(on);
  });
}
async function moveWindow(next, sequence) {
  const current = () => sequence === modeSequence && !quitting && window && !window.isDestroyed();
  const start = window.getBounds(), display = screen.getDisplayMatching(start), area = display.workArea;
  if (mode === 'dashboard' && next !== 'dashboard' && !window.isFullScreen()) {
    dashboardRestore = { bounds: window.getNormalBounds(), maximized: window.isMaximized() };
  }
  const width = Math.min(1240, area.width - 40), height = Math.min(840, area.height - 40);
  const restore = dashboardRestore?.bounds || (mode === 'dashboard' ? start : null);
  const restoreArea = restore ? screen.getDisplayMatching(restore).workArea : area;
  const restored = restore && {
    width: Math.min(restore.width, restoreArea.width), height: Math.min(restore.height, restoreArea.height),
    x: Math.max(restoreArea.x, Math.min(restore.x, restoreArea.x + restoreArea.width - Math.min(restore.width, restoreArea.width))),
    y: Math.max(restoreArea.y, Math.min(restore.y, restoreArea.y + restoreArea.height - Math.min(restore.height, restoreArea.height)))
  };
  const target = next === 'fullscreen' ? display.bounds
    : restored || { x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + (area.height - height) / 2), width, height };
  const changed = next !== mode || Object.keys(target).some(key => start[key] !== target[key]);
  const animation = systemPreferences.getAnimationSettings();
  const animate = changed && window.isVisible() && !window.isMinimized() && animation.shouldRenderRichAnimation && !animation.prefersReducedMotion;
  if (!changed) { revealWindow(); return; }
  if (animate) {
    transitioning = true; publish();
    await new Promise(resolve => setTimeout(resolve, 80));
    if (!current()) return;
  }
  window.setResizable(true);
  if (window.isFullScreen() && next !== 'fullscreen') { await fullScreen(false); if (!current()) return; window.setBounds(start); }
  if (window.isMaximized()) { window.unmaximize(); window.setBounds(start); }
  if (window.isMinimized()) window.restore();
  window.setSkipTaskbar(false);
  mode = next; publish();
  // Fullscreen uses one native resize under the fade, so terminal text does not stretch.
  if (animate && next !== 'fullscreen') {
    const began = performance.now();
    while (current()) {
      const frameBegan = performance.now();
      const progress = Math.min(1, (frameBegan - began) / 260);
      const eased = 1 - Math.pow(1 - progress, 3);
      window.setBounds(Object.fromEntries(Object.keys(target).map(key => [key, Math.round(start[key] + (target[key] - start[key]) * eased)])));
      if (progress === 1) break;
      await new Promise(resolve => setTimeout(resolve, Math.max(1, 16 - (performance.now() - frameBegan))));
    }
    if (!current()) return;
  }
  window.setBounds(target);
  if (next === 'fullscreen') { await fullScreen(true); if (!current()) return; }
  if (next === 'dashboard' && dashboardRestore?.maximized) window.maximize();
  window.setMinimumSize(720, 520);
  window.setResizable(true);
  window.setAlwaysOnTop(false);
  revealWindow();
}
function usageAccounts() {
  const installed = new Set((cliSetup?.snapshot() || []).filter(agent => agent.installed).map(agent => agent.id));
  const choices = (accounts?.allChoices() || []).filter(choice => choice.profile || installed.has(choice.provider) || limits.some(value => limitAccountId(value) === choice.id));
  for (const value of limits) {
    if (value.provider === 'opencode' && !safeMode && !(cliSetup?.snapshot() || []).some(agent => agent.id === 'opencode' && agent.installed)) continue;
    const id = limitAccountId(value);
    if (isDefaultAccountLimit(value) && !choices.some(choice => choice.id === id)) choices.push({ id, provider: value.provider, label: value.name || value.provider });
  }
  const checks = subscriptionUsage?.snapshot() || [];
  const known = choice => limits.some(value => limitAccountId(value) === choice.id && value.windows?.length)
    || checks.some(check => check.accountId === choice.id && check.observedAt)
    || !!choice.loginCompletedAt;
  const active = choice => sessions?.list().some(item => item.alive && (item.accountId || `${item.provider}:default`) === choice.id);
  return choices.map(choice => ({ ...choice, hasUsage: choice.provider === 'opencode' || !!known(choice), inUse: !!active(choice) }))
    .sort((a, b) => Number(b.hasUsage) - Number(a.hasUsage) || Number(b.inUse) - Number(a.inUse));
}
let limitsWrite = Promise.resolve();
function persistLimits() {
  const values = limits;
  limitsWrite = limitsWrite.then(() => atomicJsonAsync(path.join(root, 'limits.json'), values)).catch(error => {
    storageError = error.message;
    if (!quitting) publish();
  });
}
function saveUsage(account, values) {
  limits = [...limits.filter(item => limitAccountId(item) !== account.id), ...values];
  persistLimits();
  publish(); mobile?.scheduleState();
}
let lastUsageStart = 0, usageChangeTimer = null;
function runUsageChecks() {
  if (Date.now() - lastUsageStart < 120000) return;
  lastUsageStart = Date.now();
  void startupStep('Usage checks', () => refreshLimits({ background: true }), { optional: true }).catch(() => {});
}
function refreshLimits({ background = false } = {}) {
  if (testMode || safeMode || !subscriptionUsage) return Promise.resolve();
  if (usageRefresh) return !background && usageRefreshBackground ? usageRefresh.then(() => refreshLimits()) : usageRefresh;
  usageRefreshBackground = background;
  refreshing = true; publish();
  usageRefresh = subscriptionUsage.refresh(usageAccounts(), { background }).then(checks => {
    accountError = checks.find(check => check.accountId === defaultId('codex'))?.message || null;
    if (checks.some(check => check.status === 'current')) lastRefresh = Date.now();
  }).finally(() => { refreshing = false; usageRefresh = null; publish(); mobile?.scheduleState(); });
  return usageRefresh;
}
function usageSnapshot() {
  const choices = usageAccounts(), checks = subscriptionUsage?.snapshot() || [];
  // Same rule as the desktop Usage page: set-up subscriptions only, unless hidden.
  const hidden = new Set(settings.usageHidden || []), shown = new Set(settings.usageShown || []);
  const visible = (id, used) => !hidden.has(id) && (used || shown.has(id) || limits.some(item => limitAccountId(item) === id));
  return {
    limits: limits.filter(item => item.provider !== 'opencode' || choices.some(choice => choice.id === limitAccountId(item))).map(item => ({ ...item, accountLabel: choices.find(choice => choice.id === limitAccountId(item))?.label || item.name, usageCheck: checks.find(check => check.accountId === limitAccountId(item)), visible: !hidden.has(limitAccountId(item)) })),
    accounts: choices.map(choice => ({ ...choice, usageCheck: checks.find(check => check.accountId === choice.id), visible: visible(choice.id, !!(choice.hasUsage || choice.inUse)) })),
    usageChecks: checks, refreshing, summary: ledgerSummary(ledger || []),
  };
}
function getCodexAccount(id = defaultId('codex')) {
  if (codexAccounts.has(id)) return codexAccounts.get(id);
  const profile = accounts.getAccount(id, 'codex');
  const env = accounts.environment(id, 'codex', { baseEnv: process.env });
  for (const key of Object.keys(env)) if (/^(?:OPENAI_API_KEY|CODEX_API_KEY|CODEX_ACCESS_TOKEN|ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|CLAUDE_CODE_OAUTH_TOKEN|GOOGLE_API_KEY|GEMINI_API_KEY)$/i.test(key) || key.toLowerCase() === 'electron_run_as_node') delete env[key];
  const reader = new CodexAccount(values => {
    limits = [...limits.filter(item => (item.accountId || (item.provider === 'codex' ? defaultId('codex') : item.accountId)) !== id), ...values];
    persistLimits();
    publish();
  }, { env, accountId: id, sqliteHome: profile.profile ? path.join(profile.configDir, 'sqlite') : null });
  codexAccounts.set(id, reader);
  if (id === defaultId('codex')) account = reader;
  return reader;
}
const limitAccountId = accountIdForLimit;
async function quit() {
  const active = sessions.list().filter(x => x.alive).length;
  if (active && !testMode) {
    const result = await dialog.showMessageBox(window, { type: 'question', buttons: ['Keep running', 'End consoles and quit'], defaultId: 0, cancelId: 0, message: `End ${active} open console${active === 1 ? '' : 's'} and quit?`, detail: endingAll(sessions.list(), 'This stops when you quit.', settings.restoreConsoles ? 'Your panels will reopen next time.' : 'Close the window to keep your sessions running in the system tray.') });
    if (result.response !== 1) return;
  }
  localModels?.server?.leave();
  quitting = true; app.quit();
}
app.whenReady().then(() => guardStartup(async () => {
  if (secondInstance) return;
  await stallProfiler?.ready;
  crash.step = 'preparing the data folder';
  safeMode = crash.begin(process.argv.includes('--safe-mode'));
  // The frameless UI supplies its own controls. Electron's default menu would
  // otherwise take editor keys such as Ctrl+W, Ctrl+R and Ctrl+A from terminals.
  Menu.setApplicationMenu(null);
  if (process.platform === 'darwin') {
    // macOS routes ⌘C, ⌘V and ⌘Q through the menu bar. Keep only those roles,
    // so terminal keys such as Ctrl+W still reach the consoles.
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: 'Paddock', submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { type: 'separator' }, { label: 'Quit Paddock', accelerator: 'Command+Q', click: () => quit() }] },
      { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] }
    ]));
  }
  // Apps opened from the Dock or a desktop launcher get a minimal PATH.
  if (process.platform !== 'win32' && !testMode) await startupStep('Finding installed programs', () => { process.env.PATH = loginPath(); }, { optional: true });
  await startupStep('preparing the data folder', () => { root = app.getPath('userData'); fs.mkdirSync(root, { recursive: true }); root = require('./platform.cjs').realRoot(root); });
  crash.step = 'loading saved data'; crash.log('INFO', crash.step);
  // A newly signed-in Claude profile gets the skill packs the other agents have.
  accounts = new AccountProfiles(root, { isHidden: id => (settings.usageHidden || []).includes(id), onLoginCompleted: () => { skillPacks?.refresh().then(() => skillPacks.syncProfiles()).then(publish, error => crash.log('WARN', `Skill sync: ${error.message}`)); } });
  // CLIs with one fixed system credential (Antigravity) switch accounts instead of separating folders.
  // Consoles, running task workers and reviews, by account.
  const accountsInUse = (provider, except = null) => [
    ...[...(sessions?.items.values() || []), ...(sessions?.pendingStages?.values() || [])].filter(item => item.alive && item.provider === provider && item.id !== except).map(item => item.accountId || `${provider}:default`),
    ...accountsOfTasks(provider)];
  const accountsOfTasks = provider => [
    ...[...(tasks?.jobs.values() || [])].filter(job => require('./task-plan.cjs').ACTIVE.has(job.state)).flatMap(job => [job.implementer, job.reviewer, job.planner]).filter(step => step?.provider === provider).map(step => step.accountId),
    ...[...(workbench?.delegation?.jobs?.values?.() || [])].filter(job => job.state === 'running' && job.reviewer?.provider === provider).map(job => job.reviewer.accountId)];
  credentialSwitch = new CredentialSwitch(root, { safeStorage, inUse: accountsInUse,
    providers: Object.fromEntries(require('./provider-account-capabilities.cjs').listAccountProviders().filter(item => item.switch).map(item => [item.id, { target: item.switch.target, name: item.name }])) });
  worktrees = new Worktrees(root);
  prompts = new PromptLibrary(root);
  draftBridge = new DraftBridge(); await startupStep('Draft bridge', () => draftBridge.start(), { optional: true });
  const runtime = runtimeFiles({ isPackaged: app.isPackaged, resourcesPath: process.resourcesPath, findProgram });
  cliSetup = new CliSetup(root, runtime, { testMode, deferDetection: safeMode, onChange: publish, onDetectError: (agent, error) => {
    crash.log('ERROR', `${agent.name} check: ${error?.stack || error}`);
    const message = `${agent.name} check failed, so ${agent.name} is hidden for now. Details are in the log.`;
    if (!crash.notices.includes(message)) crash.notices.push(message);
    if (windowReady) publish();
  } });
  cliSetup.updates = new CliUpdates(cliSetup, { testMode, onChange: publish, getSettings: () => settings, persistSettings,
    // Codex usage readers keep codex.exe open; they restart when next needed.
    beforeUpdate: id => { if (id === 'codex') for (const reader of codexAccounts.values()) reader.stop(); },
    // Usage checks skip a CLI while it updates; read it again as soon as it is back.
    afterUpdate: id => { void subscriptionUsage?.refresh(usageAccounts().filter(account => account.provider === id), { force: true }); },
    isRunning: id => accountsInUse(id).length > 0 });
  if (!safeMode && !testMode) {
    cliSetup.removeRetired();
    await startupStep('Agent updates', () => cliSetup.updates.recover(), { optional: true });
    cliSetup.updates.start();
  }
  let claude = null;
  await startupStep('Claude Code check', () => { claude = findClaude(); }, { optional: true });
  const usageDirectory = path.join(root, 'usage-reader'); fs.mkdirSync(usageDirectory, { recursive: true });
  subscriptionUsage = new SubscriptionUsage({
    readers: buildUsageReaders({
      impl: backgroundReaders, executable: id => cliSetup.executable(id), accounts, usageDirectory, credentialSwitch, isUpdating: id => !!cliSetup.updates?.busy.has(id), leftovers: require('./usage-leftovers.cjs'),
      getOpenCodeKey: () => { const entry = vault.list().find(item => item.id.toLowerCase() === 'opencode' || item.label.toLowerCase() === 'opencode'); return entry ? vault.get(entry.id) : null; },
      codex: async choice => {
        const reader = getCodexAccount(choice.id), readings = await reader.refresh();
        // The native account catalog is filtered by this profile, unlike global
        // marketing/model lists. A failed discovery leaves models unknown.
        let models = [];
        try { models = (await reader.models()).map(model => ({ ...model, available: true, source: 'native account model/list' })); } catch {}
        return readings.map(row => ({ ...row, models }));
      },
    }),
    onReading: saveUsage, onChange: () => { clearTimeout(usageChangeTimer); usageChangeTimer = setTimeout(() => { publish(); mobile?.scheduleState(); }, 250); },
  });
  capabilities = { codex: false, claude: !!claude, claudeLocation: claude?.label, node: !!runtime.node, shell: true };
  await startupStep('Codex check', () => { capabilities.codex = !!nativeCodex(); }, { optional: true });
  await startupStep('Git check', () => { capabilities.git = !!findGit(); }, { optional: true });
  const savedSettings = readJson(path.join(root, 'settings.json'), {});
  settings = initialSettings(savedSettings, defaultFolder, capabilities);
  const skillsHome = (!startupCheck && process.env.PADDOCK_SKILLS_HOME) || (testMode ? path.join(root, 'test-skills-home') : os.homedir());
  skillPacks = new SkillPacks(root, { home: skillsHome, deferScan: true, getAgents: () => cliSetup.snapshot(), getPreferences: () => settings.skillAuto || {}, getProfiles: () => claudeSkillProfiles(accounts), downloads: new ManagedDownloads(root), onChange: publish });
  ledger = readJson(path.join(root, 'ledger.json'), []);
  messageUsage = new MessageUsage(root);
  updates = new Updates(root, app.getVersion(), { onChange: publish });
  if (!safeMode && !testMode) updates.start();
  vault = new Vault(path.join(root, 'vault.json'), safeStorage);
  integrations = new ToolIntegrations(root, runtime, { onChange: publish });
  mcpCatalog = new McpCatalog(root, runtime, { run: runProgram, downloads: new ManagedDownloads(root), onChange: publish });
  workbench = new Workbench(root, runtime, require('electron'), { testMode, onChange: publish, getSessions: () => sessions, getProject: () => settings.consoleDefaults.cwd, getWindow: () => window, getHub: () => hub, getAgents: () => cliSetup.snapshot(), getTasks: () => tasks, getSettings: () => settings,
    refreshUsage: refreshLimits, readSkill: args => skillPacks.inBackground('readGuide', args),
    onLocalEntry: entry => {
      ledger = [entry, ...ledger];
      try { atomicJson(path.join(root, 'ledger.json'), ledger); }
      catch { storageError = 'Latest local usage is only in memory. Export it before quitting.'; }
      publish();
    }
  });
  projects = new Projects(root); projects.on('changed', publish); workbench.projects = projects;
  const taskAccounts = createTaskAccounts({
    getWorkers: () => tasks?.candidates() || [],
    usageAccounts,
    getUsageCheck: accountId => subscriptionUsage?.snapshot().find(check => check.accountId === accountId),
    getLimits: () => limits,
    limitAccountId,
    reviewers: REVIEWERS,
    executable: provider => cliSetup.executable(provider, { cached: true }),
    choices: provider => accounts.choices(provider),
    getAccount: id => accounts.get(id),
    namedProfiles: provider => accounts.provider(provider)?.namedProfiles === true,
    hasCredentials: (id, provider) => accounts.hasCredentials(id, provider),
    environment: (id, provider) => accounts.environment(id, provider, { baseEnv: process.env }),
    usageEnvironment,
    credentialSwitch,
    clineRoute,
    updateSettled: provider => cliSetup.updates.settled(provider)
  });
  workbench.delegation = new Delegation(root, { ...taskAccounts, testMode, getSettings: () => settings,
    openPanel: job => sessions?.createReviewPanel(job), panelOpen: id => sessions?.items.get(id)?.kind === 'review' });
  workbench.delegation.on('changed', publish);
  ownerConsoles = new OwnerConsoles(root);
  ownerConsoles.on('persistence-error', () => { storageError = 'Console protection could not be saved.'; publish(); });
  // One scheduler admits every execution path: tasks, subtasks, checks, reviews
  // and local assist (electron/scheduler.cjs).
  capacityReservations = new CapacityReservations(ownerConsoles, { root, getSettings: () => settings,
    workers: () => registryFromRouting({ routing: settings.routing, candidates: testMode ? [] : taskAccounts.candidates() }),
    active: () => [...(sessions?.items.values() || [])]
    .filter(item => item.alive && item.state === 'active' && !item.remote && !item.kind && !item.taskId)
    .map(item => ({ projectId: item.projectId || null, quotaGroupId: ownerConsoles.records.get(item.consoleKey)?.quotaGroupId || item.accountId || `${item.provider}:default`,
      local: ownerConsoles.records.get(item.consoleKey)?.local === true, owner: ownerConsoles.records.get(item.consoleKey)?.ownerTurn === true })) });
  workbench.delegation.admission = capacityReservations;
  workbench.localAssist.admission = capacityReservations;
  localModels = workbench.localModels = new StrataReadiness({ getProfiles: () => hub?.config.profiles || [], saveProfile: profile => hub.saveProfile(profile), onChange: publish,
    server: testMode ? null : new StrataServer({ file: path.join(root, 'local-server.json'), chosen: () => settings.localMemory, onChange: publish, log: message => crash.log('WARN', message) }),
    onProblem: message => workbench.alerts.send({ title: 'Local model', message, kind: 'error' }) });
  tasks = responsiveness.time('Task service setup', () => new TaskLoop(root, { ...taskAccounts, deferLoad: !startupCheck, getLeadUsage: job => require('./workflow-usage.cjs').leadUsage(job, messageUsage.items), admission: capacityReservations, getSettings: () => settings, getProfiles: () => hub?.config.profiles || [],
    grantWorkerTools: (job, running) => {
      if (!hub?.port || !runtime.node || !projects.get(job.projectId)) return null;
      prepareAntigravityWorkerMcp(job.workFolder, runtime);
      return hub.grantWorker(job, running);
    },
    candidates: () => {
    if (testMode) return [];
    const choices = taskAccounts.candidates(), executable = cliSetup.executable('opencode', { cached: true });
    if (openCodeAvailable && executable && openCodeSignedIn({ executable })) {
      const reading = limits.filter(row => limitAccountId(row) === 'opencode:default').sort((a, b) => b.observedAt - a.observedAt)[0];
      choices.push({ id: 'opencode:default', provider: 'opencode', label: 'OpenCode', executable,
        models: require('./routing-models.cjs').modelsFromReading(reading), signedIn: taskAccounts.usageSignIn('opencode:default') });
    }
    choices.push(...strataTaskCandidates(executable, hub?.config.profiles || [], localModels.snapshot()));
    return choices;
  },
    getInstructions: async (job, phase) => {
      const parent = tasks?.jobs.get(job.parentId), projectId = job.projectId || parent?.projectId;
      const knowledge = workbench.knowledgeAccess.brief({ ...job, documentationRole: phase?.role, projectId });
      const skills = phase?.small ? '' : await skillPacks.inBackground('guidance', { role: phase?.role || 'builder', knowledgeEnabled: workbench.knowledgeAccess.enabled(projectId) });
      return taskGuidance(hub?.config, job, parent, projects.brief(projectId), { ...phase, skills }) + (knowledge ? '\n\n' + knowledge : '');
    },
    environment: (id, provider) => id === 'opencode:strata' ? usageEnvironment(Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.toLowerCase().startsWith('paddock_')))) : taskAccounts.environment(id, provider),
    repositories: () => {
      const folders = projects.list().flatMap(project => project.folders.map(folder => ({ path: folder.path, label: `${project.name}${folder.label ? ` / ${folder.label}` : ''}: ${folder.path}` })));
      for (const session of sessions?.items.values() || []) if (session.alive && !session.remote && !session.kind && session.cwd) folders.push({ path: session.cwd, label: `${session.name}: ${session.cwd}` });
      return folders.filter((folder, index) => folders.findIndex(other => process.platform === 'win32' ? other.path.toLowerCase() === folder.path.toLowerCase() : other.path === folder.path) === index);
    },
  }));
  // The tasks slice is written by TaskLoop's events, not by the publish-time sync.
  const writeTasks = () => { try { stateWriters.tasks.set(toCollection(tasks.snapshot())); } catch (error) { stateFailure('tasks', error); } };
  writeTasks();
  knowledgeUpkeep = new KnowledgeUpkeep({ access: workbench.knowledgeAccess, queue: new KnowledgeQueue(root), getSettings: () => settings, getProjects: () => projects, getJobs: () => [...tasks.jobs.values()],
    runTurn: args => tasks.documentationTurn(args), selectWorker: options => require('./documentation-routing.cjs').selectDocumentationWorker(tasks, options), canRun: worker => tasks.documentationEligibility(worker), onChange: publish });
  tasks.documentation = knowledgeUpkeep; workbench.knowledgeAccess.upkeep = knowledgeUpkeep;
  tasks.on('changed', () => { if (!tasks.loading) { writeTasks(); publish(); } });
  tasks.on('completed', item => workbench.alerts.send(item));
  let taskStorageError = null;
  tasks.on('storage-error', ({ error }) => {
    if (error) {
      storageError = taskStorageError = error;
      publish();
    } else if (taskStorageError) {
      // Publish only when a shown task storage error clears, not after every successful save.
      if (storageError === taskStorageError) storageError = null;
      taskStorageError = null;
      publish();
    }
  });
  // Re-verify tasks when a project's folders change and on window focus,
  // at most every 30 s per repository.
  let projectFolders = new Set(projects.list().flatMap(project => project.folders.map(folder => folder.path)));
  projects.on('changed', () => {
    const next = new Set(projects.list().flatMap(project => project.folders.map(folder => folder.path)));
    for (const folder of next) if (!projectFolders.has(folder)) verifyTasks(folder);
    for (const folder of projectFolders) if (!next.has(folder)) verifyTasks(folder);
    projectFolders = next;
  });
  hub = responsiveness.time('Shared tools setup', () => new SharedHub(root, vault, { integrations, workbench, skills: () => skillPacks.snapshot().packs,
    readSkill: args => skillPacks.readGuide(args),
    knowledgeEnabled: projectId => projectId ? workbench.knowledgeAccess.enabled(projectId) : ['read', 'automatic'].includes(settings.knowledgeMode),
    confirm: confirmToolCall, isLaunchCurrent: owner => {
    const item = sessions?.items.get(owner?.sessionId);
    return !!item?.alive && !item.switching && item.launchId === owner.launchId;
  } })); await startupStep('Shared tools', () => hub.start(), { optional: true });
  ssh = new SshHosts(root);
  const modelChoices = async (provider, accountId = defaultId(provider)) => {
    if (provider === 'codex') return getCodexAccount(accountId).models();
    if (provider === 'claude') return backgroundReaders.readClaudeModels({ executable: cliSetup.executable('claude'), cwd: usageDirectory,
      env: accounts.environment(accountId, 'claude', { baseEnv: process.env }) });
    // Its list belongs to the account that is signed in at the moment.
    if (provider === 'antigravity') return groupAntigravityModels(await readAntigravityModels({ executable: cliSetup.executable('antigravity'), cwd: usageDirectory,
      env: accounts.environment(accountId, 'antigravity', { baseEnv: process.env }) }));
    return [];
  };
  sessions = new Sessions(root, { ssh, hub, claude, runtime, cliSetup, projects, accounts, credentialSwitch, draftBridge, grid: settings.grid, codexScrollback: () => settings.codexScrollback !== false,
    getModels: modelChoices, beforeCreate: raw => raw?.model === STRATA_MODEL ? localModels.mustAnswer() : null, localProfiles: () => localModels.consoleProfiles(),
    isBusy: id => !!turns?.active.has(id), getThreadModel: (accountId, threadId) => getCodexAccount(accountId).threadModel(threadId), onLayout: ({ grid, plan }) => {
    const slotNames = { ...settings.slotNames };
    for (const item of plan) delete slotNames[sessions.items.get(item.id)?.slot];
    for (const item of plan) slotNames[item.slot] = sessions.items.get(item.id)?.name || '';
    persistSettings({ ...settings, grid, slotNames, slotTrims: moveSlotTrims(settings.slotTrims, plan, sessions.items) });
  } });
  ownerConsoles.bind(sessions, { profile: item => capacityReservations.profile({ accountId: item.accountId || `${item.provider}:default` }) });
  new WorkerSessions(sessions, tasks);
  sessions.on('changed', () => capacityReservations.drain());
  workPower = new WorkPower(powerSaveBlocker);
  sessions.on('changed', updatePower);
  sessions.on('changed', () => localModels.heard([...sessions.items.values()]));
  if (!testMode) new RunningNote(root, sessions);
  // Shell output does not change session state; recheck so a running build keeps the PC awake.
  setInterval(() => responsiveness.time('Power check', updatePower), 30000).unref();
  sessions.on('name-changed', item => {
    try { persistSettings({ ...settings, slotNames: { ...settings.slotNames, [item.slot]: item.name } }); }
    catch { storageError = 'The chat title could not be saved to this slot.'; }
  });
  sessions.on('context-error', message => { storageError = message; publish(); });
  sessions.on('project-recency-error', message => { storageError = message; publish(); });
  let usageHistoryPublish = null;
  sessions.on('message-usage', ({ session, messages }) => {
    try {
      if (!messageUsage.record({ ...session, projectName: projects.get(session.projectId)?.name || '' }, messages)) return;
      if (!usageHistoryPublish && !quitting) usageHistoryPublish = setImmediate(() => {
        usageHistoryPublish = null;
        if (!quitting) publishUsageHistory();
      });
    } catch { storageError = 'Message usage could not be saved.'; }
  });
  turns = new Turns({ getSession: id => sessions.items.get(id) });
  if (!testMode) consoleServers = new (require('./console-servers.cjs').ConsoleServers)({ turns, sessions, log: (level, message) => crash.log(level.toUpperCase(), message) });
  workbench.turns = turns;
  codePanel = new CodePanel(sessions, { onChange: publish, getProjects: () => projects.list(), getSecrets: () => vault.list().flatMap(x => { try { return [vault.get(x.id)]; } catch { return []; } }) });
  turns.codePanel = codePanel;
  const continuedChats = workbench.continuedChats = new ContinuedChats({ root, redact: value => hub.redact(value) });
  hub.earlierChat = (session, part) => continuedChats.part(session, part);
  turns.on('tracking-error', ({ owner, message }) => workbench.alerts.send({ title: 'Code capture needs attention', message, sessionId: owner, kind: 'error' }));
  prompts.on('changed', publish);
  mobile = new MobileCompanion(root, safeStorage, { codePanel, sessions, continuedChats, localModels, concepts: workbench.concepts, redactImageText: value => hub.redact(value), skillSources: () => ({ home: skillPacks.home, connections: hub.config.connections }), results: workbench.results, chatPreviews: workbench.previews, goals: workbench.goals, schedules: workbench.schedules, waits: workbench.waits, phonePreviews: () => settings.phonePreviews !== false, alerts: workbench.alerts, prompts, getUsage: usageSnapshot, getUsageTurns: () => [...(messageUsage?.items || []), ...apiMessages(ledger || [])], refreshUsage: refreshLimits, getDefaults: () => ({ ...settings.consoleDefaults, permissions: settings.agentPermissions }), worktrees, endMobileSession: (id, choice, valid) => endMobileSession(id, choice, valid, { sessions, getSettings: () => settings, persistSettings, worktrees }), getModels: modelChoices, toolsStatus: true, getSettings: () => { const shared = hub.snapshot(), keys = vault.list(); return { shared, keys, integrations: integrations.snapshot(shared.connections, keys), setupRequests: workbench.snapshot().setupRequests, redact: value => hub.redact(value) }; }, stateSync: { history: phoneHistory, enabled: stateV2Enabled }, getTasks: () => tasks, knowledge: workbench.knowledgeAccess, documents: workbench.documents, networkScript: app.isPackaged ? path.join(process.resourcesPath, 'mobile-network.ps1') : path.join(__dirname, 'mobile-network.ps1'), program: process.execPath, testMode });
  mobile.on('changed', publish);
  mobile.on('pairing-requested', () => { if (settings.notifications && !testMode) notifications?.show({ title: 'Approve a phone?', message: 'Compare the codes on your PC and phone before allowing access.', destination: 'phone-pairing' }); });
  const savedLimits = readJson(path.join(root, 'limits.json'), [], {
    recoverCorrupt: true,
    onRecovery: () => { storageError = 'Cached usage limits were damaged. The original file was kept with a .corrupt suffix. Limits will refresh when available.'; }
  });
  limits = Array.isArray(savedLimits) ? savedLimits.map(item => item?.provider === 'codex' && !item.accountId ? { ...item, accountId: defaultId('codex') } : item) : [];
  const kept = limitsForProfiles(limits, id => !!accounts.get(id));
  if (kept.length !== limits.length) { limits = kept; persistLimits(); }
  subscriptionUsage.seed(limits);
  sessions.on('changed', publish);
  sessions.on('changed', () => workbench.watch());
  sessions.on('switch-failed', x => crash.log('WARN', `${x.settings ? 'Model' : 'Account'} change in ${x.provider} failed after ${x.seconds} s (${x.step}): ${x.message}`));
  sessions.on('changed', () => { for (const item of sessions.items.values()) if (!item.alive && turns.active.has(item.id)) turns.finish(item.id).catch(() => {}); });
  sessions.on('output', data => { if (window && !window.isDestroyed()) window.webContents.send('dock:output', data); });
  sessions.on('limits', value => {
    const id = limitAccountId(value);
    // A console's own reading has no plan name; keep the one from the account service.
    const plan = value.plan || limits.find(item => limitAccountId(item) === id)?.plan;
    if (id) saveUsage({ id }, [{ ...value, accountId: id, ...(plan ? { plan } : {}) }]);
  });
  sessions.on('limit-reached', ({ session, limit, own }) => {
    const account = usageAccounts().find(item => item.id === (session.accountId || defaultId(session.provider)));
    if (account) subscriptionUsage.usedUp(account, limit);
    if (own) workbench.alerts.send(limitNotice(session, limit));
  });
  sessions.on('owner-message', item => workbench.previews.answered(item.consoleKey || item.id));
  sessions.on('attention', session => {
    workbench.schedules.said(session); if (workbench.previews.announced(session) || workbench.goals.holds(session)) return;
    workbench.alerts.send(completionNotice({ key: `${session.id}:${session.updatedAt}:${session.state}`, title: session.name + (session.state === 'ready' ? ' is ready' : ' needs you'), message: session.summary || '', kind: session.state === 'ready' ? 'ready' : 'question' }, { sessionId: session.id, consoleKey: session.consoleKey || session.id, turnId: session.turnId }));
  });
  sessions.on('acknowledged', id => notifications?.clear(id));
  const seenExits = new Set();
  sessions.on('changed', () => {
    for (const item of sessions.list()) if (item.purpose !== 'login' && !item.alive && !item.dismissed && (item.restoreError || item.exitCode) && !seenExits.has(item.id)) {
      seenExits.add(item.id); workbench.alerts.send({ key: 'exit:' + item.id, title: item.name + ' stopped', message: item.restoreError || `Exit code ${item.exitCode}`, sessionId: item.id, kind: 'error' });
    }
  });
  // Smoke tests use an empty folder and no clipboard so results do not depend on the user's screenshots.
  screenshots = new Screenshots(root, testMode ? { nativeImage, folders: [path.join(root, 'test-screenshots')] } : { clipboard: clipboardReader(clipboard, nativeImage), nativeImage });
  screenshots.on('changed', publish);
  workspace = new Workspace(root, sessions, safeStorage, { enabled: settings.restoreConsoles, readOnly: safeMode, deferRestore: !startupCheck, onDiagnostic: error => crash.log('ERROR', `Console restore: ${error?.stack || error}`), onError: message => {
    workspaceError = message;
    if (message) { crash.log('WARN', message); if ((!windowReady || workspace.loading) && !crash.notices.includes(message)) crash.notices.push(message); }
    publish();
  } });
  const firstPaint = new Promise(resolve => { startConsoleRestore = resolve; });
  consoleRestore = (startupCheck ? Promise.resolve() : firstPaint).then(() => {
    if (!quitting) return startupStep('Console restore', () => workspace.restore(), { optional: true, notice: 'Consoles could not be reopened. The saved workspace was kept. Details are in the log.' });
  });
  const savedTasks = firstPaint.then(async () => {
    if (quitting) return;
    return startupStep('Saved tasks', async () => {
      const started = performance.now();
      await tasks.loadSavedTasks();
      crash.log('INFO', `Saved tasks loaded: ${tasks.jobs.size} records in ${Math.round(performance.now() - started)} ms`);
      if (quitting) return;
      responsiveness.time('Task history snapshot', writeTasks);
      knowledgeUpkeep.reconcile([...tasks.jobs.values()]);
      if (!testMode) knowledgeUpkeep.start();
      tasks.startVerification();
      return true;
    }, { optional: true, skipInSafeMode: false });
  });
  if (startupCheck) await consoleRestore;
  crash.step = 'opening the window'; crash.log('INFO', crash.step);
  const windowIcon = path.join(__dirname, '..', 'assets', process.platform === 'win32' && !app.isPackaged ? 'icon.ico' : 'icon.png');
  // macOS keeps its own window buttons; other systems use Paddock's title bar.
  const chrome = process.platform === 'darwin' ? { titleBarStyle: 'hidden', trafficLightPosition: { x: 14, y: 14 } } : { frame: false };
  window = new BrowserWindow({ width: 1240, height: 840, minWidth: 720, minHeight: 520, ...chrome, show: false, skipTaskbar: startupCheck, backgroundColor: '#010103', title: 'Paddock', icon: windowIcon,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false } });
  if (process.platform === 'win32') {
    const icon = taskbarIcon({ projectDir: app.getAppPath(), dataDir: root, packaged: app.isPackaged });
    window.setAppDetails({ appIconPath: icon, appIconIndex: 0,
      relaunchCommand: `"${process.execPath}"${app.isPackaged ? '' : ` "${app.getAppPath()}"`}`, relaunchDisplayName: 'Paddock' });
    // Set the identity after its relaunch properties, before the window is shown.
    window.setAppDetails({ appId: APP_ID });
  }
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  // Preview frames stay on local development servers.
  window.webContents.on('will-frame-navigate', event => { if (!event.isMainFrame && !isLocal(event.url)) event.preventDefault(); });
  window.webContents.on('will-redirect', event => { if (!event.isMainFrame && !isLocal(event.url)) event.preventDefault(); });
  window.webContents.session.setPermissionRequestHandler((_, __, callback) => callback(false));
  window.webContents.session.setPermissionCheckHandler(() => false);
  window.on('unresponsive', () => { crash.log('WARN', 'Window unresponsive'); ownerConsoles.freeze(); });
  window.on('responsive', () => crash.log('INFO', 'Window responsive'));
  // A reloaded renderer subscribes again (or asks for the fallback) on its own.
  window.webContents.on('did-start-loading', () => { ownerConsoles.freeze(); endDesktopV2(); });
  window.webContents.on('render-process-gone', (_, details) => {
    endDesktopV2();
    crash.log('WARN', `Renderer gone: reason=${details.reason} exitCode=${details.exitCode}`);
    ownerConsoles.freeze(); if (!quitting) window.loadFile(entryFile);
  });
  window.on('close', event => { if (!quitting) { event.preventDefault(); hideToTray(); } });
  window.on('maximize', () => { windowMaximized = true; });
  window.on('unmaximize', () => { if (!window.isMinimized()) windowMaximized = false; });
  window.on('focus', () => { if (signInStart.read()) publish(); if (!tasks.loading) verifyTasks(); });
  window.on('focus', () => { if (!safeMode && !testMode && windowReady) runUsageChecks(); });
  window.on('focus', () => { if (!safeMode && windowReady) void startupStep('Screenshot checks', () => screenshots.refresh(), { optional: true }); });
  let readyShown = false, startupComplete = false;
  const finishWindow = async () => {
    if (!readyShown || !startupComplete || crashing || windowReady) return;
    try {
      // The restart script asks for this while a game or a film fills the screen.
      if (process.argv.includes('--in-tray')) { trayHidden = true; hiddenPlacement = hideWindow(window); } else await setMode('dashboard');
      crash.ready(); windowReady = true;
      setImmediate(() => {
        startConsoleRestore();
        if (!quitting) void finishStartup().catch(error => crash.log('ERROR', `Background startup: ${error?.stack || error}`));
      });
    }
    catch (error) { void startupCrash(error); }
  };
  window.once('ready-to-show', () => { readyShown = true; void finishWindow(); });
  const iconFile = path.join(__dirname, '..', 'assets', 'icon.png');
  notifications = new DockNotifications({ Notification, getTray: () => tray, getWindow: () => window,
    reveal: revealWindow, icon: iconFile });
  workbench.alerts.on('notification', item => {
    if (!settings.notifications || testMode) return;
    if (item.taskId && require('./notifications.cjs').isForeground(window)) window.webContents.send('dock:notice', { ...item, passive: true });
    else notifications.show(item);
  });
  async function finishStartup() {
    void startupStep('System tray', () => {
      if (startupCheck || !fs.existsSync(iconFile)) return;
      tray = new Tray(nativeImage.createFromPath(iconFile)); tray.setToolTip('Paddock');
      tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open Paddock', click: revealWindow }, { type: 'separator' }, { label: 'Quit Paddock', click: quit }]));
      tray.on('click', revealWindow); tray.on('double-click', revealWindow);
      tray.on('balloon-click', () => notifications?.balloonClick?.());
    }, { optional: true, skipInSafeMode: false });
    if (trayHidden && !tray) revealWindow();
    void startupStep('Keyboard shortcuts', () => {
      shortcutAvailable = !testMode && globalShortcut.register('CommandOrControl+Alt+Space', () => trayHidden ? revealWindow() : hideToTray());
      for (let i = 1; !testMode && i <= 9; i++) globalShortcut.register(`CommandOrControl+Alt+${i}`, () => {
        const item = sessions.list().find(x => (x.alive || x.restoreError) && consoleCells(x, sessions.grid).includes(i)); if (!item) return;
        setMode('fullscreen'); window.webContents.send('dock:select', item.id);
      });
    }, { optional: true, skipInSafeMode: false });
    if (shortcutAvailable) publish();
    const updateSkills = !safeMode && !startupCheck && (!testMode || !!process.env.PADDOCK_SKILLS_HOME);
    startupSkills = startupStep(updateSkills ? 'Managed skill update' : 'Skill inventory', async () => {
      const results = await skillPacks.updateManaged({ update: updateSkills });
      if (updateSkills) results.push(...await skillPacks.syncProfiles());
      for (const result of results.filter(result => ['failed', 'skipped'].includes(result.state))) crash.log('WARN', `Skill ${result.pack}: ${result.reason}`);
      if (!quitting) { hub.writeSummary(); publish(); }
    }, { optional: true, skipInSafeMode: false });
    void startupStep('Screenshot checks', () => screenshots.start(), { optional: true });
    if (!testMode) {
      await startupStep('OpenCode check', () => { openCodeSignedIn({ executable: cliSetup.executable('opencode', { cached: true }) }); openCodeAvailable = true; publish(); }, { optional: true, notice: 'OpenCode check failed, so OpenCode is hidden for now. Details are in the log.' });
      if (quitting) return;
      void consoleRestore.then(() => { if (!quitting) return startupStep('Phone connection', () => mobile.start(), { optional: true }); });
      void startupStep('Recent chats', async () => { recent = await recentReader.scanAsync(); if (!quitting) publishUsageHistory(); }, { optional: true });
      runUsageChecks();
      if (!sessions.claude) void startupStep('Claude Code in WSL', async () => {
        const found = await searchWslClaude(); if (!found || quitting) return;
        sessions.claude = found; capabilities = { ...capabilities, claude: true, claudeLocation: found.label }; cliSetup.refresh(); publish();
      }, { optional: true });
      if (!safeMode) { void localModels.refresh(); void consoleRestore.then(() => workbench.schedules.beginSoon()); }
      if (process.platform === 'win32' && !app.isPackaged) {
        void startupStep('Development shortcuts', () => developmentShortcuts({ shell, desktop: app.getPath('desktop'),
          programs: path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs'), projectDir: app.getAppPath(),
          icon: taskbarIcon({ projectDir: app.getAppPath(), dataDir: root, packaged: false }) }), { optional: true, skipInSafeMode: false });
      }
    }
    void startupStep('Codex sign-in check', () => getCodexAccount(defaultId('codex')), { optional: true });
    const args = pendingStudyArgs; pendingStudyArgs = []; void openStudyCourse(args);
    if (!startupCheck) {
      const [loaded] = await Promise.all([savedTasks, startupSkills, consoleRestore]);
      if (loaded && !quitting) tasks.resumeQueued();
    }
  }
  const pollSessionEvents = async () => {
    await sessions.pollEvents();
    try { await messageUsage.flush(); }
    catch (error) {
      if (storageError !== 'Message usage could not be saved.') {
        storageError = 'Message usage could not be saved.';
        crash.log('ERROR', `Message usage: ${error.message}`);
        if (!quitting) publish();
      }
    }
  };
  setInterval(() => {
    if (!quitting && !pollingSessionEvents) {
      pollingSessionEvents = pollSessionEvents().catch(error => crash.log('ERROR', `Session events: ${error.message}`))
        .finally(() => { pollingSessionEvents = null; });
    }
  }, 1000).unref();
  if (!testMode && !safeMode) {
    setInterval(() => { responsiveness.time('Local model check', () => { void localModels.refresh(); }); }, 30000).unref();
    setInterval(() => { void localModels.rest(workbench.goals.checksLocally() || [...capacityReservations.active.values()].some(item => item.local)).catch(error => crash.log('WARN', error.message)); }, 60000).unref();
    let appliedRecent;
    setInterval(() => {
      if (quitting) return;
      void startupStep('Recent chats', async () => {
        const next = await recentReader.scanAsync();
        if (quitting) return;
        responsiveness.time('Recent chats update', () => {
          recent = next;
          const sessionsChanged = sessions.updateUsage(recent);
          if (next === appliedRecent && !sessionsChanged) return;
          clearImmediate(usageHistoryPublish);
          usageHistoryPublish = null;
          publishUsageHistory(sessionsChanged);
          appliedRecent = next;
        });
      }, { optional: true, quiet: true });
    }, 12000).unref();
    // Checks start several CLIs. While another window has focus (a game, for example) they run every 10 minutes; focusing Paddock refreshes at once.
    setInterval(() => { if (window?.isFocused() || Date.now() - lastUsageStart >= BACKGROUND_CHECK_MS) runUsageChecks(); }, CHECK_EVERY_MS).unref();
  }
  ipcMain.on('dock:owner-activity', (event, payload) => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame || event.senderFrame.url !== entryUrl) return;
    try {
      if (payload?.kind === 'heartbeat') ownerConsoles.heartbeat(payload.consoles);
      else {
        const item = sessions.items.get(payload?.id);
        if (!item || item.consoleKey !== payload.consoleKey || (item.launchId || item.id) !== payload.launchId) return;
        ownerConsoles.interaction(item.consoleKey, item.launchId || item.id, payload.kind,
          { trusted: true, focused: payload.focused, selection: payload.selection, draft: payload.draft });
      }
    } catch { /* Ignore activity for a console replaced during renderer delivery. */ }
  });
  // Protocol 2 over IPC: the renderer sends hello/subscribe/ack/resync/pong and
  // receives welcome/changes/error on dock:v2. No compression or chunking.
  ipcMain.handle('dock:v2', (event, message) => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame || event.senderFrame.url !== entryUrl) throw new Error('Untrusted client.');
    if (!desktopV2 || desktopV2.closed) {
      const connection = new StateConnection({ history: desktopHistory, view: 'desktop', transport: 'ipc',
        write: value => { if (window && !window.isDestroyed()) window.webContents.send('dock:v2', value); },
        authorized: () => !!window && !window.isDestroyed(),
        close: () => { if (desktopV2 === connection) desktopV2 = null; } });
      desktopV2 = connection;
    }
    // Commit current service state first so the welcome batch is fresh.
    if (message?.type === 'hello') syncState();
    desktopV2.receive(message);
    return true;
  });
  signInStart = new SignInStart(app, { offered: process.platform === 'win32' && !testMode });
  const desktopCommands = createDesktopCommands({
    app, signInStart, dialog, shell, nativeImage, clipboard, Menu, crash, testMode, safeMode, root,
    mobile, workbench, tasks, sessions, projects, screenshots, accounts, worktrees, cliSetup, codePanel,
    prompts, ownerConsoles, codexAccounts, credentialSwitch, hub, workspace, turns, skillPacks, ssh, continuedChats,
    vault, integrations, mcpCatalog, updates, localModels,
    getWindow: () => window, getSettings: () => settings, persistSettings, publish,
    getLimits: () => limits, setLimits: value => { limits = value; }, setStorageError: value => { storageError = value; },
    newFolder, accountsOfTasks, getCapabilities: () => capabilities, setCapabilities: value => { capabilities = value; },
    getLedger: () => ledger, setLedger: value => { ledger = value; },
    getApiBusy: () => apiBusy, setApiBusy: value => { apiBusy = value; }, updatePower,
    setQuitting: value => { quitting = value; }, getMode: () => mode,
    stateV2Enabled, snapshot, restart, setMode,
    minimize: () => window.minimize(), hideToTray, revealWindow, dragWindow, quit, refreshLimits,
    qrCode: (code, options) => require('qrcode').toDataURL(code, options),
    resolveKey: id => vault.get(id)
  });
  // Agents change Knowledge settings through the same validated commands as the Settings page.
  workbench.knowledgeCommand = (method, payload) => {
    if (!['settings', 'projects.knowledgeMode'].includes(method)) throw new Error('Unsupported knowledge command.');
    return desktopCommands.call(method, payload);
  };
  const workspaceCommands = new Set(['setup.complete', 'session.create', 'session.retry', 'session.fresh', 'session.continue', 'session.move',
    'session.layout', 'accounts.login', 'accounts.setup', 'accounts.remove', 'grid.configure', 'settings']);
  ipcMain.handle('dock:call', async (event, method, payload) => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame || event.senderFrame.url !== entryUrl) throw new Error('Untrusted client.');
    if (method === 'performance.stall') { responsiveness.report(payload); return { ok: true }; }
    // State changes already owed to the window arrive before this call's answer,
    // as they did with full snapshots.
    // Keystrokes belong to the PTY stream and must not wait for state acknowledgments.
    if (method !== 'session.input' && desktopV2 && !desktopV2.closed) { await new Promise(resolve => queueMicrotask(resolve)); await desktopV2.whenIdle(); }
    try {
      if (tasks.loading && typeof method === 'string' && method.startsWith('tasks.')) {
        await savedTasks;
        if (quitting) throw new Error('Paddock is closing.');
      }
      if (workspace.loading && (workspaceCommands.has(method) || typeof method === 'string' && method.startsWith('workbench.'))) {
        await consoleRestore;
        if (quitting) throw new Error('Paddock is closing.');
      }
      const value = await desktopCommands.call(method, payload);
      return value === NO_VALUE ? { ok: true } : { ok: true, value };
    } catch (error) { return { ok: false, error: error.message || 'This action could not be completed.' }; }
  });
  crash.step = 'opening the window'; crash.log('INFO', crash.step);
  await loadPage(window, entryFile, { onRetry: () => crash.log('WARN', 'The window did not load. Loading it again.') });
  startupComplete = true; await finishWindow();
}, startupCrash)).catch(error => { void startupCrash(error); });
app.on('second-instance', (_event, args) => { if (args.some(isStudyLaunch)) void openStudyCourse(args); else void setMode('dashboard'); });
// Clicking the Dock icon reopens a window hidden to the tray.
app.on('activate', () => { if (window && !window.isVisible()) revealWindow(); });
let cleanupStarted = false, cleanupDone = false;
app.on('before-quit', event => {
  if (cleanupDone) return;
  event.preventDefault();
  if (cleanupStarted) return;
  cleanupStarted = true; quitting = true;
  startConsoleRestore?.();
  notifications?.clear();
  workPower?.dispose();
  consoleServers?.dispose();
  responsiveness.dispose();
  // Drain ConPTY exits while the event loop is alive, before Electron tears down its workers.
  (async () => {
    await stallProfiler?.stop();
    await pollingSessionEvents;
    workspace?.freeze();
    await consoleRestore;
    knowledgeUpkeep?.stop(); tasks?.interruptAll();
    capacityReservations?.dispose();
    ownerConsoles?.dispose();
    workbench?.stop();
    try { await messageUsage?.flush(); }
    catch (error) { crash.log('ERROR', `Message usage: ${error.message}`); }
    await mobile?.stop();
    await sessions?.stop();
    await draftBridge?.close();
    await hub?.close();
    await startupSkills;
    for (const reader of codexAccounts.values()) reader.stop();
    stopUsageReaders();
    await limitsWrite;
    globalShortcut.unregisterAll();
  })().finally(() => { cleanupDone = true; app.quit(); });
});
app.on('window-all-closed', () => { if (testMode || quitting) app.quit(); });
