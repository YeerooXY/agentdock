'use strict';
// The model on this PC that OpenCode consoles, small tasks and text jobs can use.
// Its account and alias kept Strata's name, the first server Paddock supported:
// saved routing, task records and settings refer to them.
const { RUNTIMES, validId, readServer, findServers, loadOllamaModel } = require('./local-runtimes.cjs');
const { LocalModelRelay } = require('./local-model-relay.cjs');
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
  stopped: 'The local model was stopped. Send your message again to start it.',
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
  constructor({ getProfiles, saveProfile = () => {}, fetcher = fetch, now = Date.now, onChange = () => {}, onProblem = () => {}, server = null }) {
    Object.assign(this, { getProfiles, saveProfile, fetcher, now, onChange, onProblem, server }); this.state = this.pending = null;
    this.open = false; this.working = new Set(); this.served = false; this.relays = new Map();
  }
  profile() { try { return localProfile(this.getProfiles()); } catch { return null; } }
  place(profile) { return `${profile.origin} ${profile.model || ''}`; }
  snapshot() {
    const profile = this.profile();
    if (!profile || this.state?.place !== this.place(profile) || this.now() - this.state.checkedAt > 60000) return { available: false, readiness: profile ? 'unchecked' : 'unconfigured' };
    const { place, ...state } = this.state; return state;
  }
  /** What the window shows. No check time, so an unchanged answer redraws nothing. */
  summary() {
    const { readiness, context = null } = this.snapshot(), { problem, starting } = this.server || {}, off = readiness === 'offline', starts = this.starts(), stops = !off && !starting && this.began();
    return { readiness, context, ...starts, ...(off && problem ? { problem } : {}), ...(stops ? { stops } : {}), ...(starts.starts || stops ? this.room() : {}) };
  }
  /** The memory that a person can choose. What is free only matters before a start. */
  room() {
    const { memory } = this.snapshot(); if (!memory) return {};
    const { steps, free, fits } = memory; return { memory: { gb: this.server.amount(memory), steps, ...(this.starts().starts === 'can' ? { free, fits } : {}) } };
  }
  /** Whether Paddock started the chosen model. */
  began() { const { started } = this.server || {}; return !!started && started.origin === this.profile()?.origin; }
  /** Whether Paddock can start the server that is off (`can`), or is doing it (`now`) after it has looked whether that works. */
  starts() { const { readiness, starts } = this.snapshot(); return readiness !== 'offline' ? {} : this.server?.starting && this.server.started ? { starts: 'now' } : starts ? { starts: 'can' } : {}; }
  /** The model as a choice for a new console, as far as it is known. `problem` is the next step when it could not answer. */
  choice() {
    const profile = this.profile(), { readiness } = this.snapshot(), able = this.starts();
    return { name: profile ? modelName(profile) : '', readiness, busy: false, problem: able.starts ? null : consoleProblem(readiness), ...able };
  }
  /** The same after asking its server. `busy` says that it works for somebody else at the moment. */
  async check() {
    const { available } = await this.refresh();
    const choice = this.choice();
    return { ...choice, busy: available && ['reading', 'generating'].includes((await this.turn(this.profile()))?.state), ...(choice.starts ? this.room() : {}) };
  }
  /** Before a new console opens: without its model it could not answer. A model that Paddock can start is started, and the
   *  console opens meanwhile. */
  mustAnswer() { return this.start({ auto: true }); }
  /** `auto` is a start for a console: such a model also stops by itself. */
  async start({ auto = false } = {}) {
    await this.server?.stopping?.catch(() => {}); await this.refresh(); const { problem, starts } = this.choice();
    if (problem) throw new Error(problem);
    if (starts !== 'can' || this.server.starting) return;
    await this.server.start(this.profile(), { auto, done: async problem => { if (problem) this.onProblem(problem); await this.again(); } });
  }
  async stop() {
    const stopped = this.server.stop(); for (const relay of this.relays.values()) relay.cut();
    try { await stopped; } finally { await this.again(); }
  }
  /** After a change. A look that began before it says nothing about it. */
  async again() { await this.pending; return this.refresh(); }
  /** The saved connections for a new console. It reaches a model that Paddock can start through Paddock, so each message
   *  starts it when it is off, for example in a console that came back after a restart. */
  async consoleProfiles() {
    const profiles = this.getProfiles(), profile = this.profile(); if (!await this.server?.preset(profile)) return profiles;
    const { origin } = profile, relay = this.relays.get(origin) || new LocalModelRelay({ origin, start: () => this.wanted(origin), had: () => { this.served = true; }, stopping: () => !!this.server.stopping });
    this.relays.set(origin, relay); const url = `${await relay.address()}/v1/chat/completions`;
    return profiles.map(item => item.id === PROFILE_ID ? { ...item, url } : item);
  }
  /** A message came and the model is off. Returns when it is worth asking again, or throws what the person can do. */
  async wanted(origin) {
    // Somebody stopped it in the middle of their work. That does not bring it back by itself, for example under a game.
    if (this.served) throw new Error(UNREADY.stopped);
    if (this.profile()?.origin !== origin) throw new Error(UNREADY.offline);
    await this.mustAnswer(); await this.server.starting;
    if (this.server.problem) throw new Error(this.server.problem);
  }
  /** News of the consoles. `served` says that those at work had the model since the last new message in any of them. */
  heard(sessions) {
    const mine = sessions.filter(item => item.alive && item.launchModel === STRATA_MODEL), working = new Set(mine.filter(item => item.state === 'active').map(item => item.id));
    this.served &&= working.size > 0 && [...working].every(id => this.working.has(id));
    this.open = mine.length > 0; this.working = working;
  }
  /** Now and then: a model that nobody uses any more gives its memory back. `needed` says that other work counts on it. */
  async rest(needed = false) {
    const started = this.server?.started; if (!started) return;
    const said = await this.metrics(started), turn = this.turnOf(said), busy = needed || this.working.size > 0 || ['reading', 'generating'].includes(turn?.state);
    this.server.learn(said?.requests);
    if (await this.server.rest({ busy, open: this.open, keep: !started.auto && this.began(), off: !turn })) await this.again();
  }
  refresh() {
    if (this.pending) return this.pending;
    const profile = this.profile();
    if (!profile) { this.state = null; return Promise.resolve(this.snapshot()); }
    this.pending = (async () => {
      const place = this.place(profile), server = await readServer(profile.runtime || 'server', profile.origin, { fetcher: this.fetcher, only: profile.model || null });
      const { loadedModel = null, ...found } = readinessOf(profile, server);
      if (server) this.server?.seen();
      // While the model loads or runs, the free memory says nothing about the next start: what was known before stays.
      const preset = !server && await this.server?.preset(profile), before = this.state?.place === place ? this.state.memory : null;
      const memory = server || this.server?.starting ? before : await this.server?.memory(preset);
      this.state = { place, checkedAt: this.now(), available: found.readiness === 'ready', ...found, loadedModel, ...(preset ? { starts: true } : {}), ...(memory ? { memory } : {}) };
      // The server decides the size when it loads a model; the next launch uses that size.
      if (profile.model && found.context && found.context !== profile.context && this.profile()?.model === profile.model) this.saveProfile({ ...this.saved(), context: found.context });
      this.onChange(); return this.snapshot();
    })().finally(() => { this.pending = null; });
    return this.pending;
  }
  /** What Strata says about itself. Null for other servers, and when it does not answer. */
  async metrics(profile) {
    if ((profile.runtime || 'server') !== 'server') return null;
    try { return await (await this.fetcher(`${profile.origin}/metrics`, { redirect: 'error', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000) })).json(); } catch { return null; }
  }
  /** What it does in its one turn: how far it has read and written. */
  turnOf(said) {
    if (!said?.live) return null;
    const { state, prompt_read: read, prompt_total: total, generated } = said.live;
    return { state, ...(Number.isFinite(read) && Number.isFinite(total) ? { read, total } : {}), ...(Number.isFinite(generated) ? { generated } : {}) };
  }
  async turn(profile) { return this.turnOf(await this.metrics(profile)); }
  /** What the server does at this moment, or null when it does not answer. The others than Strata only say that they are
   *  there. `starting` while Paddock starts it, and undefined when no local model is chosen. */
  async activity() {
    const profile = this.profile(); if (!profile) return undefined;
    return await this.turn(profile) || (await readServer(profile.runtime || 'server', profile.origin, { fetcher: this.fetcher, only: profile.model || null }) ? { state: 'there' } : this.server?.starting ? { state: 'starting' } : null);
  }
  /** The choice shown for OpenCode consoles, with a note while its server does not answer. */
  async models() {
    const [choice] = strataModels(this.getProfiles());
    if (!choice) return [];
    const known = this.snapshot(), { readiness } = known.readiness === 'unchecked' ? await this.refresh() : known;
    return [readiness === 'offline' && !this.starts().starts ? { ...choice, name: `${choice.name}, not running` } : choice];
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
