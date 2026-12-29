'use strict';
// How a program tells what goes on after its reply. `marks`: a line of its record without any of them is skipped.
// `note` takes one entry of the record. `goesOn` tells without the record whether something goes on now, or null when that
// is not certain. `tellsEnds` is false for a program that writes down only what it starts.
const fs = require('node:fs/promises');
const path = require('node:path');

const textOf = content => typeof content === 'string' ? content : Array.isArray(content) ? content.map(part => part?.text || '').join('\n') : '';
const isRunning = pid => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };

/** The state that Claude Code writes about each of its open chats, or null without one. */
async function claudeStatus(session) {
  const folder = path.join(session.accountConfigDir, 'sessions'), pid = session.terminal?.pid;
  const read = async name => JSON.parse(await fs.readFile(path.join(folder, name), 'utf8'));
  const own = await read(`${pid}.json`).catch(() => null);
  if (own) return own.status || null;
  // Some installations start the program through another one, so its own number is not known here.
  const names = (await fs.readdir(folder).catch(() => [])).filter(name => /^\d+\.json$/.test(name));
  const states = (await Promise.all(names.map(name => read(name).catch(() => null)))).filter(state => state?.sessionId === session.providerSessionId && isRunning(state.pid));
  return states.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0]?.status || null;
}

// A watcher whose time is up has no status, only a message of its own.
const NOTICE = /<task-id>([\w-]+)<\/task-id>(?:(?!<\/task-notification>)[\s\S])*?(?:<status>\w+<\/status>|<event>\[Monitor (?:expired|stopped)\b)/g;
const claudeBackground = Object.freeze({
  marks: ['"tool_use"', '"backgroundTaskId"', '"taskId"', '"async_launched"', '"task_id"', '<task-notification>'],
  note(entry, notes) {
    if (entry.isSidechain) return;
    const content = entry.message?.content, blocks = Array.isArray(content) ? content : [], result = entry.toolUseResult;
    for (const block of blocks) if (block.type === 'tool_use') notes.called(block.id, block.input?.description || block.input?.command || block.name);
    // The end of a command comes as a message of its own, at once or after the reply that is being written.
    const notice = entry.type === 'queue-operation' ? entry.content : entry.type === 'attachment' ? entry.attachment?.prompt : typeof content === 'string' ? content : null;
    if (typeof notice === 'string' && /^\s*<task-notification>/.test(notice)) for (const [, id] of notice.matchAll(NOTICE)) notes.ended(id);
    if (entry.type !== 'user' || !result || typeof result !== 'object') return;
    const id = result.backgroundTaskId || (result.status === 'async_launched' ? result.agentId : 'persistent' in result && 'timeoutMs' in result ? result.taskId : null);
    if (id) notes.started(id, notes.calls.get(blocks.find(block => block.type === 'tool_result')?.tool_use_id));
    else if (result.task_id && /^Successfully stopped/.test(result.message || '')) notes.ended(result.task_id);
  },
  // "shell": a command or a watcher goes on. "busy" although the reply is finished: another agent works. For a moment
  // that is also so at the end of every reply, so it counts only when the next look finds it again.
  async goesOn(session, notes) {
    const status = await claudeStatus(session), before = notes.status;
    notes.status = status;
    if (status === 'busy') return before === 'busy' ? true : null;
    return status === 'shell';
  }
});

const codexBackground = Object.freeze({
  marks: ['"exec_command"', 'with session ID', '"CommandExecution"', 'command_sessions'],
  note(entry, notes) {
    const item = entry.payload || {};
    if (item.type === 'function_call' && item.name === 'exec_command') { try { notes.called(item.call_id, JSON.parse(item.arguments).cmd); } catch {} }
    else if (item.type === 'function_call_output') {
      const id = /^Process running with session ID (\d+)/m.exec(textOf(item.output))?.[1];
      if (id && notes.calls.has(item.call_id)) notes.started(id, notes.calls.get(item.call_id));
    } else if (item.type === 'item_completed' && item.item?.type === 'CommandExecution') notes.ended(item.item.process_id);
    // Only versions that write down which commands still run also write down when one of them ends.
    else if (JSON.stringify(item).includes('command_sessions')) notes.sessions = true;
  },
  tellsEnds: notes => notes.sessions === true
});

module.exports = { claudeBackground, codexBackground };
