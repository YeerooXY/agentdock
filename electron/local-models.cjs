'use strict';
// The model on this PC that OpenCode consoles, small tasks and text jobs can use.
// Its account and alias kept Strata's name, the first server Paddock supported:
// saved routing, task records and settings refer to them.
const { RUNTIMES, validId, readServer, findServers, loadOllamaModel } = require('./local-runtimes.cjs');
const STRATA_MODEL = 'strata/local';
const STRATA_ACCOUNT = 'opencode:strata';
const PROFILE_ID = 'strata';
// Ollama and OpenCode both ask for 64K or more for agent work. Tasks start by
// themselves only when the size is known to be large enough.
const AGENT_CONTEXT = 64000;
const STRATA_CONTEXT = 262144;

function validOpenCodeTaskModel(accountId, model) {
  return accountId === STRATA_ACCOUNT ? model === STRATA_MODEL : /^(?:opencode-go\/[\w.-]+|opencode\/[\w.-]+-free)$/.test(model);
}
/** The chosen server, model and context size, checked before they are saved. */
function localFields(raw) {
  if (raw?.id !== PROFILE_ID || !validId(raw.model)) return {};
  const context = Number(raw.context);
  return { model: raw.model.trim(), runtime: Object.hasOwn(RUNTIMES, raw.runtime) ? raw.runtime : 'server', ...(Number.isSafeInteger(context) && context >= 512 && context <= 100_000_000 ? { context } : {}) };
}
const contextLabel = tokens => {
  const unit = tokens % 1000 === 0 ? 1000 : 1024, thousands = tokens / unit;
  return thousands >= 1000 ? `${Math.round(thousands / unit * 10) / 10}M` : `${Math.max(1, Math.round(thousands))}K`;
};
// llama.cpp names a model by its file path.
const modelName = ({ model }) => !model ? 'Strata' : /\.gguf$/i.test(model) ? model.split(/[\\/]/).at(-1).replace(/\.gguf$/i, '') : model;

const LOOPBACK = ['127.0.0.1', 'localhost', '[::1]'];
/** "8081", "localhost:8081" or a full address becomes an origin on this PC. */
function localOrigin(address) {
  const text = String(address || '').trim();
  let url;
  try { url = new URL(/^\d+$/.test(text) ? `http://127.0.0.1:${text}` : /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`); } catch {}
  if (!url || url.protocol !== 'http:' || !LOOPBACK.includes(url.hostname) || url.username || url.password) throw new Error('Enter an address on this PC, such as http://127.0.0.1:8081.');
  return url.origin;
}
function localProfile(profiles) {
  const profile = profiles.find(item => item.id === PROFILE_ID);
  let url;
  try { url = new URL(profile?.url); } catch {}
  if (!profile || profile.protocol !== 'chat' || profile.keyId || !url || url.protocol !== 'http:' ||
      !LOOPBACK.includes(url.hostname) || url.username || url.password || url.search || url.hash || url.pathname !== '/v1/chat/completions') {
    throw new Error('Choose a local model in Settings, Models and keys. Its server must run on this PC and need no key.');
  }
  return { ...profile, origin: url.origin };
}
function strataConfig(profiles) {
  const profile = localProfile(profiles);
  // An unknown size gets a cautious value, so OpenCode shortens the chat early.
  const context = profile.model ? profile.context || 32768 : STRATA_CONTEXT;
  // Strata lets the thoughts take three quarters of a reply, so a long file would not fit after them. It takes a limit.
  const thoughts = profile.model ? 0 : 12288, output = thoughts * 2 || Math.min(16384, Math.floor(context / 4));
  return {
    // Restrict this console's model selection to the local server; supply no vault credentials.
    model: STRATA_MODEL, small_model: STRATA_MODEL, enabled_providers: ['strata'], share: 'disabled', autoupdate: false,
    // Compaction leaves room for OpenCode's ~15K-token tool prompt.
    compaction: { auto: true, buffer: Math.min(20000, Math.floor(context * 0.15)) },
    provider: { strata: { npm: '@ai-sdk/openai-compatible', name: `${modelName(profile)} (local)`,
      options: { baseURL: `${profile.origin}/v1` },
      // Strata answers to any model name; other servers need their own.
      models: { local: { ...(profile.model ? { id: profile.model } : {}), name: `${modelName(profile)} (${contextLabel(context)})`, tool_call: true, reasoning: true,
        ...(thoughts ? { options: { reasoning_budget_tokens: thoughts } } : {}), limit: { context, input: context - output, output } } } } }
  };
}
function strataModels(profiles) {
  try {
    const profile = localProfile(profiles), context = profile.model ? profile.context : STRATA_CONTEXT;
    return [{ id: STRATA_MODEL, name: `${modelName(profile)} (local${context ? `, ${contextLabel(context)}` : ''})` }];
  } catch { return []; }
}
function strataTaskCandidates(executable, profiles, readiness) {
  if (!executable || !strataModels(profiles).length) return [];
  return [{ id: STRATA_ACCOUNT, provider: 'opencode', label: `${modelName(localProfile(profiles))} (local)`, executable, model: STRATA_MODEL, local: true, ...(readiness || {}) }];
}
/** Why a task cannot use the local model, and what to do about it. */
const UNREADY = {
  unconfigured: 'No local model is chosen. Choose one in Settings, Models and keys.',
  unchecked: 'Paddock has not reached the local model yet. Check that its server is running, then try again.',
  offline: 'The local model is not running. Start its server, then try again.',
  locked: 'The local model server asks for a key. Turn that off for this PC, then try again.',
  missing: 'The chosen local model is no longer on its server. Choose another in Settings, Models and keys.',
  'no-tools': 'The local model cannot use tools, so it cannot work on files. Choose one that can in Settings, Models and keys.',
  'unknown-context': 'The context size of the local model is not known yet. Load the model once, then try again.',
  'small-context': 'The local model runs with too little context for tasks. Agents need at least 64K. Raise it in the server, then try again.'
};
const localProblem = candidate => candidate?.local && candidate.available === false ? UNREADY[candidate.readiness] || UNREADY.unchecked : null;
/** Why a console would get no answer. A model that is too small for tasks can still chat. */
const consoleProblem = readiness => ['unconfigured', 'offline', 'locked', 'missing'].includes(readiness) ? UNREADY[readiness] : null;
/** A choice of the local model for a console. It opens OpenCode with that model and needs no account. */
function localLaunch(launch) {
  if (launch?.accountId !== STRATA_ACCOUNT) return launch;
  const { accountId, ...rest } = launch;
  return { ...rest, provider: 'opencode', model: STRATA_MODEL };
}
/** Whether tasks can go to this model now. A plain Strata connection keeps its fixed 256K. */
function readinessOf(profile, server) {
  if (!server) return { readiness: 'offline' };
  if (!profile.model) return server.models.length ? { readiness: 'ready', loadedModel: server.models[0].id } : { readiness: 'offline' };
  const model = server.models.find(item => item.id === profile.model);
  if (!model) return { readiness: server.locked ? 'locked' : 'missing' };
  const context = model.context || profile.context || null;
  const readiness = model.tools === false ? 'no-tools' : !context ? 'unknown-context' : context < AGENT_CONTEXT ? 'small-context' : 'ready';
  return { readiness, loadedModel: model.id, context };
}
// Discovery never starts inference or downloads a model. Saved configuration
// alone does not establish that a local worker is available.
class StrataReadiness {
  constructor({ getProfiles, saveProfile = () => {}, fetcher = fetch, now = Date.now, onChange = () => {} }) {
    Object.assign(this, { getProfiles, saveProfile, fetcher, now, onChange }); this.state = null; this.pending = null;
  }
  profile() { try { return localProfile(this.getProfiles()); } catch { return null; } }
  place(profile) { return `${profile.origin} ${profile.model || ''}`; }
  snapshot() {
    const profile = this.profile();
    if (!profile || this.state?.place !== this.place(profile) || this.now() - this.state.checkedAt > 60000) return { available: false, readiness: profile ? 'unchecked' : 'unconfigured' };
    const { place, ...state } = this.state; return state;
  }
  /** What the window shows. No check time, so an unchanged answer redraws nothing. */
  summary() { const { readiness, context = null } = this.snapshot(); return { readiness, context }; }
  /** The model as a choice for a new console, as far as it is known. `problem` is the next step when it could not answer. */
  choice() {
    const profile = this.profile(), { readiness } = this.snapshot();
    return { name: profile ? modelName(profile) : '', readiness, busy: false, problem: consoleProblem(readiness) };
  }
  /** The same after asking its server. `busy` says that it works for somebody else at the moment. */
  async check() {
    const { available } = await this.refresh();
    return { ...this.choice(), busy: available && ['reading', 'generating'].includes((await this.turn(this.profile()))?.state) };
  }
  /** Before a new console opens: without its model it could not answer. */
  async mustAnswer() { const problem = consoleProblem((await this.refresh()).readiness); if (problem) throw new Error(problem); }
  refresh() {
    if (this.pending) return this.pending;
    const profile = this.profile();
    if (!profile) { this.state = null; return Promise.resolve(this.snapshot()); }
    this.pending = (async () => {
      const server = await readServer(profile.runtime || 'server', profile.origin, { fetcher: this.fetcher, only: profile.model || null });
      const { loadedModel = null, ...found } = readinessOf(profile, server);
      this.state = { place: this.place(profile), checkedAt: this.now(), available: found.readiness === 'ready', ...found, loadedModel };
      // The server decides the size when it loads a model; the next launch uses that size.
      if (profile.model && found.context && found.context !== profile.context && this.profile()?.model === profile.model) this.saveProfile({ ...this.saved(), context: found.context });
      this.onChange(); return this.snapshot();
    })().finally(() => { this.pending = null; });
    return this.pending;
  }
  /** What Strata does in its one turn: how far it has read and written. Null for other servers, and when it does not answer. */
  async turn(profile) {
    if ((profile.runtime || 'server') !== 'server') return null;
    try {
      const answer = await this.fetcher(`${profile.origin}/metrics`, { redirect: 'error', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000) });
      const { state, prompt_read: read, prompt_total: total, generated } = (await answer.json()).live;
      return { state, ...(Number.isFinite(read) && Number.isFinite(total) ? { read, total } : {}), ...(Number.isFinite(generated) ? { generated } : {}) };
    } catch { return null; }
  }
  /** What the server does at this moment, or null when it does not answer. The others than Strata only say that they are
   *  there. Undefined when no local model is chosen. */
  async activity() {
    const profile = this.profile(); if (!profile) return undefined;
    return await this.turn(profile) || (await readServer(profile.runtime || 'server', profile.origin, { fetcher: this.fetcher, only: profile.model || null }) ? { state: 'there' } : null);
  }
  /** The choice shown for OpenCode consoles, with a note while its server does not answer. */
  async models() {
    const [choice] = strataModels(this.getProfiles());
    if (!choice) return [];
    const known = this.snapshot(), { readiness } = known.readiness === 'unchecked' ? await this.refresh() : known;
    return [readiness === 'offline' ? { ...choice, name: `${choice.name}, not running` } : choice];
  }
  saved() { return this.getProfiles().find(item => item.id === PROFILE_ID); }
  /** Servers on their usual ports, the address in use and one the user typed. */
  async find({ address } = {}) {
    const profile = this.profile(), places = profile ? [{ runtime: profile.runtime || 'server', origin: profile.origin }] : [];
    if (address) places.push({ runtime: 'server', origin: localOrigin(address) });
    return { checkedAt: this.now(), servers: await findServers({ fetcher: this.fetcher, places }) };
  }
  /** Save one of the models found on this PC, after asking its server again. */
  async use({ url, model } = {}) {
    const { servers } = await this.find({ address: url }), server = servers.find(item => item.url === url), found = server?.models.find(item => item.id === model);
    if (!found) throw new Error('This model is no longer there. Look for models again.');
    this.saveProfile({ id: PROFILE_ID, name: `${modelName({ model })} (${server.name})`, protocol: 'chat', url: `${server.url}/v1/chat/completions`, keyId: '', runtime: server.runtime, model, context: found.context });
    this.state = null;
    return this.refresh();
  }
  async load() {
    const profile = this.profile();
    if (profile?.runtime !== 'ollama') throw new Error('Load this model in its own app.');
    await loadOllamaModel(profile.origin, profile.model, { fetcher: this.fetcher });
    return this.refresh();
  }
}
module.exports = { STRATA_MODEL, STRATA_ACCOUNT, AGENT_CONTEXT, localFields, localLaunch, localProblem, contextLabel, strataConfig, strataModels, strataTaskCandidates, validOpenCodeTaskModel, StrataReadiness };
