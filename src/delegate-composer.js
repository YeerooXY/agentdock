// Plan mode: a field under an owner console, opened from a header button. Enter sends the message to
// the configured dispatcher, which splits it into worker tasks; the owner approves the plan here.
// The field keeps its node, draft and plan status through output and status re-renders.
export function delegateComposer({ call, toast, openTask, icon = () => '' }) {
  const drafts = new Map(), attachments = new Map(), plans = new Map(), forms = new Map(), open = new Set();
  let nextId = 0;
  const work = job => (job.plan?.subtasks || []).filter(sub => sub.kind !== 'question');
  const tasks = count => `${count} ${count === 1 ? 'task' : 'tasks'}`;
  // "3 tasks, 2 on this PC"
  const amount = job => { const all = work(job), here = all.filter(sub => sub.implementer?.accountId === 'opencode:strata').length; return tasks(all.length) + (!here ? '' : here === all.length ? ' on this PC' : `, ${here} on this PC`); };

  function show(key) {
    const form = forms.get(key); if (!form?.isConnected) return;
    const plan = plans.get(key), actions = form.querySelector('.delegate-actions');
    form.querySelector('[role="status"]').textContent = plan?.status || '';
    const ready = plan?.job?.state === 'plan-ready' && !plan.approving;
    if (actions.hidden === ready) {
      const hadFocus = actions.contains(document.activeElement);
      actions.hidden = !ready;
      // Approve and Review leave when the plan is handled; focus returns to the field.
      if (hadFocus && !ready) form.querySelector('textarea').focus({ preventScroll: true });
    }
    form.querySelector('textarea').disabled = !!plan?.busy;
    const images = attachments.get(key) || [];
    const attach = form.querySelector('[data-delegate="attach"]'), remove = form.querySelector('[data-delegate="remove-images"]');
    attach.setAttribute('aria-disabled', String(!!plan?.busy || !!form.attaching || images.length >= 10));
    if (!images.length && document.activeElement === remove) attach.focus({ preventScroll: true });
    remove.hidden = !images.length;
    remove.textContent = images.length === 1 ? 'Remove screenshot' : `Remove ${images.length} screenshots`;
    // A waiting plan stays visible on the header button while the field is closed.
    form.toggle?.classList.toggle('has-plan', !!plan?.busy || ready);
  }

  function set(key, value) { plans.set(key, { ...plans.get(key), ...value }); show(key); }

  async function send(key, session, text) {
    set(key, { busy: true, job: null, status: 'Planning…' });
    const images = attachments.get(key);
    try {
      const job = await call('tasks.planMessage', { text, repo: session.cwd, executionMode: 'serial',
        ...(session.accountId ? { accountId: session.accountId } : {}), ...(images?.length ? { images } : {}) });
      if (job.autoApproved) set(key, { busy: false, job, status: `Started automatically: ${amount(job)}.` });
      else if (job.state === 'plan-ready') set(key, { busy: false, job, status: job.error || (work(job).length ? `Plan ready: ${amount(job)}.` : 'Answered. Review the plan for the reply.') });
      else set(key, { busy: false, job, status: job.error || 'Planning stopped.' });
      const form = forms.get(key), input = form?.querySelector('textarea');
      // A failed plan keeps the message so the owner can retry.
      if (job.state === 'plan-ready' || job.autoApproved) {
        attachments.delete(key); show(key);
        if (input?.value.trim() === text) { input.value = ''; drafts.delete(key); fit(input); }
      }
    } catch (error) { set(key, { busy: false, status: error.message }); }
    finally {
      const form = forms.get(key);
      if (form?.isConnected && !form.hidden && document.activeElement === document.body) form.querySelector('textarea').focus({ preventScroll: true });
    }
  }

  async function attachImage(form, key, clipboard = false) {
    const images = attachments.get(key) || [], id = form.session.id;
    if (form.attaching || plans.get(key)?.busy || images.length >= 10) return;
    form.attaching = true; show(key);
    try {
      const image = await call('screenshot.attach', { id, clipboard });
      if (!form.isConnected || form.session.id !== id) return;
      if (!images.includes(image)) attachments.set(key, [...images, image]);
      set(key, { status: `${attachments.get(key).length} ${attachments.get(key).length === 1 ? 'screenshot' : 'screenshots'} attached.` });
    } catch (error) { set(key, { status: error.message }); }
    finally { form.attaching = false; show(key); }
  }

  async function approve(key) {
    const job = plans.get(key)?.job; if (!job) return;
    set(key, { approving: true, status: 'Approving…' });
    try {
      await call('tasks.approveMessage', { id: job.id });
      set(key, { approving: false, job: { ...job, state: 'approved' }, status: `Approved. ${tasks(work(job).length)} queued.` });
    } catch (error) { set(key, { approving: false, status: '' }); toast(error.message, true); }
  }

  function fit(input) { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 140) + 'px'; }

  function setOpen(key, value, { focus = true } = {}) {
    const form = forms.get(key); if (!form) return;
    if (value) open.add(key); else open.delete(key);
    const wasInside = form.contains(document.activeElement);
    form.hidden = !value;
    form.toggle.setAttribute('aria-pressed', String(value));
    if (value && focus) form.querySelector('textarea').focus({ preventScroll: true });
    if (!value && wasInside) form.toggle.focus({ preventScroll: true });
  }

  function remove(card) {
    const form = card.querySelector('[data-delegate-composer]'), toggle = card.querySelector('[data-delegate-toggle]');
    const hadFocus = form?.contains(document.activeElement) || toggle === document.activeElement;
    form?.remove(); toggle?.remove();
    if (hadFocus) card.querySelector('.console-grip')?.focus({ preventScroll: true });
  }

  function build(card, session, key) {
    const toggle = document.createElement('button');
    toggle.type = 'button'; toggle.className = 'icon-button delegate-toggle'; toggle.dataset.delegateToggle = key;
    toggle.title = 'Plan mode'; toggle.setAttribute('aria-pressed', 'false');
    toggle.innerHTML = icon('list');
    const form = document.createElement('form');
    form.dataset.delegateComposer = key; form.className = 'delegate-composer'; form.hidden = true; form.id = `delegate-composer-${++nextId}`;
    toggle.setAttribute('aria-controls', form.id);
    form.innerHTML = `<textarea rows="1" maxlength="16000" title="Enter sends, Shift+Enter adds a line" placeholder="Plan a longer task"></textarea>
      <div class="delegate-footer"><span role="status" aria-live="polite"></span><span class="delegate-actions" hidden><button type="button" class="primary" data-delegate="approve">Approve</button><button type="button" class="secondary" data-delegate="review">Review plan</button></span>
      <button type="button" class="secondary" data-delegate="attach">Attach latest screenshot</button><button type="button" class="secondary" data-delegate="remove-images" hidden>Remove screenshots</button></div>`;
    form.toggle = toggle;
    const input = form.querySelector('textarea'); input.value = drafts.get(key) || '';
    input.addEventListener('input', () => { drafts.set(key, input.value); fit(input); });
    input.addEventListener('paste', event => {
      if (!Array.from(event.clipboardData?.items || []).some(item => item.type.startsWith('image/'))) return;
      event.preventDefault(); attachImage(form, key, true);
    });
    form.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); setOpen(key, false); return; }
      if (event.target !== input || event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
      event.preventDefault(); form.requestSubmit();
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text || form.attaching || plans.get(key)?.busy) return;
      send(key, form.session, text);
    });
    form.addEventListener('click', event => {
      const action = event.target.closest('[data-delegate]')?.dataset.delegate;
      if (action === 'approve') approve(key);
      if (action === 'review' && plans.get(key)?.job) openTask(plans.get(key).job);
      if (action === 'attach') attachImage(form, key);
      if (action === 'remove-images' && !form.attaching && !plans.get(key)?.busy) {
        attachments.delete(key); set(key, { status: '' });
      }
    });
    toggle.addEventListener('click', () => setOpen(key, form.hidden));
    const header = card.querySelector('.console-panel-header'), anchor = header?.querySelector('[data-action="toggle-console"]');
    if (anchor) anchor.before(toggle); else header?.append(toggle);
    card.querySelector('.console-panel-body').after(form);
    forms.set(key, form);
    if (input.value) fit(input);
    return form;
  }

  function sync(card, session) {
    // Worker consoles have their own composer; review panels and closed consoles get none.
    if (session.taskId || session.kind === 'review' || !session.alive || !session.cwd || session.remote || session.remoteHostId) { remove(card); return; }
    const key = session.consoleKey || session.id;
    let form = card.querySelector('[data-delegate-composer]');
    if (form && form.dataset.delegateComposer !== key) { remove(card); form = null; }
    if (!form || !card.querySelector('[data-delegate-toggle]')) { remove(card); form = build(card, session, key); setOpen(key, open.has(key), { focus: false }); }
    form.session = session;
    // A console can get another name while it is open.
    const name = session.name || 'this console';
    form.toggle.setAttribute('aria-label', `Plan mode for ${name}`);
    form.querySelector('textarea').setAttribute('aria-label', `Plan a longer task from ${name}`);
    show(key);
  }
  return { sync };
}
