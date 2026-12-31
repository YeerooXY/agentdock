// Settings, Models and keys: the model on this PC that agents can hand work to.
// Paddock looks for servers when the section opens; the user picks a model.
import { memorySlider, followMemory } from './local-memory-ui.js';

const SETUP_CONTEXT = {
  ollama: 'In Ollama’s settings, move Context length to 64K or more, then load the model again.',
  lmstudio: 'In LM Studio, load the model again with a Context Length of 64000 or more.',
  server: 'Start the server again with a context of 64000 tokens or more. For llama.cpp, add -c 64000.'
};
export const contextText = tokens => {
  if (!tokens) return '';
  const unit = tokens % 1000 === 0 ? 1000 : 1024, thousands = tokens / unit;
  return thousands >= 1000 ? `${Math.round(thousands / unit * 10) / 10}M` : `${Math.max(1, Math.round(thousands))}K`;
};
const sizeText = bytes => bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : bytes ? `${Math.round(bytes / 1e6)} MB` : '';
export const localProfile = state => (state.shared?.profiles || []).find(item => item.id === 'strata') || null;
export const localName = profile => !profile?.model ? 'Strata' : /\.gguf$/i.test(profile.model) ? profile.model.split(/[\\/]/).at(-1).replace(/\.gguf$/i, '') : profile.model;
const LOCAL_ACCOUNT = 'opencode:strata';
/** The chosen model as one more account for the routing lists. */
export const localAccount = state => {
  const profile = localProfile(state);
  return profile ? [{ id: LOCAL_ACCOUNT, label: 'This PC', models: [{ id: 'strata/local', label: localName(profile), available: true }] }] : [];
};

/** What the chosen model can do now, and the next step when it cannot. */
export function localStatus(state) {
  const profile = localProfile(state), { readiness, context, starts, problem } = state.localModel || {};
  if (!profile) return null;
  const app = { ollama: 'Ollama', lmstudio: 'LM Studio' }[profile.runtime] || 'Its server', size = contextText(context);
  if (starts === 'now') return { label: 'Starting…', starts, help: 'This takes about a minute. A message that you send now is answered after that.' };
  if (starts) return { label: 'Not running', starts, problem, help: 'It starts when you open a console with it. It stops when its consoles are closed, or after 30 minutes without work.' };
  return {
    ready: { ok: true, label: 'Ready' },
    unchecked: { label: 'Checking…' },
    offline: { label: 'Not running', help: `Start ${app === 'Its server' ? 'its server' : app}, then look again.` },
    locked: { label: 'Needs a key', help: `${app} asks for a key. Turn that off in its server settings, then look again.` },
    missing: { label: 'Not found', help: `${app} no longer has this model. Choose another one below.` },
    'no-tools': { label: 'Text only', help: 'This model cannot use tools, so it cannot work on files. Text jobs still work.' },
    'unknown-context': { label: 'Context unknown', load: profile.runtime === 'ollama', help: profile.runtime === 'ollama' ? 'Ollama shows how much text the model can hold once it is in memory.' : 'Load the model in its app so Paddock can read its context size.' },
    'small-context': { label: `${size} context`, load: profile.runtime === 'ollama', help: `Agents need at least 64K. ${SETUP_CONTEXT[profile.runtime] || SETUP_CONTEXT.server}` }
  }[readiness] || { label: 'Checking…' };
}

export const isLocal = ({ accountId, launchModel }) => accountId === LOCAL_ACCOUNT || launchModel === 'strata/local';
/** The chosen model as a choice for a new console. `found` is a newer answer of its server than the one in the state. `now`
 *  stands alone where the name of the model would leave no room for it. */
export function localChoice(state, found = state.localModel) {
  const status = localStatus({ ...state, localModel: { ...state.localModel, ...found } });
  if (!status) return null;
  const does = found?.busy ? 'Busy' : status.starts === 'can' ? 'Starts when opened' : status.label;
  return { provider: 'opencode', accountId: LOCAL_ACCOUNT, label: 'Local model', mark: 'local', now: does, detail: `${localName(localProfile(state))}, ${does[0].toLowerCase()}${does.slice(1)}` };
}

export function localModels({ getState, call, toast, escape: e, icon, getPage, refresh }) {
  let found = null, searching = false, busy = '', failed = '', address = '';
  // The RAM that somebody is choosing, until it is saved. `late` is a repaint that waits until the slider is let go.
  let ram = null, saving = 0, late = false;

  // The chosen model stands in its own card above the list.
  const chosen = (server, model, profile) => profile?.model === model.id && profile.url === `${server.url}/v1/chat/completions`;
  function modelRow(server, model) {
    const key = `${server.url} ${model.id}`;
    const facts = [sizeText(model.size), model.context ? `${contextText(model.context)} context` : '', model.tools === false ? 'Text only' : ''].filter(Boolean).join(', ');
    return `<li class="local-model-row"><span><strong>${e(localName({ model: model.id }))}</strong>${facts ? `<small>${facts}</small>` : ''}</span><button type="button" class="secondary" data-local-use="${e(model.id)}" data-local-server="${e(server.url)}" aria-label="Use ${e(localName({ model: model.id }))}"${busy ? ' aria-disabled="true"' : ''}>${busy === key ? 'Saving…' : 'Use'}</button></li>`;
  }
  function serverList(profile) {
    if (!found) return `<p class="field-hint" role="status">${failed ? e(failed) : 'Looking for models on this PC…'}</p>`;
    // With a chosen model, its card already says what to start.
    if (!found.servers.length) return profile ? '' : `<div class="local-models-empty"><p role="status">No model server is running on this PC. Start Ollama, LM Studio, llama.cpp or Strata, then look again.</p><div class="button-row"><button type="button" class="subtle" data-docs="ollama">Get Ollama</button><button type="button" class="subtle" data-docs="lmstudio">Get LM Studio</button></div></div>`;
    return found.servers.map(server => {
      const others = server.models.filter(model => !chosen(server, model, profile));
      if (server.models.length && !others.length) return '';
      return `<section class="local-server" aria-label="${e(server.name)}"><h3>${e(server.name)}</h3>${others.length ? `<ul>${others.map(model => modelRow(server, model)).join('')}</ul>`
        : `<p class="field-hint">${server.locked ? 'This server asks for a key. Turn that off in its settings to use it here.' : 'It has no models yet. Download one in its app, then look again.'}</p>`}</section>`;
    }).join('');
  }
  function current(profile) {
    const state = getState(), status = localStatus(state), routing = state.settings.routing || {};
    const openCode = (state.agents || []).find(agent => agent.id === 'opencode'), job = openCode?.job?.state;
    const installing = job === 'installing' || job === 'queued';
    const context = !profile.model ? 262144 : state.localModel?.context || profile.context;
    const starting = busy === 'start' || status.starts === 'now', { memory } = state.localModel || {};
    const tasks = [['none', 'None'], ['small', 'Small tasks'], ['medium', 'Small and medium tasks']];
    return `<div class="local-model-current"><div class="local-model-title"><div><strong>${e(localName(profile))}</strong><small>${[{ ollama: 'Ollama', lmstudio: 'LM Studio' }[profile.runtime] || new URL(profile.url).host, status.label.endsWith('context') || !context ? '' : `${contextText(context)} context`].filter(Boolean).join(', ')}</small></div><span class="tool-status-pill${status.ok ? ' ready' : ''}" role="status">${status.starts ? 'Not running' : status.label}</span></div>
      ${status.problem ? `<p class="form-error" role="alert">${e(status.problem)}</p>` : status.help ? `<p class="field-hint">${status.help}</p>` : ''}
      ${openCode && !openCode.installed ? `<div class="local-model-need"><p class="field-hint">Consoles and tasks reach local models through OpenCode.</p><button type="button" class="primary" data-agent-install="opencode"${installing ? ' disabled' : ''}>${installing ? 'Installing OpenCode…' : 'Install OpenCode'}</button></div>` : ''}
      ${routing.discoverAccounts === false ? '<p class="field-hint">Tasks go only to the accounts listed under Agents, Delegated tasks. Add this model there to give it tasks.</p>' : ''}
      ${memory ? memorySlider(memory, ram ?? memory.gb) : ''}
      <div class="local-model-controls">${routing.discoverAccounts === false ? '<button type="button" class="secondary" data-page="agent-settings">Open routing</button>'
        : `<label>Tasks it takes first<select data-local-tasks>${tasks.map(([value, label]) => `<option value="${value}"${(routing.localTasks || 'small') === value ? ' selected' : ''}>${label}</option>`).join('')}</select></label>`}${status.starts ? `<button type="button" class="secondary" data-local-start${busy || starting ? ' aria-disabled="true"' : ''}>${starting ? '<span class="spinner" aria-hidden="true"></span>Starting…' : 'Start the model'}</button>` : ''}${state.localModel?.stops ? `<button type="button" class="secondary" data-local-end${busy ? ' aria-disabled="true"' : ''}>${busy === 'end' ? 'Stopping…' : 'Stop the model'}</button>` : ''}${status.load ? `<button type="button" class="secondary" data-local-load${busy ? ' aria-disabled="true"' : ''}>${busy === 'load' ? 'Loading the model…' : 'Load the model'}</button>` : ''}<button type="button" class="subtle danger" data-local-stop${busy ? ' aria-disabled="true"' : ''}>Remove from Paddock</button></div></div>`;
  }
  function render() {
    const profile = localProfile(getState());
    return `<section class="surface local-ai" id="local-models"><div class="section-label"><h2>Local models</h2><button type="button" class="secondary" data-local-find${searching ? ' aria-disabled="true"' : ''}>${icon('refresh')}<span>${searching ? 'Looking…' : 'Look again'}</span></button></div>
      ${profile ? current(profile) : found?.servers.some(server => server.models.length) ? '<p class="field-hint">Press Use beside a model. Then choose Local model in a new console.</p>' : ''}${serverList(profile)}
      <form class="local-address" data-local-address><label>Server at another address<input name="address" value="${e(address)}" placeholder="http://127.0.0.1:8081" autocomplete="off" spellcheck="false"></label><button type="submit" class="secondary">Look there</button><p class="form-error" role="alert"></p></form></section>`;
  }
  // Repaints this section alone. A typed address stays, and a control that goes
  // hands focus to the one after its arrow.
  const successors = { localUse: 'data-local-tasks', localLoad: 'data-local-tasks', localStart: 'data-local-tasks', localEnd: 'data-local-tasks', localStop: 'data-local-use', localMemory: 'data-local-tasks', localTasks: 'data-local-use', agentInstall: 'data-local-tasks', localFind: 'data-local-find' };
  function repaint() {
    const section = document.querySelector('#local-models'); if (!section) return;
    if (section.querySelector('[data-local-memory]:active')) { late = true; return paintRam(); }
    const active = section.contains(document.activeElement) ? document.activeElement : null, find = selector => document.querySelector(`#local-models ${selector}`);
    const kind = active && Object.keys(successors).find(key => key in active.dataset), typed = section.querySelector('[name=address]').value;
    const same = !active ? '' : kind === 'localUse' ? `[data-local-use="${CSS.escape(active.dataset.localUse)}"][data-local-server="${CSS.escape(active.dataset.localServer)}"]`
      : kind ? `[data-${kind.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase())}]` : active.name === 'address' ? '[name=address]' : '.local-address button';
    refresh('#local-models', render());
    find('[name=address]').value = typed;
    if (active) (find(same) || find(`[${successors[kind]}]`) || find('[data-local-find]'))?.focus({ preventScroll: true });
  }
  async function find() {
    if (searching) return;
    searching = true; failed = ''; repaint();
    let problem = '';
    try {
      found = await call('models.local.find', address ? { address } : undefined);
      if (address && !found.servers.some(server => server.url.endsWith(`:${address.match(/(\d+)\D*$/)?.[1]}`))) problem = 'No model server answered there. Check the address and that the server is running.';
    } catch (error) { if (address) problem = error.message; else failed = 'The search did not finish. Look again.'; }
    finally {
      searching = false; repaint();
      const line = document.querySelector('.local-address .form-error'); if (line) line.textContent = problem;
    }
  }
  async function run(name, work, done) {
    if (busy) return;
    busy = name; repaint();
    try { await work(); if (done) toast(done); }
    catch (error) { toast(error.message, true); }
    finally { busy = ''; repaint(); }
  }
  /** The slider follows the hand and newer numbers. */
  function paintRam() {
    const input = document.querySelector('#local-models [data-local-memory]'), { memory } = getState().localModel || {};
    if (input && memory) followMemory(input, memory, ram ?? memory.gb);
  }
  async function keepRam() {
    const gb = ram; clearTimeout(saving); saving = 0; if (!gb) return;
    try { await call('settings', { localMemory: gb }); } catch (error) { toast(error.message, true); }
    // Another amount can have come in the meantime.
    if (ram === gb && !saving) { ram = null; paintRam(); }
  }
  function click(button) {
    if (button.getAttribute('aria-disabled') === 'true' && button.closest('#local-models')) return true;
    if (button.matches('[data-local-find]')) { address = document.querySelector('.local-address [name=address]').value.trim(); void find(); return true; }
    if (button.dataset.localUse) {
      const { localUse: model, localServer: url } = button.dataset;
      void run(`${url} ${model}`, () => call('models.local.use', { url, model }), `${localName({ model })} is now your local model.`); return true;
    }
    if (button.matches('[data-local-start]')) { void run('start', async () => { await keepRam(); await call('models.local.start'); }); return true; }
    if (button.matches('[data-local-end]')) { void run('end', () => call('models.local.stop'), 'The model is stopped. Its memory is free again.'); return true; }
    if (button.matches('[data-local-load]')) { void run('load', async () => { await call('models.local.load'); found = await call('models.local.find', address ? { address } : undefined); }, 'The model is loaded.'); return true; }
    if (button.matches('[data-local-stop]')) { void run('stop', () => call('profiles.remove', 'strata'), 'Paddock no longer uses this model.'); return true; }
    return false;
  }
  document.addEventListener('submit', event => {
    if (!event.target.matches?.('[data-local-address]')) return;
    event.preventDefault(); address = event.target.elements.address.value.trim(); void find();
  });
  const slider = event => event.target.closest?.('#local-models [data-local-memory]');
  document.addEventListener('input', event => { const input = slider(event); if (input) { ram = Number(input.value); paintRam(); } });
  // Saved when the hand or the keys rest. A slider that is back where it was tells of no change.
  document.addEventListener('change', event => { if (slider(event)) { clearTimeout(saving); saving = setTimeout(keepRam, 400); } });
  for (const end of ['pointerup', 'pointercancel']) document.addEventListener(end, () => { if (ram || late) setTimeout(() => { if (!saving) ram = null; if (late) { late = false; repaint(); } }); });
  document.addEventListener('change', async event => {
    const input = event.target.closest?.('[data-local-tasks]'); if (!input) return;
    const before = getState().settings.routing;
    try { await call('settings', { routing: { ...before, localTasks: input.value } }); toast(input.value === 'none' ? 'Tasks go to your accounts.' : 'Saved.'); }
    catch (error) { input.value = before.localTasks || 'small'; toast(error.message, true); }
  });
  // A new status, model or OpenCode install repaints the open section. The free memory changes all the time.
  let shown = '';
  const key = () => { const state = getState(); return JSON.stringify([localProfile(state), { ...state.localModel, memory: !!state.localModel?.memory }, state.settings?.routing?.localTasks, (state.agents || []).filter(agent => agent.id === 'opencode').map(agent => [agent.installed, agent.job?.state])]); };
  return {
    render() { shown = key(); return render(); },
    mount() { if (getPage() === 'api-settings' && !(found && Date.now() - found.checkedAt < 15000)) void find(); },
    afterReceive() { if (getPage() !== 'api-settings') return; if (shown === key()) return paintRam(); shown = key(); repaint(); },
    click
  };
}
