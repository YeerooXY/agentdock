'use strict';
const fs = require('node:fs/promises');
const { constants, createReadStream } = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const readline = require('node:readline');
const { inside } = require('./account-profiles.cjs');
const { moveFileAsync } = require('./move-file.cjs');

// Long conversations reach hundreds of megabytes, so files are compared and copied in pieces.
const HEAD_BYTES = 256 * 1024, CHUNK_BYTES = 4 * 1024 * 1024;
const MAX_SCAN_ENTRIES = 50000;
// Where a CLI keeps its conversations inside its own folder.
const historyFolder = provider => provider === 'codex' ? 'sessions' : 'projects';
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const canonical = value => { const result = path.resolve(value).replace(/[\\/]+$/, ''); return process.platform === 'win32' ? result.toLowerCase() : result; };

async function checkedRoot(configDir, name) {
  const config = await fs.realpath(configDir);
  const root = path.join(config, name);
  let stat;
  try { stat = await fs.lstat(root); } catch (error) { if (error.code === 'ENOENT') return { config, root, exists: false }; throw error; }
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Conversation history is linked or unavailable. Keep the current console open.');
  const real = await fs.realpath(root);
  if (!inside(config, real)) throw new Error('Conversation history moved outside its account folder. Keep the current console open.');
  return { config, root: real, exists: true };
}

async function firstLine(file) {
  const fd = await fs.open(file, 'r');
  try {
    const stat = await fd.stat();
    if (!stat.isFile() || !stat.size) throw new Error('The conversation history is empty or unreadable. Keep the current console open.');
    const buffer = Buffer.alloc(Math.min(stat.size, HEAD_BYTES));
    const { bytesRead } = await fd.read(buffer, 0, buffer.length, 0);
    const bytes = buffer.subarray(0, bytesRead), newline = bytes.indexOf(0x0a);
    if (newline < 0 && stat.size > bytesRead) throw new Error('Conversation metadata is too large to verify. Keep the current console open.');
    const line = bytes.subarray(0, newline < 0 ? bytes.length : newline);
    return new TextDecoder('utf-8', { fatal: true }).decode(line.at(-1) === 0x0d ? line.subarray(0, -1) : line);
  } finally { await fd.close(); }
}

function matchingId(provider, line, sessionId) {
  let record; try { record = JSON.parse(line); } catch { return false; }
  if (provider === 'codex') return record?.type === 'session_meta' && record?.payload?.id === sessionId;
  return record?.sessionId === sessionId || record?.session_id === sessionId || record?.session === sessionId;
}

function hasCodexHistoryDependency(line) {
  try { return JSON.parse(line).payload?.history_base != null; } catch { return true; }
}

// The regular file behind `file` inside `root` if it holds this conversation, else null.
async function conversationFile(file, root, provider, sessionId) {
  const info = await fs.lstat(file);
  if (!info.isFile() || info.isSymbolicLink()) return null;
  const real = await fs.realpath(file);
  if (!inside(root, real)) return null;
  const line = await firstLine(real);
  return matchingId(provider, line, sessionId) ? { real, line } : null;
}

async function candidates(root, provider, sessionId) {
  const matches = [], stack = [{ dir: root, relative: '' }];
  let visited = 0;
  const deadline = Date.now() + 8000;
  while (stack.length) {
    if (Date.now() > deadline || visited > MAX_SCAN_ENTRIES) throw new Error('Conversation history could not be searched safely. Keep the current console open.');
    const { dir, relative } = stack.pop();
    const handle = await fs.opendir(dir);
    for await (const entry of handle) {
      visited++;
      if (visited > MAX_SCAN_ENTRIES) throw new Error('Conversation history could not be searched safely. Keep the current console open.');
      const file = path.join(dir, entry.name), childRelative = path.join(relative, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        const stat = await fs.lstat(file);
        if (!stat.isDirectory() || stat.isSymbolicLink() || !inside(root, await fs.realpath(file))) continue;
        stack.push({ dir: file, relative: childRelative });
      } else if (entry.isFile()) {
        const lower = entry.name.toLowerCase();
        if (provider === 'codex' && lower.includes(sessionId.toLowerCase()) && /\.jsonl\.(?:zst|gz|br|zip)$/.test(lower)) {
          throw new Error('This Codex history uses a compressed transcript that Paddock cannot transfer yet. Keep the current console open.');
        }
        const expected = provider === 'codex'
          ? lower.endsWith('.jsonl') && lower.includes(sessionId.toLowerCase())
          : lower === `${sessionId.toLowerCase()}.jsonl`;
        if (expected) matches.push({ file, relative: childRelative });
      }
    }
  }
  return matches;
}

// Whether the CLI has saved this conversation. It creates the file with the first message.
async function hasConversation(configDir, provider, sessionId) {
  if (!sessionId) return false;
  const { root, exists } = await checkedRoot(configDir, historyFolder(provider));
  return exists && (await candidates(root, provider, sessionId)).length > 0;
}

async function findConversation(configDir, provider, sessionId) {
  if (!['codex', 'claude'].includes(provider) || !UUID.test(sessionId || '')) throw new Error('This console has no resumable conversation ID.');
  const { root, exists } = await checkedRoot(configDir, historyFolder(provider));
  if (!exists) throw new Error('The selected conversation history was not found. Keep the current console open.');
  const files = await candidates(root, provider, sessionId);
  const valid = [];
  for (const candidate of files) {
    const found = await conversationFile(candidate.file, root, provider, sessionId);
    if (found) valid.push({ ...candidate, file: found.real, line: found.line });
  }
  if (valid.length !== 1) throw new Error(valid.length ? 'More than one matching conversation was found. Keep the current console open.' : 'The selected conversation could not be verified. Keep the current console open.');
  if (provider === 'codex' && hasCodexHistoryDependency(valid[0].line)) throw new Error('This Codex history depends on another rollout file. Keep the current console open.');
  return { root, file: valid[0].file, relative: valid[0].relative };
}

async function ensureSafeDirectories(root, relative) {
  const segments = relative.split(path.sep);
  if (!segments.length || segments.some(x => !x || x === '.' || x === '..')) throw new Error('Conversation history path is invalid.');
  let current = root;
  for (const segment of segments.slice(0, -1)) {
    current = path.join(current, segment);
    try { await fs.mkdir(current); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    const stat = await fs.lstat(current), real = await fs.realpath(current);
    if (!stat.isDirectory() || stat.isSymbolicLink() || !inside(root, real)) throw new Error('Conversation history path is linked or unavailable. Keep the current console open.');
    current = real;
  }
  return path.join(current, segments.at(-1));
}

// Lines a CLI writes about itself while it closes: what it cost, the last prompt,
// the last token count. Losing them loses nothing of the conversation.
function isMessage(provider, line) {
  let record; try { record = JSON.parse(line); } catch { return true; }
  if (provider === 'claude') return ['user', 'assistant'].includes(record?.type);
  return !(record?.type === 'turn_context' || (record?.type === 'event_msg' && ['token_count', 'shutdown_complete'].includes(record.payload?.type)));
}

// Whether `copy` can be replaced by the longer `current` without losing messages.
async function compareTranscripts(current, copy, provider) {
  const a = await fs.open(current, 'r'), b = await fs.open(copy, 'r');
  let at = 0, lineStart = 0;
  try {
    const one = Buffer.allocUnsafe(CHUNK_BYTES), two = Buffer.allocUnsafe(CHUNK_BYTES);
    for (;;) {
      const [x, y] = await Promise.all([a.read(one, 0, CHUNK_BYTES, at), b.read(two, 0, CHUNK_BYTES, at)]);
      const read = Math.min(x.bytesRead, y.bytesRead);
      let same = read;
      if (!one.subarray(0, read).equals(two.subarray(0, read))) { same = 0; while (one[same] === two[same]) same++; }
      const newline = one.subarray(0, same).lastIndexOf(0x0a);
      if (newline >= 0) lineStart = at + newline + 1;
      at += same;
      if (same < read || !read) break;
    }
    if ((await a.stat()).size === at && (await b.stat()).size === at) return 'same';
  } finally { await a.close(); await b.close(); }
  const rest = createReadStream(copy, { start: lineStart });
  try { for await (const line of readline.createInterface({ input: rest, crlfDelay: Infinity })) if (line.trim() && isMessage(provider, line)) return 'different'; }
  finally { rest.destroy(); }
  return 'older';
}

async function placeTranscript(root, relative, source, provider, sessionId, isTargetInUse = () => false) {
  const file = await ensureSafeDirectories(root, relative);
  const parent = await fs.realpath(path.dirname(file));
  if (!inside(root, parent)) throw new Error('Conversation history path moved outside its account folder. Keep the current console open.');
  const temp = path.join(parent, `.${path.basename(file)}.${crypto.randomUUID()}.paddock-tmp`);
  const unchanged = (before, after) => before.size === after.size && before.mtimeMs === after.mtimeMs;
  try {
    const before = await fs.stat(source);
    await fs.copyFile(source, temp, constants.COPYFILE_EXCL);
    const copy = await fs.open(temp, 'r+');
    try { await copy.chmod(0o600); await copy.sync(); } finally { await copy.close(); }
    if (!unchanged(before, await fs.stat(source)) || (await fs.stat(temp)).size !== before.size) throw new Error('The CLI is still saving this conversation. Wait a moment and try again.');
    const existing = await fs.lstat(file).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (existing) {
      const state = await conversationFile(file, root, provider, sessionId) ? await compareTranscripts(temp, file, provider) : 'different';
      if (state === 'same') return before.size;
      if (state === 'different') throw new Error('The target account already has different history for this conversation. Keep the current console open.');
      if (isTargetInUse()) throw new Error('Another console is using this conversation in the target account. Keep both consoles open.');
      if (!unchanged(existing, await fs.lstat(file))) throw new Error('The target conversation changed. Keep the current console open.');
    }
    const currentParent = await fs.realpath(path.dirname(file));
    if (canonical(currentParent) !== canonical(parent) || !inside(root, currentParent)) throw new Error('Conversation history path changed. Keep the current console open.');
    await moveFileAsync(temp, file);
    if (!await conversationFile(file, root, provider, sessionId) || (await fs.stat(file)).size !== before.size) throw new Error('The copied conversation could not be verified. Keep the current console open.');
    return before.size;
  } catch (error) {
    if (error.code === 'ENOSPC') throw new Error('There is not enough free space on this drive to copy the conversation. Free some space, then switch again.');
    throw error;
  } finally { await fs.rm(temp, { force: true }); }
}

async function copyConversation({ sourceConfig, targetConfig, provider, sessionId, isTargetInUse }) {
  const found = await findConversation(sourceConfig, provider, sessionId);
  const targetRoot = path.join(await fs.realpath(targetConfig), historyFolder(provider));
  try { await fs.mkdir(targetRoot); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  const targetStat = await fs.lstat(targetRoot), targetReal = await fs.realpath(targetRoot), targetConfigReal = await fs.realpath(targetConfig);
  if (!targetStat.isDirectory() || targetStat.isSymbolicLink() || !inside(targetConfigReal, targetReal)) throw new Error('The target account history folder is linked or unavailable. Keep the current console open.');
  const bytes = await placeTranscript(targetReal, found.relative, found.file, provider, sessionId, isTargetInUse);
  return { path: found.relative, bytes };
}

module.exports = { compareTranscripts, copyConversation, findConversation, hasConversation, matchingId, inside, checkedRoot, candidates, UUID };
