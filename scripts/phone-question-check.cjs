'use strict';
// Chats and questions of the agent programs on the phone: the real app, the real phone app on an Android emulator and
// the installed Codex and Claude Code. A small server on this PC answers instead of a model and lets them ask.
// No account, no cost. Run it after one of the programs was updated, because the phone reads their screens.
// How to start it: docs/release-check.md. Usage: node scripts/phone-question-check.cjs <paths of codex and claude>
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { AccountProfiles } = require('../electron/account-profiles.cjs');
const { emulator, testProfile, startApp, pair, wait } = require('./fixtures/phone-emulator.cjs'), { OFFLINE, modelServer, testAccount } = require('./fixtures/model-server.cjs');
const programs = Object.fromEntries(process.argv.slice(2).filter(file => fs.existsSync(file)).map(file => [path.basename(file, path.extname(file)).toLowerCase(), path.resolve(file)]));
if (!programs.codex && !programs.claude) throw new Error('Name the installed programs: node scripts/phone-question-check.cjs <paths of codex and claude>');

const colours = [{ label: 'Blue', description: 'Like the sky' }, { label: 'Green', description: 'Like grass' }], question = 'Which colour do you want?';
// A console of a new window shows the end of this question and one answer at a time.
const parts = ['The opening times, with the next day that is different', 'The bread of the week', 'The map', 'The telephone number'], long = 'Which of these should stand at the top of the start page, where people look before they decide whether to come to the shop at all?';
// Too long for the consoles of a new window, which leave it out. It only prints words, in case it is ever approved.
const command = `${['bread', 'rolls', 'cakes', 'drinks', 'the map', 'the opening times'].map(page => `node -p "'publish ${page} on the public site'"`).join('; ')}; node -p "'finished'"`;
// Claude Code repeats these in its second answer, which then hides the question, the marked answer or its own beginning.
const lines = ['first', 'second', 'third', 'fourth', 'last'].map(step => `node -p "'the ${step} step for the pages'"`).join('\n');
const plan = '# Bakery pages\n\nThe start page gets three parts.\n\n1. Opening times at the top.\n2. Bread of the week with a picture.\n3. A map.\n\n## Checks\n\n- Open the page on a phone.\n';
const TOOLS = {
  codex: { publish: { tool: 'exec_command', input: { cmd: command, sandbox_permissions: 'require_escalated', justification: 'Do you want to publish the pages?' } }, colour: { tool: 'request_user_input', input: { questions: [{ id: 'colour', header: 'Colour', question, options: colours }] } } },
  claude: { publish: { tool: 'Bash', input: { command, description: 'Publish the pages' } }, prepare: { tool: 'Bash', input: { command: lines, description: 'Prepare the pages' } }, colour: { tool: 'AskUserQuestion', input: { questions: [{ question, header: 'Colour', multiSelect: false, options: colours }] } }, top: { tool: 'AskUserQuestion', input: { questions: [{ question: long, header: 'Top', multiSelect: false, options: parts.map(label => ({ label, description: 'Visible without scrolling, on a phone as well' })) }] } } }
};
let app, server, folder, slow = null;
// Claude Code names the file for its plan. The agent writes it and then asks whether to go on.
function planned({ agent, last, text }) {
  if (agent === 'codex') return `<proposed_plan>\n${plan}</proposed_plan>`;
  const start = JSON.stringify(folder).slice(1, -1), rest = text.split(start).map(part => /^[^"\s]*?plans(?:\\\\|\/)[\w-]+\.md/.exec(part)?.[0]).find(Boolean);
  assert.ok(rest, 'Claude Code names a file for its plan in the folder of this check.');
  return { tool: 'Write', input: { file_path: JSON.parse(`"${start}${rest}"`), content: plan } };
}
const STEPS = 6;
// The agent asks when it is told to, and goes on after every answer.
async function answer(asked) {
  const { agent, last, results } = asked;
  if (last.includes('read slowly')) slow = results;
  if (slow !== null) {
    await wait(1500);
    if (results < slow + STEPS) return { tool: 'Read', input: { file_path: path.join(folder, 'bakery', 'main.py'), offset: 1, limit: results - slow + 1 } };
    slow = null; return 'All of it is read.';
  }
  if (/tool_result|function_call_output/.test(last)) return last.includes('created successfully') ? { tool: 'ExitPlanMode', input: {} } : 'Fine.';
  return last.includes('publish') ? TOOLS[agent].publish : last.includes('prepare') ? TOOLS[agent].prepare : last.includes('colour') ? TOOLS[agent].colour : last.includes('at the top') ? TOOLS[agent].top : last.includes('plan the pages') ? planned(asked) : 'Fine.';
}

async function run(agent, steps) {
  const phone = emulator(path.join(__dirname, `../artifacts/phone-questions/${agent}`)), { profile, repo, remove } = testProfile('phone-questions', { consoleDefaults: { provider: agent, name: 'Baker' } });
  folder = profile;
  try {
    const accountId = testAccount(new AccountProfiles(profile), agent, 'Baker', server.url, repo);
    const { call, app: started } = await startApp(profile, { ...process.env, ...OFFLINE, PATH: `${path.dirname(programs[agent])}${path.delimiter}${process.env.PATH}` }); app = started;
    const { id } = await call('session.create', { provider: agent, cwd: repo, name: 'Baker', accountId, permissions: 'default' });
    await pair(phone, call); await wait(3000); phone.picture('new');
    const { shows, choose: mark } = phone, seen = text => server.requests.some(request => request.agent === agent && request.last.includes(text));
    const send = async text => { if (text) await phone.type(text); await phone.tap('Send to console'); };
    const pick = async label => { await mark(label); for (let i = 0; i < 20 && shows(/^Cancel dialog/); i++) await wait(500); assert.ok(!shows(/^Cancel dialog/), `${label} was answered`); };
    const arrives = async (text, what) => { for (let i = 0; i < 40 && !seen(text); i++) await wait(500); assert.ok(seen(text), `${what}. The last request: ${server.requests.at(-1)?.last.slice(0, 400)}`); };
    const needsYou = async () => { for (let i = 0; i < 10; i++) { if ((await call('state')).sessions.find(item => item.id === id)?.state === 'attention') return; await wait(500); } assert.fail('The console does not say that it needs you.'); };
    const press = async (data, times = 1) => { for (let i = 0; i < times; i++) { await call('session.input', { id, data }); await wait(800); } };
    const read = async () => { for (let i = 0; i < 40 && shows(/^Not read yet/m); i++) await wait(500); assert.ok(!shows(/^Not read yet/m), 'the agent read every message'); };
    // The program shows its status on its own screen, which Escape closes.
    const askStatus = async () => { await wait(3000); await send('/status'); await phone.see('The answer is in the terminal.', 30); phone.picture('command-answer'); await press('\x1b'); };
    await steps({ phone, send, mark, pick, shows, seen, arrives, needsYou, press, read, askStatus });
  } finally { await app?.close().catch(() => {}); app = null; await wait(1000); remove(); }
}

const KEPT = /Answer or cancel the open question first/;
const checks = {
  async codex({ phone, send, mark, pick, shows, seen, arrives, needsYou, press, read, askStatus }) {
    assert.ok(!shows(/^Set up default sandbox/), 'Codex asks about its sandbox. This check never answers that, because Windows then asks for administrator rights.');
    await send('publish the pages'); await phone.see(/^Yes, proceed/, 40); await needsYou(); phone.picture('command');
    await phone.tap('Show the whole request'); await phone.see(/publish bread/); phone.picture('whole-command');
    for (let i = 0; i < 6 && !shows(/'finished'/); i++) { await phone.tap('More below'); await wait(1000); }
    assert.ok(shows(/'finished'/), 'the end of the command can be read'); await phone.tap('Back to the question'); await phone.see(/^Yes, proceed/);
    console.log('PASS Codex: a question counts as "needs you", and the whole command can be read');
    await send('no, wait for me'); await phone.see(KEPT); phone.picture('kept'); await wait(5000);
    await phone.see(/^Yes, proceed/); assert.ok(!seen('function_call_output'), 'the command was neither run nor refused');
    await pick(/^No, and tell Codex/); await send(); await arrives('no, wait for me', 'the message follows the refusal');
    await phone.see('no, wait for me'); await phone.see('Fine.'); await phone.see(/^Shell, node -p .*, stopped$/); await read(); phone.picture('chat');
    console.log('PASS Codex: a message never approves a command, it is sent after the answer, and the chat has it all');
    await askStatus(); console.log('PASS Codex: the chat says when only the terminal has an answer');
    await wait(3000); await press('\x1b[Z');
    await send('which colour is best'); await phone.see(question, 40); phone.picture('question');
    await pick(/^Green/); await arrives('Green', 'the answer reaches the agent'); await phone.see('Green');
    await wait(3000); await send('another colour please'); await phone.see(question, 40);
    await mark(/^None of the above/); phone.picture('typed-answer'); await send('rather red'); await arrives('rather red', 'the typed answer reaches the agent');
    console.log('PASS Codex: a question in Plan mode is answered with a tap and with own words');
    await wait(3000); await send('plan the pages'); await phone.see('Implement this plan?', 40); await phone.see(/Open the page on a phone/); phone.picture('plan');
    await pick(/^No, stay in Plan mode/); console.log('PASS Codex: a plan can be read before it is carried out');
  },
  async claude({ phone, send, mark, pick, shows, arrives, needsYou, press, read, askStatus }) {
    // Some versions offer auto mode once when they start. A low console begins with one of the two answers.
    if (await phone.see(/^(Yes, set auto|No, keep manual) mode/, 10).catch(() => null)) await pick(/^No, keep manual mode/);
    await send('publish the pages'); await phone.see(/^Yes$/m, 40); await needsYou(); await phone.see(/publish bread[\s\S]*'finished'/); phone.picture('command');
    await phone.tap('Show all'); phone.picture('whole-command'); await phone.tap('Show less');
    console.log('PASS Claude Code: a question counts as "needs you", and the whole command can be read');
    await send('and write a note'); await phone.see(/^Not read yet/m); await wait(2500); assert.ok(shows(/^Yes$/m), 'the question stays open'); phone.picture('kept'); assert.ok(shows(/publish bread[\s\S]*'finished'/), 'the whole command stays'); await pick(/^No\b/); await read();
    console.log('PASS Claude Code: a message leaves a permission question open, and the chat says when it was read');
    await wait(4000); await send('which colour is best'); await phone.see(question, 40); phone.picture('question');
    await pick(/^Green/); await arrives('=\\"Green\\"', 'the answer reaches the agent'); await phone.see('Green');
    await wait(3000); await send('what goes at the top'); await phone.see(long, 40); await phone.see(new RegExp(`^${parts[0]}`)); phone.picture('long-question');
    for (let i = 0; i < 4 && !shows(/^Type something else/); i++) { assert.ok(!shows(/^More choices/), 'the phone has every answer'); await phone.up(); }
    assert.ok(shows(/^The telephone number/) && shows(/^Type something else/), 'the last answers can be reached'); phone.picture('long-question-end');
    await send('rather a picture'); await arrives('=\\"rather a picture\\"', 'the typed answer reaches the agent');
    console.log('PASS Claude Code: a question is answered with a tap, and one that is too long for the console with a message');
    await wait(3000); await send('prepare the pages'); await phone.see(/the first step[\s\S]*the last step/, 40); await needsYou(); phone.picture('steps'); await pick(/^No\b/);
    console.log('PASS Claude Code: a command of several lines can be read and refused in a low console');
    await wait(4000); await send('read slowly'); await phone.see(/^Read, main\.py, done$/, 30); await phone.see(/earlier steps/, 30); phone.picture('working');
    assert.ok(!shows(/All of it is read/), 'the steps are there while the agent works'); await phone.see('All of it is read.', 40); await phone.see(`${STEPS} steps`); phone.picture('chat');
    console.log('PASS Claude Code: the chat follows the agent while it works');
    await askStatus(); console.log('PASS Claude Code: the chat says when only the terminal has an answer');
    // Two presses lead from asking before each edit to Plan mode.
    await wait(3000); await press('\x1b[Z', 2); await send('plan the pages'); await phone.see('Would you like to proceed?', 40); await needsYou(); await phone.see(/Opening times at the top[\s\S]*Open the page on a phone/); phone.picture('plan');
    await mark(/^Tell Claude what to change/); phone.picture('plan-answer'); await send('rather two parts'); await arrives('rather two parts', 'the typed answer reaches the agent');
    console.log('PASS Claude Code: a plan can be read before it is carried out, and answered with own words');
  }
};
(async () => {
  server = await modelServer(answer);
  for (const agent of ['codex', 'claude']) if (programs[agent]) await run(agent, checks[agent]);
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server?.close());
