'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { antigravityReading, readAntigravityUsage, readAntigravityModels } = require('../electron/antigravity-usage.cjs');
const { stopUsageReaders } = require('../electron/subscription-usage.cjs');
test('native model discovery preserves returned choices without inventing fallback models', async () => {
  const run = (exe, args, options, callback) => {
    assert.deepEqual(args, ['models']); assert.equal(options.windowsHide, true);
    setImmediate(() => callback(null, 'Fetching models\nclaude-sonnet-4-6\tClaude Sonnet 4.6 (Thinking)\ngemini-3.8-flash-high\tGemini Flash (High)\nclaude-sonnet-4-6\tDuplicate\n', ''));
    return { stdin: { end() {} } };
  };
  const models = await readAntigravityModels({ executable: 'agy.exe', run, now: () => 100 });
  assert.deepEqual(models.map(m => m.id), ['claude-sonnet-4-6', 'gemini-3.8-flash-high']);
  assert.ok(models.every(m => m.available && m.observedAt === 100));
  await assert.rejects(readAntigravityModels({ executable: 'agy.exe', run: (_e, _a, _o, cb) => {
    setImmediate(() => cb(null, 'No models available', '')); return { stdin: { end() {} } };
  } }), /no readable model choices/);
});
const screen = `Models & Quota
Account: private@example.com
GEMINI MODELS
Models within this group: Gemini Flash, Gemini Pro
Weekly Limit Remaining
 [████░] 99.05%
 Refreshes in 167h 49m
Five Hour Limit Remaining
 [████░] 98.84%
 Refreshes in 4h 49m
CLAUDE AND GPT MODELS
Models within this group: Claude Opus, Claude Sonnet, GPT-OSS
Weekly Limit Remaining
 [█████] 100.00%
 Quota available
Five Hour Limit Remaining
 [█████] 100.00%
 Quota available
↑/↓ Scroll · esc Close`;

const currentCompleteScreen = `Models & Quota
Account: student@example.edu
GEMINI MODELS
Models within this group: Gemini Flash, Gemini Pro
Weekly Limit Remaining
 [█████] 100%
 Quota available
Five Hour Limit Remaining
 [█████] 100%
 Quota available
CLAUDE AND GPT MODELS
Models within this group: Claude Opus, Claude Sonnet, GPT-OSS
Weekly Limit Remaining
 [] 82.44%
 Reset 77h 33m
Five Hour Limit Remaining
 [█████] 100%
 Quota available
GEMINI 4 ARGON
Gemini 4 Argon is a dedicated experimental preview model for complex multi-step
code reasoning, agentic planning and specialized analytical workflows.
Gemini 4 Argon Weekly Limit
 [] 96.99%
 Reset 165h 5m
esc Close`;

function fixture({ response = screen, startup = 'Antigravity CLI 1.4.12\r\n? for shortcuts', silent = false } = {}) {
  let data, exit, options, args, kills = 0; const writes = [];
  const child = {
    onData(fn) { data = fn; if (!silent) queueMicrotask(() => data?.(startup)); return { dispose() { data = null; } }; },
    onExit(fn) { exit = fn; return { dispose() { exit = null; } }; },
    write(text) {
      writes.push(text);
      if (text === '\r' && response) {
        const wire = '\x1b[2J\x1b[H' + response.replaceAll('\n', '\r\n');
        queueMicrotask(() => { data?.(wire.slice(0, 95)); data?.(wire.slice(95)); });
      }
    },
  };
  return { child, writes, get options() { return options; }, get args() { return args; }, get kills() { return kills; },
    emit: text => data?.(text), exit: () => exit?.({ exitCode: 1 }),
    spawnPty: (file, argv, opts) => { args = argv; options = opts; return child; }, stopProcess: () => { kills++; }, cwd: '/owned/usage', executable: 'agy', timeoutMs: 1500,
  };
}

test('native quota retains separate model pools, windows and reset times without account identity', () => {
  const [value] = antigravityReading(screen, 'antigravity:default', 1000);
  assert.equal(value.funding, 'included');
  assert.match(value.fundingSource, /Native Antigravity quota allocation/);
  assert.deepEqual(value.windows.map(w => w.usedPercent), [.95, 1.16, 0, 0]);
  assert.deepEqual(value.windows.map(w => w.minutes), [10080, 300, 10080, 300]);
  assert.equal(new Set(value.windows.map(w => w.key)).size, 4);
  assert.equal(value.windows[0].resetsAt, 1000 + (167 * 60 + 49) * 60000);
  assert.equal(value.windows[2].resetsAt, null);
  assert.equal(value.observedAt, 1000);
  assert.doesNotMatch(JSON.stringify(value), /private@example/);
});

test('current complete usage page parses empty bars, wrapped prose and separate Argon pool', () => {
  const [value] = antigravityReading(currentCompleteScreen, 'antigravity:default', 1000);
  assert.equal(value.windows.length, 5);
  assert.deepEqual(value.windows.map(w => w.key), [
    'gemini-models-weekly',
    'gemini-models-five-hour',
    'claude-and-gpt-models-weekly',
    'claude-and-gpt-models-five-hour',
    'gemini-4-argon-weekly'
  ]);
  assert.deepEqual(value.windows.map(w => w.usedPercent), [0, 0, 17.56, 0, 3.01]);
  assert.deepEqual(value.windows.map(w => w.minutes), [10080, 300, 10080, 300, 10080]);
  assert.deepEqual(value.windows.map(w => w.label), [
    'Gemini weekly',
    'Gemini 5-hour',
    'Claude / GPT weekly',
    'Claude / GPT 5-hour',
    'Gemini 4 Argon weekly'
  ]);
  assert.equal(value.windows[2].resetsAt, 1000 + (77 * 60 + 33) * 60000);
  assert.equal(value.windows[2].resetLabel, 'Reset 77h 33m');
  assert.equal(value.windows[4].resetsAt, 1000 + (165 * 60 + 5) * 60000);
  assert.equal(value.windows[4].resetLabel, 'Reset 165h 5m');
  assert.doesNotMatch(JSON.stringify(value), /student@example/);
});

test('a partial frame cannot publish older pools while the Argon block is still arriving', () => {
  assert.equal(antigravityReading(currentCompleteScreen.split('GEMINI 4 ARGON')[0]), null);
  assert.equal(antigravityReading(currentCompleteScreen.replace('esc Close', '')), null);
});

test('partial, invalid, loading and unknown quota layouts never invent a reading', () => {
  for (const invalid of [
    screen.replace('99.05%', '101%'),
    screen.replace('99.05%', 'unknown'),
    screen.replace('167h 49m', 'tomorrow'),
    screen.replace('Five Hour Limit Remaining', 'Different limit'),
    screen + '\nRefreshing',
    'Models & Quota\nGEMINI MODELS\nWeekly Limit Remaining',
    currentCompleteScreen.split('Gemini 4 Argon Weekly Limit')[0] + 'Gemini 4 Argon Weekly Limit',
    currentCompleteScreen.split('96.99%')[0],
    currentCompleteScreen + '\nUNKNOWN EXPERIMENTAL GROUP\nTokens: unlimited'
  ]) {
    assert.equal(antigravityReading(invalid), null);
  }
  assert.equal(antigravityReading('Login required'), null);
  const single = screen.split('CLAUDE AND GPT MODELS')[0] + 'esc Close';
  assert.equal(antigravityReading(single)[0].windows.length, 2);
});

const exhaustedScreen = screen.replace('Weekly Limit Remaining\n [█████] 100.00%', 'Weekly Limit Remaining\n [░░░░░] 0.00%')
  .replace('Five Hour Limit Remaining\n [█████] 100.00%\n Quota available', 'Five Hour Limit Remaining\n Disabled: You have hit your weekly limit, the 5-hour limit does not currently apply. Your weekly limit will fully refresh in 5 days, 7 hours.');

test('CLI 1.5 disabled five-hour window preserves exhausted weekly quota without inventing capacity', () => {
  const [value] = antigravityReading(exhaustedScreen, 'antigravity:default', 1000);
  assert.equal(value.windows.length, 4);
  assert.equal(value.windows[2].usedPercent, 100);
  assert.deepEqual(value.windows[3], { key: 'claude-and-gpt-models-five-hour', modelGroup: 'claude-and-gpt-models', label: 'Claude / GPT 5-hour', minutes: 300,
    usedPercent: null, notApplicable: true, resetsAt: null, resetLabel: 'Weekly limit reached' });
  assert.equal(antigravityReading(exhaustedScreen.replace('[░░░░░] 0.00%', '[█████] 50.00%')), null);
});

test('0% exhausted pool in Argon computes 100% used without inventing 5-hour window', () => {
  const exhaustedArgon = currentCompleteScreen.replace(
    'Gemini 4 Argon Weekly Limit\n [] 96.99%\n Reset 165h 5m',
    'Gemini 4 Argon Weekly Limit\n [░░░░░] 0.00%\n Reset 12h 30m'
  );
  const [value] = antigravityReading(exhaustedArgon, 'antigravity:default', 1000);
  assert.equal(value.windows.length, 5);
  const argon = value.windows[4];
  assert.equal(argon.key, 'gemini-4-argon-weekly');
  assert.equal(argon.usedPercent, 100);
  assert.equal(argon.resetsAt, 1000 + (12 * 60 + 30) * 60000);
  assert.equal(argon.resetLabel, 'Reset 12h 30m');
});

test('native CLI 1.5 exhausted quota completes instead of timing out', async () => {
  const f = fixture({ response: exhaustedScreen, startup: 'Antigravity CLI 1.5.0\r\n? for shortcuts' });
  const [value] = await readAntigravityUsage(f);
  assert.equal(value.windows[2].usedPercent, 100);
  assert.equal(value.windows[3].notApplicable, true);
  assert.deepEqual(f.writes, ['/usage', '\r']);
  assert.equal(f.kills, 1);
});

test('reader uses only native /usage, session-only settings, sanitized environment and owned cleanup', async () => {
  const f = fixture();
  const result = await readAntigravityUsage({ ...f, env: { PATH: 'tools', PADDOCK_BRIDGE_TOKEN: 'secret', GOOGLE_API_KEY: 'secret' }, now: () => 1234 });
  assert.deepEqual(f.writes, ['/usage', '\r']);
  assert.deepEqual(f.args.slice(0, 1), ['--settings']);
  const settings = JSON.parse(f.args[1]);
  assert.equal(settings.toolPermission, 'strict'); assert.equal(settings.agentMode, 'plan');
  assert.deepEqual(settings.trustedWorkspaces, ['/owned/usage']);
  assert.equal(f.options.env.GOOGLE_API_KEY, undefined); assert.equal(f.options.env.PADDOCK_BRIDGE_TOKEN, undefined);
  assert.equal(result[0].observedAt, 1234); assert.equal(f.kills, 1);
});

test('login gates do not submit commands and timeouts close owned readers', async () => {
  const login = fixture({ startup: 'Sign in with Google' });
  await assert.rejects(readAntigravityUsage(login), error => error.code === 'sign-in');
  assert.deepEqual(login.writes, []); assert.equal(login.kills, 1);
  const quiet = fixture({ silent: true });
  await assert.rejects(readAntigravityUsage({ ...quiet, timeoutMs: 10 }), error => error.code === 'timeout');
  assert.deepEqual(quiet.writes, []); assert.equal(quiet.kills, 1);
});

test('automatic sign-in can pass through a transient signed-out frame before native usage is submitted', async () => {
  const f = fixture({ startup: 'Welcome to the Antigravity CLI. You are currently not signed in.' });
  const pending = readAntigravityUsage(f);
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.deepEqual(f.writes, []);
  f.emit('\x1b[2J\x1b[HWelcome to the Antigravity CLI. You are currently not signed in.\r\nSigning in...');
  await new Promise(resolve => setTimeout(resolve, 800));
  assert.deepEqual(f.writes, []);
  f.emit('\x1b[2J\x1b[HAntigravity CLI 1.5.6\r\n? for shortcuts');
  const [value] = await pending;
  assert.equal(value.windows[2].usedPercent, 0);
  assert.deepEqual(f.writes, ['/usage', '\r']);
  assert.equal(f.kills, 1);
});

test('a genuine login prompt after automatic sign-in finishes never receives a command', async () => {
  const f = fixture({ startup: 'You are currently not signed in.\r\nSigning in...' });
  const pending = readAntigravityUsage(f);
  await new Promise(resolve => setTimeout(resolve, 30));
  f.emit('\x1b[2J\x1b[HSign in with Google');
  await assert.rejects(pending, error => error.code === 'sign-in');
  assert.deepEqual(f.writes, []);
  assert.equal(f.kills, 1);
});

test('shutdown, early exit and excessive output cancel the reader without exposing native data', async () => {
  for (const action of ['shutdown', 'exit', 'oversize']) {
    const f = fixture({ silent: true }); const pending = readAntigravityUsage(f);
    if (action === 'shutdown') stopUsageReaders();
    if (action === 'exit') f.exit();
    if (action === 'oversize') f.emit('PRIVATE'.repeat(160000));
    await assert.rejects(pending, error => error.code === 'unavailable' && !error.message.includes('PRIVATE'));
    assert.equal(f.kills, 1); assert.deepEqual(f.writes, []);
  }
});

const starterScreen = `Models & Quota
  Account: private@example.com
GEMINI MODELS
  Models within this group: Gemini 4 Hydrogen

  Weekly Limit Remaining
    [██████████] 100.00%
    Quota available

PLAN  Antigravity Starter Quota
  Free users and Google AI Plus users receive the minimum base limits on
  Antigravity. You can upgrade to Google AI Pro or above to receive higher rate
  limits.

  │Within each group, models share a weekly limit. Quota is consumed
  │proportionally to the cost of the tokens.

  ↑/↓ Scroll · pgup/pgdown Page · ctrl+end Bottom · ctrl+home Top · esc Close`;

test('a Starter plan lists only weekly limits; other plans still need their five-hour limit', async () => {
  const [value] = antigravityReading(starterScreen, 'antigravity:default', 1000);
  assert.deepEqual(value.windows.map(w => [w.label, w.usedPercent, w.minutes]), [['Gemini weekly', 0, 10080]]);
  assert.equal(antigravityReading(starterScreen.replace('Antigravity Starter Quota', 'Google AI Pro')), null);
  assert.equal(antigravityReading(starterScreen.split('PLAN')[0] + 'esc Close'), null);
  assert.equal(antigravityReading(starterScreen.replace('100.00%', 'unknown')), null);
  // A five-hour limit that is listed is read, and must be complete.
  const listed = starterScreen.replace('\n\nPLAN', '\n  Five Hour Limit Remaining\n    [█████] 40.00%\n    Refreshes in 2h\n\nPLAN');
  assert.deepEqual(antigravityReading(listed)[0].windows.map(w => w.usedPercent), [0, 60]);
  assert.equal(antigravityReading(listed.replace('40.00%', '')), null);
  const [live] = await readAntigravityUsage(fixture({ response: starterScreen, startup: 'Antigravity CLI 1.6.0\r\n? for shortcuts' }));
  assert.equal(live.windows.length, 1);
});
