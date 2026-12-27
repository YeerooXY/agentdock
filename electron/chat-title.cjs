'use strict';
// The name an agent gives its own chat, after the task it works on. A name from the person always wins.
const path = require('node:path');
const { textResult } = require('./tool-contract.cjs');
const LENGTH = 48;
const clean = value => String(value ?? '').replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ').replace(/ {2,}/g, ' ').trim().replace(/^["'`]+|["'`.]+$/g, '').slice(0, LENGTH).trim();

/** Whether the console still has the name of its folder or project, so an agent may name it. */
function unnamed(item, projects) {
  return ['project', 'folder'].includes(item.nameMode) || [path.basename(item.cwd || ''), projects?.get(item.projectId)?.name].includes(item.name);
}
/** What the lists show. */
const shownName = item => item.title || item.name;

/** The name_chat tool. It never fails a turn: an agent without a console of its own just learns that. */
function nameChat(sessions, id, args) {
  const item = id ? sessions?.items.get(id) : null, title = clean(args?.title);
  if (!item?.alive || item.taskId || item.kind) return textResult('This chat has no name to change. Go on with the task.');
  if (!title) return textResult('Give a title of two to five words, for example {"title":"Fix the login page"}.', true);
  if (!unnamed(item, sessions.projects)) return textResult(`The person named this chat "${item.name}". It keeps that name. Go on with the task.`);
  if (item.title !== title) { item.title = title; sessions.emit('changed'); }
  return textResult(`This chat is now called "${title}".`);
}
module.exports = { clean, nameChat, shownName };
