import { accountAllowance } from '../account-allowance.js';

let view, loading;
const loadView = () => loading ||= Promise.all([import('./project-workspace.js'), import('./project-document-dialogs.js')])
  .then(modules => { view = Object.assign({}, ...modules); }).catch(error => { loading = null; throw error; });

/** Loads a project's documentation, keeps what the person typed, and answers the page's controls. */
export function projectWorkspaceController({ call, getState, getPage, renderPage, escape, icon, toast }) {
  let selected = '', data = null, problem = '', busy = '', request = 0, stamp = '', source = '';
  const drafts = new Map();
  const project = () => (getState().projects || []).find(item => item.id === selected);
  const draft = () => { if (!drafts.has(selected)) drafts.set(selected, {}); return drafts.get(selected); };
  const appMode = () => getState().settings.knowledgeMode || 'off';
  const isOn = () => !!project() && view.documentationOn(appMode(), project());
  const page = css => document.querySelector(`[data-project-workspace] ${css}`);
  const heading = () => document.querySelector('#project-workspace-title, [data-project-new]');
  // Whatever can change the documentation, or who may write it, loads it again.
  const sourceKey = () => { const { workbench, lastRefresh, localModel } = getState(); return JSON.stringify([selected, isOn(), workbench?.documents?.epoch, workbench?.knowledgeEpoch, lastRefresh, localModel?.readiness]); };
  const stampKey = () => { const { accountId, folderIndex, deleting } = draft(); return JSON.stringify([project(), appMode(), data, problem, busy, accountId, folderIndex, deleting]); };

  function render() {
    if (!project()) { selected = ''; return null; }
    // The page also loads again for someone who comes back to it, for example after signing in to an agent.
    if (source !== sourceKey() || !document.querySelector('[data-project-workspace]')) queueMicrotask(reload);
    stamp = stampKey();
    return view.renderProjectWorkspace({ project: project(), appMode: appMode(), data, problem, draft: draft(), busy, percent: writer => accountAllowance(getState(), writer.provider, writer.accountId).left, escape, icon });
  }
  // The page is patched in place, so a control keeps the focus while it exists. One that went away hands it to
  // the text that took its place, never to a button: a held Enter key must not start or stop anything.
  function refresh() {
    if (getPage() !== 'projects' || !selected || stamp === stampKey()) return;
    const active = document.activeElement, inside = active?.closest('[data-project-workspace]');
    renderPage();
    if (!inside || active.isConnected || document.querySelector('dialog[open]')) return;
    if (active.dataset.key && document.activeElement?.dataset.key === active.dataset.key) return;
    (page('.document-run [tabindex]') || page('h2') || heading())?.focus({ preventScroll: true });
  }
  async function reload() {
    const ticket = ++request, id = selected; source = sourceKey();
    if (!isOn()) { data = null; problem = ''; refresh(); return; }
    try { const next = await call('documents.state', { id }); if (ticket !== request) return; data = next; problem = ''; }
    catch (error) { if (ticket !== request) return; data = null; problem = error.message; }
    refresh();
  }
  /** Called for every update of the app's state. True while a project page is open. */
  function sync() {
    if (!selected || getPage() !== 'projects') return false;
    if (!project()) { selected = ''; renderPage(); heading()?.focus(); return true; }
    if (source !== sourceKey()) reload(); else refresh();
    return true;
  }
  async function show(id) {
    if (!(getState().projects || []).some(item => item.id === id)) return;
    try { await loadView(); } catch { toast('The project page could not load. Restart Paddock and try again.', true); return; }
    if (getPage() !== 'projects') return;
    if (selected !== id) { selected = id; data = null; problem = ''; busy = ''; source = ''; request++; }
    renderPage(); heading()?.focus();
    call('projects.opened', { id }).catch(error => toast(error.message, true));
  }

  const write = async (update = false) => {
    const { folderIndex = 0, wish } = draft();
    await call('documents.write', { id: selected, update, folderIndex: Number(folderIndex), accountId: view.chosenWriter(data, draft())?.accountId, ...(wish === undefined ? {} : { wish }) });
    Object.assign(draft(), { again: false, wish: undefined });
  };
  const copy = opener => {
    const notes = view.agentNotes(data), written = view.documentedParts(data);
    view.saveCopy({ call, escape, toast, id: selected, ...(data.written ? { parts: written, notes } : { parts: notes, title: 'Save a copy of the notes' }), opener, fallback: () => page('[data-project-document=save]') });
  };
  const actions = {
    async on() {
      if (project().knowledgeMode === 'off') await call('projects.knowledgeMode', { id: selected, mode: 'inherit' });
      if (appMode() === 'off') await call('settings', { knowledgeMode: 'read' });
    },
    open: () => call('documents.open', { id: selected }),
    update: () => write(true),
    stop: () => call('documents.stop', { id: selected }),
    async delete() {
      if (!draft().deleting) { draft().deleting = true; return; }
      await call('documents.remove', { id: selected }); draft().deleting = false; toast('Documentation deleted.');
    }
  };
  // One action at a time. Its control stays in place, marked as busy, until the answer is here.
  async function run(name, work) {
    if (busy) return;
    const id = selected; busy = name; refresh();
    try { await work(); } catch (error) { toast(error.message, true); }
    if (selected !== id) return;
    busy = '';
    if (['open', 'on'].includes(name)) refresh(); else await reload();
  }
  document.addEventListener('click', event => {
    const button = event.target.closest('button'); if (!button) return;
    if (button.dataset.projectInspect) { show(button.dataset.projectInspect); return; }
    if (button.hasAttribute('data-project-back')) { const id = selected; selected = ''; request++; renderPage(); (document.querySelector(`[data-project-inspect="${CSS.escape(id)}"]`) || heading())?.focus(); return; }
    const action = button.dataset.projectDocument; if (!action || !project() || button.hasAttribute('data-busy')) return;
    if (action !== 'delete' && draft().deleting) draft().deleting = false;
    if (action === 'save') copy(button);
    else if (action === 'retry') { problem = ''; refresh(); reload(); }
    else if (action === 'read') {
      const { part } = button.dataset;
      view.readPart({ call, escape, id: selected, part, opener: button, fallback: () => [page(`[data-part="${CSS.escape(part)}"]`), heading()] }).catch(error => toast(error.message, true));
    } else run(action === 'update' ? 'write' : action, actions[action]);
  });
  document.addEventListener('submit', event => {
    if (!event.target.matches('[data-project-document-form]')) return;
    event.preventDefault(); run('write', () => write());
  });
  const field = event => event.target.closest?.('[data-project-document-form]') && ['accountId', 'folderIndex', 'wish'].includes(event.target.name);
  document.addEventListener('input', event => { if (field(event)) draft()[event.target.name] = event.target.value; });
  document.addEventListener('change', async event => {
    if (field(event)) { draft()[event.target.name] = event.target.value; refresh(); return; }
    if (event.target.matches('[data-project-document-mode]') && project()) await run('mode', () => call('projects.knowledgeMode', { id: selected, mode: event.target.value }));
  });
  document.addEventListener('toggle', event => { const name = event.target.dataset?.projectDocumentSection; if (name && selected) draft()[name] = event.target.open; }, true);
  return { render, sync, show, isOpen: () => !!selected };
}
