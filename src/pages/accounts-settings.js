// Settings, Accounts: the accounts of the installed agents, and the extra ones.
// Keeps the add-account draft and the rename dialog state across rerenders.
import { escapeHtml as escape } from '../html-escape.js';
import { accountMark } from '../account-identity.js';
import { busyMarkup } from '../ui/busy.js';
import { pageHeading } from '../ui/format.js';

export function accountSettings({ getState, call, toast, providerName, getPage, renderPage, navigate, openConsole, reducedMotion, submitForm }) {
  const $ = selector => document.querySelector(selector);
  let draft = { provider: '', label: '', error: '' }, busy = false, created = null;
  let renameOpener = null, renameBusy = false;
  const profileProviders = () => getState().accountProviders || [];
  const profileProvider = provider => profileProviders().find(item => item.id === provider);
  const installed = id => !!getState().agents?.find(agent => agent.id === id)?.installed;
  /** The agents that keep a second account apart, and the one that the form shows. */
  const addable = () => profileProviders().filter(provider => provider.namedProfiles);
  const chosen = () => created?.provider || draft.provider || addable().find(provider => installed(provider.id))?.id || '';

  const isHidden = id => (getState().settings?.usageHidden || []).includes(id);
  /** The accounts of the installed agents and the extra ones, in the order of the agents. */
  function listed() {
    return (getState().accounts || []).filter(account => account.profile || installed(account.provider));
  }
  function accountRow(account) {
    const id = escape(account.id), own = !account.profile, agent = providerName(account.provider), renamed = !own || !/^Default\s/i.test(account.label), name = renamed ? account.label : agent;
    const needsSignIn = own ? getState().usageChecks?.find(check => check.accountId === account.id)?.status === 'sign-in' : !account.loginCompletedAt;
    const note = [name === agent ? '' : agent, needsSignIn ? 'sign-in needed' : own ? '' : 'signed in'].filter(Boolean).join(', ');
    const button = (action, label, kind = '') => `<button type="button" class="subtle${kind}" data-action="${action}" data-id="${id}" data-label="${escape(name)}" aria-label="${label} ${escape(name)}">${label}</button>`;
    // An agent asks for the sign-in of its own account in a console.
    const signInButton = own ? needsSignIn ? `<button type="button" class="subtle" data-usage-open="${escape(account.provider)}" aria-label="Open ${escape(name)} to sign in">Open to sign in</button>` : ''
      : `<button type="button" class="subtle" data-action="account-login" data-id="${id}" aria-label="${needsSignIn ? 'Sign in to' : 'Sign in again to'} ${escape(name)}" ${profileProvider(account.provider)?.namedProfiles ? '' : 'disabled'}>${needsSignIn ? 'Sign in' : 'Sign in again'}</button>`;
    return `<article class="account-profile-row" data-key="account ${id}"><div>${accountMark(account.provider)}<span><strong>${escape(name)}</strong>${note ? `<small>${escape(note)}</small>` : ''}</span></div><span>${
      isHidden(account.id) ? button('account-show', 'Show') : signInButton + button('account-rename', 'Rename') + (own ? button('account-hide', 'Hide') : button('account-remove', 'Remove', ' danger'))}</span></article>`;
  }
  function accountsPage() {
    const all = listed(), shown = all.filter(account => !isHidden(account.id)), hidden = all.filter(account => isHidden(account.id));
    const hint = created ? 'This account is saved. Retry sign-in to open its console.' : !chosen() ? 'Install one of these agents first.' : profileProvider(chosen())?.loginInstruction;
    return pageHeading('', 'Accounts', '') + `<section class="surface account-switch-panel">${shown.length ? `<div class="account-profile-list">${shown.map(accountRow).join('')}</div>` : `<p class="section-note">${hidden.length ? 'Every account is hidden.' : 'Install an agent first, or add an account.'}</p>`}${
      hidden.length ? `<details class="account-hidden" data-key="hidden-accounts"><summary>Hidden accounts (${hidden.length})</summary><p class="section-note">Usage leaves them out. New console offers one only while its agent has no other.</p><div class="account-profile-list">${hidden.map(accountRow).join('')}</div></details>` : ''}</section>
      <section class="surface account-switch-panel"><h2>Add an account</h2><form id="account-profile-form" class="account-profile-form"><label>Agent<select name="provider" ${created ? 'disabled' : ''}>${addable().map(({ id, name }) => `<option value="${escape(id)}" ${chosen() === id ? 'selected' : ''} ${installed(id) ? '' : 'disabled'}>${escape(name)}${installed(id) ? '' : ' (not installed)'}</option>`).join('')}</select></label><label>Account name<input name="label" required maxlength="64" autocomplete="off" value="${escape(draft.label)}" ${created ? 'disabled' : ''}></label><button class="primary" type="submit" ${chosen() ? busyMarkup(busy) : 'disabled'}>${created ? 'Retry sign-in' : 'Add account'}</button>${hint ? `<p class="field-hint">${escape(hint)}</p>` : ''}<p class="form-error" role="alert">${escape(draft.error)}</p></form><p class="section-note">Check that your provider’s terms allow a second account.</p></section>`;
  }
  async function setHidden(id, hide) {
    const settings = getState().settings, hidden = new Set(settings.usageHidden || []), shown = new Set(settings.usageShown || []);
    if (hide) { hidden.add(id); shown.delete(id); } else { hidden.delete(id); shown.add(id); }
    await call('settings', { usageHidden: [...hidden], usageShown: [...shown] });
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

  async function signIn(id) { await openConsole((await call('accounts.login', { id })).id); }
  const submits = {
    async 'account-profile-form'(form, data) {
      if (busy) return;
      busy = true;
      draft = { provider: data.provider || created?.provider || '', label: data.label ?? created?.label ?? '', error: '' };
      await submitForm(form, async () => {
        form.querySelector('.form-error').textContent = '';
        if (!created) {
          const account = await call('accounts.create', { provider: data.provider, label: data.label });
          created = { id: account.id, provider: data.provider, label: data.label };
        }
        const session = await call('accounts.login', { id: created.id });
        created = null;
        draft = { provider: '', label: '', error: '' };
        if (form.isConnected) form.elements.label.value = '';
        toast('Account added. Sign in here.');
        await openConsole(session.id);
      }, {
        onError: error => { draft.error = error.message; },
        onDone: () => {
          const restoreFocus = document.activeElement === document.body || form.contains(document.activeElement);
          busy = false;
          if (getPage() !== 'account-settings') return;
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
    async 'account-login'(button) { await signIn(button.dataset.id); },
    async 'account-remove'(button) {
      if (button.getAttribute('aria-disabled') === 'true') return;
      button.setAttribute('aria-disabled', 'true');
      try { if (await call('accounts.remove', button.dataset.id)) toast('Account removed.'); }
      catch (error) { toast(error.message, true); }
      finally { if (button.isConnected) { button.removeAttribute('aria-disabled'); button.focus({ preventScroll: true }); } }
    },
    async 'account-hide'({ dataset: { id, label } }) { await setHidden(id, true); toast(`${label} is hidden.`); },
    async 'account-show'({ dataset: { id, label } }) { await setHidden(id, false); toast(`${label} is shown again.`); },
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
  /** Says that a sign-in worked. It happens in the browser, so the message waits until the person is back. */
  function receive(before, next) {
    for (const account of next.accounts || []) {
      const known = before?.accounts?.find(item => item.id === account.id);
      if (!known || !account.loginCompletedAt || account.loginCompletedAt === known.loginCompletedAt) continue;
      const show = () => toast(`${account.label} is signed in.`);
      if (document.hasFocus()) show(); else addEventListener('focus', show, { once: true });
    }
  }
  // Opens the add-account form for a provider, from Usage.
  function openNewAccount(provider) {
    draft.provider = provider; navigate('account-settings');
    const select = $('#account-profile-form [name=provider]'); if (select && !select.disabled) select.value = provider;
    const form = $('#account-profile-form'); form?.scrollIntoView({ block: 'center', behavior: reducedMotion.matches ? 'auto' : 'smooth' }); form?.elements.label.focus({ preventScroll: true });
  }
  return { render: accountsPage, submits, actions, openNewAccount, setHidden, receive };
}
