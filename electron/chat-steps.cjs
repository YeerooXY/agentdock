'use strict';
// How the steps of an agent read in the phone's chat: a name, one line, and what a tap shows.
const TEXT = 20000, DETAIL = 4000, OUTPUT = 1500;

const unixLines = text => text.replaceAll('\r\n', '\n');
const clip = (value, limit) => {
  const text = String(value ?? '');
  return unixLines(text.length > limit ? `${text.slice(0, limit)}\n…` : text);
};
// A command says at its end whether it worked.
const clipStart = (value, limit) => {
  const text = String(value ?? '').trimEnd();
  return unixLines(text.length > limit ? `…\n${text.slice(-limit)}` : text);
};
// Lines of marks alone, such as the opening of a here-string, say nothing.
const firstLine = value => { const lines = String(value ?? '').split(/\r?\n/).map(x => x.trim()); return (lines.find(x => /[\p{L}\p{N}]/u.test(x)) || lines.find(Boolean) || '').slice(0, 160); };
const resultText = content => typeof content === 'string' ? content
  : Array.isArray(content) ? content.map(x => typeof x === 'string' ? x : x?.text || '').filter(Boolean).join('\n') : '';
const SHELLS = new Set(['Bash', 'PowerShell', 'Shell']), NOTE = /^user_note: /;
const NAMES = { AskUserQuestion: 'Question', request_user_input: 'Question', request_user_input_async: 'Question', local_shell: 'Shell' };
const outputText = (name, output) => SHELLS.has(name) ? clipStart(output, OUTPUT) : clip(output, OUTPUT);
/** What a command of the person printed. They asked for it, so it may be longer than the output of a step. */
const printedStep = (output, status = 'done', nothing = 'None') => ({ kind: 'tool', name: 'Output', summary: firstLine(output) || nothing, detail: '', output: clipStart(output, TEXT), status });

/** A file in the folder of the console, named from there. Any other path stays as it is. */
function ownPath(value, cwd) {
  const path = String(value ?? ''), file = path.replaceAll('\\', '/'), folder = String(cwd ?? '').replaceAll('\\', '/').replace(/\/+$/, '');
  // Only Windows takes C:/Bakery and c:/bakery for the same folder.
  const same = /^[a-z]:/i.test(folder) ? text => text.toLowerCase() : text => text;
  return folder && same(file).startsWith(`${same(folder)}/`) ? file.slice(folder.length + 1) : path;
}
/** A path for one line of a phone: the file name, and as many of its folders as fit in front. */
function shortPath(value, cwd) {
  const file = ownPath(value, cwd).replaceAll('\\', '/'), parts = file.split('/').filter(Boolean);
  let short = parts.pop() || file;
  while (parts.length && parts.at(-1).length + short.length < 28) short = `${parts.pop()}/${short}`;
  return parts.length ? `…/${short}` : file;
}

// Claude's AskUserQuestion input: at most four questions of a few options.
function askedQuestions(input) {
  if (!Array.isArray(input?.questions)) return null;
  const text = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : '';
  const questions = input.questions.slice(0, 8).map(x => ({
    question: text(x?.question, 2000), header: text(x?.header, 80), multiple: x?.multiSelect === true,
    options: (Array.isArray(x?.options) ? x.options : []).slice(0, 20).map(y => ({ label: text(y?.label, 500), description: text(y?.description, 2000) }))
  }));
  return questions.length && questions.every(x => x.question && x.options.length && x.options.every(y => y.label)) ? questions : null;
}
const askedText = questions => questions.map(x => [x.question, ...x.options.map(y => `- ${y.label}${y.description ? `: ${y.description}` : ''}`)].join('\n')).join('\n\n');
/** What the person answered: Claude keeps { question: answer }, Codex { id: { answers } }, where own words are a note. */
const givenAnswers = answers => Object.values(answers && typeof answers === 'object' ? answers : {}).flatMap(answer => {
  const given = [answer?.answers ?? answer].flat().filter(x => typeof x === 'string' && x.trim()), noted = given.some(x => NOTE.test(x));
  return given.filter(x => !noted || x !== 'None of the above').map(x => x.replace(NOTE, ''));
}).join('\n');
// The plan that Claude asks to carry out.
const planText = (name, input) => name === 'ExitPlanMode' && typeof input?.plan === 'string' ? clip(input.plan.trim(), TEXT) : '';

function editedLines(input) {
  const lines = (text, mark) => String(text || '').split(/\r?\n/).map(x => `${mark} ${x}`).join('\n');
  return `${lines(input.old_string, '-')}\n${lines(input.new_string, '+')}`;
}
const commandText = input => { const command = input.command ?? input.cmd; return Array.isArray(command) ? command.join(' ') : typeof command === 'string' ? command : ''; };
function toolDetail(input = {}, limit = DETAIL) {
  if (typeof input.old_string === 'string' || typeof input.new_string === 'string') return clip(editedLines(input), limit);
  return clip([input.content, input.new_source].find(x => typeof x === 'string') ?? commandText(input), limit);
}
// What a permission question is about, in full. A console of a few rows shows neither the command nor the file.
function requestText(name, input = {}, cwd = '') {
  const plan = planText(name, input);
  if (plan) return plan;
  const path = input.file_path ?? input.notebook_path, file = path && ownPath(path, cwd), detail = toolDetail(input, TEXT);
  // Other tools show their values one below the other, as the console does.
  const values = () => [name, ...Object.entries(input).map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)];
  return clip((file || detail ? [file, detail] : values()).filter(Boolean).join('\n'), TEXT);
}

// A dock/show_preview call: the phone shows it as a link to the pictures.
function shownPreview(input) {
  let args = input?.tool === 'dock/show_preview' ? input.arguments : null;
  if (typeof args === 'string') { try { args = JSON.parse(args); } catch { args = null; } }
  return args && typeof args === 'object' ? firstLine(args.question) || 'Preview' : null;
}
const previewId = output => /"id"\s*:\s*"([a-f0-9-]{36})"/.exec(output)?.[1] || null;

/** One tool call of an agent. A tool of a connected program is named after that program. */
function toolStep(tool, input, cwd) {
  const shown = shownPreview(input);
  if (shown) return { name: 'Preview', summary: shown, detail: '' };
  const [, server, call] = /^mcp__(.+?)__(.+)$/.exec(tool || '') || [], values = input && typeof input === 'object' ? input : {};
  const path = values.file_path ?? values.notebook_path ?? values.path, file = typeof path === 'string' ? shortPath(path, cwd) : null, asked = askedQuestions(values);
  const line = values.questions?.[0]?.question ?? (SHELLS.has(tool) ? values.description : null) ?? (commandText(values) || null)
    ?? values.pattern ?? values.query ?? file ?? values.url ?? values.description ?? values.prompt ?? Object.values(values).find(x => typeof x === 'string');
  return { name: String(server || NAMES[tool] || tool || 'Tool').slice(0, 60), summary: [call, firstLine(line)].filter(Boolean).join(' ').slice(0, 160),
    detail: asked ? clip(askedText(asked), DETAIL) : [file?.startsWith('…') && path, toolDetail(values)].filter(Boolean).join('\n') };
}

const quoted = text => { try { return text[0] === '"' ? JSON.parse(text) : text.slice(1, -1).replace(/\\n/g, '\n').replace(/\\(.)/g, '$1'); } catch { return text.slice(1, -1); } };
const patchFiles = text => [...text.matchAll(/^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm)].map(x => x[1].trim());
const POLLS = new Set(['write_stdin', 'clock__curr_time', 'clock__sleep']);
/** A running call of Codex. Newer versions call their tools from a small script, so this names its first
 *  command or its files until the finished steps are recorded. Null when it only waits for something. */
function codexStep(p, cwd) {
  let input = p.input ?? p.action ?? {};
  if (typeof p.arguments === 'string') { try { input = JSON.parse(p.arguments); } catch { input = { command: p.arguments }; } }
  const edit = text => ({ name: 'Edit', summary: patchFiles(text).map(x => shortPath(x, cwd)).join(', ').slice(0, 160), detail: clip(text, DETAIL) });
  const written = [input, ...Object.values(input)].find(x => typeof x === 'string' && patchFiles(x).length);
  if (written) return edit(written);
  if (typeof input !== 'string') {
    if (['wait', 'sleep', 'write_stdin'].includes(p.name)) return null;
    const shell = ['exec_command', 'shell', 'shell_command'].includes(p.name) || p.type === 'local_shell_call';
    return toolStep(shell ? 'Shell' : p.namespace?.startsWith('mcp__') ? `${p.namespace}__${p.name}` : p.name, input, cwd);
  }
  const strings = [...input.matchAll(/(?:\bcmd\s*:|\bapply_patch\()\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)/g)].map(x => quoted(x[1]));
  const patch = strings.find(x => patchFiles(x).length), used = [...new Set([...input.matchAll(/\btools\.([\w$]+)/g)].map(x => x[1]))];
  if (patch) return edit(patch);
  if (strings.length) return { name: 'Shell', summary: firstLine(strings[0]), detail: clip(strings.join('\n'), DETAIL) };
  if (used.length && used.every(x => POLLS.has(x))) return null;
  return { ...toolStep(used[0] === 'web__run' ? 'Web' : used[0] || 'Script', {}, cwd), detail: clip(input, DETAIL) };
}

// Steps that Codex records when they are finished. One that the person refused did not fail.
const outcome = (item, failed = item.status === 'failed') => item.status === 'declined' ? 'stopped' : failed ? 'error' : 'done';
const FINISHED = {
  CommandExecution: item => { const command = Array.isArray(item.command) ? item.command.at(-1) : ''; return { ...toolStep('Shell', { command }), output: item.aggregated_output, status: outcome(item, item.status === 'failed' || Number(item.exit_code) > 0) }; },
  FileChange: (item, cwd) => {
    const changes = Object.entries(item.changes || {}), marked = (text, mark) => String(text || '').trimEnd().split(/\r?\n/).map(x => `${mark} ${x}`).join('\n');
    return { name: 'Edit', summary: changes.map(([file]) => shortPath(file, cwd)).join(', ').slice(0, 160), status: outcome(item),
      detail: clip(changes.map(([file, x]) => `${changes.length > 1 ? `${shortPath(file, cwd)}\n` : ''}${x?.unified_diff ?? marked(x?.content, x?.type === 'delete' ? '-' : '+')}`).join('\n'), DETAIL) };
  },
  McpToolCall: (item, cwd) => {
    const why = item.error?.message, refused = /^user (?:cancelled|rejected)/.test(why);
    return { ...toolStep(`mcp__${item.server}__${item.tool}`, item.arguments, cwd), output: refused ? '' : why || resultText(item.result?.content), status: refused ? 'stopped' : outcome(item, item.status === 'failed' || item.result?.isError === true) };
  },
  ImageView: (item, cwd) => ({ ...toolStep('Image', { path: item.path }, cwd), status: 'done' }),
  Extension: item => item.kind === 'web.search' ? { name: 'Web', summary: firstLine(item.query || item.action?.query || item.action?.queries?.[0] || item.action?.pattern || item.action?.url || item.results?.[0]?.title), detail: '', status: 'done' } : null
};
const finishedStep = (item, cwd) => Object.hasOwn(FINISHED, item?.type) ? FINISHED[item.type](item, cwd) : null;

module.exports = { TEXT, clip, firstLine, resultText, outputText, printedStep, askedQuestions, givenAnswers, planText, requestText, previewId, toolStep, codexStep, finishedStep, shortPath };
