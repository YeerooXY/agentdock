'use strict';
// Opt-in diagnosis of main-process stalls: set PADDOCK_STALL_PROFILE=1 before launch.
// Samples the main thread's CPU in rolling 60 s windows and keeps a window only if a
// stall was reported inside it, so the saved profile names the code behind the stall.
// Profiles hold function names and timings only, never terminal input or output.
const fs = require('node:fs'), path = require('node:path');
const { Session } = require('node:inspector');
const WINDOW_MS = 60000, KEEP = 10;

function startStallProfiler(dir, log) {
  const session = new Session(); session.connect();
  const post = (method, params) => new Promise((resolve, reject) => session.post(method, params, (error, result) => error ? reject(error) : resolve(result)));
  let stalled = false, stopped = false;
  const begin = () => post('Profiler.enable').then(() => post('Profiler.setSamplingInterval', { interval: 2000 })).then(() => post('Profiler.start'));
  const rotate = async () => {
    if (stopped) return;
    try {
      const { profile } = await post('Profiler.stop');
      if (stalled) {
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, `stall-${new Date().toISOString().replace(/[:.]/g, '-')}.cpuprofile`);
        fs.writeFileSync(file, JSON.stringify(profile));
        const old = fs.readdirSync(dir).filter(name => name.startsWith('stall-')).sort().slice(0, -KEEP);
        for (const name of old) fs.rmSync(path.join(dir, name), { force: true });
        log(`Stall profile saved: ${path.basename(file)}`);
      }
      stalled = false; await post('Profiler.start');
    } catch (error) { log(`Stall profiler stopped: ${error.message}`); stopped = true; }
  };
  begin().catch(error => { log(`Stall profiler could not start: ${error.message}`); stopped = true; });
  const timer = setInterval(() => { void rotate(); }, WINDOW_MS); timer.unref();
  return { stall() { stalled = true; } };
}
module.exports = { startStallProfiler };
