// Safe-mode, startup and agent update notices above the page. Startup
// dismissals last for this window; an update notice stays dismissed until a
// newer version appears.
import { escapeHtml as escape } from '../html-escape.js';

const UPDATE_KEY = 'paddock.cliUpdateNotice';
/** Installed agent CLIs with a newer or locked version waiting. */
export const pendingCliUpdates = state => (state.agents || []).filter(agent => agent.installed && agent.update?.target);
const signature = agents => agents.map(agent => `${agent.id}@${agent.update.target}`).sort().join(',');
const names = list => list.length < 3 ? list.join(' and ') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;

export function startupNotices(getState, { call, toast, openAgents }) {
  const dismissed = new Set();
  // usedAction: the notice control just used. Safari does not focus clicked buttons.
  let rendered = '', updating = false, usedAction = null;
  function updateNotice(state) {
    const pending = pendingCliUpdates(state);
    if (!pending.length || (!updating && localStorage.getItem(UPDATE_KEY) === signature(pending))) return '';
    const message = pending.length === 1 ? `${pending[0].name} ${pending[0].update.target} is available.` : `Updates are available for ${names(pending.map(agent => agent.name))}.`;
    const busy = updating || pending.some(agent => agent.update.updating);
    return `<div class="startup-notice cli-update-notice"><span>${escape(message)}</span><span class="startup-notice-actions"><button type="button" class="primary" data-action="cli-update-all" ${busy ? 'aria-disabled="true"' : ''}>${busy ? 'Updating…' : pending.length === 1 ? 'Update' : 'Update all'}</button><button type="button" class="secondary" data-action="cli-update-settings">Agent settings</button><button type="button" class="secondary" data-action="dismiss-cli-updates" aria-label="Dismiss agent update notice">Dismiss</button></span></div>`;
  }
  function render() {
    const state = getState();
    const notices = (state.startupNotices || []).map((message, index) => ({ message, index })).filter(item => !dismissed.has(item.index));
    const markup = (state.safeMode ? `<div class="startup-notice"><span>Safe mode: your consoles weren't reopened and background checks are off. Consoles opened in safe mode won't be saved.</span><button type="button" class="secondary" data-action="restart-normal">Restart normally</button></div>` : '') + updateNotice(state) + notices.map(item => `<div class="startup-notice"><span>${escape(item.message)}</span><button type="button" class="secondary" data-action="dismiss-startup-notice" data-index="${item.index}" aria-label="Dismiss notice">Dismiss</button></div>`).join('');
    if (markup === rendered) return;
    const host = document.querySelector('#startup-notices'), active = document.activeElement;
    const focused = host.contains(active) ? active.dataset.action : usedAction && (!active || active === document.body) ? usedAction : null;
    host.innerHTML = markup; rendered = markup;
    // A notice that goes away hands focus to the Settings button, where the update dot lives.
    if (focused) (host.querySelector(`[data-action="${focused}"]`) || document.querySelector('.sidebar-bottom [data-page=settings]'))?.focus({ preventScroll: true });
  }
  async function updateAll() {
    if (updating) return;
    updating = true; usedAction = 'cli-update-all'; render();
    try {
      const { results } = await call('agents.updateAll');
      const agents = getState().agents || [], name = id => agents.find(agent => agent.id === id)?.name || id;
      const failed = results.filter(result => !result.ok);
      if (failed.length) toast(failed.map(result => `${name(result.id)}: ${result.error}`).join(' '), true);
      else toast(results.length === 1 ? `${name(results[0].id)} is updated.` : `${results.length} agents are updated.`);
    } catch (error) { toast(error.message, true); }
    finally { updating = false; render(); usedAction = null; }
  }
  return {
    render,
    dismiss(index) { dismissed.add(index); render(); },
    actions: {
      'cli-update-all': button => { if (button.getAttribute('aria-disabled') !== 'true') updateAll(); },
      'cli-update-settings': () => openAgents(),
      'dismiss-cli-updates': () => { localStorage.setItem(UPDATE_KEY, signature(pendingCliUpdates(getState()))); usedAction = 'dismiss-cli-updates'; render(); usedAction = null; },
    },
  };
}
