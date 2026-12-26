import { agentInstallDisabled, agentNeedsInstall, agentOptionDisabled, pendingAgentIds } from './setup-agent-state.mjs';

export function firstRun({ call, escape, icon, pdMark = () => icon('dock'), getState }) {
  const dialog = document.createElement('dialog');
  dialog.id = 'first-run'; dialog.setAttribute('aria-labelledby', 'first-run-title'); dialog.setAttribute('aria-describedby', 'first-run-hint');
  document.body.append(dialog);
  let opened = false, manual = false, busy = false;
  const selected = new Set(), agents = () => getState().agents || [];
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  // Coming back from an installer updates what this PC is missing.
  window.addEventListener('focus', () => { if (dialog.open && !busy && !dialog.querySelector('[data-setup-git]').hidden) void call('agents.refresh').catch(() => {}); });
  // Closing the first run leaves the app usable; it is offered again at the next start.
  function close() {
    if (busy) return;
    dialog.close(); if (!manual) document.querySelector('.session-card [data-action=new]')?.focus();
  }
  function update() {
    if (!dialog.querySelector('form')) return;
    const form = dialog.querySelector('form'), select = form.elements.provider;
    for (const agent of agents()) {
      const option = select.querySelector(`[value="${agent.id}"]`);
      if (option) option.disabled = agentOptionDisabled(agent, selected.has(agent.id));
      const row = dialog.querySelector(`[data-setup-agent="${agent.id}"]`); if (!row) continue;
      const status = row.querySelector('.setup-install-status'), checkbox = row.querySelector('input'), job = agent.job;
      checkbox.disabled = agentInstallDisabled(agent, busy); checkbox.checked = selected.has(agent.id);
      row.dataset.status = job?.state || (agent.installed ? 'installed' : 'available');
      status.textContent = job?.state === 'error' ? job.error : job?.state === 'installing' ? 'Installing…' : job?.state === 'queued' ? 'Waiting…' : agent.installed ? 'Installed' : !agent.installable ? agent.requirement : 'Not installed';
    }
    if (select.selectedOptions[0]?.disabled) select.value = agents().find(agent => !agentNeedsInstall(agent))?.id || 'shell';
    const provider = select.value, agent = agents().find(x => x.id === provider);
    dialog.querySelector('#setup-command').hidden = provider !== 'custom'; form.elements.command.required = provider === 'custom';
    dialog.querySelector('#setup-agent-hint').textContent = agent ? agent.auth || '' : provider === 'shell' ? 'PowerShell is ready to use.' : 'Use any other CLI with its launch command.';
    const guide = dialog.querySelector('[data-setup-guide]'); guide.hidden = !agent; guide.dataset.docs = agent?.id || '';
    const pending = pendingAgentIds(selected, agents()), submit = form.querySelector('[type=submit]');
    submit.setAttribute('aria-disabled', String(busy)); submit.textContent = busy ? 'Setting up…' : pending.length ? `Install ${pending.length} and ${manual ? 'save' : 'open Paddock'}` : manual ? 'Save choices' : 'Open Paddock';
    const folder = getState().newFolder;
    dialog.querySelector('[data-setup-folder]').hidden = !folder || form.elements.cwd.value !== folder;
    const git = dialog.querySelector('[data-setup-git]'), focused = git.contains(document.activeElement);
    git.hidden = getState().capabilities?.git !== false; if (git.hidden && focused) form.elements.launchNow.focus();
    form.elements.provider.disabled = busy; form.elements.cwd.readOnly = busy; form.elements.launchNow.disabled = busy;
    for (const input of form.querySelectorAll('[data-install-skill]:not([data-installed])')) input.disabled = busy;
    form.elements.mobileSetup.disabled = busy;
    for (const name of ['refresh', 'close']) dialog.querySelector(`[data-setup-${name}]`).setAttribute('aria-disabled', String(busy));
  }
  function open(isManual = false) {
    if (dialog.open) return;
    manual = isManual; opened = true; selected.clear();
    const defaults = getState().settings.consoleDefaults, folder = getState().newFolder || defaults.cwd;
    dialog.innerHTML = `<form id="first-run-form">
      <header class="setup-heading"><div class="setup-star" aria-hidden="true">${pdMark()}</div>
        <div><h1 id="first-run-title">${manual ? 'Set up your agents' : 'Set up Paddock'}</h1><p id="first-run-hint">Choose a project folder and a default console.</p></div>
        <button type="button" class="icon-button" data-setup-close aria-label="${manual ? 'Close setup' : 'Skip setup'}" title="${manual ? 'Close' : 'Skip setup'}">${icon('close')}</button></header>
      <div class="setup-columns"><section aria-label="Workspace">
        <label>Project folder<div class="folder-input"><input name="cwd" required value="${escape(folder)}" autofocus><button type="button" data-action="pick-folder" aria-label="Choose your first project folder">${icon('folder')}</button></div></label>
        <p class="field-hint" data-setup-folder hidden>Paddock creates this folder.</p>
        <label>Default console<select name="provider">${agents().map(agent => `<option value="${agent.id}">${escape(agent.name)}</option>`).join('')}<option value="shell">PowerShell</option><option value="custom">Custom command</option></select></label>
        <label id="setup-command" hidden>Command<textarea name="command" rows="2" maxlength="4000" spellcheck="false" placeholder="The command to run">${escape(defaults.command)}</textarea></label>
        <p id="setup-agent-hint" class="field-hint"></p><button type="button" class="subtle" data-setup-guide data-docs="codex">Setup guide ↗</button>
        <label class="setup-check"><input type="checkbox" name="launchNow" ${manual ? '' : 'checked'}><span>Open this console when setup finishes</span></label>
        <label class="setup-check"><input type="checkbox" name="mobileSetup"><span>Connect my Android phone next, through Tailscale</span></label>
        <div data-setup-git hidden><p class="field-hint">Tasks and plans need Git, which is not installed on this PC.</p><button type="button" class="subtle" data-docs="git">Get Git ↗</button></div>
      </section><section class="setup-agents" aria-label="Install agents">
        <div class="setup-agents-heading"><h2>Install agents <span class="optional">optional</span></h2><button type="button" class="subtle" data-setup-refresh>Check again</button></div>
        <p class="field-hint">Tick what to install. Each agent uses your own account.</p>
        <div class="setup-agent-list">${[...agents()].sort((a, b) => agentNeedsInstall(a) - agentNeedsInstall(b)).map(agent => `<div class="setup-agent" data-setup-agent="${agent.id}"><label><span class="setup-installed" aria-hidden="true">${icon('check')}</span><input type="checkbox" value="${agent.id}" data-install-agent><span><strong>${escape(agent.name)}</strong><small class="setup-install-status" role="status"></small></span></label><button type="button" class="subtle" data-docs="${agent.id}" aria-label="${escape(agent.name)} setup guide">↗</button></div>`).join('')}</div>
        ${(getState().skills?.packs || []).length ? `<div class="setup-agents-heading setup-skills-heading"><h2>Skill packs <span class="optional">optional</span></h2></div>
        <p class="field-hint">Knowledge your agents load when a task matches. Remove it any time under Instructions.</p>
        <div class="setup-agent-list">${getState().skills.packs.map(pack => `<div class="setup-agent" data-setup-skill="${escape(pack.id)}"><label><input type="checkbox" value="${escape(pack.id)}" data-install-skill ${pack.targets.some(t => t.state !== 'not-installed') ? 'checked disabled data-installed' : ''}><span><strong>${escape(pack.name)}</strong><small class="setup-install-status">${pack.targets.some(t => t.state !== 'not-installed') ? 'Installed' : pack.source === 'local' ? 'On this PC only' : 'Included with Paddock'}</small></span></label></div>`).join('')}</div>` : ''}
        <p class="setup-tools-note">Paddock connects shared tools and instructions. Existing MCP settings are kept, with a backup when changed.</p>
      </section></div>
      <p class="form-error" role="alert"></p>
      <div class="setup-footer"><span>Run this again from Settings.</span><button type="submit" class="primary">Open Paddock</button></div>
    </form>`;
    dialog.querySelector('[name=provider]').value = defaults.provider; update(); dialog.showModal();
  }
  dialog.addEventListener('input', event => { dialog.querySelector('.form-error').textContent = ''; if (event.target.name === 'cwd') update(); });
  dialog.addEventListener('change', event => {
    if (event.target.matches('[data-install-agent]')) {
      const id = event.target.value;
      if (event.target.checked) { selected.add(id); if (dialog.querySelector('[name=provider]').value === 'shell' && selected.size === 1) dialog.querySelector('[name=provider]').value = id; }
      else selected.delete(id);
    }
    update();
  });
  dialog.addEventListener('click', async event => {
    const button = event.target.closest('button'); if (!button) return;
    if (button.hasAttribute('data-setup-close')) { close(); return; }
    if (!button.hasAttribute('data-setup-refresh')) return;
    if (button.getAttribute('aria-disabled') === 'true') return;
    button.setAttribute('aria-disabled', 'true'); button.textContent = 'Checking…';
    try { await call('agents.refresh'); update(); }
    catch (error) { dialog.querySelector('.form-error').textContent = error.message; }
    finally { button.setAttribute('aria-disabled', 'false'); button.textContent = 'Check again'; }
  });
  dialog.addEventListener('submit', async event => {
    event.preventDefault(); event.stopPropagation(); if (busy) return;
    const form = event.target, data = { ...Object.fromEntries(new FormData(form)), launchNow: form.elements.launchNow.checked };
    busy = true; form.querySelector('.form-error').textContent = ''; update();
    try {
      await call('setup.validate', data);
      const pending = pendingAgentIds(selected, agents());
      if (pending.length) {
        await call('agents.install', pending);
        if (pendingAgentIds(pending, agents()).length) throw new Error('Some agents need another try. Retry, or untick them to continue.');
      }
      for (const input of form.querySelectorAll('[data-install-skill]:checked:not([data-installed])')) {
        const failed = (await call('skills.install', input.value)).filter(x => x.state === 'failed' || x.state === 'skipped');
        if (failed.length) throw new Error(failed[0].reason);
        input.dataset.installed = ''; input.disabled = true;
      }
      await call('setup.complete', data); dialog.close(); document.querySelector('.session-card [data-action=new]')?.focus(); if (form.elements.mobileSetup.checked) document.dispatchEvent(new CustomEvent('dock-mobile-setup'));
    } catch (error) { form.querySelector('.form-error').textContent = error.message; }
    finally { busy = false; update(); }
  });
  return { open: () => open(true), receive() { if (!getState().settings.setupComplete && !opened) open(); else if (dialog.open) update(); } };
}
