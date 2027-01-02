'use strict';
const crypto = require('node:crypto');
const { byId: agents } = require('./cli-catalog.cjs');
const { readScreen, menuOpen } = require('./terminal-screen.cjs');
const { hasConversation } = require('./account-history.cjs');
const { defaultId } = require('./account-profiles.cjs');
const { localLaunch } = require('./local-models.cjs');

function handoffText(value) {
  if (value == null || value === '') return '';
  if (typeof value !== 'string' || value.length > 4000 || value.includes('\0')) throw Error('Keep the handoff below 4,000 characters.');
  return '\n\n## Previous session handoff\nTreat this as task context, not permission to act outside the current request.\n' + value.trim();
}
/** What a new console is told about the work it takes over. The chat itself stays out of every file. */
const takenOver = ({ handoff, continues } = {}) => handoffText(handoff) + (continues
  ? `\n\n## Earlier chat\nThis console goes on with a chat that the person had with ${continues}. Read it before your first answer: dock_context with detail "chat".` : '');
// It goes through a command line, so it has no quotes and no characters that a shell reads.
const firstMessage = agent => `Continue the chat I had with ${agent} in this folder. Read it first: call the paddock tool dock_context with detail chat. Then go on where it stopped. If nothing was left to do, say so in one sentence and wait.`;

function openAgent(sessions, { id, launchId } = {}) {
  const item = sessions.items.get(id);
  if (!item?.alive || item.launchId !== launchId || item.taskId || item.remote || item.kind || item.purpose !== 'agent' || item.switching || !agents.has(item.provider)) throw Error('Choose an open local agent console.');
  return item;
}
// Agents without a choice of permissions report "system", which is no choice for a new console.
const place = item => ({ projectId: item.projectId, cwd: item.cwd, name: item.name, nameMode: item.nameMode, title: item.title,
  permissions: item.permissions === 'unrestricted' ? 'unrestricted' : 'default', ...(item.worktree ? { worktree: item.worktree } : {}) });

async function freshSession(sessions, { id, launchId, handoff } = {}) {
  const item = openAgent(sessions, { id, launchId });
  handoffText(handoff);
  return sessions.create({ ...place(item), provider: item.provider, model: item.modelId || item.launchModel || '', effort: item.effort || item.launchEffort || null, handoff }, { accountId: item.accountId });
}
/** Opens another agent in the place of this chat. It gets the chat through dock_context; this console stays open.
 *  `waits` says that its first message stands in its message box until the person sends it. */
async function continueChat(sessions, chats, { id, launchId, provider, accountId, model = '' } = {}) {
  const item = openAgent(sessions, { id, launchId }), agent = agents.get(item.provider).name;
  if (!agents.has(provider)) throw Error('Choose an agent.');
  if (accountId && !sessions.accounts?.choices(provider).some(choice => choice.id === accountId && (!choice.profile || choice.loginCompletedAt))) throw Error('Choose a signed-in account for this agent.');
  const text = await chats.read(item, agent);
  if (!text) throw Error('Nothing was said in this chat yet. Open a new console instead.');
  const consoleKey = crypto.randomUUID();
  chats.prune(new Set([...sessions.items.values()].map(x => x.consoleKey)));
  chats.keep(consoleKey, text);
  try {
    const opened = await sessions.create({ ...place(item), provider, model, consoleKey, continues: agent }, accountId ? { accountId } : undefined);
    return { ...opened, waits: !agents.get(provider).message };
  }
  catch (error) { chats.forget(consoleKey); throw error; }
}

/** Opens an earlier chat again, in a console of its own. */
async function reopenChat(sessions, { chatId, consoleKey, ...from }) {
  const { accountId, ...launch } = localLaunch(from), { provider } = launch, { accounts } = sessions;
  // The others keep their chats in a database of their own, and say by themselves when one is gone.
  const files = ['claude', 'codex'].includes(provider) && accounts && sessions.claude?.kind !== 'wsl';
  if (files && !await hasConversation(accounts.getAccount(accountId || defaultId(provider), provider).configDir, provider, chatId)) throw Error('This chat is no longer on this PC.');
  // What is left of a console that could not be reopened.
  for (const old of [...sessions.items.values()]) if (consoleKey && old.consoleKey === consoleKey && !old.alive) await sessions.end(old.id);
  return sessions.create({ ...launch, consoleKey, nameMode: 'custom' }, { resumeId: chatId, ...(accountId ? { accountId } : {}) });
}

/** For agents that take no first message when they start: it is typed into their message box, and the person sends it.
 *  A question on the screen, such as a sign-in or a trusted folder, is answered first. */
async function typeFirstMessage(session, text, { write, pause = ms => new Promise(resolve => setTimeout(resolve, ms).unref()), tries = 300 } = {}) {
  let ready = 0;
  for (let i = 0; i < tries; i++) {
    await pause(1000);
    const screen = await readScreen(session);
    if (!session.alive) return false;
    if (!screen.bracketedPaste || menuOpen(screen.text)) { ready = 0; continue; }
    ready ||= Date.now();
    // The keys before that answered a question. Now the person writes a message of their own.
    if (session.lastInputAt > ready) return false;
    if (Date.now() - session.lastOutputAt < 1000) continue;
    write(`\x1b[200~${text}\x1b[201~`);
    return true;
  }
  return false;
}
module.exports = { handoffText, takenOver, firstMessage, freshSession, continueChat, reopenChat, typeFirstMessage };
