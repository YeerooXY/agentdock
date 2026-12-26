'use strict';
// A usage check opens the agent for a moment. Kiro and Cursor save an empty chat every time, and Cursor leaves a
// temporary file of a megabyte when it is stopped while it writes. This removes both, also those of earlier checks.
const fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { processAlive } = require('./platform.cjs');

const list = folder => fs.readdir(folder).catch(() => []);
const json = async file => JSON.parse(await fs.readFile(file, 'utf8'));
// An entry can be in use or unreadable. The next check looks again.
const each = async (names, work) => { for (const name of names) try { await work(name); } catch { /* It stays. */ } };

/** Kiro keeps the chats of all folders together: <id>.json for the chat and <id>.jsonl for its messages. */
async function kiro(folder, home = os.homedir()) {
  const chats = path.join(home, '.kiro', 'sessions', 'cli');
  await each((await list(chats)).filter(name => name.endsWith('.jsonl')), async name => {
    const messages = path.join(chats, name), chat = path.join(chats, name.slice(0, -1));
    if ((await fs.stat(messages)).size || path.relative(folder, (await json(chat)).cwd)) return;
    await fs.rm(chat); await fs.rm(messages);
  });
}

/** Cursor has a folder of chats for each working folder, named after its MD5. */
async function cursor(folder, home = os.homedir()) {
  const own = path.join(home, '.cursor'), chats = path.join(own, 'chats', crypto.createHash('md5').update(folder).digest('hex'));
  await each(await list(chats), async name => {
    const chat = await json(path.join(chats, name, 'meta.json'));
    if (chat.cwd === folder && chat.hasConversation === false) await fs.rm(path.join(chats, name), { recursive: true });
  });
  await each(await list(own), async name => {
    const writer = /^statsig-cache\.json\.(\d+)\.[0-9a-f-]{36}\.tmp$/.exec(name)?.[1];
    if (writer && !processAlive(Number(writer))) await fs.rm(path.join(own, name));
  });
}

module.exports = { kiro, cursor };
