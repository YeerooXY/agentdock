// Settings > Agents: additional accounts.
// Keeps the add-account draft and the rename dialog state across rerenders.
import { escapeHtml as escape } from '../html-escape.js';
import { accountMark } from '../account-identity.js';
import { busyMarkup } from '../ui/busy.js';

export function accountSettings({ getState, call, toast, providerName, getPage, renderPage, navigate, reducedMotion, submitForm }) {
  const $ = selector => document.querySelector(selector);
  let draft = { provider: 'codex', label: '', error: '' }, busy = false, created = null;
  let renameOpener = null, renameBusy = false;
  const profileProviders = () => getState().accountProviders || [];
  const profileProvider = provider => profileProviders().find(item => item.id === provider);

  function accountsSection() {
    const profileCards = (getState().accounts || []).filter(account => account.profile).map(account => `<article class="account-profile-row"><div>${accountMark(account.provider)}<span><strong>${escape(account.label)}</strong><small>${providerName(account.provider)}, ${account.loginCompletedAt ? 'signed in' : 'sign-in needed'}</small></span></div><span><button class="subtle" data-action="account-login" data-id="${escape(account.id)}" ${profileProvider(account.provider)?.namedProfiles ? '' : 'disabled'}>${account.loginCompletedAt ? 'Sign in again' : 'Sign in'}</button><button class="subtle" data-action="account-rename" data-id="${escape(account.id)}" data-label="${escape(account.label)}">Rename</button><button class="subtle danger" data-action="account-remove" data-id="${escape(account.id)}" aria-label="Remove ${escape(account.label)}">Remove</button></span></article>`).join('');
    return `<section class="surface account-switch-panel"><div class="section-label"><h2>Extra accounts</h2></div>${profileCards ? `<div class="account-profile-list">${profileCards}</div>` : ''}<form id="account-profile-form" class="account-profile-form"><label>Provider<select name="provider" ${created ? 'disabled' : ''}>${profileProviders().map(provider => `<option value="${escape(provider.id)}" ${draft.provider === provider.id ? 'selected' : ''} ${provider.namedProfiles ? '' : 'disabled'}>${escape(provider.name)}${provider.namedProfiles ? '' : ' (separate accounts unavailable)'}</option>`).join('')}</select></label><label>Account name<input name="label" required maxlength="64" autocomplete="off" value="${escape(draft.label)}" ${created ? 'disabled' : ''}></label><button class="secondary" type="submit" ${profileProvider(draft.provider)?.namedProfiles ? busyMarkup(busy) : 'disabled'}>${created ? 'Retry sign-in' : 'Add account'}</button>${profileProvider(draft.provider)?.loginInstruction ? `<p class="field-hint">${escape(profileProvider(draft.provider).loginInstruction)}</p>` : ''}${created ? '<p class="field-hint">This account is saved. Retry sign-in to open its console.</p>' : ''}<p class="form-error" role="alert">${escape(draft.error)}</p></form><p class="section-note">Check that your provider’s terms allow a second account.</p></section>`;
  }
  $('#account-rename-dialog').addEventListener('close', () => {
    const dialog = $('#account-rename-dialog'), active = document.activeElement;
    const id = $('#account-rename-form').dataset.id;
    const fallback = id ? document.querySelector(`[data-action="account-rename"][data-id="${CSS.escape(id)}"]`) : null;
    const target = renameOpener?.isConnected ? renameOpener : fallback;
    const focusReturned = active === renameOpener || active === fallback;
    const focusVacant = active === dialog || dialog.contains(active) || active === document.body || active === document.documentElement;
    if (focusReturned || focusVacant) target?.focus({ preventScroll: true });
    renameOpener = null;
  });
  document.addEventListener('input', event => {
    const input = event.target;
    if (input.form?.id === 'account-profile-form' && input.name === 'label') { draft.label = input.value; draft.error = ''; }
    if (input.form?.id === 'account-rename-form') input.form.querySelector('.form-error').textContent = '';
  });
  document.addEventListener('change', event => {
    const input = event.target;
    if (input.form?.id === 'account-profile-form' && input.name === 'provider') { draft.provider = input.value; draft.error = ''; renderPage(); }
  });

  const submits = {
    async 'account-profile-form'(form, data) {
      if (busy) return;
      busy = true;
      draft = { provider: data.provider || created?.provider || 'codex', label: data.label ?? created?.label ?? '', error: '' };
      await submitForm(form, async () => {
        form.querySelector('.form-error').textContent = '';
        if (!created) {
          const account = await call('accounts.create', { provider: data.provider, label: data.label });
          created = { id: account.id, provider: data.provider, label: data.label };
        }
        await call('accounts.login', { id: created.id });
        created = null;
        draft = { provider: 'codex', label: '', error: '' };
        if (form.isConnected) { form.elements.provider.value = 'codex'; form.elements.label.value = ''; }
        toast('Account added. Sign in from the new console.');
      }, {
        onError: error => { draft.error = error.message; },
        onDone: () => {
          const restoreFocus = document.activeElement === document.body || form.contains(document.activeElement);
          busy = false;
          if (getPage() !== 'agent-settings') return;
          renderPage();
          if (restoreFocus && document.activeElement === document.body) {
            const next = $('#account-profile-form');
            // A saved account disables the provider and name fields; the retry button is the next control.
            (created ? next?.querySelector('[type="submit"]') : next?.elements.provider)?.focus({ preventScroll: true });
          }
        }
      });
    },
    async 'account-rename-form'(form, data) {
      if (renameBusy) return;
      renameBusy = true;
      await submitForm(form, async () => {
        await call('accounts.rename', { id: form.dataset.id, label: data.label });
        $('#account-rename-dialog').close();
        toast('Account name updated.');
        const renamed = document.querySelector(`[data-action="account-rename"][data-id="${CSS.escape(form.dataset.id)}"]`);
        if (renamed) renamed.focus({ preventScroll: true });
        else if (renameOpener?.isConnected) renameOpener.focus({ preventScroll: true });
        renameOpener = null;
      }, {
        onError: error => { form.querySelector('.form-error').textContent = error.message; },
        onDone: () => { renameBusy = false; }
      });
    }
  };
  const actions = {
    async 'account-login'(button) { await call('accounts.login', { id: button.dataset.id }); toast('Sign-in console opened.'); },
    async 'account-remove'(button) {
      try { if (await call('accounts.remove', button.dataset.id)) toast('Account removed.'); }
      catch (error) { toast(error.message, true); }
    },
    'account-rename'(button) {
      renameOpener = button;
      const form = $('#account-rename-form');
      form.dataset.id = button.dataset.id;
      form.elements.label.value = button.dataset.label || '';
      form.querySelector('.form-error').textContent = '';
      $('#account-rename-dialog').showModal();
      form.elements.label.focus(); form.elements.label.select();
    },
    'cancel-account-rename'() { $('#account-rename-dialog').close(); }
  };
  // Opens the add-account form for a provider, from Usage.
  function openNewAccount(provider) {
    draft.provider = provider; navigate('agent-settings');
    const select = $('#account-profile-form [name=provider]'); if (select && !select.disabled) select.value = provider;
    const form = $('#account-profile-form'); form?.scrollIntoView({ block: 'center', behavior: reducedMotion.matches ? 'auto' : 'smooth' }); form?.elements.label.focus({ preventScroll: true });
  }
  return { render: accountsSection, submits, actions, openNewAccount };
}
