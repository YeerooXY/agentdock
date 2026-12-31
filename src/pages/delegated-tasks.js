// Settings > Tasks: reviews between agents, and which account and model a task gets that an agent hands on.
// Rows a person adds or changes stay in `edited` until they are saved, so news from the app cannot drop them.
import { escapeHtml as escape } from '../html-escape.js';
import { tierOptions, excludedModelCandidates } from './routing-controls.js';
import { localAccount } from '../local-models-ui.js';
import { setBusy } from '../ui/busy.js';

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
  // Cross-agent reviews: optional, off by default, limited to the user's own sign-ins.
  function reviews() {
    const state = getState();
    const on = state.settings.delegationEnabled === true, allowed = state.settings.delegationProviders || ['claude', 'codex', 'kiro', 'antigravity', 'copilot', 'grok'];
    const states = { running: 'Reviewing', done: 'Done', failed: 'Failed', stopped: 'Stopped' };
    const rows = (state.delegations || []).filter((job, index) => job.state === 'running' || index < 6).map(job => `<div class="delegation-row"><span><strong>${escape(job.reviewer.label)}</strong>, ${states[job.state] || escape(job.state)}${job.verdict ? ', ' + (job.verdict === 'approve' ? 'Approved' : job.verdict === 'changes-requested' ? 'Changes requested' : 'No clear verdict') : ''}${job.noFreeSlot ? ', No free slot' : ''}<small>For ${escape(job.consoleName || 'a console')}. ${escape(job.error || job.why)}</small></span>${job.state === 'running' ? `<button class="secondary" data-delegation-stop="${escape(job.id)}">Stop</button>` : ''}</div>`).join('');
    return `<section class="surface delegation-settings"><h2>Cross-agent reviews</h2><label class="check-row"><input type="checkbox" data-setting="delegationEnabled" ${on ? 'checked' : ''}><span><strong>Agents can ask each other for a review</strong><small>The reviewer only reads. The changed code goes to its provider.</small></span></label>${on ? `<label class="check-row"><input type="checkbox" data-setting="delegationPanels" ${state.settings.delegationPanels !== false ? 'checked' : ''}><span><strong>Show reviews in the console grid</strong></span></label><fieldset class="delegation-reviewers"><legend>Reviewers</legend>${[['claude', 'Claude Code'], ['codex', 'Codex'], ['kiro', 'Kiro'], ['antigravity', 'Antigravity'], ['copilot', 'GitHub Copilot'], ['grok', 'Grok Build']].map(([id, name]) => `<label class="check-row"><input type="checkbox" data-delegation-provider="${id}" ${allowed.includes(id) ? 'checked' : ''}>${name}</label>`).join('')}</fieldset>` : ''}${rows ? `<div class="delegation-list">${rows}</div>` : ''}</section>`;
  }
  function section() {
    const state = getState(), rules = routing();
    if (!rules) return '';
    if (!form()) edited = {};
    const accounts = [...localAccount(state), ...(state.accounts || [])], excluded = new Set(rules.excludedModels || []);
    const models = excludedModelCandidates(state.accounts).sort((a, b) => a.localeCompare(b)), paid = payments(state);
    return `<section class="surface delegation-settings"><h2>Delegated tasks</h2><p>A task goes to a connected account that fits its size and has the most left.</p><form id="routing-form">
      <div class="routing-pair"><label>Plans are written by<select name="dispatcher">${modelOptions(state.accounts, joined(state.settings.dispatcher), 'The console’s account')}</select></label><label>Work is reviewed by<select name="reviewer">${modelOptions(accounts, joined(rules.defaultReviewer), 'Any fitting account')}</select></label></div>
      <div class="routing-steps"><label>Write plans in small steps<select name="planSteps" aria-describedby="plan-steps-hint">${options(STEPS, state.settings.planSteps || 'auto')}</select></label><p id="plan-steps-hint" class="field-hint">A small model can then do the work. Planning takes longer and uses more of the planner’s account.</p></div>
      <div>${toggle('preferFree', rules.preferFree !== false, 'Use free allowances first for small tasks')}
      ${toggle('claudeReviewsOnly', rules.claudeReviewsOnly, 'Use Claude Code only for reviews')}
      ${toggle('discoverAccounts', rules.discoverAccounts, 'Use every connected account', 'When off, only the accounts listed below get tasks.')}</div>
      <div><h3>Fixed accounts and models</h3><p class="field-hint">For any other account Paddock picks a model that fits the task.</p></div>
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
      await call('settings', { dispatcher: pair(data.dispatcher), planSteps: data.planSteps, routing: {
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

  document.addEventListener('change', async event => {
    const input = event.target, list = input.closest?.('#routing-form [data-size]');
    if (list) {
      edited[list.dataset.size] = [...list.querySelectorAll('select')].map(select => select.value);
      renderPage();
    } else if (input.dataset.delegationProvider) {
      const chosen = [...document.querySelectorAll('[data-delegation-provider]')].filter(x => x.checked).map(x => x.dataset.delegationProvider);
      try { await call('settings', { delegationProviders: chosen }); } catch (error) { input.checked = !input.checked; toast(error.message, true); }
    }
  });
  // Returns false when the button is not one of these, else true or the running promise.
  function click(button) {
    const { delegationStop: stop, taskAccountAdd: add, taskAccountRemove: remove } = button.dataset, size = add || remove;
    if (stop) { setBusy(button); return call('workbench.delegation.stop', stop).finally(() => setBusy(button, false)); }
    if (!size) return false;
    const index = add ? rows(size).length : Number(button.dataset.index);
    edited[size] = add ? [...rows(size), ''] : rows(size).toSpliced(index, 1);
    renderPage();
    const list = form().querySelector(`[data-size="${size}"]`), selects = list.querySelectorAll('select');
    (selects[Math.min(index, selects.length - 1)] || list.querySelector('[data-task-account-add]')).focus({ preventScroll: true });
    return true;
  }
  return { render: () => reviews() + section(), submits: { 'routing-form': save }, click };
}
