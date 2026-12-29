'use strict';
// The chat that OpenCode keeps in its own database, as items of the phone's chat. A part of an answer stands there once
// it is finished, a step and a thought already when they start.
const fs = require('node:fs'), path = require('node:path');
const { openCodeFolder } = require('./opencode-auth.cjs');
const { TEXT, clip, firstLine, outputText, previewId, askedQuestions, givenAnswers, requestText, toolStep, codexStep } = require('./chat-steps.cjs');

const MOST = 2000, THOUGHT = 8000;
// What OpenCode adds to a message in the person's name is marked as synthetic.
const WRITTEN = "json_extract(p.data, '$.type') = 'text' AND json_extract(p.data, '$.synthetic') IS NOT 1";
// The rows are chosen by their keys alone, as a step can hold a long output.
const PARTS = `WITH chosen AS (SELECT p.id FROM part p JOIN message m ON m.id = p.message_id WHERE p.session_id IN (SELECT value FROM json_each(?)) AND max(p.time_updated, m.time_updated) >= ? ORDER BY p.message_id DESC, p.id DESC LIMIT ?)
  SELECT p.id, p.message_id AS message, p.time_updated AS at, p.data, m.time_updated AS told, m.data AS info,
  CASE WHEN json_extract(m.data, '$.role') = 'user' THEN (SELECT count(*) FROM part f WHERE f.message_id = m.id AND json_extract(f.data, '$.mime') LIKE 'image/%') END AS images
  FROM chosen JOIN part p ON p.id = chosen.id JOIN message m ON m.id = p.message_id`;
const FAILURES = "SELECT id AS message, '~' AS id, time_updated AS told, data AS info FROM message WHERE session_id IN (SELECT value FROM json_each(?)) AND time_updated >= ? AND json_extract(data, '$.error') IS NOT NULL ORDER BY id DESC LIMIT ?";
const FIRST = `SELECT json_extract(p.data, '$.text') AS text FROM part p JOIN message m ON m.id = p.message_id WHERE p.session_id = ? AND json_extract(m.data, '$.role') = 'user' AND ${WRITTEN} ORDER BY p.message_id, p.id LIMIT 1`;

const edits = list => ({ old_string: list.map(x => x?.oldString ?? '').join('\n'), new_string: list.map(x => x?.newString ?? '').join('\n') });
// Its tools under the names that the steps of the other agents have.
const TOOLS = {
  bash: x => ['Shell', x],
  read: x => ['Read', { file_path: x.filePath }],
  list: x => ['List', x],
  glob: x => ['Glob', x],
  grep: x => ['Grep', x],
  write: x => ['Write', { file_path: x.filePath, content: x.content }],
  edit: x => ['Edit', { file_path: x.filePath, ...edits([x]) }],
  multiedit: x => ['Edit', { file_path: x.filePath, ...edits(Array.isArray(x.edits) ? x.edits : []) }],
  webfetch: x => ['Web', { url: x.url }],
  websearch: x => ['Web', { query: x.query }],
  task: x => ['Agent', { description: x.description, prompt: x.prompt }],
  todowrite: x => ['Steps', { description: (Array.isArray(x.todos) ? x.todos : []).map(y => y?.content).filter(Boolean).join(', ') }],
  question: x => ['AskUserQuestion', { questions: (Array.isArray(x.questions) ? x.questions : []).map(y => ({ ...y, multiSelect: y?.multiple === true })) }]
};
const named = (tool, input) => Object.hasOwn(TOOLS, tool) ? TOOLS[tool](input) : [tool.replace(/^paddock_/, 'mcp__paddock__'), input];
// The person said no, or stopped it.
const REFUSED = /^(?:The user (?:rejected permission|dismissed)|Tool execution (?:was )?aborted)/, TYPED = /^The user rejected permission[^\n]*?with the following feedback: ([\s\S]+)/;

/** A new revision only for what is new: the same rows are read again while their answer goes on. */
function put(log, id, fields) {
  const before = log.items.get(id);
  if (!before || Object.entries(fields).some(([key, value]) => before[key] !== value)) log.put(id, fields);
}
function step(log, id, { tool, callID, state = {} }, over) {
  const [name, values] = named(String(tool), state.input || {}), open = ['pending', 'running'].includes(state.status), error = String(state.error || '');
  const fields = tool === 'apply_patch' ? codexStep({ name: 'Edit', input: state.input || {} }, log.cwd) : toolStep(name, values, log.cwd);
  const typed = TYPED.exec(error)?.[1].trim() || givenAnswers(state.metadata?.answers), printed = typed || REFUSED.test(error) ? '' : error || String(state.output || '');
  const status = open ? over ? 'stopped' : 'running' : REFUSED.test(error) ? 'stopped' : error || state.metadata?.exit ? 'error' : 'done';
  if (open && !over) log.calls.set(callID, { digest: callID, name, file: values.file_path, text: requestText(name, values, log.cwd), questions: askedQuestions(values) });
  else log.endCall(callID);
  const preview = fields.name === 'Preview' && status === 'done' ? previewId(printed) : null;
  put(log, id, { kind: 'tool', ...fields, status, ...(preview ? { preview } : { output: outputText(fields.name, printed) }) });
  if (typed) put(log, `${id}:answer`, { kind: 'user', text: clip(typed, TEXT) });
}
function thought(log, id, { text = '', time = {} }, over) {
  const said = text.trim(), status = time.end ? 'done' : over ? 'stopped' : 'running';
  // Some models keep their thoughts to themselves.
  if (said || status === 'running' || log.items.has(id)) put(log, id, { kind: 'tool', name: 'Thinking', summary: firstLine(said), detail: clip(said, THOUGHT), status });
}
function add(log, { id, message, at, data, info, images }) {
  const answer = JSON.parse(info);
  if (!data) {
    const why = answer.error?.data?.message || answer.error?.name;
    if (why && answer.error.name !== 'MessageAbortedError') put(log, `${message}:error`, { kind: 'assistant', text: clip(why, TEXT) });
    return;
  }
  // What an answer or an earlier launch of the program left open ended with it.
  const part = JSON.parse(data), over = !!answer.time?.completed || at < log.startedAt;
  if (part.type === 'tool') step(log, id, part, over);
  else if (part.type === 'reasoning') thought(log, id, part, over);
  else if (part.type !== 'text' || part.synthetic || !part.text?.trim()) return;
  else if (answer.role === 'user') put(log, id, { kind: 'user', text: clip(part.text.trim(), TEXT), ...(images ? { images } : {}) });
  // The notes that OpenCode makes of the older part, for itself.
  else if (answer.summary === true) { if (log.notes?.text !== part.text.trim()) log.notes = { n: log.n, text: part.text.trim() }; }
  else put(log, id, { kind: 'assistant', text: clip(part.text.trim(), TEXT) });
}

function open(home) {
  const file = path.join(openCodeFolder({ home }), 'opencode.db');
  if (!fs.existsSync(file)) return null;
  return { file, database: new (require('node:sqlite').DatabaseSync)(file, { readOnly: true }) };
}
/** Adds what the chats gained since the last read. Several belong to one piece of work, the oldest first. False when a part
 *  is gone, so that they have to be read again. */
function readOpenCode(log, list, home) {
  const found = open(home);
  if (!found) return true;
  try {
    const { database, file } = found, since = log.offset, limit = log.file ? -1 : Math.min(MOST, log.keep * 2), chats = JSON.stringify(list);
    const { count } = database.prepare('SELECT count(*) AS count FROM part WHERE session_id IN (SELECT value FROM json_each(?))').get(chats);
    if (count < log.parts) return false;
    const rows = [...database.prepare(PARTS).all(chats, since, limit), ...database.prepare(FAILURES).all(chats, since, limit)];
    rows.sort((a, b) => a.message < b.message || a.message === b.message && a.id < b.id ? -1 : 1);
    if (!log.file) log.cut = count > limit;
    log.file = file; log.parts = count;
    for (const row of rows) { add(log, row); log.offset = Math.max(log.offset, row.at || 0, row.told); }
    return true;
  } finally { found.database.close(); }
}
/** The first message of the person. */
function firstOpenCode(chat, home) {
  const found = open(home);
  try { return found?.database.prepare(FIRST).get(chat)?.text?.trim() || ''; } finally { found?.database.close(); }
}

module.exports = { readOpenCode, firstOpenCode };
