'use strict';
// Allowlisted views of the store. The desktop and the phone each get their own
// revisions, so a change the phone cannot see never advances the phone cursor.
// Also holds the legacy adapter that rebuilds today's full desktop snapshot.
const { EventEmitter } = require('node:events');
const { SLICES, SLICE_NAMES, PHONE_SLICES, toCollection, fromCollection, emptyCollection, assertNoSecrets } = require('./state-protocol.cjs');
const { freezeJson, jsonEqual, collectionChange } = require('./state-store.cjs');
const { screenProfiles } = require('./providers/index.cjs');
const { canKeepGoing } = require('./goal-plan.cjs');

const pick = (source, fields) => {
  const out = {};
  if (!source || typeof source !== 'object') return out;
  for (const field of fields) if (source[field] !== undefined) out[field] = source[field];
  return out;
};
const text = value => typeof value === 'string' ? value : null;
const mapCollection = (value, build, keep = () => true) => {
  const list = fromCollection(value).filter(keep).map(build);
  return toCollection(list);
};

// Phone DTOs. Field lists are the contract with mobile/lib (see fixtures/state/dto).
function phoneSession(item) {
  const worktree = item.worktree && typeof item.worktree.branch === 'string' && typeof item.worktree.path === 'string' ? { worktree: { branch: item.worktree.branch, path: item.worktree.path } } : {};
  return {
    id: item.id, slot: item.slot ?? null, name: item.name || '', provider: item.provider || '', alive: !!item.alive, state: item.state || null,
    cols: item.cols ?? null, rows: item.rows ?? null, consoleKey: item.consoleKey || null, projectId: item.projectId || null,
    remote: item.remote ? pick(item.remote, ['hostId', 'name', 'label', 'host', 'folder', 'tmux']) : null,
    updatedAt: item.updatedAt ?? null, providerSessionId: item.providerSessionId || null,
    model: item.modelId || item.model || null, modelName: item.model || null, effort: item.effort || null, efforts: item.efforts || [], settingsAt: item.settingsAt || null,
    requestedSettings: item.requestedSettings && typeof item.requestedSettings === 'object' ? pick(item.requestedSettings, ['model', 'resolvedModel', 'effort', 'at', 'status']) : null,
    launchId: item.launchId || null, accountId: item.accountId || null, accountLabel: item.accountLabel || null, switchMethod: item.switchMethod || 'none',
    switchTargets: (item.switchTargets || []).map(target => pick(target, ['id', 'label', 'ready'])),
    switching: !!item.switching, switchTitle: item.switchTitle || null, switchStep: item.switchStep || null, switchBlock: item.switchBlock || null, background: (item.background || []).map(name => text(name) || ''), limitGroup: item.limitGroup || null, limitReached: item.limitReached === true, goesOn: item.goesOn ? pick(item.goesOn, ['at', 'reason']) : null, purpose: item.purpose || 'agent', taskId: item.taskId || null, sliceId: item.sliceId || null,
    steeringState: item.steeringState || null, steeringSupported: item.steeringSupported === true, chat: item.chat === true, said: item.said === true, keepGoing: canKeepGoing(item),
    consoleCapabilities: item.consoleCapabilities || null, draftSupported: item.draftSupported === true,
    ...(typeof item.request === 'string' ? { request: item.request } : {}), ...(typeof item.ask === 'string' ? { ask: item.ask } : {}),
    switchOffer: item.switchOffer ? pick(item.switchOffer, ['key', 'targetAccountId', 'targetLabel', 'usedPercent', 'minutes', 'resetsAt']) : null,
    ...worktree,
  };
}
const assignment = value => value ? pick(value, ['accountId', 'provider', 'label', 'model', 'effort']) : null;
function phoneTask(job) {
  return {
    id: job.id, parentId: job.parentId || null, projectId: job.projectId || null, title: text(job.title) || '', state: job.state || null,
    // The console whose agent handed out this task.
    startedBy: job.originConsoleKey || null, workflow: job.workflow || null, split: job.split === true, startedAt: job.startedAt ?? null, finishedAt: job.finishedAt ?? null,
    round: Array.isArray(job.rounds) ? job.rounds.length : 0, maxRounds: job.maxRounds ?? null,
    implementer: assignment(job.implementer), reviewer: assignment(job.reviewer),
    error: text(job.error) || '', resultId: job.resultId || null, unresolved: Array.isArray(job.unresolved) ? job.unresolved.length : 0,
    acknowledgedAt: job.acknowledgedAt ?? null, dismissedAt: job.dismissedAt ?? null, supersededBy: job.supersededBy || null,
    kind: job.kind === 'owner-message' ? 'plan' : job.split === true ? 'split' : 'task', plan: phonePlan(job),
    // Where a plan waits, and the account that could take the task over.
    stopped: job.stopped ? { kind: job.stopped.kind, task: text(job.plan?.subtasks?.find(sub => sub.id === job.stopped.itemId)?.title) || '', other: job.stopped.other?.label || null } : null,
  };
}
// The plan's items, so a phone can read a plan before approving it.
function phonePlan(job) {
  const items = Array.isArray(job.plan?.subtasks) ? job.plan.subtasks : null;
  if (!items) return null;
  const split = new Map((job.subtasks || []).map(sub => [sub.subtaskId, sub]));
  const lane = state => ({ merged: 'done', queued: 'waiting' }[state] || state);
  const clip = (value, max) => { const out = text(value) || ''; return out.length > max ? out.slice(0, max - 1) + '…' : out; };
  return { contracts: clip(job.plan.contracts, 1200), checks: clip(job.checks, 300), items: items.slice(0, 20).map(sub => ({
    id: String(sub.id || ''), title: clip(sub.title, 200), kind: sub.kind || 'build', size: sub.size || null, state: job.progress?.[sub.id] || job.state !== 'plan-ready' && lane(split.get(sub.id)?.state) || null,
    criteria: clip(sub.criteria, 1500), answer: clip(sub.answer, 1500), steps: (sub.steps || []).slice(0, 12).map(step => clip(step, 240)), files: (sub.owns || []).slice(0, 6).map(file => clip(file, 200)),
    worker: assignment(sub.implementer || split.get(sub.id)?.implementer), reviewer: assignment(sub.reviewer || split.get(sub.id)?.reviewer) })) };
}
function phoneProject(project) {
  return { id: project.id, name: project.name || '', color: project.color || null, status: project.status || 'active',
    knowledgeMode: project.knowledgeMode || 'inherit' };
}
const windowFields = ['key', 'label', 'scope', 'modelGroup', 'minutes', 'usedPercent', 'unlimited', 'notApplicable', 'used', 'total', 'unit', 'remaining', 'resetsAt', 'resetLabel'];
const checkFields = ['status', 'checkedAt', 'observedAt', 'message', 'stale', 'staleReason', 'failure', 'reason'];
// One row per account. Status and staleness come from the server's UsageCheck
// (electron/usage-reading.cjs); the phone never computes freshness. A null
// usedPercent is unknown and must never be shown as 0%.
function phoneUsageAccounts(usage) {
  const accounts = Array.isArray(usage?.usageAccounts) ? usage.usageAccounts : [], checks = Array.isArray(usage?.usageChecks) ? usage.usageChecks : [];
  const limits = Array.isArray(usage?.limits) ? usage.limits : [];
  return toCollection(accounts.map(account => {
    const check = checks.find(item => item.accountId === account.id);
    const readings = Array.isArray(check?.lastReadings) && check.lastReadings.length ? check.lastReadings
      : limits.filter(row => (row.accountId || `${row.provider}:default`) === account.id);
    return {
      id: account.id, provider: account.provider || '', label: account.label || '', hasUsage: !!account.hasUsage, inUse: !!account.inUse,
      plan: text(readings.find(row => row.plan)?.plan),
      check: check ? { status: 'unchecked', stale: false, staleReason: null, message: '', observedAt: null, ...pick(check, checkFields) } : null,
      windows: readings.flatMap(row => (row.windows || []).map(window => ({ usedPercent: null, resetsAt: null, ...pick(window, windowFields), observedAt: row.observedAt ?? null, ...(row.staleReason === undefined ? {} : { staleReason: row.staleReason }) }))),
    };
  }));
}
const phonePrompt = item => pick(item, ['id', 'name', 'text', 'projectId', 'createdAt', 'updatedAt']);

// slice -> { deps, build(state) }. A projection slice is rebuilt only when one
// of its dependencies changed in a store commit.
const PHONE = Object.freeze({
  shell: { ...PHONE_SLICES.shell, build: state => ({ capacity: (state.shell?.grid?.columns || 3) * (state.shell?.grid?.rows || 3), version: state.shell?.version || null, agentProfiles: screenProfiles }) },
  sessions: { ...PHONE_SLICES.sessions, build: state => mapCollection(state.sessions, phoneSession, item => !item.dismissed) },
  queues: { ...PHONE_SLICES.queues, build: state => {
    const out = {};
    for (const [id, queue] of Object.entries(state.queues || {})) out[id] = { paused: !!queue?.paused, entries: (queue?.entries || []).map(entry => pick(entry, ['id', 'text', 'createdAt', 'ownerRequested', 'at', 'state', 'error'])) };
    return out;
  } },
  prompts: { ...PHONE_SLICES.prompts, build: state => mapCollection(state.prompts, phonePrompt) },
  projects: { ...PHONE_SLICES.projects, build: state => mapCollection(state.projects, phoneProject, item => item.status !== 'archived') },
  tasks: { ...PHONE_SLICES.tasks, build: state => mapCollection(state.tasks, phoneTask) },
  usage: { ...PHONE_SLICES.usage, build: state => phoneUsageAccounts(state.usage) },
});
// The desktop sees every slice; secret-named fields never reach the store.
const DESKTOP = Object.freeze(Object.fromEntries(SLICE_NAMES.map(slice => [slice, { kind: SLICES[slice].kind, deps: [slice], build: state => state[slice] }])));

class Projection extends EventEmitter {
  constructor(store, name, definitions) {
    super();
    this.store = store; this.name = name; this.definitions = definitions; this.epoch = store.epoch; this.batch = 0;
    this.values = {}; this.revs = {};
    const state = store.state();
    for (const [slice, definition] of Object.entries(definitions)) { this.values[slice] = this.build(slice, definition, state); this.revs[slice] = 0; }
    this.unsubscribe = store.subscribe(batch => this.update(batch));
  }
  build(slice, definition, state) {
    const value = freezeJson(definition.build(state) ?? (definition.kind === 'collection' ? emptyCollection() : null), `${this.name}.${slice}`);
    assertNoSecrets(value, `${this.name}.${slice}`);
    return value;
  }
  update(batch) {
    const touched = new Set(batch.changes.map(change => change.slice)), state = this.store.state(), changes = [];
    for (const [slice, definition] of Object.entries(this.definitions)) {
      if (!definition.deps.some(dep => touched.has(dep))) continue;
      const before = this.values[slice], after = this.build(slice, definition, state);
      if (jsonEqual(before, after)) continue;
      const baseRev = this.revs[slice], rev = baseRev + 1;
      changes.push(definition.kind === 'collection' ? collectionChange(slice, before, after, baseRev, rev) : { kind: 'replace', slice, baseRev, rev, value: after });
      this.values[slice] = after; this.revs[slice] = rev;
    }
    if (!changes.length) return;
    this.emit('commit', Object.freeze({ epoch: this.epoch, batch: ++this.batch, changes: Object.freeze(changes), revs: Object.freeze({ ...this.revs }) }));
  }
  get(slice) { return this.values[slice]; }
  state() { return { ...this.values }; }
  cursor() { return { epoch: this.epoch, revs: { ...this.revs } }; }
  subscribe(listener) { this.on('commit', listener); return () => this.off('commit', listener); }
  reset(slices = Object.keys(this.definitions)) { return slices.map(slice => ({ kind: 'reset', slice, rev: this.revs[slice], value: this.values[slice] })); }
  dispose() { this.unsubscribe(); this.removeAllListeners(); }
}
const desktopProjection = store => new Projection(store, 'desktop', DESKTOP);
const phoneProjection = store => new Projection(store, 'phone', PHONE);

// ---- Legacy adapter -------------------------------------------------------
// Today's desktop snapshot is split into slice values (grouped by writer) and
// rebuilt from the store. Display codes that must not enter a slice travel in
// `ephemeral`, read live from their service, and are merged back here only.
// Device codes never enter the store. A short one-way reference does, so a new
// code with the same status is still a change and clients fetch the new code.
function withoutCode(value) {
  if (!value || typeof value !== 'object' || !('code' in value)) return value;
  const { code, ...rest } = value;
  return typeof code === 'string' ? { ...rest, codeRef: require('node:crypto').createHash('sha256').update(code).digest('hex').slice(0, 12) } : rest;
}
function ephemeralFromLegacy(raw) {
  return { pairingCode: raw?.mobile?.pendingPairing?.code ?? undefined, meshyCode: raw?.workbench?.meshyAuth?.code ?? undefined };
}
// A slice that cannot be built is reported and left out; the store keeps its
// previous value.
function slicesFromLegacy(raw, onError = (slice, error) => { throw error; }) {
  const workbench = raw.workbench || {};
  const mobile = raw.mobile && raw.mobile.pendingPairing ? { ...raw.mobile, pendingPairing: withoutCode(raw.mobile.pendingPairing) } : raw.mobile;
  const builders = {
    shell: () => ({ platform: raw.platform, mode: raw.mode, transitioning: raw.transitioning, trayHidden: raw.trayHidden, grid: raw.grid,
      storageError: raw.storageError, workspaceError: raw.workspaceError, shortcutAvailable: raw.shortcutAvailable, startsWithWindows: raw.startsWithWindows, safeMode: raw.safeMode,
      startupNotices: raw.startupNotices, newFolder: raw.newFolder, version: raw.version, capabilities: raw.capabilities }),
    preferences: () => (raw.settings),
    sessions: () => (toCollection(raw.sessions || [])),
    panels: () => (toCollection(raw.codePanels || [], { meta: { codeRevision: raw.codeRevision } })),
    queues: () => (raw.queues),
    prompts: () => (toCollection(raw.prompts || [])),
    tasks: () => (toCollection(raw.tasks || [])),
    delegations: () => (toCollection(raw.delegations || [])),
    projects: () => (toCollection(raw.projects || [])),
    accounts: () => (toCollection(raw.accounts || [], { meta: { providers: raw.accountProviders } })),
    agents: () => (toCollection(raw.agents || [], { meta: { setupBusy: raw.agentSetupBusy } })),
    skills: () => (toCollection(raw.skills?.packs || [], { meta: { busy: raw.skills?.busy } })),
    usage: () => ({ limits: raw.limits, usageAccounts: raw.usageAccounts, usageChecks: raw.usageChecks, refreshing: raw.refreshing, lastRefresh: raw.lastRefresh, accountError: raw.accountError }),
    usageHistory: () => ({ recent: raw.recent, messages: raw.messages, ledger: raw.ledger, summary: raw.summary }),
    imageJobs: () => (raw.workbench ? { results: workbench.results || [], previews: workbench.previews || [], goals: workbench.goals || [], schedules: workbench.schedules || [], ...(workbench.knowledgeEpoch !== undefined ? { knowledgeEpoch: workbench.knowledgeEpoch } : {}), ...(workbench.documents ? { documents: workbench.documents } : {}), concepts: workbench.concepts, conceptUsage: workbench.conceptUsage, meshyAuth: withoutCode(workbench.meshyAuth) } : null),
    setupRequests: () => (toCollection(workbench.setupRequests || [])),
    tools: () => ({ shared: raw.shared, integrations: raw.integrations, toolCatalog: raw.toolCatalog, toolLimits: raw.toolLimits, localModel: raw.localModel }),
    keyMetadata: () => (raw.vault),
    sshHosts: () => (toCollection(raw.sshHosts || [])),
    mobileStatus: () => (mobile ?? null),
    updates: () => (raw.updates ?? null),
    screenshots: () => (raw.screenshot ?? null),
  };
  const values = {};
  for (const [slice, build] of Object.entries(builders)) {
    if (slice === 'tasks' && !Object.hasOwn(raw, 'tasks')) continue;
    try { values[slice] = build(); } catch (error) { onError(slice, error); }
  }
  return values;
}
// One shared builder for the main process and the renderer.
function legacySnapshot(state, ephemeral = {}) { return require('./state-snapshot.mjs').snapshotFromSlices(state, ephemeral); }

// The v1 phone payload rebuilt from phone slices and the `extras` frame. The
// phone app does the same in mobile/lib/state_client.dart (legacyState) so its
// pages keep reading one map. v2-only slices (tasks, usage, results) are added.
function phoneLegacyState(values, extras = {}) {
  const list = slice => fromCollection(values[slice]);
  return { ...extras, capacity: values.shell?.capacity ?? 9, agentProfiles: values.shell?.agentProfiles ?? null, sessions: list('sessions'), queues: values.queues ?? {}, prompts: list('prompts'),
    tasks: list('tasks'), usage: list('usage') };
}

module.exports = { PHONE, DESKTOP, Projection, desktopProjection, phoneProjection, phoneSession, phoneTask, phoneProject, phoneUsageAccounts,
  slicesFromLegacy, legacySnapshot, ephemeralFromLegacy, phoneLegacyState };
