'use strict';
// What a console shows now, as plain lines. Programs repaint only the characters
// that changed, so the raw output alone can miss letters.
async function screenText({ buffer = '', cols, rows } = {}) {
  const { Terminal } = require('@xterm/headless');
  const term = new Terminal({ allowProposedApi: true, cols: cols || 110, rows: rows || 30, scrollback: 0 });
  try {
    await new Promise(resolve => term.write(buffer, resolve));
    const shown = term.buffer.active;
    return Array.from({ length: term.rows }, (_, row) => shown.getLine(shown.baseY + row)?.translateToString(true) || '').join('\n').trimEnd();
  } finally { term.dispose(); }
}
module.exports = { screenText };
