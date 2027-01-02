// "Continue in another agent": one press opens the chosen agent in the same folder, with this chat to read.
import { escapeHtml as escape } from '../html-escape.js';
import { accountMark } from '../account-identity.js';
import { accountAllowance, SIGN_IN } from '../account-allowance.js';
import { isLocal } from '../local-models-ui.js';
import { setBusy } from '../ui/busy.js';
import { icon } from '../ui/icons.js';

// The most left first. An account with unknown limits comes before one that needs a sign-in, a used-up one comes last.
const rank = ({ left, text }) => left ?? (text === SIGN_IN ? .25 : .5);

/** Every agent and account this chat can go on in, from the ones that can open a console here. */
export function continueChoices(session, state, choices) {
  // "Switch to" keeps the chat itself, so another account of the same agent is only offered where that is not possible.
  const switches = session.switchMethod === 'resume' && session.draftSupported === true, own = session.accountId || `${session.provider}:default`;
  const same = choice => isLocal(choice) ? isLocal(session) : !isLocal(session) && (choice.accountId || `${choice.provider}:default`) === own;
  return choices.filter(choice => !['shell', 'custom'].includes(choice.provider) && (choice.provider !== session.provider || !switches && !same(choice)))
    .map(choice => ({ ...choice, ...(isLocal(choice) ? { left: null, text: choice.detail } : accountAllowance(state, choice.provider, choice.accountId)) }))
    .sort((a, b) => rank(b) - rank(a));
}

export function continueChatDialog(session, trigger, { call, toast, choices, setUp, opened }) {
  if (document.querySelector('.continue-chat')) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'skills-picker continue-chat';
  dialog.setAttribute('aria-labelledby', 'continue-chat-title');
  const working = session.state === 'active' ? '<p class="field-hint">This console is still working. Stop it first, or both change the same files.</p>' : '';
  dialog.innerHTML = `<div class="dialog-heading"><h2 id="continue-chat-title">Continue in another agent</h2><button type="button" class="subtle" data-close>Close</button></div>
${choices.length ? `<p class="field-hint">The agent you choose reads this chat and goes on with it. This console stays open.</p>${working}
<p class="form-error" role="alert"></p><p class="sr-only" role="status"></p>
<ul class="skills-lists">${choices.map(({ provider, label, text, mark }, index) => `<li><button type="button" class="skills-row" data-choice="${index}"><span class="shell-mark">${mark ? icon(mark) : accountMark(provider)}</span><strong>${escape(label)}</strong><small>${escape(text)}</small></button></li>`).join('')}</ul>`
    : '<p class="field-hint">No other agent is installed on this PC.</p><div class="dialog-footer"><button type="button" class="primary" data-set-up>Install more agents…</button></div>'}`;
  const rows = [...dialog.querySelectorAll('[data-choice]')];
  let leave = null;
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (leave) leave();
    else if (trigger.isConnected) trigger.focus();
    else document.querySelector(`[data-console-id="${CSS.escape(session.id)}"] button`)?.focus();
  });
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  dialog.querySelector('[data-set-up]')?.addEventListener('click', () => { leave = setUp; dialog.close(); });
  async function choose(row) {
    const { provider, accountId, label } = choices[Number(row.dataset.choice)], error = dialog.querySelector('.form-error');
    const mark = row.querySelector('.shell-mark'), picture = mark.innerHTML;
    error.textContent = ''; mark.innerHTML = '<span class="spinner"></span>'; row.classList.add('opening');
    dialog.querySelector('[role=status]').textContent = `Opening ${label}…`;
    for (const other of rows) setBusy(other);
    try {
      const next = await call('session.continue', { id: session.id, launchId: session.launchId, provider, accountId });
      // Closed in the meantime: the new console stands in the grid, and the focus stays where the person is.
      if (dialog.open) { leave = () => opened(next, label); dialog.close(); }
    } catch (problem) {
      if (!dialog.open) { toast(problem.message, true); return; }
      error.textContent = problem.message; mark.innerHTML = picture; row.classList.remove('opening');
      dialog.querySelector('[role=status]').textContent = '';
      for (const other of rows) setBusy(other, false);
    }
  }
  for (const row of rows) row.onclick = () => choose(row);
  dialog.addEventListener('keydown', event => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key], index = rows.indexOf(document.activeElement);
    if (!step || index < 0) return;
    event.preventDefault(); rows[Math.max(0, Math.min(rows.length - 1, index + step))].focus();
  });
  document.body.append(dialog); dialog.showModal();
  (rows[0] || dialog.querySelector('[data-set-up]')).focus();
}
