'use strict';
// An owner message planned in small steps, partly for the model on this PC.
// `stage`: ready (waits for approval), running, or stopped (a task did not pass).
const LOCAL = { accountId: 'opencode:strata', provider: 'opencode', label: 'qwen3-coder:30b (local)', model: 'strata/local' };
const WORK = { accountId: 'claude-work', provider: 'claude', label: 'Work', model: 'claude-haiku-5-5' };
const CODEX = { accountId: 'codex:default', provider: 'codex', label: 'Codex', model: 'gpt-6-luna' };

function samplePlan(stage) {
  const now = Date.now(), id = `plan-${stage}`;
  const part = (partId, title, extra) => ({ id: partId, title, kind: 'build', size: 'small', dependsOn: [], images: [], warnings: [], implementer: LOCAL, reviewer: WORK, assignmentReason: 'Small task. Free, runs on this PC.', ...extra });
  const subtasks = [
    part('store', 'Keep the chosen currency', { criteria: 'loadCurrency() returns the saved currency, or "EUR" when nothing is saved.', owns: ['src/settings/currency.js'], read: ['src/settings/language.js'],
      steps: ['Create src/settings/currency.js in the style of src/settings/language.js.', 'Export loadCurrency() and saveCurrency(code). The storage key is "shop.currency".', 'Accept only "EUR", "USD" and "HUF". Use "EUR" for anything else.'], part: { bytes: 2100, room: 53800, fits: true, measured: true } }),
    part('switch', 'Add the currency switch to the header', { criteria: 'The header shows the current currency. Choosing another one saves it.', owns: ['src/header/header.js', 'src/header/header.css'], read: ['src/settings/currency.js'], dependsOn: ['store'],
      steps: ['In src/header/header.js, add a select with the three currencies after the language select.', 'On change, call saveCurrency(select.value) and dispatch the event "currency".'], part: { bytes: 31800, room: 53800, fits: true, measured: true } }),
    part('prices', 'Show every price in the chosen currency', { size: 'medium', criteria: 'Product pages, the cart and the receipt use the chosen currency.', owns: ['src/prices/**', 'src/cart/**'], dependsOn: ['store'], implementer: CODEX,
      assignmentReason: 'Medium task. Codex, gpt-6-luna. Its limit: 72% left, read 3 minutes ago.' }),
    { id: 'rates', title: 'Where do the exchange rates come from?', kind: 'question', size: 'small', criteria: 'Answer the question.', owns: [], dependsOn: [], images: [], answer: 'From config/rates.json. The file was last changed in March, so the amounts will be out of date until somebody updates it.' }
  ];
  const job = { id, projectId: 'p-shop', kind: 'owner-message', executionMode: 'serial', title: 'Let people choose the currency of the shop', criteria: 'Let people choose the currency of the shop: euro, dollar or forint. Where do the exchange rates come from?',
    repo: 'C:\\Projects\\corner-shop', workFolder: 'C:\\Projects\\corner-shop', workflow: 'current', state: 'plan-ready', startedAt: now, images: [], rounds: [], log: [], unresolved: [], maxRounds: 1, checks: 'npm test', error: '',
    implementer: { ...WORK, model: 'claude-sonnet-5-5' }, reviewer: null, why: { implementer: 'Dispatcher', reviewer: 'Item routing' }, dispatchTasks: [],
    plan: { contracts: 'The event "currency" carries { code }. The three codes are "EUR", "USD" and "HUF", in this order.', conflicts: [], subtasks } };
  if (stage === 'ready') return job;
  Object.assign(job, { approvedAt: now - 9 * 60000, dispatchTasks: [{ itemId: 'store', taskId: 't-old' }, { itemId: 'switch', taskId: 't-cart' }] });
  if (stage === 'running') return Object.assign(job, { state: 'building', progress: { store: 'done', switch: 'checking', prices: 'waiting' } });
  return Object.assign(job, { state: 'needs-you', error: 'Add the currency switch to the header: 2 files changed. Checks failed (exit 1). One more task waits.', progress: { store: 'done', switch: 'stopped', prices: 'waiting' },
    stopped: { kind: 'failed', itemId: 'switch', worker: LOCAL.label, other: { accountId: WORK.accountId, model: WORK.model, label: WORK.label } } });
}
module.exports = { samplePlan };
