// Usage page: one row per account with its limits.
// Status, staleness and readings come from the server's usageChecks[];
// nothing here decides whether a reading is fresh.
import { escapeHtml as escape } from '../html-escape.js';
import { accountIdentity, accountMark, remainingPercent } from '../account-identity.js';
import { quotaState } from '../quota-state.js';
import { icon } from '../ui/icons.js';
import { number, windowLabel, pageHeading, usageSpan } from '../ui/format.js';
import { limitAccountId } from '../ui/providers.js';
import { busyMarkup } from '../ui/busy.js';

const USAGE_STATUS = {
  refreshing: 'Checking', stale: 'Stale', 'sign-in': 'Sign in needed', 'missing-key': 'Add key', 'not-installed': 'Not installed',
  unsupported: 'Unsupported', limited: 'Try later', timeout: 'Timed out', unavailable: 'Unavailable',
  'not-isolated': 'Not isolated', 'no-quota': 'No quota', inactive: 'Other account open'
};
const STALE_WHY = { 'check-failed': 'The last check failed.', 'no-observation': 'No reading time.', 'reset-passed': 'A reset time has passed.', age: 'No recent check.' };
function usageStatusLabel(check) {
  if (!check) return 'Not checked';
  // A check in progress shows on the "Last refreshed" line, not as a chip.
  if (check.status === 'current' || check.status === 'refreshing') return '';
  if (check.status === 'unsupported' && check.reason === 'no-source') return 'No quota source';
  return USAGE_STATUS[check.status] || 'Not checked';
}
function readAge(at) {
  const ms = Date.now() - at;
  return ms < 60000 ? 'just now' : `${usageSpan(ms, Math.floor)} ago`;
}
// Every limit names when it resets. Without a reported time, an untouched
// window resets one full window after first use.
function usageResetText(w) {
  if (w.unlimited) return 'No limit';
  if (Number.isFinite(w.resetsAt)) return w.resetsAt > Date.now() ? `Resets in ${usageSpan(w.resetsAt - Date.now())}` : 'Reset passed, refresh needed';
  if (w.resetLabel) return w.resetLabel;
  if (Number.isFinite(w.minutes) && w.minutes > 0) return `Resets in ${usageSpan(w.minutes * 60000)}`;
  return 'Reset time unknown';
}
function usageWindowRow(w, display) {
  const left = w.unlimited ? null : remainingPercent(w.usedPercent), known = left !== null;
  const label = w.notApplicable ? 'Not applicable' : w.unlimited ? 'Unlimited' : known ? `${number(left)}% left` : 'Unknown', name = w.label || windowLabel(w.minutes);
  const credits = Number.isFinite(w.used) && Number.isFinite(w.total) ? `${w.used} of ${w.total} ${w.unit || 'credits'} used` : '';
  return `<div class="usage-window ${known && left === 0 ? 'usage-window-empty' : ''}"><div class="usage-window-name"><span>${escape(name)}</span><small class="reset">${escape([usageResetText(w), credits].filter(Boolean).join(', '))}</small></div>${w.unlimited || w.notApplicable ? '<span class="usage-window-unlimited"></span>' : `<div class="meter ${known ? left <= 10 ? 'warning' : '' : 'unknown'}" role="progressbar" aria-label="${escape(display)} ${escape(name)} remaining" ${known ? `aria-valuenow="${left}"` : ''} aria-valuetext="${escape(label)}" aria-valuemin="0" aria-valuemax="100"><span style="width:${left ?? 0}%"></span></div>`}<strong class="usage-window-value">${escape(label)}</strong></div>`;
}

export function usagePage({ getState, call, toast, providerName, renderPage, openNewAccount, openProvider }) {
  let addOpen = false;
  const $ = selector => document.querySelector(selector);

  // Named accounts can be removed (their sign-in folder is deleted). A CLI's own
  // account keeps its sign-in, so it can only be hidden from Usage.
  function accountActions(account, name, signIn) {
    const id = escape(account.id), label = escape(name), own = account.profile === true;
    // A named account has its own sign-in console. A CLI's own account signs in where it always does: in its console.
    const signInButton = !signIn ? '' : own ? `<button type="button" class="subtle" data-action="account-login" data-id="${id}" aria-label="Sign in to ${label}">Sign in</button>`
      : `<button type="button" class="subtle" data-usage-open="${escape(account.provider)}" aria-label="Open ${label} to sign in">Open to sign in</button>`;
    return `<div class="usage-row-actions">${signInButton}<button type="button" class="subtle" data-action="account-rename" data-id="${id}" data-label="${label}" aria-label="Rename ${label}">Rename</button>${own
      ? `<button type="button" class="subtle danger" data-usage-remove="${id}" aria-label="Remove ${label}">Remove</button>`
      : `<button type="button" class="subtle" data-usage-hide="${id}" aria-label="Hide ${label} from Usage">Hide</button>`}</div>`;
  }
  // After a card leaves the page, focus the same control on the next card, else the
  // previous one, else Hidden accounts or Add subscription.
  function successorFor(id) {
    const rows = [...document.querySelectorAll('.usage-row[data-usage-account-id]')].map(row => row.dataset.usageAccountId), at = rows.indexOf(id);
    return [rows[at + 1], rows[at - 1]].filter(Boolean);
  }
  async function focusAfterRemoval(id, candidates) {
    for (let i = 0; i < 40 && document.querySelector(`.usage-row[data-usage-account-id="${CSS.escape(id)}"]`); i++) await new Promise(resolve => setTimeout(resolve, 25));
    const target = candidates.map(other => document.querySelector(`.usage-row[data-usage-account-id="${CSS.escape(other)}"] [data-action="account-rename"]`)).find(Boolean)
      || $('[data-action=usage-hidden]') || $('[data-action=usage-add]');
    target?.focus({ preventScroll: true });
  }
  async function removeAccount(button) {
    const id = button.dataset.usageRemove, next = successorFor(id);
    button.setAttribute('aria-disabled', 'true');
    try { if (await call('accounts.remove', id)) { toast('Account removed.'); await focusAfterRemoval(id, next); } }
    catch (error) { toast(error.message, true); }
    finally { if (button.isConnected) { button.removeAttribute('aria-disabled'); button.focus({ preventScroll: true }); } }
  }
  async function hideAccount(button) {
    const id = button.dataset.usageHide, next = successorFor(id), state = getState();
    const hidden = new Set(state.settings.usageHidden || []), shown = new Set(state.settings.usageShown || []);
    hidden.add(id); shown.delete(id);
    try { await call('settings', { usageHidden: [...hidden], usageShown: [...shown] }); toast('Hidden from Usage. Use Hidden accounts to show it again.'); await focusAfterRemoval(id, next); }
    catch (error) { toast(error.message, true); }
  }

  function usageRow(account, check, fallback) {
    const provider = account.provider, display = providerName(provider);
    const readings = Array.isArray(check?.lastReadings) && check.lastReadings.length ? check.lastReadings : fallback;
    const windows = readings.flatMap(reading => Array.isArray(reading.windows) ? reading.windows : []);
    windows.sort((a, b) => (remainingPercent(a.usedPercent) ?? 101) - (remainingPercent(b.usedPercent) ?? 101));
    const plan = readings.find(reading => reading.plan)?.plan;
    const stale = check?.stale === true, status = usageStatusLabel(check);
    const message = check?.message || (provider === 'opencode' ? 'Add an OpenCode key in Settings to check account limits.' : 'Refresh to check account usage.');
    const shown = windows.slice(0, 4), more = windows.slice(4);
    const observedAt = check?.observedAt || readings[0]?.observedAt;
    const reason = stale ? check.failure === 'inactive' ? check.message : [STALE_WHY[check.staleReason], check.failure ? `${USAGE_STATUS[check.failure] || check.failure}.` : ''].filter(Boolean).join(' ') : '';
    const name = account.label && account.label !== display && !/^Default\s/i.test(account.label) ? account.label : display;
    // Exhausting one model pool must leave the other model pools readable.
    const spent = windows.filter(w => !w.unlimited && remainingPercent(w.usedPercent) === 0);
    const exhausted = quotaState(provider, windows).exhausted;
    const nextReset = spent.map(w => w.resetsAt).filter(at => Number.isFinite(at) && at > Date.now()).sort((a, b) => a - b)[0];
    const spentNote = exhausted ? `<div class="usage-next-reset" role="status">${nextReset ? `Next reset in: ${escape(usageSpan(nextReset - Date.now()))}` : 'Allowance used'}</div>` : '';
    return `<article class="usage-row ${stale ? 'usage-row-stale' : ''} ${exhausted ? 'usage-row-spent' : ''}" data-usage-provider="${escape(provider)}" data-usage-account-id="${escape(account.id)}" aria-label="${escape(name)}" style="--provider-accent:${accountIdentity(provider).color}">
    <div class="usage-row-id"><span class="usage-age">${check?.checking || check?.status === 'refreshing' ? 'Checking now' : observedAt ? `Last refreshed: ${escape(readAge(observedAt))}` : check?.checkedAt ? `Last checked: ${escape(readAge(check.checkedAt))}` : 'Not checked yet'}</span><div class="usage-row-name">${accountMark(provider)}<div><strong>${escape(name)}</strong>${plan ? `<span class="plan">${escape(plan)}</span>` : ''}</div></div>${status ? `<span class="usage-status" data-status="${escape(check?.status || 'unchecked')}" role="status">${escape(status)}</span>` : ''}${reason ? `<span class="usage-stale-why">${escape(reason)}</span>` : ''}${accountActions(account, name, check?.status === 'sign-in' || check?.failure === 'sign-in')}</div>
    <div class="usage-row-windows">${shown.length ? shown.map(w => usageWindowRow(w, display)).join('') : `<p class="usage-row-note">${escape(message)}</p>`}${more.length ? `<details class="usage-more" data-key="more-${escape(account.id)}"><summary>More limits (${more.length})</summary>${more.map(w => usageWindowRow(w, display)).join('')}</details>` : ''}${windows.length && check?.message && !stale ? `<p class="usage-row-note" role="status">${escape(check.message)}</p>` : ''}${spentNote}</div>
    ${provider === 'opencode' ? `<p class="section-note quota-local-usage">Used on this PC (last 7 days): ${check?.localSpending?.week ? `$${check.localSpending.week.cost.toFixed(2)}, ${number(check.localSpending.week.input)} input, ${number(check.localSpending.week.output)} output, ${number(check.localSpending.week.cacheRead)} cache read tokens` : 'Unavailable'}</p>` : ''}
  </article>`;
  }

  function render() {
    const state = getState();
    const known = new Set((state.accounts || []).map(account => account.id));
    const subscriptions = [...(state.usageAccounts || state.accounts || [])].filter(account => !state.accounts || known.has(account.id) || account.id === `${account.provider}:default`).sort((a,b) => Number(!!(b.hasUsage || state.limits.some(x => (x.accountId || x.id) === b.id))) - Number(!!(a.hasUsage || state.limits.some(x => (x.accountId || x.id) === a.id))));
    const limitOnly = state.limits.filter(entry => entry.provider !== 'opencode' && limitAccountId(entry) === `${entry.provider}:default` && !subscriptions.some(account => account.id === limitAccountId(entry))).map(entry => ({ id: limitAccountId(entry), provider: entry.provider, label: entry.name || providerName(entry.provider), hasUsage: true }));
    const hidden = new Set(state.settings.usageHidden || []), shown = new Set(state.settings.usageShown || []);
    for (const id of new Set([...hidden, ...shown])) if (![...subscriptions, ...limitOnly].some(account => account.id === id)) { const provider = id.split(':')[0]; if (id === `${provider}:default`) subscriptions.push({ id, provider, label: providerName(provider) }); }
    const listed = [...subscriptions, ...limitOnly], visible = listed.filter(account => !hidden.has(account.id) && (account.hasUsage || account.inUse || shown.has(account.id)));
    const groups = new Map(); for (const account of visible) { if (!groups.has(account.provider)) groups.set(account.provider, []); groups.get(account.provider).push(account); }
    const legacyReadings = id => state.limits.filter(x => limitAccountId(x) === id);
    const accountCards = [...groups.entries()].map(([provider, accounts]) => `<section class="usage-provider" data-key="usage-provider-${escape(provider)}" aria-labelledby="usage-provider-${escape(provider)}"><h2 id="usage-provider-${escape(provider)}" class="usage-provider-head sr-only">${accountMark(provider)}<span>${escape(providerName(provider))}</span>, <small>${accounts.length === 1 ? '1 account' : `${accounts.length} accounts`}</small></h2><div class="usage-rows">${accounts.map(account => usageRow(account, state.usageChecks?.find(item => item.accountId === account.id), legacyReadings(account.id))).join('')}</div></section>`).join('') || `<p class="section-note usage-empty">${hidden.size ? 'Every account is hidden. Use Hidden accounts to show one.' : 'No accounts to show. Add a subscription to see its limits.'}</p>`;
    const addable = listed.filter(account => !visible.includes(account));
    // Every provider is listed. Each tile says what adding it does today.
    const providerTile = provider => {
      const waiting = addable.filter(account => account.provider === provider.id);
      const agent = state.agents?.find(item => item.id === provider.id), installed = agent ? agent.installed !== false : true;
      const [attrs, note] = waiting.length ? [`data-usage-show="${escape(waiting[0].id)}"${hidden.has(waiting[0].id) ? ' data-usage-hidden-item' : ''}`, hidden.has(waiting[0].id) ? 'Show hidden account' : 'Show account']
        : provider.namedProfiles ? [`data-usage-new-account="${escape(provider.id)}"`, listed.some(account => account.provider === provider.id) ? 'Add another account' : 'Add account']
        : !installed ? ['data-page="agent-settings"', 'Install the CLI first']
        : ['disabled aria-disabled="true"', 'One account for now'];
      return `<button type="button" class="usage-choice" ${attrs}>${accountMark(provider.id)}<span><strong>${escape(provider.name)}</strong><small>${note}</small></span></button>`;
    };
    const providers = [...(state.accountProviders || [])].sort((a, b) => a.name.localeCompare(b.name));
    const addPanel = addOpen ? `<div class="usage-add" id="usage-add-panel" role="group" aria-label="Add a subscription"><div class="usage-choices">${providers.map(providerTile).join('')}</div></div>` : '';
    return pageHeading('', 'Usage', 'Each limit covers the whole account, including use outside Paddock.', `<div class="usage-heading-actions"><button class="secondary" data-action="refresh" ${busyMarkup(state.refreshing)}>${icon('refresh')}${state.refreshing ? 'Checking accounts…' : 'Refresh'}</button>${hidden.size ? `<button type="button" class="secondary" data-action="usage-hidden" aria-expanded="${addOpen}" aria-controls="usage-add-panel">Hidden accounts (${hidden.size})</button>` : ''}</div>`) +
      `<section class="surface account-switch-settings usage-subscriptions"><div class="usage-groups">${accountCards}</div><div class="usage-add-slot"><button type="button" class="usage-add-button" data-action="usage-add" aria-expanded="${addOpen}" aria-controls="usage-add-panel">${icon('plus')}Add subscription</button>${addPanel}</div></section>`;
  }

  async function showAccount(id) {
    const state = getState();
    const shown = new Set(state.settings.usageShown || []), hidden = new Set(state.settings.usageHidden || []);
    shown.add(id); hidden.delete(id);
    addOpen = false;
    await call('settings', { usageShown: [...shown], usageHidden: [...hidden] });
    void call('refresh').catch(() => {});
    toast('Added to Usage. Checking its limits.');
  }
  // Data-attribute buttons. Returns false when none matched, else true or the running promise.
  function click(button) {
    if (button.dataset.usageShow) return showAccount(button.dataset.usageShow);
    if (button.dataset.usageRemove) return button.getAttribute('aria-disabled') === 'true' ? true : removeAccount(button);
    if (button.dataset.usageHide) return hideAccount(button);
    if (button.dataset.usageOpen) return openProvider(button.dataset.usageOpen);
    if (button.dataset.usageNewAccount) { addOpen = false; openNewAccount(button.dataset.usageNewAccount); return true; }
    return false;
  }
  const actions = {
    'usage-add'() {
      addOpen = !addOpen; renderPage();
      ($('#usage-add-panel button:not([disabled])') || $('[data-action=usage-add]'))?.focus({ preventScroll: true });
      // The choices open below the last account, often under the edge of the window.
      if (addOpen) $('.usage-add-slot').scrollIntoView({ block: 'nearest' });
    },
    'usage-hidden'() { addOpen = !addOpen; renderPage(); $('[data-usage-hidden-item], [data-action=usage-hidden]')?.focus({ preventScroll: true }); }
  };
  return { render, click, actions };
}
