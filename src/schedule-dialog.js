// The window for one schedule: what the agent should do, when, which agent does it, and in which chat.
import { DAYS, EVERY, cleanWhen, nextRun } from '../electron/schedule-time.mjs';
import { shellPicker } from './shell-picker.js';
import { accountAllowance } from './account-allowance.js';
import { isLocal } from './local-models-ui.js';
import { markProjectSelect } from './project-colors.js';
import { modelList } from './console/model-list.js';
import { setBusy } from './ui/busy.js';
import { amountLeft, nearTime } from './ui/format.js';
import { frameDialog } from './ui/theme-sync.js';

const WEEKDAYS = [1, 2, 3, 4, 5];
const two = value => String(value).padStart(2, '0'), dateOf = at => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
const HINTS = {
  unrestricted: 'The agent changes files and runs commands without asking.',
  default: 'A run waits for you when the agent asks for permission.',
  new: 'The chat of the last run closes, unless you wrote in it.',
  same: 'The agent still knows what it did the last time.'
};

export function scheduleDialog({ call, getState, escape: e, icon, startChoices, shellMark, openSetup, agentName, onSaved, onRemoved }) {
  const choice = (name, rows) => `<div class="chooser-segments">${rows.map(([value, label]) => `<label><input type="radio" name="${name}" value="${value}"><span>${label}</span></label>`).join('')}</div>`;
  document.body.insertAdjacentHTML('beforeend', `<dialog id="schedule-editor" aria-labelledby="schedule-title"><form id="schedule-form">
    <header class="chooser-heading"><span class="chooser-badge">${icon('clock')}</span><h2 id="schedule-title"></h2><button type="button" class="icon-button" data-action="schedule-close" aria-label="Close schedule">${icon('close')}</button></header>
    <div class="chooser-choices schedule-choices">
      <section class="chooser-section" aria-labelledby="schedule-what"><h3 id="schedule-what">Message</h3><div class="chooser-grid">
        <label class="chooser-wide schedule-text">What the agent should do<textarea name="text" rows="4" maxlength="16000" required></textarea></label>
        <label class="chooser-wide">Name<input name="name" maxlength="60" autocomplete="off" placeholder="The first words of the message"></label></div></section>
      <section class="chooser-section" aria-labelledby="schedule-when"><div class="schedule-when-heading"><h3 id="schedule-when">When</h3><p class="schedule-next" role="status"></p></div>
        <fieldset><legend class="sr-only">How often</legend>${choice('kind', [['days', 'On days of the week'], ['once', 'Once']])}</fieldset>
        <fieldset data-part="days" class="schedule-days"><legend>Days</legend><div>${[...WEEKDAYS, 6, 0].map(day => `<label><input type="checkbox" name="day" value="${day}" aria-label="${DAYS[day]}"><span aria-hidden="true">${DAYS[day].slice(0, 3)}</span></label>`).join('')}</div></fieldset>
        <div class="chooser-grid schedule-times"><label data-part="date">Date<input type="date" name="date" required></label><label>Time<input type="time" name="time" required></label>
          <label data-part="again">Again<select name="hours"><option value="">No</option>${EVERY.map(hours => `<option value="${hours}">Every ${hours === 1 ? 'hour' : `${hours} hours`}</option>`).join('')}</select></label>
          <label data-part="until">Until<input type="time" name="to" required></label></div></section>
      <section class="chooser-section" aria-labelledby="schedule-who"><h3 id="schedule-who">Runs with</h3><div class="chooser-grid">
        <div class="shell-field"><span>Agent</span><select name="provider" aria-label="Agent"></select><input type="hidden" name="accountId"></div>
        <label data-part="model">Model<select name="model"><option value="">Agent default</option></select></label>
        <label data-part="custom" class="chooser-wide">Model name<input name="customModel" maxlength="200" spellcheck="false" autocomplete="off" required></label>
        <label data-part="project" class="chooser-wide">Project<select name="projectId"></select></label>
        <label data-part="folders">Start in<select name="projectFolder"></select></label>
        <div data-part="folder" class="chooser-field chooser-wide"><label for="schedule-cwd">Folder</label><div class="folder-input"><input id="schedule-cwd" name="cwd" required><button type="button" data-action="pick-folder" aria-label="Choose the folder of this schedule">${icon('folder')}</button></div></div>
        <fieldset data-part="permissions" class="chooser-wide"><legend>Permissions</legend>${choice('permissions', [['unrestricted', 'Unrestricted'], ['default', 'Agent defaults']])}<p class="schedule-hint" data-hint="permissions"></p></fieldset></div></section>
      <section class="chooser-section" aria-labelledby="schedule-chat"><h3 id="schedule-chat">Chat</h3>
        <fieldset><legend class="sr-only">Chat of each run</legend>${choice('chat', [['new', 'A new one each time'], ['same', 'Always the same']])}<p class="schedule-hint" data-hint="chat"></p></fieldset>
        <label class="toggle-row"><span>Run late when Paddock was closed</span><input type="checkbox" role="switch" name="late"></label></section>
    </div>
    <p class="form-error" role="alert"></p>
    <div class="dialog-footer"><button type="button" class="subtle danger" data-action="schedule-remove" hidden>Delete schedule</button><button type="button" class="secondary" data-action="schedule-close">Cancel</button><button type="submit" class="primary"></button></div>
  </form></dialog>`);
  const dialog = document.querySelector('#schedule-editor'), form = dialog.querySelector('form'), fields = form.elements;
  frameDialog(dialog, getState().settings);
  const error = form.querySelector('.form-error'), remove = form.querySelector('[data-action="schedule-remove"]'), save = form.querySelector('[type=submit]');
  const models = modelList(fields.model, call);
  // `item` is the schedule that is open, `draft` what somebody began to write and did not save, `opener` what gets the focus back.
  // `listed` is the agent whose models the list shows.
  let item = null, draft = null, opener = null, saved = false, listed = '';

  const project = () => getState().projects?.find(entry => entry.id === fields.projectId.value);
  const features = () => getState().agents?.find(agent => agent.id === fields.provider.value)?.consoleFeatures || {};
  const accountOf = ({ provider, accountId }) => `${provider}|${accountId || `${provider}:default`}`;
  function showModels(chosen) {
    const provider = fields.provider.value, local = isLocal({ accountId: fields.accountId.value }); listed = `${provider}|${local}`;
    void models.fill(provider, features().modelChoices === true && !local, chosen);
  }
  /** Only agents that say when they are done. What this schedule uses stays in the list after its account is gone. */
  function choices() {
    const state = getState(), reports = id => state.agents?.find(agent => agent.id === id)?.consoleFeatures?.reports === true;
    const limits = row => { const { left, limit, text } = accountAllowance(state, row.provider, row.accountId); return { now: limit ? amountLeft(left) : text, detail: text }; };
    const rows = startChoices().filter(row => reports(row.provider)).map(row => ({ ...row, group: 'Installed', ...(isLocal(row) ? {} : limits(row)) }));
    const used = item?.launch;
    if (!used || rows.some(row => accountOf(row) === accountOf(used))) return rows;
    return [{ provider: used.provider, accountId: used.accountId || '', mark: isLocal(used) ? 'local' : undefined, label: agentName(used), group: 'Used until now', detail: 'Not available any more' }, ...rows];
  }
  const picker = shellPicker(fields.provider, fields.accountId, { mark: shellMark, escape: e, choices, name: 'Agent', names: 'Agents', more: { label: 'Install more agents…', open() { leave(); openSetup(); } } });

  function part(name, on) {
    const node = form.querySelector(`[data-part="${name}"]`); node.hidden = !on;
    for (const input of node.matches('fieldset') ? [node] : node.querySelectorAll('input,select')) input.disabled = !on;
  }
  /** Shows what belongs to the choices so far, and when the next run is. */
  function sync() {
    const once = fields.kind.value === 'once', local = isLocal({ accountId: fields.accountId.value }), chosen = project(), several = chosen?.folders.length > 1;
    part('days', !once); part('date', once); part('again', !once); part('until', !once && !!fields.hours.value);
    part('model', !local && features().model === true); part('custom', !fields.model.disabled && fields.model.value === '__custom__');
    part('folders', several); part('folder', !chosen); part('permissions', features().permissions !== false);
    form.querySelector('[data-part="project"]').classList.toggle('chooser-wide', !several);
    for (const hint of form.querySelectorAll('[data-hint]')) hint.textContent = HINTS[fields[hint.dataset.hint].value] || '';
    markProjectSelect(fields.projectId, chosen); picker.sync(); showNext();
  }
  function showNext() {
    const line = form.querySelector('.schedule-next'); let words, wrong = false;
    try { const at = nextRun(cleanWhen(when()), Date.now()); wrong = !at; words = !at ? 'This time is over.' : turnsOn() ? `Next run ${nearTime(at)}` : 'Off until you turn it on'; }
    catch (problem) { wrong = true; words = problem.message; }
    if (line.textContent !== words) line.textContent = words; line.toggleAttribute('data-wrong', wrong);
  }
  function when() {
    const { kind, date, time, hours, to } = fields;
    if (kind.value === 'once') return { kind: 'once', date: date.value, time: time.value };
    return { kind: 'days', days: [...fields.day].filter(day => day.checked).map(day => Number(day.value)), time: time.value, ...(hours.value ? { hours: Number(hours.value), to: to.value } : {}) };
  }
  /** A schedule that was turned off stays off. One whose only time is over begins again with a new one. */
  function turnsOn() { return !item?.id || item.on || !!item.proposed || nextRun(item.when, Date.now()) === null && nextRun(cleanWhen(when()), Date.now()) !== null; }
  function read() {
    const { provider, accountId, model, customModel, permissions, projectId, projectFolder, cwd } = fields, own = model.value === '__custom__';
    return { name: fields.name.value, text: fields.text.value, when: when(), chat: fields.chat.value, late: fields.late.checked,
      // The first folder of a project is found again when the project moves.
      launch: { provider: provider.value, accountId: accountId.value || null, model: model.disabled ? '' : own ? customModel.value : model.value, permissions: permissions.value, projectId: projectId.value || null, cwd: !projectId.value ? cwd.value : projectFolder.selectedIndex > 0 ? projectFolder.value : null } };
  }
  function folders(path) {
    fields.projectFolder.innerHTML = (project()?.folders || []).map(folder => `<option value="${e(folder.path)}">${e(folder.label || folder.path)}</option>`).join('');
    if (path && project()?.folders.some(folder => folder.path === path)) fields.projectFolder.value = path;
  }
  function fill({ name = '', text = '', when: at, launch, chat = 'new', late = true }) {
    const state = getState(), rows = choices(), known = (state.projects || []).filter(entry => entry.status !== 'archived' || entry.id === launch.projectId);
    form.reset();
    fields.name.value = name; fields.text.value = text;
    fields.kind.value = at.kind; fields.chat.value = chat; fields.late.checked = late;
    for (const day of fields.day) day.checked = (at.days || WEEKDAYS).includes(Number(day.value));
    fields.date.value = at.date || dateOf(new Date(Date.now() + 86_400_000)); fields.time.value = at.time;
    fields.hours.value = at.hours || ''; fields.to.value = at.to || '18:00';
    fields.provider.innerHTML = [...new Set(rows.map(row => row.provider))].map(id => `<option value="${e(id)}">${e(id)}</option>`).join('');
    const row = rows.find(entry => accountOf(entry) === accountOf(launch)) || rows.find(entry => entry.provider === launch.provider) || rows[0];
    fields.provider.value = row?.provider || ''; fields.accountId.value = row?.accountId || '';
    fields.permissions.value = launch.permissions; fields.cwd.value = launch.cwd || state.settings.consoleDefaults.cwd || '';
    const lost = launch.projectId && !known.some(entry => entry.id === launch.projectId);
    fields.projectId.innerHTML = `<option value="">No project</option>${lost ? `<option value="${e(launch.projectId)}">Deleted project</option>` : ''}${known.map(entry => `<option value="${e(entry.id)}">${e(entry.name)}</option>`).join('')}`;
    fields.projectId.value = launch.projectId || ''; folders(launch.cwd);
    showModels(row && accountOf(row) === accountOf(launch) ? launch.model : ''); sync();
  }
  /** What a new schedule starts with: the agent and the project that are used most lately. */
  function fresh(seed) {
    const { settings, projects = [], sessions = [] } = getState(), rows = choices();
    const agent = rows.find(row => row.provider === settings.consoleDefaults.provider) || rows[0] || {};
    const used = [...sessions].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).find(session => projects.some(entry => entry.id === session.projectId && entry.status !== 'archived'));
    return { when: { kind: 'days', days: WEEKDAYS, time: '09:00' }, ...seed, launch: { provider: agent.provider, accountId: agent.accountId, model: '', permissions: settings.agentPermissions || 'default', projectId: used?.projectId || '', cwd: '' } };
  }

  function open(schedule, from, seed) {
    item = schedule || null; opener = from; saved = false; error.textContent = '';
    fill(item || (seed ? fresh(seed) : draft || fresh()));
    form.querySelector('h2').textContent = item ? item.proposed ? 'Suggested schedule' : 'Edit schedule' : 'New schedule';
    save.textContent = item?.proposed ? 'Save and turn on' : 'Save schedule';
    Object.assign(remove, { hidden: !item, textContent: 'Delete schedule' }); delete remove.dataset.sure;
    dialog.showModal(); form.querySelector('.chooser-choices').scrollTop = 0; fields.text.focus();
  }
  async function submit() {
    error.textContent = '';
    const { id } = await call('workbench.schedules.put', { ...read(), ...(item ? { id: item.id } : {}), on: turnsOn() });
    if (!item) draft = null;
    saved = true; dialog.close(); onSaved(id);
  }
  /** The first press asks, the second one deletes. */
  async function discard() {
    if (!remove.dataset.sure) {
      remove.dataset.sure = 'yes'; remove.textContent = 'Confirm delete';
      error.textContent = item.runs.length ? 'This deletes the schedule and the list of its runs. Its chats stay.' : 'This deletes the schedule.'; return;
    }
    const { id } = item, card = opener?.closest('.schedule-card'), beside = card?.nextElementSibling || card?.previousElementSibling; setBusy(remove);
    try { await call('workbench.schedules.remove', { id }); }
    catch (problem) { error.textContent = problem.message; return; }
    finally { setBusy(remove, false); }
    opener = beside?.querySelector('[data-action="schedule-edit"]'); dialog.close(); onRemoved(id);
  }
  const busy = () => save.hasAttribute('data-busy') || remove.hasAttribute('data-busy');
  function keepDraft() { if (item) return; const begun = read(); draft = begun.text.trim() ? begun : null; }
  function leave() { if (busy()) return; keepDraft(); dialog.close(); }
  form.addEventListener('input', event => { if (event.target.name !== 'text') sync(); });
  form.addEventListener('change', event => {
    const { name } = event.target;
    if (name === 'provider') {
      // Keep the account only while it belongs to the chosen agent.
      if (!choices().some(row => row.provider === fields.provider.value && (row.accountId || '') === fields.accountId.value)) fields.accountId.value = choices().find(row => row.provider === fields.provider.value)?.accountId || '';
      // Another account of the same agent has the same models.
      if (listed !== `${fields.provider.value}|${isLocal({ accountId: fields.accountId.value })}`) showModels();
    }
    if (name === 'projectId') folders();
    sync();
  });
  dialog.addEventListener('cancel', event => { if (event.target !== dialog) return; if (busy()) event.preventDefault(); else keepDraft(); });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    models.stop(); picker.close();
    // After saving, the page may have given the focus to the new card already.
    const { activeElement } = document, placed = saved && activeElement !== document.body && !dialog.contains(activeElement);
    if (!placed) (opener?.isConnected ? opener : document.querySelector('[data-action="schedule-new"]'))?.focus({ preventScroll: true });
  });
  return { open, submit, discard, close: leave };
}
