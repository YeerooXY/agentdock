'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { byId, catalog } = require('./cli-catalog.cjs');
const { consoleFeaturesFor } = require('./providers/index.cjs');
const { realRoot } = require('./platform.cjs');
const { STRATA_ACCOUNT, localLaunch } = require('./local-models.cjs');

function installedAgents(sessions) {
  const installed = new Set((sessions.cliSetup?.snapshot() || []).filter(x => x.installed).map(x => x.id));
  for (const session of sessions.items.values()) if (session.alive) installed.add(session.provider);
  if (sessions.claude) installed.add('claude');
  return installed;
}
/** The local model for a phone, which cannot look into the settings of the PC. */
function localChoice(sessions, choice) {
  if (!choice) return null;
  const problem = choice.problem?.replace('in Settings,', 'on the PC in Settings,').replace('its server,', 'its server on the PC,')
    || (installedAgents(sessions).has('opencode') ? null : 'Local models run in OpenCode. Install it on the PC in Settings, Models and keys.');
  return { ...choice, id: STRATA_ACCOUNT, problem };
}
function consoleChoices(sessions, defaults, local = null) {
  const installed = installedAgents(sessions);
  return {
    defaultProvider: defaults.provider || '',
    defaultFolder: defaults.cwd || '',
    agents: catalog.map(({ id, name }) => ({ id, name, installed: installed.has(id), consoleFeatures: consoleFeaturesFor(id), accounts: readyAccounts(sessions, id).map(({ id, label }) => ({ id, label })) })),
    projects: (sessions.projects?.list({ pictures: true, banners: true }) || []).filter(x => x.status !== 'archived')
      .map(({ id, name, color, picture, banner, starred, lastOpenedAt, updatedAt, folders }) => ({ id, name, color, ...(picture ? { picture } : {}), ...(banner ? { banner } : {}), starred: starred === true, openedAt: lastOpenedAt ?? updatedAt ?? null, folders: folders.map(({ label, path }) => ({ label, path })) })),
    hosts: sessions.ssh?.listMobile() || [],
    local: localChoice(sessions, local), terminal: process.platform === 'win32' ? 'PowerShell' : 'Shell',
  };
}

// Signed-in accounts a phone may start this agent with, the default first.
function readyAccounts(sessions, provider) {
  return (sessions.accounts?.choices(provider) || []).filter(x => !x.unavailableReason && (!x.profile || x.loginCompletedAt));
}

function mobileLaunch(sessions, defaults, payload) {
  const options = { ...defaults, name: typeof payload.name === 'string' ? payload.name.slice(0, 64) : defaults.name };
  // Paths come from saved project/host records, never from phone input.
  if (payload.projectId !== undefined && payload.projectId !== '') {
    const project = sessions.projects?.get(payload.projectId);
    const index = payload.folderIndex ?? 0;
    if (!project || project.status === 'archived' || !Number.isSafeInteger(index) || !project.folders[index]) throw new Error('Choose an existing project folder.');
    options.projectId = project.id;
    options.cwd = project.folders[index].path;
    if (!options.name?.trim()) { options.name = project.name; options.nameMode = 'project'; }
  }
  if (payload.hostId) {
    const host = sessions.ssh?.get(payload.hostId);
    if (!host) throw new Error('Choose a host approved on the PC.');
    options.remoteHostId = host.id;
    options.remoteFolder = host.folder;
    options.provider = payload.agent || 'shell';
    if (options.provider !== 'shell' && !host.agents?.includes(options.provider)) throw new Error('Check the installed agents for this host on the PC first.');
    options.model = ''; options.command = ''; options.permissions = 'default';
    return options;
  }
  if (payload.agent !== undefined) {
    if (payload.agent !== 'shell' && !(byId.has(payload.agent) && installedAgents(sessions).has(payload.agent))) throw new Error('Choose an agent installed on this PC.');
    options.provider = payload.agent;
    if (payload.agent !== defaults.provider) {
      options.model = '';
      options.command = '';
    }
  }
  if (options.provider === 'opencode' && payload.accountId === STRATA_ACCOUNT) return localLaunch({ ...options, accountId: STRATA_ACCOUNT });
  if (payload.accountId !== undefined && payload.accountId !== '') {
    if (typeof payload.accountId !== 'string' || !readyAccounts(sessions, options.provider).some(x => x.id === payload.accountId)) throw new Error('Choose a signed-in account for this agent.');
    options.accountId = payload.accountId;
  }
  if (payload.model !== undefined && payload.model !== '') {
    // The caller supplies the freshly fetched allow-list, not arbitrary flags.
    if (!sessions.mobileModels?.get(options.provider)?.has(payload.model)) throw new Error('Refresh the model choices first.');
    options.model = payload.model;
  }
  return options;
}

const excluded = new Set(['.git', '.agentdock', '.ssh', '.aws', '.azure', '.gnupg', 'node_modules', '.venv']);
function safeName(name) {
  return !excluded.has(name.toLowerCase()) &&
    !/^\.env(?:\.|$)/i.test(name) &&
    !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069\\:]/.test(name);
}
function within(root, file) {
  const relative = path.relative(root, file);
  return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative));
}

async function consoleFiles(session, payload) {
  const directory = payload.directory ?? '';
  const query = payload.query ?? '';
  if (typeof directory !== 'string' || directory.length > 1500 ||
      typeof query !== 'string' || query.length > 120 ||
      directory.includes('\\') || directory.includes(':') ||
      directory.startsWith('/') ||
      directory.split('/').some(part => part === '..' || part === '.' || (part && !safeName(part)))) {
    throw new Error('Choose a folder inside this console’s working folder.');
  }
  const root = await fs.realpath(session.cwd);
  const target = path.resolve(root, directory);
  if (!within(root, target)) throw new Error('Choose a folder inside this console’s working folder.');
  // Refuse symlinks/junctions at every level, even when the link points back
  // inside the workspace. Never walk outside the selected launch directory.
  let current = root;
  for (const part of directory.split('/').filter(Boolean)) {
    current = path.join(current, part);
    if ((await fs.lstat(current)).isSymbolicLink()) throw new Error('Linked folders are not available here.');
  }
  if (!within(root, await fs.realpath(target))) throw new Error('This folder moved outside the console’s working folder.');
  const entries = [];
  let scanned = 0, truncated = false;
  const dir = await fs.opendir(target);
  for await (const entry of dir) {
    if (++scanned > 5000) { truncated = true; break; }
    if (!safeName(entry.name) || entry.isSymbolicLink() ||
        (!entry.isDirectory() && !entry.isFile()) ||
        !entry.name.toLowerCase().includes(query.toLowerCase())) continue;
    entries.push({ name: entry.name, directory: entry.isDirectory(), path: [directory, entry.name].filter(Boolean).join('/') });
    if (entries.length === 200) { truncated = true; break; }
  }
  entries.sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name));
  return { directory, entries, truncated };
}

async function worktreeRoot(worktrees, folder) {
  if (typeof folder !== 'string' || !folder) return false;
  const repository = await worktrees.repository(folder);
  return !!repository && path.relative(realRoot(folder), repository) === '';
}

module.exports = { consoleChoices, localChoice, mobileLaunch, consoleFiles, worktreeRoot };
