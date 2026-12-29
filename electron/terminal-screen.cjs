'use strict';
// What a console shows now, as plain lines, with the rows above it when asked; `visible` never has those. Programs
// repaint only the characters that changed, so the raw output alone can miss letters.
async function readScreen({ buffer = '', cols, rows } = {}, { scrollback = 0, box = false } = {}) {
  const { Terminal } = require('@xterm/headless');
  const term = new Terminal({ allowProposedApi: true, cols: cols || 110, rows: rows || 30, scrollback });
  try {
    await new Promise(resolve => term.write(buffer, resolve));
    const shown = term.buffer.active;
    const lines = Array.from({ length: shown.baseY + term.rows }, (_, row) => shown.getLine(row)?.translateToString(true) || ''), from = row => lines.slice(row).join('\n').trimEnd();
    return { text: from(0), visible: from(shown.baseY), bracketedPaste: term.modes.bracketedPasteMode, ...(box ? { draft: hasDraft(shown, term.rows) } : {}) };
  } finally { term.dispose(); }
}
/** Whether the message box has a text of the person. A hint in it is dim, and its first letter stands under the cursor. */
function hasDraft(shown, height) {
  const lines = Array.from({ length: height }, (_, row) => shown.getLine(shown.baseY + row)).filter(Boolean), said = lines.map(line => line.translateToString(true));
  const start = said.findLastIndex(line => /^\s*[❯›>](\s|$)/.test(line));
  if (start < 0) return false;
  const end = said.findIndex((line, row) => row > start && /^\s*[─━]{8,}/.test(line));
  return lines.slice(start, end < 0 ? start + 1 : end).some((line, row) => Array.from({ length: line.length }, (_, column) => line.getCell(column))
    .slice(row ? 0 : said[start].search(/[❯›>]/) + 1).some(cell => cell.getChars().trim() && !cell.isDim() && !cell.isInverse()));
}
const screenText = async session => (await readScreen(session)).text;

/** Switches like a hidden cursor or bracketed paste, in their last state. The alternate screen is no part of them. */
function modes(output) {
  const last = new Map();
  for (const [, numbers, state] of output.matchAll(/\x1b\[\?([\d;]+)([hl])/g)) for (const number of numbers.split(';')) last.set(number, state);
  for (const screen of ['47', '1047', '1048', '1049', '2026']) last.delete(screen);
  return [...last].map(([number, state]) => `\x1b[?${number}${state}`).join('');
}
const KEPT = 250000;
/** The end of a console's output. A program sets its switches once, at the start, so they stay in front of what is kept:
 *  without them a long console would take a message with several lines as typed keys. */
function keepOutput(buffer, data) {
  const all = buffer + data;
  let cut = all.length - KEPT;
  if (cut <= 0) return all;
  // Never in the middle of a switch.
  cut -= /\x1b(?:\[[?\d;]*)?$/.exec(all.slice(Math.max(0, cut - 40), cut))?.[0].length || 0;
  return modes(all.slice(0, cut)) + all.slice(cut);
}

// A list or permission question is open: a marked option, closed by a line that names Esc.
// Typed text would answer it instead of reaching the agent.
function menuOpen(text) {
  const lines = String(text || '').split('\n').map(line => line.trim()).filter(Boolean).slice(-30);
  // Codex shows a whole request in a view of its own. Claude's question about a plan loses its closing line in a low console.
  const plan = lines.lastIndexOf('Would you like to proceed?');
  if (/(^|\s)q close$/.test(lines.at(-1)) || plan >= 0 && lines.slice(plan + 1).some(line => /^[❯›]\s*\d[.)]\s/.test(line))) return true;
  // Kimi Code frames a question with two lines and names the keys above the answers.
  const frame = lines.findLastIndex((line, index) => index < lines.length - 1 && /^─{8,}$/.test(line)), framed = lines.slice(frame + 1, -1);
  const keys = framed.findIndex(line => /^[^❯]*\bnavigate\b.*\benter\b.*\besc\b/i.test(line));
  if (/^─{8,}$/.test(lines.at(-1)) && keys >= 0 && framed.slice(keys + 1).some(line => /^❯\s*\S/.test(line))) return true;
  // A line closes the message box, so a draft in it is no part of the footer.
  const end = lines.slice(-3), footer = end.slice(end.findLastIndex(line => /^[─━═╌┄┈▔▁]{8,}$/.test(line)) + 1).join(' ');
  // "enter to submit answer | esc to interrupt" closes a question of Codex. Without the first part it is still working.
  if (!/enter to submit/i.test(footer) && (!/\besc(ape)?\b/i.test(footer) || /interrupt/i.test(footer))) return false;
  // A long answer can push the marked one off the top of a low console, where Claude Code counts the rows it hides.
  if (/\besc to cancel\b/i.test(footer) && end.some(line => /^↑ \d+ more lines?( · \+\d+ more options?)?$/.test(line))) return true;
  // An option without a number looks like a sent message, so the closing line must name how to choose as well.
  const chooses = /\b(enter|select|choose|confirm|navigate)\b/i.test(footer);
  return lines.some(line => /^[❯›>→●]\s*(\d{1,2}[.)]|\[[ xX✓✔]\]|[☐☑☒◯◉○●])\s/.test(line) || chooses && /^[❯›]\s*\S/.test(line));
}

const letters = text => text.replace(/[^\p{L}\p{N}]+/gu, '');
/** Whether the permission question of Claude Code on this screen is about a call: the question names its file, or what
 *  stands between dashed lines right above it is the call, or the end of one that did not fit. Rows further up can belong
 *  to other calls, so they say nothing. */
function asksAbout(screen, { name, text, file }) {
  const rows = String(screen || '').split('\n').map(row => row.trim()), at = rows.findLastIndex(row => /\bDo you want to\b/.test(row));
  if (at < 0) return false;
  if (file) return rows.slice(at).join(' ').includes(` ${file.split(/[\\/]/).at(-1)}?`);
  const above = rows.slice(0, at), end = above.findLastIndex(row => /^╌{8,}$/.test(row)), start = above.slice(0, Math.max(end, 0)).findLastIndex(row => /^[─╌]{8,}$/.test(row));
  // The console shows the name of a tool in another place.
  const shown = letters(above.slice(start + 1, end).join('')), whole = letters(text.startsWith(`${name}\n`) ? text.slice(name.length) : text);
  return end > 0 && (start < 0 ? shown.length > 12 && whole.endsWith(shown) : shown === whole);
}
module.exports = { screenText, readScreen, menuOpen, asksAbout, modes, keepOutput };
