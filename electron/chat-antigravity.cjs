'use strict';
// The record that Antigravity keeps of a conversation, as items of the phone's chat. Its results name no call: they
// follow the calls of one answer in the same order.
const fs = require('node:fs/promises'), path = require('node:path');
const { TEXT, clip, planText, toolStep } = require('./chat-steps.cjs');
const { inside } = require('./account-profiles.cjs');

const TIMES = /^(?:(?:Created|Completed) At:[^\n]*\n?)+/;
const EXIT = /^Command exited with code (-?\d+)\./m;
const edited = ({ Target, Replacement, Edits }) => Array.isArray(Edits)
  ? { old_string: Edits.map(x => x?.Target ?? '').join('\n'), new_string: Edits.map(x => x?.Replacement ?? '').join('\n') }
  : { old_string: Target ?? '', new_string: Replacement ?? '' };
// Its tools under the names that the steps of the other agents have.
const TOOLS = {
  run_command: x => ['Shell', { command: x.CommandLine, description: x.toolSummary }],
  read_file: x => ['Read', { file_path: x.Path }],
  view_file: x => ['Read', { file_path: x.AbsolutePath }],
  write_file: x => ['Write', { file_path: x.Path, content: x.Content }],
  edit_file: x => ['Edit', { file_path: x.Path, ...edited(x) }],
  search_web: x => ['Web', { query: x.query }],
  call_mcp_tool: x => [`mcp__${x.ServerName}__${x.ToolName}`, x.Arguments],
  invoke_subagent: x => ['Agent', { description: x.Role, prompt: x.Prompt }],
  update_steps: x => ['Steps', { description: (Array.isArray(x.steps) ? x.steps : []).map(y => y?.title).filter(Boolean).join(', ') }],
  ask_question: x => ['AskUserQuestion', { questions: (Array.isArray(x.questions) ? x.questions : []).map(y => ({ question: y?.question, multiSelect: y?.is_multi_select === true,
    options: (Array.isArray(y?.options) ? y.options : []).map(z => typeof z === 'string' ? { label: z } : z) })) }]
};

/** Adds one line of the record to a ChatLog. */
function antigravityEntry(log, entry, at) {
  const text = typeof entry.content === 'string' ? entry.content : '';
  if (entry.type === 'USER_INPUT') {
    log.stopOpenTools();
    // Around the message stand the time and changed settings, which the program adds.
    const said = (/<USER_REQUEST>\n?([\s\S]*?)\n?<\/USER_REQUEST>/.exec(text)?.[1] ?? text).trim();
    if (said) log.put(`${at}:0`, { kind: 'user', text: clip(said, TEXT) });
  } else if (entry.type === 'PLANNER_RESPONSE') {
    if (text.trim()) log.put(`${at}:0`, { kind: 'assistant', text: clip(text.trim(), TEXT) });
    log.awaited = (Array.isArray(entry.tool_calls) ? entry.tool_calls : []).map(({ name, args }, index) => {
      const values = args && typeof args === 'object' ? args : {}, id = `${at}:${index + 1}`, plan = name === 'exit_plan_mode' && planText('ExitPlanMode', values);
      if (plan) { log.put(id, { kind: 'assistant', text: plan }); return null; }
      log.startTool(id, id, toolStep(...(Object.hasOwn(TOOLS, name) ? TOOLS[name](values) : [name, values]), log.cwd));
      return id;
    });
  } else if (entry.type === 'GENERIC') {
    const id = log.awaited?.shift(), result = text.replace(TIMES, '').trim();
    if (id) log.finishTool(id, result, entry.status === 'ERROR' || Number(EXIT.exec(result)?.[1]) ? 'error' : 'done');
  } else if (entry.type === 'ERROR_MESSAGE') {
    const failure = (text.replace(TIMES, '') || String(entry.error || '')).trim();
    if (failure) log.put(`${at}:0`, { kind: 'assistant', text: clip(failure, TEXT) });
  } else if (entry.type === 'CHECKPOINT') log.notes = { n: log.n, text: text.trim() };
}

/** The record of one conversation. It stands in a folder named after the conversation. */
async function antigravityRecord(home, sessionId) {
  const root = await fs.realpath(path.join(home, '.gemini/antigravity-cli/brain'));
  for (const name of ['transcript_full.jsonl', 'transcript.jsonl']) {
    const file = path.join(root, sessionId, '.system_generated/logs', name), stat = await fs.lstat(file).catch(() => null);
    if (stat?.isFile() && inside(root, await fs.realpath(file))) return file;
  }
  throw new Error('No conversation history.');
}

module.exports = { antigravityEntry, antigravityRecord };
