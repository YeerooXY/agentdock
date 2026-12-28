'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Terminal } = require('@xterm/headless');
const { cleanReplay } = require('../electron/switch-replay.cjs');
const { keepOutput, readScreen } = require('../electron/terminal-screen.cjs');

const CHECK = 'Save and close the editor to continue...';
const composer = (width, draft = ['']) => ['─'.repeat(width), ...draft.map((line, i) => `${i ? '  ' : '❯ '}${line}`), '─'.repeat(width), '  Work | Model 5', '  auto mode on'];
const chat = count => Array.from({ length: count }, (_, i) => `Row ${i + 1} of the chat`);
const drawn = lines => lines.join('\r\n');
/** What a program sends that shows `rows` chat rows, passes two checks and then draws its last screen again. */
function recorded({ rows, stage, size, draft }) {
  const before = `\x1b[?2004h\x1b[?25l${drawn([...chat(rows), ...composer(stage.cols)])}`;
  const again = (height, width, text) => [...chat(rows), ...composer(width, text)].slice(-height);
  const check = `\r\n${CHECK}\r\n${drawn(again(stage.rows - 2, stage.cols, ['PDK0123456789']))}`;
  const checked = `${before}${check}${check}\r\n${CHECK}\x1b[H\x1b[2J${drawn(again(stage.rows, stage.cols, draft))}`;
  return { before, checked, resized: `\x1b[H\x1b[2J${drawn(again(size.rows, size.cols, draft))}`, stage, size };
}
async function shown(size, output) {
  const term = new Terminal({ allowProposedApi: true, ...size, scrollback: 6000 });
  await new Promise(resolve => term.write(output, resolve));
  const buffer = term.buffer.active, lines = Array.from({ length: buffer.length }, (_, row) => buffer.getLine(row).translateToString(true));
  return { lines, screen: lines.slice(buffer.baseY), cursor: [buffer.cursorX, buffer.cursorY], paste: term.modes.bracketedPasteMode };
}
const once = (lines, rows) => assert.deepEqual(lines.filter(line => line.startsWith('Row ')), chat(rows));

test('a console with a long history keeps the switches of its program', async () => {
  // Codex switches bracketed paste on once, at its start. Without that a message with several lines was typed as keys,
  // and the Enter after it only began another line.
  let kept = keepOutput('', `\x1b[?2004h\x1b[?1;25l\x1b[?1049hStart\r\n`);
  for (let i = 0; i < 60; i++) kept = keepOutput(kept, `${`Row ${i} `.padEnd(98, '.')}\r\n`.repeat(100));
  assert.ok(kept.startsWith('\x1b[?2004h\x1b[?1l\x1b[?25l') && kept.length < 250100, kept.slice(0, 60));
  assert.equal((await readScreen({ buffer: kept, cols: 100, rows: 10 })).bracketedPaste, true);
  kept = keepOutput(kept, '\x1b[?2004l'); for (let i = 0; i < 30; i++) kept = keepOutput(kept, 'x'.repeat(10000));
  assert.equal((await readScreen({ buffer: kept, cols: 100, rows: 10 })).bracketedPaste, false, 'the last state counts');
  // The cut can fall into the middle of a switch.
  for (let inside = 0; inside <= 8; inside++) {
    kept = keepOutput(keepOutput('', `${'x'.repeat(100)}\x1b[?2004h${'y'.repeat(249892)}`), 'z'.repeat(100 + inside));
    for (let i = 0; i < 3; i++) kept = keepOutput(kept, 'z');
    assert.equal((await readScreen({ buffer: kept, cols: 100, rows: 10 })).bracketedPaste, true, `cut after ${inside} of its characters`);
  }
});

test('a replaced console shows the history once, the last screen as drawn and no trace of the checks', async () => {
  for (const size of [{ cols: 67, rows: 17 }, { cols: 48, rows: 8 }, { cols: 110, rows: 30 }]) {
    const pieces = recorded({ rows: 60, stage: { cols: size.cols, rows: 40 }, size, draft: [''] });
    const output = await cleanReplay(pieces), console = await shown(size, output), program = await shown(size, pieces.resized);
    once(console.lines, 60);
    assert.equal(console.lines.filter(line => /Save and close|PDK/.test(line)).length, 0);
    assert.deepEqual(console.screen, program.screen); assert.deepEqual(console.cursor, program.cursor);
    assert.equal(console.lines.length, 60 + 5, 'nothing between the history and the last screen');
  }
});

test('settings of the terminal stay: the cursor is hidden and pasted text is still marked', async () => {
  const size = { cols: 67, rows: 17 }, output = await cleanReplay(recorded({ rows: 60, stage: { cols: 67, rows: 40 }, size, draft: [''] }));
  assert.match(output, /\x1b\[\?25l$/); assert.equal((await shown(size, output)).paste, true);
});

test('a restored draft of several lines and a short chat keep every row once', async () => {
  const size = { cols: 48, rows: 9 }, draft = ['a draft with', 'three lines', 'that waits'];
  const long = await shown(size, await cleanReplay(recorded({ rows: 60, stage: { cols: 48, rows: 40 }, size, draft })));
  once(long.lines, 60); assert.deepEqual(long.screen.slice(-7, -3), ['─'.repeat(48), '❯ a draft with', '  three lines', '  that waits']);
  const wide = { cols: 110, rows: 30 }, short = await shown(wide, await cleanReplay(recorded({ rows: 3, stage: { cols: 110, rows: 40 }, size: wide, draft: [''] })));
  once(short.lines, 3); assert.equal(short.lines.length, 30, 'a short chat has nothing to scroll back to');
});

test('lines of another width still meet', async () => {
  const size = { cols: 29, rows: 12 }, console = await shown(size, await cleanReplay(recorded({ rows: 60, stage: { cols: 40, rows: 40 }, size, draft: [''] })));
  once(console.lines, 60); assert.equal(console.lines.filter(line => line.includes(CHECK.slice(0, 14))).length, 0);
});

test('parts that share nothing stay readable in the new size, and a full-screen program is left alone', async () => {
  const stage = { cols: 110, rows: 40 }, size = { cols: 60, rows: 10 }, pieces = recorded({ rows: 60, stage, size, draft: [''] });
  const other = await shown(size, await cleanReplay({ ...pieces, resized: `\x1b[H\x1b[2J${drawn(['another', 'screen'])}` }));
  assert.deepEqual(other.screen.slice(0, 2), ['another', 'screen']); assert.ok(other.lines.includes('Row 1 of the chat'));
  assert.equal(await cleanReplay({ ...pieces, checked: `${pieces.checked}\x1b[?1049h\x1b[Hmenu`, resized: '' }), null);
});
