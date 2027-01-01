'use strict';
// A server on this PC that answers like Claude's, OpenAI's and a local model's, so that the installed
// agent programs can work without an account, a model or any cost.
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');

// Whatever does not go to this PC ends at a closed port.
const OFFLINE = { HTTPS_PROXY: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9', NO_PROXY: '127.0.0.1,localhost', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', OPENCODE_DISABLE_AUTOUPDATE: '1' };

function whole(response, value) { response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(value)); }
function events(response, list) {
  response.writeHead(200, { 'Content-Type': 'text/event-stream' });
  for (const [type, data] of list) response.write(type ? `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n` : `data: ${JSON.stringify(data)}\n\n`);
  response.end();
}
const answers = {
  claude(response, asked, said, id) {
    const stop = said.tool ? 'tool_use' : 'end_turn', message = { id: `msg_${id}`, type: 'message', role: 'assistant', model: asked.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1, ...said.usage } }; if (said.text) said = said.text;
    const block = said.tool ? { type: 'tool_use', id: `toolu_${id}`, name: said.tool, input: said.input } : { type: 'text', text: said };
    if (!asked.stream) return whole(response, { ...message, content: [block], stop_reason: stop });
    events(response, [['message_start', { message }], ['content_block_start', { index: 0, content_block: said.tool ? { ...block, input: {} } : { type: 'text', text: '' } }],
      ['content_block_delta', { index: 0, delta: said.tool ? { type: 'input_json_delta', partial_json: JSON.stringify(said.input) } : { type: 'text_delta', text: said } }], ['content_block_stop', { index: 0 }],
      ['message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 8 } }], ['message_stop', {}]]);
  },
  codex(response, _asked, said, id) {
    const item = said.tool ? { id: `fc_${id}`, type: 'function_call', status: 'completed', name: said.tool, ...(said.namespace ? { namespace: said.namespace } : {}), call_id: `call_${id}`, arguments: JSON.stringify(said.input) }
      : { id: `msg_${id}`, type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: said, annotations: [] }] };
    const reply = { id: `resp_${id}`, object: 'response' }, usage = { input_tokens: 10, input_tokens_details: { cached_tokens: 0 }, output_tokens: 8, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 18 };
    events(response, [['response.created', { response: { ...reply, status: 'in_progress', output: [] } }], ['response.output_item.added', { output_index: 0, item: { ...item, status: 'in_progress', ...(said.tool ? { arguments: '' } : { content: [] }) } }],
      ...(said.tool ? [] : [['response.output_text.delta', { item_id: item.id, output_index: 0, content_index: 0, delta: said }]]), ['response.output_item.done', { output_index: 0, item }],
      ['response.completed', { response: { ...reply, status: 'completed', output: [item], usage } }]]);
  },
  opencode(response, asked, said, id) {
    const reply = { id: `chat_${id}`, created: 1, model: asked.model }, usage = { prompt_tokens: 10, completion_tokens: 8, total_tokens: 18 }, finish_reason = said.tool ? 'tool_calls' : 'stop';
    const message = { role: 'assistant', ...(said.tool ? { tool_calls: [{ index: 0, id: `call_${id}`, type: 'function', function: { name: said.tool, arguments: JSON.stringify(said.input) } }] } : { content: said.text ?? said }) };
    if (!asked.stream) return whole(response, { ...reply, object: 'chat.completion', choices: [{ index: 0, message, finish_reason }], usage });
    const part = { ...reply, object: 'chat.completion.chunk' };
    events(response, [...(said.think ? [['', { ...part, choices: [{ index: 0, delta: { role: 'assistant', reasoning_content: said.think }, finish_reason: null }] }]] : []), ['', { ...part, choices: [{ index: 0, delta: message, finish_reason: null }] }], ['', { ...part, choices: [{ index: 0, delta: {}, finish_reason }], usage }]]);
  }
};
const PATHS = [[/\/v1\/messages$/, 'claude', 'messages'], [/\/responses$/, 'codex', 'input'], [/\/chat\/completions$/, 'opencode', 'messages']];
const RESULT = /"type":"(?:tool_result|function_call_output|custom_tool_call_output)"|"role":"tool"/g;

/** `answer(request)` returns a text, or { tool, input } to call a tool, and may take its time. For OpenCode { think, text } or { think, tool, input } comes with a thought; `request.asked` is the whole request. One without tools, such as one for a title, gets "ok".
 *  With `live()` it is a Strata server: that is what it says about its work, and it lists its model. `gone()` and `back()` stop the server and start it at the same address, and `busy()` says that somebody waits for an answer. */
async function modelServer(answer, { live } = {}) {
  const requests = [], open = new Set();
  const server = http.createServer(async (request, response) => {
    open.add(response); response.once('close', () => open.delete(response));
    if (live && request.url === '/metrics') return whole(response, { live: live() });
    if (live && request.url === '/v1/models') return whole(response, { data: [{ id: 'test-model', meta: { n_ctx: 262144 } }] });
    let body = ''; for await (const chunk of request) body += chunk;
    const [, agent, field] = PATHS.find(([match]) => match.test(request.url.split('?')[0])) || [];
    if (!agent) { response.writeHead(404, { 'Content-Type': 'application/json' }); return response.end('{"type":"error","error":{"type":"not_found_error","message":"Not here."}}'); }
    const asked = JSON.parse(body || '{}'), messages = asked[field] || [], tools = (asked.tools || []).map(tool => tool.name || tool.function?.name || tool.type);
    // Claude Code ends its first request with notes about the computer.
    const last = messages.findLast(message => message.role !== 'system') || '';
    const seen = { agent, model: asked.model, tools, text: JSON.stringify(messages), last: JSON.stringify(last), results: (JSON.stringify(messages).match(RESULT) || []).length };
    // Codex sends no list of tools for its newer models, which know them.
    const works = tools.length > 0 || agent === 'codex' && !asked.tools && !!asked.tool_choice;
    if (works) requests.push(seen);
    const id = requests.length;
    answers[agent](response, asked, works ? await answer({ ...seen, asked }) : 'ok', id);
  });
  const listen = port => new Promise(resolve => server.listen(port, '127.0.0.1', resolve)), close = () => { server.close(); server.closeAllConnections(); };
  await listen(0); const { port } = server.address();
  return { url: `http://127.0.0.1:${port}`, requests, close, gone: close, back: () => listen(port), busy: () => open.size > 0 };
}
/** An invented account whose program asks that server. It needs no sign-in and trusts the folder. */
function testAccount(accounts, provider, label, url, folder) {
  const { id } = accounts.create(provider, label), home = accounts.getAccount(id, provider).configDir; accounts.markLoginCompleted(id, true);
  const write = (name, value) => fs.writeFileSync(path.join(home, name), typeof value === 'string' ? value : JSON.stringify(value));
  if (provider === 'codex') write('config.toml', `model = "gpt-5.2-codex"\nmodel_provider = "local"\ncheck_for_update_on_startup = false\n[analytics]\nenabled = false\n[model_providers.local]\nname = "Test server"\nbase_url = "${url}/v1"\nwire_api = "responses"\nrequires_openai_auth = false\n[projects.${JSON.stringify(folder)}]\ntrust_level = "trusted"\n`);
  else {
    write('key.cjs', "console.log('not-a-real-key-000000000000')");
    write('settings.json', { permissions: { defaultMode: 'default' }, apiKeyHelper: `node "${path.join(home, 'key.cjs').replaceAll('\\', '/')}"`, env: { ANTHROPIC_BASE_URL: url, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1' } });
    write('.claude.json', { hasCompletedOnboarding: true, theme: 'dark', numStartups: 5, projects: { [folder.replaceAll('\\', '/')]: { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true } } });
  }
  return id;
}
module.exports = { OFFLINE, modelServer, testAccount };
