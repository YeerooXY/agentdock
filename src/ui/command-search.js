import { escapeHtml as escape } from '../html-escape.js';
import { icon } from './icons.js';
import { pictureMarkup } from '../project-picture.js';
import { projectDot } from '../project-colors.js';
import { settingsSections } from '../settings-ui.js';

const PAGES = [['consoles', 'Consoles', 'terminal'], ['projects', 'Projects', 'folders'], ['tasks', 'Tasks', 'clipboard', 'workers plans delegated'],
  ['schedules', 'Schedules', 'clock', 'timer cron every day daily weekly nightly later repeat routine automation bot reminder alarm plan once'], ['usage', 'Usage', 'chart', 'limits quota allowance left reset'], ['settings', 'Settings', 'settings']]
  .map(([id, label, glyph, search]) => ({ kind: 'page', id, label, icon: glyph, detail: '', search }));
// Listed only for a typed search, so the empty search stays short. The words
// find a section by what is in it and by what people call it.
const SETTINGS_WORDS = {
  'general-settings': 'notifications startup autostart start with windows boot sign in restore shortcuts keyboard hotkeys check for updates version quit keep awake sleep limit used up resume continue automatically help guide report a problem bug feedback logs about',
  appearance: 'theme colour color dark light mode lighting rgb stars background picture wallpaper text font size zoom animations cursor christmas',
  'console-settings': 'grid layout rows columns default agent shell powershell folder permissions prompts confirm end scrollback terminal',
  'agent-settings': 'install uninstall update version claude codex copilot cursor antigravity opencode grok kimi kiro qwen cline droid pi',
  'account-settings': 'add remove hide rename subscriptions sign in out login logout log',
  'task-settings': 'delegated routing accounts models reviews reviewers plans planner approval accept free paid limit workers',
  'project-settings': 'setup documentation notes knowledge memory pdf',
  devices: 'phone mobile android pair pairing qr code tailscale firewall ssh linux remote computer previews',
  tools: 'mcp servers skills integrations keys github blender unity meshy',
  'api-settings': 'local models ollama lm studio llama strata api keys vault password',
  instructions: 'guides rules prompt', previews: 'images pictures generator'
};
const SETTINGS_PAGES = settingsSections.map(([id, label]) => ({ kind: 'page', id, label, icon: 'settings', detail: 'Settings', search: SETTINGS_WORDS[id] }));
const searchLabel = 'Search projects, consoles and pages';

export function installCommandSearch({ getState, providerName, openConsole, openPage, openProject, toast }) {
  document.body.insertAdjacentHTML('beforeend', `<dialog id="command-search" class="command-search" aria-label="${searchLabel}">
    <header class="project-switch-heading" hidden><h2>Switch project</h2><button type="button" class="icon-button" aria-label="Close project switcher">${icon('close')}</button></header>
    <div class="command-search-field">${icon('search')}<input type="search" role="combobox" aria-expanded="true" aria-controls="command-search-results" aria-autocomplete="list" autocomplete="off" spellcheck="false"></div>
    <p class="project-switch-label" hidden>Projects</p>
    <ul id="command-search-results" role="listbox" aria-label="Results"></ul>
    <p class="sr-only" role="status"></p>
    <footer class="project-switch-footer" hidden><span aria-hidden="true"><kbd>↑</kbd> <kbd>↓</kbd> Select</span><button type="button" class="primary">Open project</button></footer></dialog>`);
  const dialog = document.querySelector('#command-search'), input = dialog.querySelector('input'), list = dialog.querySelector('ul');
  const header = dialog.querySelector('header'), closeButton = header.querySelector('button');
  const label = dialog.querySelector('.project-switch-label'), footer = dialog.querySelector('footer');
  const openButton = footer.querySelector('button'), status = dialog.querySelector('[role=status]');
  let results = [], active = 0, opener = null, projectsOnly = false;

  function entries() {
    const state = getState(), saved = state?.projects || [];
    const projectEntries = saved.filter(project => project.status !== 'archived')
      .map(project => ({ kind: 'project', id: project.id, label: project.name, picture: project.picture, color: project.color,
        detail: project.folders[0]?.label || project.folders[0]?.path || '',
        search: project.folders.flatMap(folder => [folder.label, folder.path]).join(' ') }));
    if (projectsOnly) return projectEntries;
    const projects = new Map(saved.map(project => [project.id, project.name]));
    const consoles = (state?.sessions || []).filter(session => session.alive && !session.taskId && !session.kind && session.purpose !== 'login')
      .sort((a, b) => (a.slot || 99) - (b.slot || 99))
      .map(session => ({ kind: 'console', id: session.id, icon: 'terminal', label: session.name || `Console ${session.slot}`,
        detail: [session.slot ? `Slot ${session.slot}` : '', providerName(session.provider), projects.get(session.projectId) || ''].filter(Boolean).join(', ') }));
    return [...consoles, ...(input.value.trim() ? projectEntries : []), ...PAGES, ...(input.value.trim() ? SETTINGS_PAGES : [])];
  }

  function render(announce = false) {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    results = entries().filter(item => words.every(word => `${item.label} ${item.detail} ${item.search || ''}`.toLowerCase().includes(word)));
    active = 0;
    const empty = projectsOnly && !words.length ? 'No open projects. Add a project in Projects.' : 'No matches. Try another search.';
    list.innerHTML = results.length ? results.map((item, index) => `<li id="command-search-${index}" role="option" aria-selected="${index === 0}" data-index="${index}">${item.kind === 'project'
      ? `<span class="project-picture" aria-hidden="true">${pictureMarkup(item.picture, icon('folder'))}</span>` : icon(item.icon)}
      ${item.kind === 'project' ? projectDot(item) : ''}<span class="command-search-result"><strong title="${escape(item.label)}">${escape(item.label)}</strong>${item.detail ? `<small title="${escape(item.detail)}">${escape(item.detail)}</small>` : ''}</span></li>`).join('')
      : `<li class="command-search-empty" role="presentation">${empty}</li>`;
    input.setAttribute('aria-activedescendant', results.length ? 'command-search-0' : '');
    openButton.setAttribute('aria-disabled', String(!results.length));
    if (announce) status.textContent = results.length ? `${results.length} result${results.length === 1 ? '' : 's'}` : empty;
    if (dialog.open) list.scrollTop = 0;
  }

  async function choose(index) {
    const item = results[index];
    if (!item) return;
    dialog.close();
    try {
      if (item.kind === 'console') await openConsole(item.id);
      else if (item.kind === 'page') openPage(item.id);
      else await openProject(item.id);
    } catch (error) { toast(error.message, true); }
  }

  function open(projectMode = false) {
    if (dialog.open && projectsOnly === projectMode) { input.select(); return; }
    if (!dialog.open) opener = document.activeElement;
    projectsOnly = projectMode;
    dialog.classList.toggle('project-switch', projectsOnly);
    header.hidden = label.hidden = footer.hidden = !projectsOnly;
    dialog.setAttribute('aria-label', projectsOnly ? 'Switch project' : searchLabel);
    input.placeholder = projectsOnly ? 'Find a project…' : searchLabel;
    input.setAttribute('aria-label', input.placeholder);
    input.value = '';
    status.textContent = '';
    render();
    if (!dialog.open) dialog.showModal();
    input.focus();
    if (!results.length) render(true);
  }
  input.addEventListener('input', () => render(true));
  input.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (['ArrowDown', 'ArrowUp'].includes(event.key) && results.length) {
      event.preventDefault();
      list.children[active].setAttribute('aria-selected', 'false');
      const offset = event.key === 'ArrowDown' ? 1 : -1;
      active = (active + offset + results.length) % results.length;
      const row = list.children[active];
      row.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', row.id);
      row.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter') { event.preventDefault(); choose(active); }
  });
  list.addEventListener('click', event => { const row = event.target.closest('[data-index]'); if (row) choose(Number(row.dataset.index)); });
  closeButton.addEventListener('click', () => dialog.close());
  openButton.addEventListener('click', () => choose(active));
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const first = projectsOnly ? closeButton : input;
    const last = projectsOnly ? openButton : input;
    if (document.activeElement !== (event.shiftKey ? first : last)) return;
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    const focused = document.activeElement;
    if (focused === document.body || dialog.contains(focused)) {
      (opener?.isConnected ? opener : document.querySelector('[data-action="open-search"]'))?.focus({ preventScroll: true });
    }
    opener = null;
  });
  // Ctrl+K stays with a focused terminal, where shells use it to delete to the end of the line.
  document.addEventListener('keydown', event => {
    if (event.target?.closest?.('.xterm') && !event.shiftKey) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k' && !event.defaultPrevented) { event.preventDefault(); open(event.shiftKey); }
  });
  return { open };
}
