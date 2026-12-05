'use strict';
// Opt in before launch with --stall-profile, PADDOCK_STALL_PROFILE=1, or diagnostics/enable-stall-profiler.
const fs = require('node:fs'), path = require('node:path');
const { Session } = require('node:inspector');
const { performance } = require('node:perf_hooks');
const WINDOW_MS = 60000, KEEP = 10;

function startStallProfiler(root, log, { env = process.env, args = process.argv } = {}) {
  const diagnostics = path.join(root, 'diagnostics');
  const source = args.includes('--stall-profile') ? 'command line' : env.PADDOCK_STALL_PROFILE === '1' ? 'environment' : 'file marker';
  if (source === 'file marker' && !fs.existsSync(path.join(diagnostics, 'enable-stall-profiler'))) return null;
  const dir = path.join(diagnostics, 'stall-profiles');
  const session = new Session();
  const post = (method, params) => new Promise((resolve, reject) => session.post(method, params, (error, result) => error ? reject(error) : resolve(result)));
  let startedAt = 0, pending, stopped = false;
  function close() { stopped = true; session.disconnect(); }
  const ready = (async () => {
    try {
      session.connect();
      await post('Profiler.enable');
      await post('Profiler.setSamplingInterval', { interval: 2000 });
      await post('Profiler.start');
      startedAt = performance.now();
      log(`Stall profiler active (${source})`);
    } catch (error) { log(`Stall profiler could not start: ${error.message}`); close(); }
  })();
  const rotate = (save = false) => {
    if (stopped || pending) return pending;
    pending = (async () => {
      try {
        await ready;
        if (stopped) return;
        const { profile } = await post('Profiler.stop');
        await post('Profiler.start');
        startedAt = performance.now();
        if (!save) return;
        await fs.promises.mkdir(dir, { recursive: true });
        const name = `stall-${new Date().toISOString().replace(/[:.]/g, '-')}.cpuprofile`;
        await fs.promises.writeFile(path.join(dir, name), JSON.stringify(profile), { mode: 0o600 });
        const old = (await fs.promises.readdir(dir)).filter(name => /^stall-.*\.cpuprofile$/.test(name)).sort().slice(0, -KEEP);
        for (const name of old) await fs.promises.rm(path.join(dir, name), { force: true });
        log(`Stall profile saved: ${name}`);
      } catch (error) { log(`Stall profiler stopped: ${error.message}`); close(); }
    })().finally(() => { pending = null; });
    return pending;
  };
  // Responsiveness calls tick after reporting delay, so rotation cannot
  // discard a window before the stall monitor has examined it.
  return { ready, stall: () => rotate(true), tick() { if (performance.now() - startedAt >= WINDOW_MS) void rotate(); },
    async stop() { await ready; await pending; close(); } };
}
module.exports = { startStallProfiler };
