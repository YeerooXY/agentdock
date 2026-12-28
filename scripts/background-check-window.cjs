'use strict';
// The built window with made-up consoles and the real commands for settings and
// backgrounds, which write to a temporary folder. No agent or account is used.
const fs = require('node:fs'), http = require('node:http'), os = require('node:os'), path = require('node:path');
const { installStateTransport } = require('./state-test-transport.cjs');
const { initialSettings } = require('../electron/settings.cjs');
const { desktopSettingsCommands } = require('../electron/desktop-settings-commands.cjs');
const { desktopBackgroundCommands } = require('../electron/desktop-background-commands.cjs');
const root = path.resolve(__dirname, '..'), dist = path.join(root, 'dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };
const output = '\x1b[36m╭─ Agent ready\x1b[0m\r\n\r\n> Do all the checks pass?\r\n\r\n  \x1b[32m●\x1b[0m Running npm test\r\n    \x1b[2m1,770 passed, 2 skipped\x1b[0m\r\n\r\n  Yes. I also cleaned up the old files and wrote down\r\n  what is left for tomorrow:\r\n\r\n    1. The settings page on a narrow window\r\n    2. A short note for the \x1b[33mrelease\x1b[0m\r\n\r\n> ';

async function serve() {
  const server = http.createServer((request, response) => {
    const name = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const file = name === '/_axe.js' ? require.resolve('axe-core/axe.min.js') : path.join(dist, name === '/' ? 'index.html' : name);
    if (name !== '/_axe.js' && !file.startsWith(dist) || !fs.existsSync(file)) { response.writeHead(404); return response.end(); }
    response.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(response);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { address: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}
/** `answers` are commands that a check answers itself, such as { 'session.models': payload => [] }. */
async function openWindow(browser, address, { options = {}, settings = {}, consoles = 4, grid = { columns: 2, rows: 2 }, answers = {}, prepare = () => {} } = {}) {
  const base = JSON.parse(fs.readFileSync(path.join(root, 'artifacts/console-layout/fixture.json')));
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-backgrounds-'));
  const state = { ...base, mode: 'dashboard', grid, projects: [], queues: {}, prompts: [], codePanels: [], ledger: [], messages: [], delegations: [], limits: [], workspaceError: null, storageError: null };
  state.settings = { ...initialSettings({ ...base.settings, setupComplete: true }, folder, {}), suggestProjects: false, slotTrims: {}, slotNames: {}, starDensity: 2, launchEffect: false, lighting: 'static', consoleTextSize: 14, grid, ...settings };
  const names = ['Fix the login page', 'Release notes', 'Phone app', 'Search'];
  state.sessions = Array.from({ length: consoles }, (_, i) => ({ ...base.sessions[0], id: `console-${i}`, consoleKey: `console-${i}`, launchId: `launch-${i}`, slot: i + 1, width: 1, height: 1, name: names[i % 4], nameMode: 'custom', provider: 'claude', state: 'open', alive: true, projectId: null }));
  prepare(state);
  const context = await browser.newContext(options), calls = [], errors = [];
  let page;
  const publish = () => page.evaluate(value => window.fixtureState(value), state);
  const shared = { getSettings: () => state.settings, persistSettings: next => { state.settings = next; }, publish: () => {}, root: folder };
  const commands = { ...desktopSettingsCommands({ ...shared, workspace: { setEnabled() {} }, stateV2Enabled: () => true, mobile: { clients: [], scheduleState() {} }, sessions: { items: new Map() } }), ...desktopBackgroundCommands(shared) };
  await context.exposeFunction('fixtureCall', async (method, payload) => {
    calls.push([method, payload]);
    if (payload?.base64) payload.bytes = Buffer.from(payload.base64, 'base64');
    if (method === 'state') return { ok: true, value: state };
    if (method === 'session.buffer') return { ok: true, value: { data: output, sequence: 0, launchId: state.sessions.find(item => item.id === payload)?.launchId } };
    if (method === 'mode') { state.mode = payload; await publish(); return { ok: true }; }
    if (method === 'slot.trim') { if (payload.style === 'default') delete state.settings.slotTrims[payload.slot]; else state.settings.slotTrims[payload.slot] = payload.style; await publish(); return { ok: true }; }
    if (answers[method]) try { return { ok: true, value: await answers[method](payload) }; } catch (error) { return { ok: false, error: error.message }; }
    if (!commands[method]) return { ok: true, value: [] };
    try {
      const value = await commands[method](payload);
      if (Buffer.isBuffer(value)) return { ok: true, base64: value.toString('base64') };
      await publish(); return { ok: true };
    } catch (error) { return { ok: false, error: error.message }; }
  });
  await installStateTransport(context);
  await context.addInitScript(() => {
    const text = bytes => { let value = ''; for (let i = 0; i < bytes.length; i += 32768) value += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(value); };
    window.dock = {
      async call(method, payload) {
        const reply = await window.fixtureCall(method, payload?.bytes ? { ...payload, bytes: undefined, base64: text(payload.bytes) } : payload);
        if (reply.base64) reply.value = Uint8Array.from(atob(reply.base64), letter => letter.charCodeAt(0));
        return reply;
      },
      get state() { return window.fixtureStateTransport; }, onOutput() {}, onSelect() {}, onNotice() {}
    };
  });
  page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(address);
  await page.locator('.xterm-screen').first().waitFor();
  return { page, context, state, calls, errors, publish, folder,
    async close() { await context.close(); fs.rmSync(folder, { recursive: true, force: true }); } };
}
module.exports = { serve, openWindow };
