'use strict';
const { performance } = require('node:perf_hooks');
const KINDS = new Set(['main-loop', 'input-roundtrip', 'terminal-write']);
const isKind = kind => KINDS.has(kind) || /^task:[\w .-]{1,60}$/.test(kind);
// Timing metadata only: never log keystrokes, terminal output or commands.
class Responsiveness {
  constructor({ log, onTick, now = () => performance.now(), schedule = setInterval, cancel = clearInterval }) {
    Object.assign(this, { log, now, cancel }); this.last = now(); this.reported = new Map();
    this.timer = schedule(() => {
      const at = now(), delay = at - this.last - 1000;
      this.last = at;
      this.report({ kind: 'main-loop', durationMs: delay });
      onTick?.();
    }, 1000);
    this.timer.unref?.();
  }
  report(value) {
    if (!isKind(value?.kind) || !Number.isFinite(value?.durationMs)) return;
    const { kind, durationMs, threshold = 500 } = value;
    if (durationMs < threshold || durationMs > 120000 || this.now() - (this.reported.get(kind) ?? -Infinity) < 10000) return;
    this.reported.set(kind, this.now()); this.log(`Responsiveness: ${kind} stalled ${Math.round(durationMs)} ms`);
  }
  // Names the task behind a stall: logs how long fn blocked the main thread before it returned or yielded.
  time(label, fn) {
    const start = this.now();
    try { return fn(); } finally { this.report({ kind: `task:${label}`, durationMs: this.now() - start, threshold: 150 }); }
  }
  dispose() { this.cancel(this.timer); }
}
module.exports = { Responsiveness };
