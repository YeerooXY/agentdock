// Settings > Agents, Delegated tasks: which account and model a task gets that an agent hands on.
// Rows a person adds or changes stay in `edited` until they are saved, so news from the app cannot drop them.
import { escapeHtml as escape } from '../html-escape.js';
import { tierOptions, excludedModelCandidates } from './routing-controls.js';
import { localAccount } from '../local-models-ui.js';

const SIZES = [['small', 'small tasks'], ['medium', 'medium tasks'], ['large', 'large tasks']];
const STEPS = [['auto', 'With a model on this PC'], ['always', 'Always'], ['never', 'Never']];
const PAYMENTS = [['', 'As reported'], ['free', 'Free'], ['included', 'Part of a plan'], ['metered', 'Per use']];
const joined = entry => entry ? `${entry.accountId} ${entry.model}` : '';
const pair = value => { const [accountId, model] = (value || '').split(/\s+/); return accountId && model ? { accountId, model } : null; };
const upper = text => text[0].toUpperCase() + text.slice(1);

export function delegatedTasks({ getState, call, toast, providerName, renderPage, submitForm }) {
  let edited = {};
  const routing = () => getState().settings.routing;
  const rows = size => edited[size] || (routing()[size] || []).map(joined);
  const form = () => document.querySelector('#routing-form');

  function accountName(id) {
    const account = [...localAccount(getState()), ...(getState().accounts || [])].find(item => item.id === id);
    if (!account) return id.includes(':') ? providerName(id.split(':')[0]) : 'Removed account';
    return account.profile ? `${account.label}, ${providerName(account.provider)}` : account.label;
  }
  const options = (items, value) => items.map(([id, label]) => `<option value="${escape(id)}" ${id === value ? 'selected' : ''}>${escape(label)}</option>`).join('');
  function modelOptions(accounts, value, none, stored = []) {
    const known = tierOptions(accounts, [...stored, pair(value)].filter(Boolean), accountName);
    return options([['', none], ...known.map(item => [item.value, item.label])], value);
  }
  const toggle = (name, on, title, hint = '') => `<label class="check-row"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}><span><strong>${title}</strong>${hint ? `<small>${hint}</small>` : ''}</span></label>`;

  function sizeList([size, label], accounts) {
    const stored = routing()[size] || [];
    return `<fieldset class="routing-size" data-size="${size}"><legend>${upper(label)}</legend>${rows(size).map((value, index) => `<div class="routing-row"><select name="${size}-entry" aria-label="Account ${index + 1} for ${label}">${modelOptions(accounts, value, 'Choose an account and model', stored)}</select><button type="button" class="subtle" data-task-account-remove="${size}" data-index="${index}" aria-label="Remove account ${index + 1} from ${label}">Remove</button></div>`).join('')}<button type="button" class="subtle" data-task-account-add="${size}">Add an account for ${label}</button></fieldset>`;
  }
  function payments(state) {
    const set = routing().accountFunding || {}, ids = [...new Set([...(state.accounts || []).map(account => account.id), ...Object.keys(set)])];
    const plan = id => (state.usageChecks || []).find(check => check.accountId === id)?.lastReadings?.find(reading => reading.plan)?.plan;
    return ids.map(id => {
      const choices = [['', plan(id) ? `As reported, ${plan(id)}` : 'As reported'], ...PAYMENTS.slice(1), ...(set[id] === 'unknown' ? [['unknown', 'Unknown']] : [])];
      return `<label class="setting-row"><span>${escape(accountName(id))}</span><select name="payment" data-account-id="${escape(id)}">${options(choices, set[id] || '')}</select></label>`;
    }).join('');
  }
  function section() {
    const state = getState(), rules = routing();
    if (!rules) return '';
    if (!form()) edited = {};
    const accounts = [...localAccount(state), ...(state.accounts || [])], excluded = new Set(rules.excludedModels || []);
    const models = excludedModelCandidates(state.accounts).sort((a, b) => a.localeCompare(b)), paid = payments(state);
    return `<section class="surface delegation-settings"><h2>Delegated tasks</h2><p>When an agent hands on a task, Paddock gives it to a connected account that fits its size and has the most left.</p><form id="routing-form">
      <div class="routing-pair"><label>Plans are written by<select name="dispatcher">${modelOptions(state.accounts, joined(state.settings.dispatcher), 'The console’s account')}</select></label><label>Work is reviewed by<select name="reviewer">${modelOptions(accounts, joined(rules.defaultReviewer), 'Any fitting account')}</select></label></div>
      <div class="routing-steps"><label>Write plans in small steps<select name="planSteps" aria-describedby="plan-steps-hint">${options(STEPS, state.settings.planSteps || 'auto')}</select></label><p id="plan-steps-hint" class="field-hint">Each small task then names its files and what to change in them, so a small model can do it. The planner reads the code first, which takes longer and uses more of its account.</p></div>
      <div>${toggle('autoApproveSmallPlans', state.settings.autoApproveSmallPlans, 'Start small plans without approval', 'One or two small tasks that run in order. Every other plan waits for you.')}
      ${toggle('preferFree', rules.preferFree !== false, 'Use free allowances first for small tasks')}
      ${toggle('claudeReviewsOnly', rules.claudeReviewsOnly, 'Use Claude Code only for reviews')}
      ${toggle('discoverAccounts', rules.discoverAccounts, 'Use every connected account', 'When this is off, only the accounts you list below get tasks.')}</div>
      <div><h3>Fixed accounts and models</h3><p class="field-hint">An account in these lists uses the model you choose. For any other account Paddock picks a model that fits the task.</p></div>
      ${SIZES.map(size => sizeList(size, accounts)).join('')}
      ${paid ? `<div class="routing-payments"><h3>How each account is paid</h3><p class="field-hint">An account that is paid per use gets a task only when you choose it. A free one gets small tasks.</p>${paid}</div>` : ''}
      ${models.length ? `<fieldset class="routing-models"><legend>Models that get no tasks</legend>${models.map(id => `<label><input type="checkbox" name="excludedModel" value="${escape(id)}" ${excluded.has(id) ? 'checked' : ''}><span>${escape(id)}</span></label>`).join('')}</fieldset>` : ''}
      <p class="form-error" role="alert"></p><button type="submit" class="primary">Save task settings</button></form></section>`;
  }

  async function save(target, data) {
    await submitForm(target, async () => {
      target.querySelector('.form-error').textContent = '';
      const rules = routing(), shown = [...target.querySelectorAll('[name=excludedModel]')];
      const entries = size => [...target.querySelectorAll(`[name="${size}-entry"]`)].map(select => pair(select.value)).filter(Boolean);
      await call('settings', { dispatcher: pair(data.dispatcher), autoApproveSmallPlans: !!data.autoApproveSmallPlans, planSteps: data.planSteps, routing: {
        discoverAccounts: !!data.discoverAccounts, preferFree: !!data.preferFree, claudeReviewsOnly: !!data.claudeReviewsOnly, localTasks: rules.localTasks,
        small: entries('small'), medium: entries('medium'), large: entries('large'), defaultReviewer: pair(data.reviewer),
        accountFunding: Object.fromEntries([...target.querySelectorAll('[name=payment]')].filter(select => select.value).map(select => [select.dataset.accountId, select.value])),
        // A model no account offers now is not listed. Its choice stays.
        excludedModels: [...shown.filter(box => box.checked).map(box => box.value), ...(rules.excludedModels || []).filter(id => !shown.some(box => box.value === id))]
      } });
      edited = {};
      toast('Task settings saved.');
    });
  }

  document.addEventListener('change', event => {
    const list = event.target.closest?.('#routing-form [data-size]');
    if (!list) return;
    edited[list.dataset.size] = [...list.querySelectorAll('select')].map(select => select.value);
    renderPage();
  });
  // Returns false when the button is not one of these.
  function click(button) {
    const { taskAccountAdd: add, taskAccountRemove: remove } = button.dataset, size = add || remove;
    if (!size) return false;
    const index = add ? rows(size).length : Number(button.dataset.index);
    edited[size] = add ? [...rows(size), ''] : rows(size).toSpliced(index, 1);
    renderPage();
    const list = form().querySelector(`[data-size="${size}"]`), selects = list.querySelectorAll('select');
    (selects[Math.min(index, selects.length - 1)] || list.querySelector('[data-task-account-add]')).focus({ preventScroll: true });
    return true;
  }
  return { section, submits: { 'routing-form': save }, click };
}
