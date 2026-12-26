export function messagePlanUI({ call, escape: e, getChoices, selectJob, toast, chip }) {
  const draft = { text: '', images: '', repo: '', checks: '' };
  let busy = false, more = false;
  const limits = new Map(), commands = new Map(), approving = new Set();
  const repoOptions = () => `<option value="">Choose a folder</option>${(getChoices()?.repos || []).map(repo => `<option value="${e(repo.path)}" ${draft.repo === repo.path ? 'selected' : ''}>${e(repo.label || repo.path)}</option>`).join('')}`;
  function composer() {
    return `<details class="surface" data-message-composer><summary>Plan a message</summary><form id="message-plan-form">
      <div class="task-field"><label for="message-plan-repo">Folder</label><select id="message-plan-repo" data-message-field="repo" required>${repoOptions()}</select></div>
      <div class="task-field"><label for="message-plan-text">Message</label><textarea id="message-plan-text" data-message-field="text" maxlength="16000" rows="4" required>${e(draft.text)}</textarea></div>
      <details data-message-more ${more || draft.images || draft.checks ? 'open' : ''}><summary>Images and checks</summary>
        <div class="task-field"><label for="message-plan-images">Pictures to include</label><textarea id="message-plan-images" data-message-field="images" rows="2" placeholder="One PNG, JPEG or WebP file path per line">${e(draft.images)}</textarea></div>
        <div class="task-field"><label for="message-plan-checks">Command that checks the result</label><input id="message-plan-checks" data-message-field="checks" maxlength="4000" placeholder="npm test" value="${e(draft.checks)}"></div></details>
      <p class="field-hint">The planner is chosen in Settings, Agents. Work starts after you approve the plan.</p>
      <button id="message-plan-submit" type="submit" class="primary" aria-disabled="${busy}">${busy ? 'Planning…' : 'Create plan'}</button><p class="form-error" role="alert"></p>
    </form></details>`;
  }
  // Which account does the work, and with which model. The model on this PC is known by its own name.
  const onThisPC = value => value?.accountId === 'opencode:strata';
  const model = value => !value ? 'Not available' : onThisPC(value) && value.label ? value.label : (value.model || 'Agent default').split('/').pop();
  const account = value => !value || onThisPC(value) || !value.label ? model(value) : `${value.label}, ${model(value)}`;
  const reviewed = value => value ? `reviewed by ${e(account(value))}` : 'not reviewed';
  const amount = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
  const kilobytes = bytes => `${Math.max(1, Math.round(bytes / 1024))} KB`;
  // The attempt that counts: one that was given to somebody else does not.
  const attempt = (job, id) => job.dispatchTasks?.findLast(entry => entry.itemId === id && !entry.replaced);

  /** What the owner can do about a plan that waits at one of its tasks. */
  function continuing(job) {
    const { kind, itemId, worker, other } = job.stopped || {};
    if (!kind || !['needs-you', 'interrupted', 'stopped'].includes(job.state)) return '';
    const task = attempt(job, itemId);
    const button = (how, label, style = 'secondary') => `<button type="button" class="${style}" data-task-action="continueMessage" data-id="${e(job.id)}" data-how="${how}">${e(label)}</button>`;
    const choices = kind === 'failed' ? [other ? button('other', `Give it to ${account(other)}`, 'primary') : '', button('same', worker ? `Try again with ${worker}` : 'Try again', other ? 'secondary' : 'primary'), button('skip', 'Leave it out')]
      : [kind === 'design' ? button('skip', 'Go on with the next task', 'primary') : button('same', 'Continue', 'primary')];
    return `<div class="task-actions message-plan-next">${choices.join('')}${task && kind === 'failed' ? `<button type="button" class="secondary" data-task-action="select" data-id="${e(task.taskId)}">See what happened</button>` : ''}</div>
      ${kind === 'failed' && !other ? '<p class="field-hint">No other account is free for this task.</p>' : ''}`;
  }
  function lanes(job, ready, count) {
    const { integration } = job;
    return `<section aria-labelledby="message-integration-title"><h3 id="message-integration-title">Lanes and integration</h3>
      <p>${amount(count, 'work lane')}. Independent lanes use separate worktrees. Shared files and dependencies run in order.</p>
      ${ready ? `<div class="task-field"><label for="message-parallel-limit">Maximum simultaneous lanes</label><input id="message-parallel-limit" data-message-limit="${e(job.id)}" type="number" min="1" max="10" step="1" required value="${e(limits.get(job.id) ?? job.parallelLimit ?? 6)}" aria-describedby="message-lane-capacity"></div>` : `<p>Maximum simultaneous lanes: ${e(job.parallelLimit ?? 6)}.</p>`}
      <p id="message-lane-capacity" class="field-hint">Project and account capacity may reduce the number running at once.</p>
      <p>Integration: ${e(account(integration?.implementer))}, ${reviewed(integration?.reviewer)}. It merges the lane results and runs combined checks.</p>${ready ? '<p>Commit or stash local changes before starting parallel lanes.</p>' : ''}
      ${integration?.warnings?.length ? `<p>${e(integration.warnings.join(' '))}</p>` : ''}</section>`;
  }
  function task(job, sub, items) {
    if (sub.kind === 'question') return `<li><h3>${e(sub.title)}</h3><p class="task-criteria">${e(sub.answer)}</p></li>`;
    const parallel = job.executionMode === 'parallel', state = job.progress?.[sub.id], started = !parallel && attempt(job, sub.id), kind = `${sub.kind}, ${sub.size}`;
    const code = files => `<code>${e(files.join(', '))}</code>`, titles = ids => ids.map(id => items.find(item => item.id === id)?.title || id).join(', ');
    return `<li><div class="message-plan-row"><h3>${e(sub.title)}</h3>${state ? chip(state) : `<span class="message-plan-tag" data-size="${e(sub.size)}">${e(kind)}</span>`}</div>
      <p class="message-plan-route">${e(account(sub.implementer))} <span>${reviewed(sub.reviewer)}</span></p>
      ${sub.kind === 'design' ? `<p class="message-plan-note">Concept selection required. ${parallel ? 'Select concepts before starting parallel lanes.' : 'The queue pauses here.'}</p>` : ''}
      ${sub.warnings?.length ? `<p class="message-plan-note">${e(sub.warnings.join(' '))}</p>` : ''}
      <details data-task-details="item-${e(sub.id)}"><summary aria-label="Details of ${e(sub.title)}">Details</summary><p class="task-criteria">${e(sub.criteria)}</p>
        ${sub.steps ? `<ol class="message-plan-steps" aria-label="Steps">${sub.steps.map(step => `<li>${e(step)}</li>`).join('')}</ol>` : ''}
        <p>${sub.steps ? 'Files to change' : 'Likely files'}: ${code(sub.owns)}</p>${sub.read ? `<p>Files to read first: ${code(sub.read)}</p>` : ''}
        ${sub.part?.measured && onThisPC(sub.implementer) ? `<p>These files have ${kilobytes(sub.part.bytes)}. The model can take ${kilobytes(sub.part.room)} at once.</p>` : ''}
        ${sub.dependsOn.length ? `<p>After: ${e(titles(sub.dependsOn))}</p>` : ''}${sub.images.length ? `<p>Images: ${sub.images.map(image => `<code>${e(image)}</code>`).join(', ')}</p>` : ''}
        ${sub.assignmentReason ? `<p>${e(sub.assignmentReason)}</p>` : ''}</details>
      ${started ? `<button type="button" class="subtle" data-task-action="select" data-id="${e(started.taskId)}" aria-label="Open task: ${e(sub.title)}">Open task</button>` : ''}</li>`;
  }
  /** For the task list: how far a plan is, and what runs now or waits for approval. */
  function place(job) {
    const work = (job.plan?.subtasks || []).filter(sub => sub.kind !== 'question'), done = work.filter(sub => job.progress?.[sub.id] === 'done').length;
    const now = job.state === 'building' && work.find(sub => !['done', 'skipped', 'waiting', 'stopped'].includes(job.progress?.[sub.id] || 'waiting'));
    return { count: !work.length ? '' : job.progress ? `${done} of ${amount(work.length, 'task')} done` : amount(work.length, 'task'), text: now ? `Now: ${now.title}` : job.state === 'plan-ready' ? work.map(sub => sub.title).join('. ') : '' };
  }
  function plan(job) {
    const ready = job.state === 'plan-ready', items = job.plan?.subtasks || [], parallel = job.executionMode === 'parallel', next = continuing(job);
    const work = items.filter(sub => sub.kind !== 'question'), here = work.filter(sub => onThisPC(sub.implementer)).length, execution = job.dispatchTasks?.find(entry => entry.itemId === 'lanes');
    const actions = `<div class="task-actions">${ready ? `<button type="button" class="primary" data-task-action="approveMessage" data-id="${e(job.id)}" aria-disabled="${approving.has(job.id)}">${approving.has(job.id) ? 'Approving…' : 'Approve plan'}</button>` : ''}${['planning', 'building', 'plan-ready'].includes(job.state) ? `<button type="button" class="secondary" data-task-action="stop" data-id="${e(job.id)}">Stop</button>` : `<button type="button" class="secondary" data-task-action="close" data-id="${e(job.id)}">Close</button>`}</div>`;
    const summary = [job.plan && `${amount(work.length, 'task')}, ${parallel ? 'in parallel lanes' : 'run in order on the current branch'}.`, here && (here === work.length ? 'All on this PC.' : `${here} on this PC.`), `Planned by ${e(model(job.implementer))}.`,
      job.plan && !ready && work.length && (job.checks ? `Checked with <code>${e(job.checks)}</code>.` : 'No command checks the work.')].filter(Boolean).join(' ');
    return `<article class="surface task-detail message-plan" aria-labelledby="task-detail-title"><header class="message-plan-head"><div class="task-detail-heading"><h2 id="task-detail-title" tabindex="-1">Message plan</h2>${chip(job.state)}</div>${actions}</header>
      ${job.error ? `<p class="form-error" role="alert">${e(job.error)}</p>` : ''}${next}
      <blockquote class="message-plan-request">${e(job.criteria)}</blockquote>
      <p class="message-plan-summary">${summary}</p>
      ${ready && work.length ? `<div class="task-field message-plan-command"><label for="message-plan-command">Command that checks each task</label><input id="message-plan-command" data-message-command="${e(job.id)}" maxlength="4000" placeholder="npm test" spellcheck="false" value="${e(commands.get(job.id) ?? job.checks ?? '')}" aria-describedby="message-plan-command-hint"><p id="message-plan-command-hint" class="field-hint">Without a command, Paddock cannot tell whether a task worked.</p></div>` : ''}
      ${job.plan ? `${parallel && work.length ? lanes(job, ready, work.length) : ''}
        ${execution ? `<p><button type="button" class="secondary" data-task-action="select" data-id="${e(execution.taskId)}">Open lanes and integration</button></p>` : ''}<ol class="task-subtasks message-plan-items">${items.map(sub => task(job, sub, items)).join('')}</ol>${job.plan.contracts ? `<details class="message-plan-rules" data-task-details="contracts"><summary>Shared rules for every task</summary><p>${e(job.plan.contracts)}</p>${job.plan.conflicts.length ? `<p>Shared files: ${job.plan.conflicts.map(pair => `${e(pair.before)} before ${e(pair.after)}`).join(', ')}.</p>` : ''}</details>` : ''}` : '<p role="status">Planning…</p>'}</article>`;
  }
  function updateRepos() {
    const node = document.getElementById('message-plan-repo');
    if (node) node.innerHTML = repoOptions();
  }
  document.addEventListener('input', event => {
    const { messageLimit, messageCommand } = event.target.dataset || {};
    if (messageLimit) limits.set(messageLimit, Number(event.target.value));
    if (messageCommand) commands.set(messageCommand, event.target.value);
    const field = event.target.dataset?.messageField;
    if (field && Object.hasOwn(draft, field)) draft[field] = event.target.value;
  });
  document.addEventListener('toggle', event => { if (event.target.dataset?.messageMore !== undefined) more = event.target.open; }, true);
  document.addEventListener('submit', async event => {
    const form = event.target;
    if (form.id !== 'message-plan-form') return;
    event.preventDefault(); if (busy) return;
    busy = true; const button = form.querySelector('button[type=submit]'); button.setAttribute('aria-disabled', 'true'); button.textContent = 'Planning…';
    form.querySelector('.form-error').textContent = '';
    try {
      const job = await call('tasks.planMessage', { text: draft.text, repo: draft.repo, images: draft.images.split(/\r?\n/).map(line => line.trim()).filter(Boolean), checks: draft.checks });
      busy = false;
      selectJob(job);
      const composer = document.querySelector('[data-message-composer]'); if (composer) composer.open = false;
      const heading = document.getElementById('task-detail-title'); heading?.focus(); heading?.scrollIntoView({ block: 'start', behavior: 'instant' });
    } catch (error) { if (form.isConnected) form.querySelector('.form-error').textContent = error.message; else toast(error.message, true); }
    finally {
      busy = false;
      const current = document.getElementById('message-plan-submit');
      if (current) { current.setAttribute('aria-disabled', 'false'); current.textContent = 'Create plan'; }
      if (document.activeElement === document.body) (current || document.getElementById('task-detail-title'))?.focus({ preventScroll: true });
    }
  });
  /** What the owner filled in on a plan that waits for approval. */
  function approval(job) {
    const command = commands.get(job?.id), changed = command === undefined ? {} : { checks: command };
    if (job?.executionMode !== 'parallel') return changed;
    const value = limits.get(job.id) ?? job.parallelLimit ?? 6;
    if (!Number.isInteger(value) || value < 1 || value > 10) { document.getElementById('message-parallel-limit')?.focus(); throw Error('Run 1 to 10 lanes at once.'); }
    return { ...changed, parallelLimit: value };
  }
  function setApproving(id, value) {
    if (value) approving.add(id); else approving.delete(id);
    const button = document.querySelector(`[data-task-action="approveMessage"][data-id="${CSS.escape(id)}"]`);
    if (button) { button.setAttribute('aria-disabled', String(value)); button.textContent = value ? 'Approving…' : 'Approve plan'; }
  }
  return { composer, plan, place, updateRepos, approval, setApproving, isApproving: id => approving.has(id) };
}
