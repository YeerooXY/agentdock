import { projectWorkspaceController } from './pages/project-workspace-controller.js';
import { nextProjectColor, projectColor, projectDot, projectPalette } from './project-colors.js';
import { projectActivity, attentionLabel, scheduleCounts, taskCounts } from './project-activity.js';
import { pictureMarkup, readProjectPicture } from './project-picture.js';
export function projectsUI({ call, getState, escape: e, icon, toast, renderPage, openNew, getPage = () => 'projects' }) {
  const workspace = projectWorkspaceController({ call, getState, getPage, renderPage, escape: e, icon, toast });
  let query = '', category = '', status = 'open', opener, afterSave, picture, nextPicture, colorChanged, saving = false;
  const dialog = document.createElement('dialog'); dialog.id = 'project-editor'; dialog.setAttribute('aria-labelledby', 'project-editor-title');
  dialog.innerHTML = `<form id="project-form"><div class="dialog-heading"><h2 id="project-editor-title">New project</h2><button type="button" class="icon-button" data-project-close aria-label="Close project">${icon('close')}</button></div>
    <div class="form-pair"><label>Name<input name="name" maxlength="64" required autocomplete="off"></label><label>Category<input name="category" maxlength="60" list="project-categories" placeholder="Game, app, research…"><datalist id="project-categories"></datalist></label></div>
    <label>Folders<textarea name="folders" required rows="2" placeholder="One folder per line. Optional label: Game | C:\\Projects\\Game"></textarea></label><button type="button" class="secondary" data-project-folder>${icon('folder')}Add folder</button>
    <div class="project-field" role="group" aria-labelledby="project-color-label"><span id="project-color-label" class="project-field-label">Color</span><div class="project-color-controls">
      <div class="project-swatches">${projectPalette.map(([name, color]) => `<button type="button" data-project-swatch="${color}" aria-label="${name}" aria-pressed="false" title="${name}">${projectDot({ color })}</button>`).join('')}</div>
      <label class="project-color-field">Custom<input type="color" name="color"></label></div></div>
    <div class="project-field" role="group" aria-labelledby="project-picture-label"><span id="project-picture-label" class="project-field-label">Picture</span><div class="project-picture-field"><span class="project-picture" aria-hidden="true" data-project-picture-preview></span>
      <button type="button" class="secondary" data-project-picture-choose>Choose picture</button><button type="button" class="subtle" data-project-picture-remove hidden>Remove picture</button>
      <input type="file" data-project-picture-file accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" hidden></div></div>
    <p class="sr-only" role="status" data-project-picture-status></p>
    <label>Status<select name="status"><option value="planning">Planning</option><option value="active">Active</option><option value="paused">Paused</option><option value="complete">Complete</option><option value="archived">Archived</option></select></label>
    <p class="form-error" role="alert"></p><div class="project-dialog-actions"><button type="button" class="subtle danger" data-project-remove hidden>Delete project</button><button type="submit" class="primary">Save project</button></div></form>`;
  document.body.append(dialog);
  const form = dialog.querySelector('form');
  const colorInput = form.elements.color;
  const swatches = [...form.querySelectorAll('[data-project-swatch]')];
  function syncSwatches() {
    for (const swatch of swatches) swatch.setAttribute('aria-pressed', String(swatch.dataset.projectSwatch === colorInput.value));
  }
  colorInput.addEventListener('input', () => { colorChanged = true; syncSwatches(); });
  for (const swatch of swatches) swatch.addEventListener('click', () => {
    colorInput.value = swatch.dataset.projectSwatch; colorChanged = true; syncSwatches();
  });
  const picturePart = name => form.querySelector(`[data-project-picture-${name}]`);
  const pictureFile = picturePart('file'), pictureChoose = picturePart('choose'), pictureStatus = picturePart('status');
  // nextPicture: undefined keeps the saved picture, '' removes it, a data URL replaces it.
  function showPicture(message = '') {
    const shown = nextPicture ?? picture;
    picturePart('preview').innerHTML = pictureMarkup(shown, icon('folder'));
    picturePart('remove').hidden = !shown;
    pictureStatus.textContent = message;
  }
  pictureChoose.addEventListener('click', () => pictureFile.click());
  picturePart('remove').addEventListener('click', () => {
    nextPicture = picture ? '' : undefined;
    pictureChoose.focus();
    showPicture('Picture will be removed when you save.');
  });
  pictureFile.addEventListener('change', async () => {
    const file = pictureFile.files[0], { id } = form.dataset, error = form.querySelector('.form-error');
    pictureFile.value = '';
    if (!file) return;
    error.textContent = '';
    try {
      const chosen = await readProjectPicture(file);
      if (!dialog.open || form.dataset.id !== id) return;
      nextPicture = chosen; showPicture('New picture will be applied when you save.');
    } catch (problem) { error.textContent = problem.message; }
  });
  dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  dialog.addEventListener('close', () => {
    if (opener?.isConnected && (document.activeElement === document.body || dialog.contains(document.activeElement))) opener.focus();
    afterSave = null;
  });
  const projects = () => getState().projects || [];
  function cards() {
    const activity = projectActivity(getState());
    const items = projects().filter(p => (!category || p.category === category) && (!status || status === 'open' ? !status || ['active', 'planning'].includes(p.status) : p.status === status) && `${p.name} ${p.category}`.toLowerCase().includes(query.toLowerCase()));
    return items.length ? items.map(p => {
      const current = activity.get(p.id);
      return `<article class="surface project-card" data-project-id="${e(p.id)}" style="--project-color:${projectColor(p)}">
        <header class="project-card-heading"><span class="project-card-icon" aria-hidden="true">${icon(p.category?.toLowerCase() === 'game' ? 'grid' : 'folder')}</span><span class="project-state" data-status="${e(p.status)}">${e(p.status)}</span></header>
        <h2>${projectDot(p)}${e(p.name)}</h2>
        <div class="project-tags">${[p.category, ...p.folders.map(f => f.label)].filter(Boolean).slice(0, 3).map(tag => `<span>${e(tag)}</span>`).join('')}</div>
        <div class="project-activity"><span>${current.running} running</span>${current.consoles ? `<span>${current.consoles} console${current.consoles === 1 ? '' : 's'}</span>` : ''}${current.attention ? `<button type="button" class="project-attention" data-page="tasks" aria-label="${attentionLabel(current.attention)}, open tasks">${attentionLabel(current.attention)}</button>` : ''}</div>
        <footer class="project-card-footer">
          <div class="project-actions"><button class="primary" data-project-open="${e(p.id)}" aria-label="Open console in ${e(p.name)}">Open console</button><button class="secondary" data-project-inspect="${e(p.id)}" aria-label="Documentation of ${e(p.name)}">Documentation</button>
          <details class="project-more"><summary aria-label="More actions for ${e(p.name)}">•••</summary><div class="project-more-content">
            <button class="subtle" data-project-edit="${e(p.id)}">Edit project</button>
            <div class="project-folder-links">${p.folders.map((f, index) => `<button class="subtle" data-project-folder-open="${e(p.id)}" data-folder-index="${index}" title="${e(f.path)}">${icon('folder')}<span>${e(f.label || f.path)}</span></button>`).join('')}</div>
          </div></details></div>
        </footer></article>`;
    }).join('') : `<div class="surface project-empty"><h2>${projects().length ? 'No matching projects' : 'No projects'}</h2><p>${projects().length ? 'Try a different filter.' : 'A project keeps the folders, consoles and documentation of one piece of work together.'}</p></div>`;
  }

  function refreshCards(force = false) {
    if (workspace.sync()) return;
    for (const page of ['tasks', 'schedules']) {
      const button = document.querySelector(`[data-${page}-button]`), next = pageButton(page);
      if (button && button.dataset.shown !== next) { const template = document.createElement('template'); template.innerHTML = next; button.innerHTML = template.content.firstElementChild.innerHTML; button.dataset.shown = next; }
    }
    const host = document.querySelector('#project-cards'); if (!host) return;
    if (!force && host.contains(document.activeElement) && document.activeElement.closest('form')) return;
    const fingerprint = JSON.stringify([projects(), [...projectActivity(getState())].map(([id, value]) => [id, value.running, value.consoles, value.attention]), query, category, status]);
    if (force) delete host.dataset.fingerprint;
    if (host.dataset.fingerprint === fingerprint) return;
    host.dataset.fingerprint = fingerprint;
    const open = [...host.querySelectorAll('details[open]')].map(x => [x.closest('[data-project-id]').dataset.projectId, x.className]);
    const focused = document.activeElement, focusId = focused?.closest('[data-project-id]')?.dataset.projectId;
    const focusAttributes = [...(focused?.attributes || [])].filter(attribute => attribute.name.startsWith('data-'));
    const focusSelector = focused?.matches('summary') && focused.parentElement.className
      ? `details.${CSS.escape(focused.parentElement.className)} > summary`
      : focusAttributes.map(attribute => `[${attribute.name}="${CSS.escape(attribute.value)}"]`).join('');
    host.innerHTML = cards();
    for (const [id, kind] of open) { const details = host.querySelector(`[data-project-id="${id}"] details.${kind}`); if (details) details.open = true; }
    if (focusId && focusSelector) {
      const card = host.querySelector(`[data-project-id="${CSS.escape(focusId)}"]`);
      if (focused.matches('.project-card') && card) {
        card.tabIndex = -1;
        card.focus({ preventScroll: true });
      } else card?.querySelector(focusSelector)?.focus({ preventScroll: true });
    }
  }
  // Tasks and schedules belong to projects; their buttons say what is running and what waits.
  function pageButton(page) {
    const [label, count] = { tasks: ['Tasks', taskCounts], schedules: ['Schedules', scheduleCounts] }[page], { running, attention } = count(getState());
    const detail = [running && `${running} running`, attention && attentionLabel(attention)].filter(Boolean).join(', ');
    return `<button type="button" class="secondary" data-page="${page}" data-${page}-button>${label}${detail ? `<span class="tasks-button-detail" ${attention ? 'data-attention' : ''}>${detail}</span>` : ''}</button>`;
  }
  function render() {
    const detail = workspace.render(); if (detail) return detail;
    const categories = [...new Set(projects().map(x => x.category).filter(Boolean))].sort();
    return `<div class="page-heading"><h1>Projects</h1><div class="project-actions"><button type="button" class="secondary" data-action="switch-project" aria-haspopup="dialog" aria-keyshortcuts="Control+Shift+K">Switch project</button>${pageButton('tasks')}${pageButton('schedules')}<button class="primary" data-project-new>${icon('plus')}New project</button></div></div><div class="project-filters"><label>Find a project<input data-project-search value="${e(query)}" type="search" placeholder="Name or category"></label><label>Category<select data-project-category><option value="">All categories</option>${categories.map(x => `<option ${x === category ? 'selected' : ''}>${e(x)}</option>`).join('')}</select></label><label>Status<select data-project-status>${[['open','Open projects'],['planning','Planning'],['active','Active'],['paused','Paused'],['complete','Complete'],['archived','Archived'],['','All projects']].map(([v, label]) => `<option value="${v}" ${v === status ? 'selected' : ''}>${label}</option>`).join('')}</select></label></div><div class="project-cards" id="project-cards">${cards()}</div>`;
  }
  function edit(id, callback, trigger = document.activeElement, seed = {}) {
    if (saving) return;
    const p = projects().find(x => x.id === id); opener = trigger; afterSave = callback;
    form.reset(); form.dataset.id = p?.id || '';
    picture = p?.picture; nextPicture = undefined; showPicture();
    for (const key of ['name','category','status']) form.elements[key].value = p?.[key] || (key === 'status' ? 'active' : '');
    colorChanged = false;
    colorInput.value = p ? projectColor(p) : nextProjectColor(projects());
    syncSwatches();
    if (!p) { form.elements.name.value = seed.name || ''; }
    form.elements.folders.value = p ? p.folders.map(x => (x.label ? x.label + ' | ' : '') + x.path).join('\n') : seed.cwd || getState().settings.consoleDefaults.cwd;
    form.querySelector('.form-error').textContent = '';
    form.querySelector('[data-project-remove]').hidden = !p;
    form.querySelector('[data-project-remove]').textContent = 'Delete project'; delete form.dataset.confirmDelete;
    dialog.querySelector('h2').textContent = p ? 'Edit project' : 'New project';
    form.querySelector('[type=submit]').textContent = 'Save project';
    dialog.querySelector('datalist').innerHTML = [...new Set(projects().map(x => x.category).filter(Boolean))].map(x => `<option value="${e(x)}"></option>`).join('');
    dialog.showModal(); form.elements.name.focus();
  }
  form.addEventListener('submit', async event => {
    event.preventDefault(); const button = form.querySelector('[type=submit]');
    if (saving) return;
    saving = true;
    button.setAttribute('aria-disabled', 'true');
    const { id } = form.dataset;
    try {
      const data = Object.fromEntries(new FormData(form));
      if (!colorChanged) delete data.color;
      const folders = data.folders.split('\n').map(x => x.trim()).filter(Boolean).map(line => { const split = line.indexOf('|'); return split < 0 ? { path: line, label: '' } : { label: line.slice(0, split).trim(), path: line.slice(split + 1).trim() }; });
      const saved = await call('projects.save', { ...data, id: id || undefined, folders, picture: nextPicture });
      const callback = afterSave; dialog.close(); reveal(saved.id); toast('Project saved.'); callback?.(saved);
    } catch (error) { form.querySelector('.form-error').textContent = error.message; }
    finally { saving = false; button.removeAttribute('aria-disabled'); }
  });
  document.addEventListener('click', async event => {
    const b = event.target.closest('button'); if (!b) return;
    try {
      if (b.hasAttribute('data-project-new')) edit(undefined, undefined, b);
      if (b.dataset.projectEdit) edit(b.dataset.projectEdit, undefined, b);
      if (b.dataset.projectOpen) await openNew(undefined, { projectId: b.dataset.projectOpen });
      if (b.dataset.projectFolderOpen) await call('projects.folder', { id: b.dataset.projectFolderOpen, index: Number(b.dataset.folderIndex) });
      if (b.hasAttribute('data-project-close') && !saving) dialog.close();
      if (b.hasAttribute('data-project-folder')) { const chosen = await call('pickFolder'); if (chosen) form.elements.folders.value = [form.elements.folders.value.trim(), chosen].filter(Boolean).join('\n'); }
      if (b.hasAttribute('data-project-remove')) {
        if (!form.dataset.confirmDelete) { form.dataset.confirmDelete = 'true'; b.textContent = 'Confirm delete'; form.querySelector('.form-error').textContent = 'Deletes this project and the documentation Paddock keeps for it. Project files and open consoles stay.'; return; }
        await call('projects.remove', form.dataset.id); dialog.close(); renderPage(); document.querySelector('[data-project-new]')?.focus(); toast('Project deleted.');
      }
    } catch (error) { toast(error.message, true); }
  });
  document.addEventListener('input', event => { if (event.target.hasAttribute('data-project-search')) { query = event.target.value; refreshCards(); } });
  document.addEventListener('change', async event => {
    const input = event.target;
    if (input.hasAttribute('data-project-category')) { category = input.value; refreshCards(); }
    if (input.hasAttribute('data-project-status')) { status = input.value; refreshCards(); }
  });
  function reveal(id) {
    query = ''; category = ''; status = '';
    renderPage();
    const card = [...document.querySelectorAll('.project-card')].find(x => x.dataset.projectId === id);
    if (card) { card.tabIndex = -1; card.focus({ preventScroll: true }); card.scrollIntoView({ block: 'nearest' }); }
  }
  return { render, edit, refreshCards, reveal, showWorkspace: workspace.show };
}
