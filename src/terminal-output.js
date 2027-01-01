// Keep short hide/redraw/show bursts in one write. ConPTY can split the show
// command into a later packet; painting the hidden intermediate state flickers.
// A bounded grace period preserves applications that intentionally hide cursors.
// `wait` says how long this console collects output before it is drawn.
export function terminalOutput(write, afterWrite, wait = () => 16) {
  let chunks = [], size = 0, timer, disposed = false, grace = false, hidePending = false;
  let mode = 'text', sequence = '', stringEscape = false;
  function scan(data) {
    for (const char of data) {
      if (mode === 'string') {
        if (char === '\x07' || char === '\x9c' || (stringEscape && char === '\\')) mode = 'text';
        stringEscape = char === '\x1b'; continue;
      }
      if (mode === 'escape') {
        mode = char === '[' ? 'csi' : ']PX^_'.includes(char) ? 'string' : 'text';
        sequence = ''; stringEscape = false;
        if (char === 'c') hidePending = false;
        continue;
      }
      if (char === '\x1b') { mode = 'escape'; continue; }
      if (char === '\x9b') { mode = 'csi'; sequence = ''; continue; }
      if (mode !== 'csi') continue;
      if (char >= '@' && char <= '~') {
        if ((char === 'h' || char === 'l') && /^\?[\d;]+$/.test(sequence) && sequence.slice(1).split(';').includes('25')) hidePending = char === 'l';
        mode = 'text'; sequence = '';
      } else if (sequence.length < 128) sequence += char;
      else { mode = 'text'; sequence = ''; }
    }
  }
  function flush() {
    clearTimeout(timer); timer = undefined;
    if (disposed || !chunks.length) return;
    const data = chunks.join(''); chunks = []; size = 0;
    grace = false; hidePending = false;
    write(data, afterWrite);
  }
  function scheduledFlush() {
    if (!grace && (hidePending || mode === 'escape' || mode === 'csi')) {
      grace = true; timer = setTimeout(flush, 32); return;
    }
    flush();
  }
  return {
    push(data) {
      if (disposed || !data) return;
      chunks.push(data); size += data.length; scan(data);
      if (size >= 65536) flush();
      else if (grace && !hidePending && mode === 'text') { clearTimeout(timer); timer = setTimeout(flush, 0); }
      else if (!timer) timer = setTimeout(scheduledFlush, wait());
    },
    flush,
    dispose() { disposed = true; clearTimeout(timer); chunks = []; size = 0; }
  };
}

/** How long a console waits, by the time the last pictures took. The one in use never waits longer. A PC that keeps up draws
    all of them at once; one that does not draws the others a few times a second, so that typing stays quick. */
export const outputWait = (pictureMs, inUse) => inUse ? 16 : Math.round(Math.min(250, Math.max(16, (pictureMs - 6) * 8)));
