'use strict';
// What a console shows after its program was replaced. Paddock checks the new program before it
// takes over, and each check makes the program draw its last screen again below the old one. This
// joins the history from before the checks with the last screen from after them.
const { Terminal } = require('@xterm/headless');
const { SerializeAddon } = require('@xterm/addon-serialize');
const DRAWING = Object.freeze({ excludeModes: true, excludeAltBuffer: true });

/** The terminal after some output and, between two pieces of it, a new size. */
async function played(size, steps) {
  const term = new Terminal({ allowProposedApi: true, ...size, scrollback: 10000 }), writer = new SerializeAddon(); term.loadAddon(writer);
  for (const step of steps) typeof step === 'string' ? await new Promise(resolve => term.write(step, resolve)) : term.resize(step.cols, step.rows);
  const shown = term.buffer.normal;
  return { term, writer, top: shown.baseY, plain: term.buffer.active === shown, lines: Array.from({ length: shown.length }, (_, row) => shown.getLine(row).translateToString(true)) };
}
/** Switches like a hidden cursor or bracketed paste, in their last state. A drawn copy does not hold them. */
function modes(output) {
  const last = new Map();
  for (const [, numbers, state] of output.matchAll(/\x1b\[\?([\d;]+)([hl])/g)) for (const number of numbers.split(';')) last.set(number, state);
  for (const screen of ['47', '1047', '1048', '1049', '2026']) last.delete(screen);
  return [...last].map(([number, state]) => `\x1b[?${number}${state}`).join('');
}
/** A row for comparing: without spaces, and a drawn line of any length as one mark. */
const plainRow = line => line.replace(/\s+/g, '').replace(/([─━═_-])\1{7,}/g, '$1');
/**
 * The row of the old history where the new screen begins, or -1. The two share most rows in the
 * same order; a restored draft or a changed status line in between does not matter.
 */
function firstShownRow(history, screen) {
  const from = Math.max(0, history.length - 2 * screen.length), old = history.slice(from).map(plainRow), now = screen.map(plainRow);
  // common[i][j]: how many rows both have in the same order, from old row i and new row j on.
  const common = Array.from({ length: old.length + 1 }, () => new Array(now.length + 1).fill(0));
  for (let i = old.length - 1; i >= 0; i--) for (let j = now.length - 1; j >= 0; j--)
    common[i][j] = old[i] && old[i] === now[j] ? 1 + common[i + 1][j + 1] : Math.max(common[i + 1][j], common[i][j + 1]);
  if (common[0][0] < 3) return -1;
  let i = 0, j = 0;
  for (;;) {
    if (common[i + 1][j] === common[i][j]) i++;
    else if (common[i][j + 1] === common[i][j]) j++;
    else return Math.max(0, from + i - j);
  }
}
/**
 * One clean output for the new console, or null when only the output itself can show it.
 * @param before output up to the first check, drawn in the size `stage`
 * @param checked all output up to the end of the checks, in the same size
 * @param resized output after the terminal got the size `size` of the console
 */
async function cleanReplay({ before, checked, resized = '', stage, size }) {
  const old = await played(stage, [before, size]), now = await played(stage, [checked, size, resized]);
  try {
    if (!old.plain || !now.plain) return null;
    const start = firstShownRow(old.lines, now.lines.slice(now.top)), { cursorX, cursorY } = now.term.buffer.normal;
    const end = `\x1b[${cursorY + 1};${cursorX + 1}H${modes(checked + resized)}`;
    // Nothing in common: the checks stay visible, but in the right size.
    if (start < 0) return now.writer.serialize(DRAWING) + end;
    // The history moves above the screen first, so the program's next output meets the rows it expects.
    const history = start ? `${old.writer.serialize({ ...DRAWING, range: { start: 0, end: start - 1 } })}\x1b[0m${'\r\n'.repeat(size.rows)}` : '';
    return `${history}\x1b[H${now.writer.serialize({ ...DRAWING, scrollback: 0 })}${end}`;
  } finally { old.term.dispose(); now.term.dispose(); }
}
module.exports = { cleanReplay };
