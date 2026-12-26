'use strict';
// What a console shows now, as plain lines. Programs repaint only the characters
// that changed, so the raw output alone can miss letters.
async function readScreen({ buffer = '', cols, rows } = {}) {
  const { Terminal } = require('@xterm/headless');
  const term = new Terminal({ allowProposedApi: true, cols: cols || 110, rows: rows || 30, scrollback: 0 });
  try {
    await new Promise(resolve => term.write(buffer, resolve));
    const shown = term.buffer.active;
    const text = Array.from({ length: term.rows }, (_, row) => shown.getLine(shown.baseY + row)?.translateToString(true) || '').join('\n').trimEnd();
    return { text, bracketedPaste: term.modes.bracketedPasteMode };
  } finally { term.dispose(); }
}
const screenText = async session => (await readScreen(session)).text;

// A list or permission question is open: a marked option, closed by a line that names Esc.
// Typed text would answer it instead of reaching the agent.
function menuOpen(text) {
  const lines = String(text || '').split('\n').map(line => line.trim()).filter(Boolean).slice(-30);
  const footer = lines.slice(-3).join(' ');
  return /\besc(ape)?\b/i.test(footer) && !/interrupt/i.test(footer) && lines.some(line => /^[❯›>→●]\s*(\d{1,2}[.)]|\[[ xX✓✔]\]|[☐☑☒◯◉○●])\s/.test(line));
}
module.exports = { screenText, readScreen, menuOpen };
