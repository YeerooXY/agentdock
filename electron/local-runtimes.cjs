'use strict';
// Model servers on this PC: which ones answer and which models they hold.
// Reading lists loads, downloads and runs nothing. Only loadOllamaModel puts a
// model into memory, after the user asks for it.
const RUNTIMES = {
  ollama: { name: 'Ollama', port: 11434, read: ollama },
  lmstudio: { name: 'LM Studio', port: 1234, read: lmStudio },
  server: { name: 'Local server', port: 8080, read: openAiServer }
};
const MAX_MODELS = 60;
const count = value => Number.isSafeInteger(value) && value > 0 ? value : null;
const validId = value => typeof value === 'string' && !!value.trim() && value.length <= 200 && !/[\u0000-\u001f\u007f]/.test(value);

async function ollama(get, only) {
  const listed = await get('/api/tags');
  if (!Array.isArray(listed?.models)) return null;
  const running = await get('/api/ps');
  const loaded = new Map((Array.isArray(running?.models) ? running.models : []).map(item => [item?.name, count(item?.context_length)]));
  // A cloud model answers through Ollama and runs on Ollama's servers.
  const local = listed.models.filter(item => validId(item?.name) && !item.remote_host && !item.remote_model && (only === undefined || item.name === only)).slice(0, MAX_MODELS);
  const models = await Promise.all(local.map(async item => {
    const details = await get('/api/show', { model: item.name });
    const abilities = details?.capabilities || item.capabilities;
    if (Array.isArray(abilities) && !abilities.includes('completion')) return null;
    const info = details?.model_info || {}, saved = /^\s*num_ctx\s+(\d+)\s*$/m.exec(String(details?.parameters || ''));
    return { id: item.name, size: count(item.size), loaded: loaded.has(item.name), tools: Array.isArray(abilities) ? abilities.includes('tools') : null,
      // Without a saved num_ctx, Ollama picks the size when it loads the model.
      context: loaded.get(item.name) || (saved ? count(Number(saved[1])) : null), maxContext: count(info[`${info['general.architecture']}.context_length`]) };
  }));
  return { models: models.filter(Boolean) };
}
async function lmStudio(get) {
  const current = await get('/api/v1/models');
  if (Array.isArray(current?.models)) return { models: current.models.filter(item => item?.type === 'llm' && validId(item.key)).slice(0, MAX_MODELS).map(item => {
    const running = Array.isArray(item.loaded_instances) ? item.loaded_instances : [];
    return { id: item.key, size: count(item.size_bytes), loaded: running.length > 0, tools: item.capabilities?.trained_for_tool_use ?? null,
      context: count(running[0]?.config?.context_length), maxContext: count(item.max_context_length) };
  }) };
  const older = await get('/api/v0/models');
  if (!Array.isArray(older?.data)) return null;
  return { models: older.data.filter(item => ['llm', 'vlm'].includes(item?.type) && validId(item.id)).slice(0, MAX_MODELS).map(item => ({
    id: item.id, size: null, loaded: item.state === 'loaded', tools: null, context: count(item.loaded_context_length), maxContext: count(item.max_context_length)
  })) };
}
// llama.cpp, Strata and other servers with the OpenAI model list.
async function openAiServer(get, only) {
  const listed = await get('/v1/models');
  if (!Array.isArray(listed?.data)) return null;
  // Strata also lists its image model and other names of the same model.
  const items = listed.data.filter(item => validId(item?.id) && !item.alias_of && (item.architecture?.output_modalities || ['text']).includes('text')).slice(0, MAX_MODELS);
  const context = items.length === 1 && only !== null && !count(items[0].meta?.n_ctx) ? count((await get('/props'))?.default_generation_settings?.n_ctx) : null;
  return { ...(items[0]?.owned_by === 'llamacpp' ? { name: 'llama.cpp' } : {}), models: items.map(item => ({
    id: item.id, size: count(item.meta?.size), loaded: true, tools: null, context: count(item.meta?.n_ctx) || context, maxContext: count(item.meta?.n_ctx_train)
  })) };
}

/** One server's models, or null when nothing answers there. `locked` means it asks for a key.
 * `only` names the model to describe; null asks for the list alone. */
async function readServer(runtime, origin, { fetcher = fetch, timeout = 2500, only } = {}) {
  let locked = false;
  const get = async (route, body) => {
    try {
      const response = await fetcher(origin + route, { redirect: 'error', signal: AbortSignal.timeout(timeout),
        ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
      if (response.status === 401 || response.status === 403) locked = true;
      return response.ok ? await response.json() : null;
    } catch { return null; }
  };
  const { name, read } = RUNTIMES[runtime], result = await read(get, only);
  if (!result && !locked) return null;
  return { runtime, name, url: origin, models: [], ...(result || { locked: true }) };
}
/** Every server that answers on its usual port or at one of the given places. */
async function findServers({ places = [], ...options } = {}) {
  const usual = Object.entries(RUNTIMES).map(([runtime, { port }]) => ({ runtime, origin: `http://127.0.0.1:${port}` }));
  const asked = new Map();
  for (const place of [...usual, ...places]) { const key = place.origin.replace('//localhost', '//127.0.0.1'); if (!asked.has(key)) asked.set(key, place); }
  return (await Promise.all([...asked.values()].map(({ runtime, origin }) => readServer(runtime, origin, options)))).filter(Boolean);
}
// Ollama reports a model's context size only while the model is in memory.
// Its documented way to load one is a request with an empty prompt.
async function loadOllamaModel(origin, model, { fetcher = fetch, timeout = 180000 } = {}) {
  let response;
  try { response = await fetcher(`${origin}/api/generate`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeout), headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model }) }); }
  catch { throw new Error('Ollama did not finish loading the model. Check that it is running and that the model fits in memory.'); }
  if (!response.ok) throw new Error('Ollama could not load this model. Try it in Ollama first, then come back.');
  await response.text?.();
}
module.exports = { RUNTIMES, validId, readServer, findServers, loadOllamaModel };
