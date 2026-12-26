'use strict';
// Real OpenCode, Paddock's own task runner and a scripted stand-in for Ollama:
// choose the model, hand it a small task and check the edited file. No model
// runs, nothing is sent outside this PC and OpenCode gets an empty home folder.
// Usage: node scripts/local-worker-check.cjs <path to the OpenCode program>
const assert = require('node:assert/strict');
const fs = require('node:fs'), http = require('node:http'), os = require('node:os'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const { TaskLoop } = require('../electron/task-loop.cjs');
const { StrataReadiness, localFields, strataTaskCandidates, STRATA_ACCOUNT } = require('../electron/local-models.cjs');

const MODEL = 'scripted-coder:7b';
// Reads the file, edits it, then answers. A request without tools asks for a title.
function reply({ messages, tools }, folder) {
  if (!tools?.length) return { content: 'Fix the result' };
  const file = path.join(folder, 'app.js'), done = messages.filter(message => message.role === 'tool').length;
  if (done === 0) return { tool: 'read', input: { filePath: file } };
  if (done === 1) return { tool: 'edit', input: { filePath: file, oldString: 'const b = 1;', newString: 'const b = 2;' } };
  return { content: 'Changed b to 2 in app.js.' };
}
function fakeOllama(folder, seen) {
  return http.createServer((request, response) => {
    let body = ''; request.on('data', part => { body += part; });
    request.on('end', () => {
      const payload = body ? JSON.parse(body) : {}, json = value => { response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify(value)); };
      if (request.url === '/api/tags') return json({ models: [{ name: MODEL, size: 4e9 }] });
      if (request.url === '/api/ps') return json({ models: [{ name: MODEL, context_length: 65536 }] });
      if (request.url === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: { 'general.architecture': 'x', 'x.context_length': 131072 } });
      if (request.url !== '/v1/chat/completions') { response.writeHead(404); return response.end(); }
      seen.push({ model: payload.model, tools: (payload.tools || []).map(tool => tool.function.name), key: request.headers.authorization || null });
      const answer = reply(payload, folder), delta = answer.tool
        ? { role: 'assistant', tool_calls: [{ index: 0, id: `call_${seen.length}`, type: 'function', function: { name: answer.tool, arguments: JSON.stringify(answer.input) } }] }
        : { role: 'assistant', content: answer.content };
      const chunk = extra => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: MODEL, ...extra })}\n\n`;
      response.setHeader('Content-Type', 'text/event-stream');
      response.end(chunk({ choices: [{ index: 0, delta }] }) + chunk({ choices: [{ index: 0, delta: {}, finish_reason: answer.tool ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 900, completion_tokens: 20, total_tokens: 920 } }) + 'data: [DONE]\n\n');
    });
  });
}
(async () => {
  const executable = process.argv[2];
  if (!executable || !fs.existsSync(executable)) throw new Error('Give the path of the OpenCode program.');
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-local-worker-'))), repo = path.join(temp, 'repo'), home = path.join(temp, 'home'), seen = [];
  const server = fakeOllama(repo, seen); let loop;
  try {
    for (const folder of [repo, home]) fs.mkdirSync(folder);
    const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe', encoding: 'utf8' });
    git('init', '-q'); git('config', 'user.name', 'Check'); git('config', 'user.email', 'check@example.com');
    fs.writeFileSync(path.join(repo, 'app.js'), 'const a = 1;\nconst b = 1;\n'); git('add', '.'); git('commit', '-qm', 'base');
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    let profiles = [{ id: 'strata', protocol: 'chat', url: `${origin}/v1/chat/completions`, keyId: '', runtime: 'ollama', model: MODEL }];
    const local = new StrataReadiness({ getProfiles: () => profiles, saveProfile: profile => { profiles = [{ ...profile, ...localFields(profile) }]; } });
    await local.refresh();
    assert.equal(local.snapshot().readiness, 'ready'); assert.equal(profiles[0].context, 65536, 'the running context size is used');
    const keep = ['PATH', 'Path', 'SystemRoot', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP', 'TMPDIR'];
    const environment = () => ({ ...Object.fromEntries(keep.filter(key => process.env[key]).map(key => [key, process.env[key]])), HOME: home, USERPROFILE: home, APPDATA: path.join(home, 'roaming'), LOCALAPPDATA: path.join(home, 'local'),
      XDG_CONFIG_HOME: path.join(home, 'config'), XDG_DATA_HOME: path.join(home, 'data'), XDG_STATE_HOME: path.join(home, 'state'), XDG_CACHE_HOME: path.join(home, 'cache') });
    loop = new TaskLoop(path.join(temp, 'data'), { candidates: () => strataTaskCandidates(executable, profiles, local.snapshot()), repositories: () => [{ path: repo, label: 'Check' }], getLimits: () => [], getProfiles: () => profiles, environment, saveResult: async () => ({ id: 'report' }) });
    const started = Date.now(), job = await loop.start({ repo, title: 'Fix the result', criteria: 'b must be 2.', implementer: { accountId: STRATA_ACCOUNT }, reviewer: null, checks: 'node --check app.js', workflow: 'current' });
    const limit = setTimeout(() => loop.interruptAll(), 90000); await loop.pending.get(job.id); clearTimeout(limit);
    const result = loop.jobs.get(job.id), round = result.rounds[0] || {};
    assert.equal(fs.readFileSync(path.join(repo, 'app.js'), 'utf8'), 'const a = 1;\nconst b = 2;\n', `${result.state}: ${result.error || round.implement?.summary}`);
    assert.equal(round.check?.exitCode, 0); assert.equal(round.implement.summary, 'Changed b to 2 in app.js.');
    assert.ok(seen.every(request => request.model === MODEL), 'the server is asked for its own model name');
    assert.ok(seen.every(request => !request.key), 'no key is sent');
    const usage = (await loop.status(job.id, repo)).usageSummary.local;
    console.log(`PASS: ${result.state} in ${Math.round((Date.now() - started) / 100) / 10} s, ${seen.length} requests, tools ${seen.find(request => request.tools.length).tools.join(' ')}, local usage ${JSON.stringify(usage)}`);
  } finally {
    loop?.interruptAll(); server.closeAllConnections?.(); server.close();
    await new Promise(resolve => setTimeout(resolve, 500));
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
})().catch(error => { console.error(`FAIL: ${error.message}`); process.exitCode = 1; });
