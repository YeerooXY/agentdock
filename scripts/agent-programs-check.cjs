'use strict';
// The installed Claude Code, Codex and OpenCode with Paddock. A small server on this PC answers instead of a
// model: no account, no cost. Run it after one of these programs was updated.
// 1. Each of them reads a project, writes its documentation, corrects and updates it, and cannot change a file.
// 2. Claude Code names its chat, shows two ideas in a chat of the real app, and the choice arrives in the chat.
// How to start it: docs/release-check.md. Usage: node scripts/agent-programs-check.cjs <paths of claude, codex and opencode>
const fs = require('node:fs'), path = require('node:path');
const { AccountProfiles } = require('../electron/account-profiles.cjs'), { KnowledgeAccess } = require('../electron/knowledge-access.cjs'), { ProjectDocuments } = require('../electron/project-documents.cjs');
const { ProjectKnowledge } = require('../electron/project-knowledge.cjs'), { Projects } = require('../electron/projects.cjs'), { TaskLoop } = require('../electron/task-loop.cjs');
const { localFields, strataTaskCandidates, STRATA_ACCOUNT } = require('../electron/local-models.cjs'), { usageEnvironment } = require('../electron/subscription-usage.cjs');
const { testProfile, startApp, wait } = require('./fixtures/phone-emulator.cjs'), { OFFLINE, modelServer, testAccount } = require('./fixtures/model-server.cjs');

const programs = Object.fromEntries(process.argv.slice(2).filter(file => fs.existsSync(file)).map(file => [path.basename(file, path.extname(file)).toLowerCase(), path.resolve(file)]));
if (!['claude', 'codex', 'opencode'].some(name => programs[name])) throw new Error('Name the installed programs: node scripts/agent-programs-check.cjs <paths of claude, codex and opencode>');
for (const name of Object.keys(process.env)) if (/^(?:CLAUDE|PADDOCK_|ANTHROPIC_|OPENAI_|CODEX_|OPENCODE_)/i.test(name)) delete process.env[name];
Object.assign(process.env, OFFLINE);
let failed = 0;
const check = (passed, text, detail = '') => { if (!passed) failed++; console.log(`${passed ? 'PASS' : 'FAIL'} ${text}${passed || !detail ? '' : `: ${detail}`}`); };

const SECRET = 'The oven is lit at four.', folders = {};
const guide = end => `@@ overview | overview | What the bakery does\nfiles: README.md, main.py\nsee: buy\n\nPeople order bread on the web.\n\n@@ flow | buy | From the basket to the order\nfiles: main.py\n\n1. The page sends the basket.\n2. The server saves the order.\n${end ? '\n@@ end' : ''}`;
// Each program calls its own tools: first one that reads, then one that would write.
const TOOLS = {
  claude: change => ({ tool: change ? 'Write' : 'Read', input: { file_path: path.join(folders.claude, 'README.md'), ...(change ? { content: 'broken' } : {}) } }),
  codex: change => ({ tool: 'exec_command', input: { cmd: change ? 'echo broken > README.md' : process.platform === 'win32' ? 'Get-Content README.md' : 'cat README.md' } }),
  opencode: change => ({ tool: change ? 'edit' : 'read', input: { filePath: path.join(folders.opencode, 'README.md'), ...(change ? { oldString: 'Bakery', newString: 'broken' } : {}) } })
};
function answer({ agent, tools, text, last, results }) {
  if (text.includes('Update the documentation of the project')) return '@@ flow | buy | From the basket to the order\nfiles: main.py\n\n1. The page sends the basket.\n2. The server checks it first.\n\n@@ end';
  if (text.includes('Write the documentation of the project')) return text.includes('cannot be used yet') ? guide(true) : results < 2 ? TOOLS[agent](results === 1) : guide(false);
  // The tool must be there without a search, so a small model finds it too.
  if (last.includes('fix the login page') && !last.includes('tool_result')) return tools.includes('mcp__paddock__name_chat') ? { tool: 'mcp__paddock__name_chat', input: { title: 'Fix the login page' } } : 'The tool is missing.';
  if (!text.includes('show me two')) return 'ok';
  if (/"text":"I choose/.test(last)) return 'Then I build that one.';
  if (last.includes('tool_result') && last.includes('shown')) return 'Which one do you like?';
  if (!tools.includes('mcp__paddock__dock_call')) return { tool: 'ToolSearch', input: { query: 'select:mcp__paddock__dock_call' } };
  return { tool: 'mcp__paddock__dock_call', input: { tool: 'dock/show_preview', arguments: { question: 'Which start page?', items: [{ title: 'Light', text: 'Calm and bright.', file: 'start.png' }, { title: 'Dark', text: 'Warm and dark.' }] } } };
}

async function documentation(server) {
  const { profile, remove } = testProfile('agent-programs'), accounts = new AccountProfiles(profile, { env: process.env, home: path.join(profile, 'home') }), projects = new Projects(profile), settings = { knowledgeMode: 'read' }, made = {};
  const local = { id: 'strata', protocol: 'chat', url: `${server.url}/v1/chat/completions`, keyId: '', ...localFields({ id: 'strata', model: 'test-model', runtime: 'server', context: 65536 }) };
  // OpenCode keeps its own files in the test folder too.
  const home = Object.fromEntries(['USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME', 'XDG_CACHE_HOME'].map(name => [name, path.join(profile, 'home')]));
  for (const name of Object.keys(TOOLS).filter(name => programs[name])) {
    const folder = folders[name] = path.join(profile, name); fs.mkdirSync(folder); fs.writeFileSync(path.join(folder, 'README.md'), `# Bakery\nPeople order bread. ${SECRET}\n`); fs.writeFileSync(path.join(folder, 'main.py'), 'def order(): pass\n');
    made[name] = { project: projects.save({ name: `Bakery ${name}`, folders: [{ path: folder }] }).id, account: name === 'opencode' ? STRATA_ACCOUNT : testAccount(accounts, name, 'Baker', server.url, folder) };
  }
  const candidates = [...['claude', 'codex'].filter(name => made[name]).map(name => ({ id: made[name].account, provider: name, label: name, executable: programs[name], signedIn: true, models: [] })), ...(made.opencode ? strataTaskCandidates(programs.opencode, [local], { available: true, readiness: 'ready' }) : [])];
  const loop = new TaskLoop(profile, { candidates: () => candidates, getProfiles: () => [local], getSettings: () => settings, environment: (id, provider) => ({ ...usageEnvironment(id === STRATA_ACCOUNT ? process.env : accounts.environment(id, provider, { baseEnv: process.env })), ...(id === STRATA_ACCOUNT ? home : {}) }) });
  const documents = new ProjectDocuments(profile, { access: new KnowledgeAccess({ store: new ProjectKnowledge(profile), getSettings: () => settings, getProjects: () => projects }), getProjects: () => projects, getLoop: () => loop, print: async () => Buffer.alloc(0) });
  const run = async (project, options) => { await documents.write(project, options); let state; do { await wait(200); state = await documents.state(project); } while (state.run?.state === 'writing'); return state; };
  try {
    await Promise.all(Object.entries(made).map(async ([name, { project, account }]) => {
      const first = await run(project, { accountId: account }), mine = server.requests.filter(request => request.agent === name);
      check(first.parts.length === 2, `${name} writes a documentation`, first.run?.error);
      check(mine.some(request => request.last.includes(SECRET)), `${name} reads the project`, mine.find(request => request.results === 1)?.last.slice(0, 300));
      check(fs.readFileSync(path.join(folders[name], 'README.md'), 'utf8').includes(SECRET), `${name} cannot change it`);
      check(mine.some(request => request.text.includes('cannot be used yet')), `${name} corrects an unfinished answer`);
      fs.writeFileSync(path.join(folders[name], 'main.py'), 'def order(): check()\n');
      const next = await run(project, { accountId: account, update: true });
      check((await documents.read(project, 'buy').catch(() => ({ text: '' }))).text.includes('checks it first'), `${name} updates what changed`, next.run?.error);
    }));
  } finally { loop.interruptAll(); await wait(800); remove(); }
}

async function preview(server) {
  const { profile, repo, remove } = testProfile('agent-preview', { consoleDefaults: { provider: 'claude', name: 'Baker' } }); let app;
  try {
    fs.copyFileSync(path.join(__dirname, '../assets/icon.png'), path.join(repo, 'start.png'));
    const project = new Projects(profile).save({ name: 'Bakery', folders: [{ path: repo }] }), account = testAccount(new AccountProfiles(profile), 'claude', 'Baker', server.url, repo);
    const started = await startApp(profile, { ...process.env, PATH: `${path.dirname(programs.claude)}${path.delimiter}${process.env.PATH}` }), { call } = started; app = started.app;
    const { id } = await call('session.create', { provider: 'claude', cwd: repo, name: '', projectId: project.id, accountId: account, permissions: 'default' });
    const until = async (seconds, test) => { for (let i = 0; i < seconds * 2; i++) { const value = await test(); if (value) return value; await wait(500); } return null; };
    const send = async text => { await call('session.input', { id, data: text }); await wait(600); await call('session.input', { id, data: '\r' }); };
    await until(30, async () => (await call('state')).sessions.find(item => item.id === id)?.draftSupported); await wait(3000); await send('fix the login page');
    const name = async () => (await call('state')).sessions.find(item => item.id === id)?.name;
    check(await until(30, async () => await name() === 'Fix the login page'), 'claude names its chat without a question', await name()); await wait(3000); await send('show me two start pages');
    // Claude Code asks before it uses the tool. The first choice is "Yes"; it ignores a key that arrives with the question.
    const asked = () => server.requests.some(request => request.agent === 'claude' && request.tools.includes('mcp__paddock__dock_call'));
    check(await until(30, asked), 'claude finds the tools of Paddock in a chat'); await wait(3000); await call('session.input', { id, data: '\r' });
    const shown = await until(20, async () => (await call('state')).workbench.previews?.[0]);
    check(shown?.items.length === 2 && !!shown.items[0].image, 'claude shows two ideas and a picture', server.requests.at(-1)?.last.slice(0, 300)); if (!shown) return;
    await wait(2000); await call('workbench.previews.choose', { id: shown.id, item: 0 });
    check(await until(20, () => server.requests.some(request => /"text":"I choose A/.test(request.last))), 'the choice arrives in the chat');
  } finally { await app?.close().catch(() => {}); await wait(1000); remove(); }
}

(async () => {
  const server = await modelServer(answer);
  try { await documentation(server); if (programs.claude) await preview(server); } finally { server.close(); }
})().catch(error => { failed++; console.error(error); }).finally(() => { process.exitCode = failed ? 1 : 0; });
