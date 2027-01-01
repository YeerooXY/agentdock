'use strict';
// Removing an account deletes its folder. Claude Code and Codex also keep their chats there, and the notes Claude takes
// about a project, so those move into the agent's own account first, where /resume finds them.
const fs = require('node:fs/promises'), path = require('node:path');
const { compareTranscripts } = require('./account-history.cjs');
const { moveFileAsync } = require('./move-file.cjs');
const { getAccountProvider } = require('./provider-account-capabilities.cjs');
const { endSession } = require('./session-end.cjs');

const CHATS = { claude: 'projects', codex: 'sessions' }, CHAT = /(?:^|[\\/])(?:rollout-[^\\/]+|[0-9a-f]{8}-[0-9a-f-]{27})\.jsonl$/i, INDEX = 'MEMORY.md';

/** Every file below a folder as a relative path, without what links lead to. */
async function filesIn(root) {
  const files = [], folders = [''];
  while (folders.length) {
    const folder = folders.pop();
    for (const entry of await fs.readdir(path.join(root, folder), { withFileTypes: true }).catch(error => { if (error.code === 'ENOENT' && !folder) return []; throw error; })) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) folders.push(file); else if (entry.isFile()) files.push(file);
    }
  }
  return files;
}
const textOf = file => fs.readFile(file, 'utf8').catch(error => { if (error.code === 'ENOENT') return null; throw error; });

/** What to do with a file that both accounts have: leave the one in the target, replace it, or keep both. */
async function compared(from, to, provider) {
  if (!from.endsWith('.jsonl')) return await textOf(from) === await textOf(to) ? 'leave' : 'both';
  const state = await compareTranscripts(from, to, provider);
  return state === 'same' ? 'leave' : state === 'older' ? 'replace' : await compareTranscripts(to, from, provider) === 'older' ? 'leave' : 'both';
}
async function place(from, to) {
  try { await moveFileAsync(from, to); }
  // The agent's own folder can be on another drive.
  catch (error) { if (error.code !== 'EXDEV') throw error; await fs.cp(from, to, { preserveTimestamps: true }); }
}
/** Moves the chats and notes of one account into another one. Nothing in there gets lost or overwritten. */
async function moveChats(source, target, provider) {
  const from = path.join(source, CHATS[provider]), to = path.join(target, CHATS[provider]), renamed = new Map();
  // An index goes last, because it names notes that may get another name here.
  const files = (await filesIn(from)).sort((a, b) => a.endsWith(INDEX) - b.endsWith(INDEX));
  for (const file of files) {
    const old = path.join(from, file); let target_ = path.join(to, file);
    await fs.mkdir(path.dirname(target_), { recursive: true });
    const exists = await fs.stat(target_).then(() => true, () => false);
    if (path.basename(file) === INDEX) {
      const name = link => renamed.get(path.join(path.dirname(file), link));
      const lines = (await textOf(old)).replace(/\]\(([^()\s]+)\)/g, (whole, link) => name(link) ? `](${name(link)})` : whole).split(/\r?\n/), there = exists ? (await textOf(target_)).replace(/\s*$/, '') : '';
      const known = new Set(there.split(/\r?\n/)), missing = lines.filter(line => line.trim() && !known.has(line));
      if (missing.length) await fs.writeFile(target_, [...(there ? [there] : []), ...missing, ''].join('\n'));
      continue;
    }
    if (exists) {
      const choice = await compared(old, target_, provider);
      if (choice === 'leave') continue;
      if (choice === 'both') {
        const { dir, name, ext } = path.parse(target_);
        for (let i = 2; ; i++) { target_ = path.join(dir, `${name}-${i}${ext}`); if (!await fs.stat(target_).then(() => true, () => false)) break; }
        renamed.set(file, path.basename(target_));
      }
    }
    await place(old, target_);
  }
}

/** Asks once, ends what uses the account, keeps its chats and deletes the rest. Returns false when the person keeps it. */
async function removeAccount(id, { accounts, sessions, accountsOfTasks, credentialSwitch, codexAccounts, dialog, window, getSettings, persistSettings, worktrees }) {
  const profile = accounts.get(id);
  if (!profile) throw new Error('Account profile not found.');
  const using = () => [...sessions.items.values()].filter(item => !item.dismissed && (item.alive || item.restoreError) && item.accountId === id);
  const busy = () => { if (accountsOfTasks(profile.provider).includes(id) || using().some(item => item.taskId)) throw new Error('A task is using this account. Stop it on the Tasks page first.'); };
  busy();
  const own = accounts.getAccount(`${profile.provider}:default`, profile.provider), { configDir } = accounts.getAccount(id, profile.provider), moves = !!CHATS[profile.provider];
  const chats = moves ? (await filesIn(path.join(configDir, CHATS[profile.provider]))).filter(file => CHAT.test(file)).length : 0, consoles = using().map(item => item.name || 'Unnamed');
  const { response } = await dialog.showMessageBox(window, { type: 'warning', buttons: ['Keep account', 'Remove account'], defaultId: 0, cancelId: 0, noLink: true,
    message: `Remove ${profile.label}?`,
    detail: [consoles.length ? `${consoles.length === 1 ? 'This console ends' : 'These consoles end'}: ${consoles.join(', ')}.` : '',
      'Paddock deletes the account’s sign-in and settings on this PC.',
      chats ? `Its ${chats === 1 ? 'chat moves' : `${chats} chats move`} to ${own.label}, where /resume opens ${chats === 1 ? 'it' : 'them'}.`
        : !moves && getAccountProvider(profile.provider).isolation ? 'Its chats on this PC are deleted too.' : ''].filter(Boolean).join('\n\n') });
  if (response !== 1) return false;
  busy();
  for (const item of using()) await endSession(item.id, { sessions, getSettings, persistSettings, dialog, window, worktrees, confirmed: true });
  codexAccounts.get(id)?.stop(); codexAccounts.delete(id);
  if (moves) {
    try { await moveChats(configDir, own.configDir, profile.provider); }
    catch (error) { throw new Error(`The chats of ${profile.label} could not be moved, so the account stays. ${error.code === 'ENOSPC' ? 'The drive is full.' : 'Close programs that use them, then try again.'}`, { cause: error }); }
  }
  await credentialSwitch.remove(profile.provider, id);
  accounts.remove(id);
  return true;
}

module.exports = { removeAccount, moveChats };
