// The Schedules page: messages that Paddock gives to an agent at a later time, what came out of them, and what agents suggest.
import { DAYS } from '../electron/schedule-time.mjs';
import { isLocal } from './local-models-ui.js';
import { projectDot } from './project-colors.js';
import { busyMarkup } from './ui/busy.js';
import { capital, nearTime } from './ui/format.js';

// The words for a run, and the colour that the same state has on the Tasks page.
const RUNS = { waiting: ['Waiting'], starting: ['Starting', 'running'], working: ['At work', 'running'], asking: ['Needs you', 'needs-you'], done: ['Done', 'done'], failed: ['Failed', 'failed'], stopped: ['Stopped'], skipped: ['Left out'] };
const EVERY_DAY = DAYS.map((_, day) => day), CLOCK_MS = 30_000;
const EXAMPLES = [
  { name: 'Morning overview', says: 'Weekdays at 09:00', when: { kind: 'days', days: [1, 2, 3, 4, 5], time: '09:00' }, text: 'Look at what changed in this project since yesterday and at what is still open. Tell me in five lines what matters today. Change nothing.' },
  { name: 'Nightly tests', says: 'Every day at 02:00', when: { kind: 'days', days: EVERY_DAY, time: '02:00' }, text: 'Run all tests. If one fails, find the cause and describe how to fix it. Change nothing.' },
  { name: 'Weekly tidy-up list', says: 'Fridays at 16:00', when: { kind: 'days', days: [5], time: '16:00' }, text: 'Look for outdated documentation, unused files and open TODO notes. List them with their file names. Change nothing.' }
];

function runText({ state, reason, summary, until, times }) {
  if (state === 'waiting') return reason ? `${reason} It tries again ${nearTime(until)}.` : `The limit of its account is used up. It goes on ${nearTime(until)}.`;
  if (state === 'asking') return reason || 'The agent waits for your answer.';
  return `${reason || summary || ''}${times > 1 ? ` This happened ${times} times in a row.` : ''}`;
}

export function schedulesUI({ call, toast, getState, getPage, renderPage, escape: e, icon, providerName, startChoices, shellMark, submitForm, openSetup, openConsole }) {
  // What went wrong stands in the card of its schedule. `next` is the control that takes the focus once the news is here.
  const problems = new Map(), busy = new Set(); let next = null;
  const draw = () => { if (getPage() === 'schedules') renderPage(); };
  const all = () => getState()?.workbench?.schedules || [], find = id => all().find(item => item.id === id);
  const turnOf = id => `[data-schedule-turn="${CSS.escape(id)}"]`;

  function agentName({ provider, accountId }) {
    if (isLocal({ accountId })) return 'Local model';
    const same = id => (id || `${provider}:default`) === (accountId || `${provider}:default`), account = getState().accounts?.find(item => item.id === accountId);
    return startChoices().find(row => row.provider === provider && !isLocal(row) && same(row.accountId))?.label || `${providerName(provider)}${account?.profile ? `, ${account.label}` : ''}`;
  }
  // The window for one schedule loads with its first use. One promise, so quick presses share one window.
  let loading = null;
  const editor = () => loading ||= import('./schedule-dialog.js').then(({ scheduleDialog }) => scheduleDialog({ call, getState, escape: e, icon, startChoices, shellMark, openSetup, agentName,
    onSaved(id) { problems.delete(id); next = turnOf(id); draw(); }, onRemoved: id => problems.delete(id) }));

  function who({ launch }) {
    const { model, effort, projectId, cwd, permissions } = launch, project = getState().projects?.find(item => item.id === projectId), folder = cwd?.split(/[\\/]/).filter(Boolean).at(-1);
    return `<p class="schedule-who"><span>${shellMark(isLocal(launch) ? 'local' : launch.provider)}${e([agentName(launch), model, effort && `${effort} effort`].filter(Boolean).join(', '))}</span><span>${project ? projectDot(project) + e(project.name) : e(projectId ? 'Deleted project' : folder || cwd)}</span>${permissions === 'unrestricted' ? '<span>Unrestricted</span>' : ''}</p>`;
  }
  const button = (action, label, name, id, { kind = 'secondary', run = '' } = {}) => `<button type="button" class="${kind}" data-action="schedule-${action}" data-id="${e(id)}"${run ? ` data-run="${e(run)}"` : ''} data-key="${e(`${action}:${run || id}`)}" aria-label="${e(name)}" ${busyMarkup(busy.has(`${action}:${run || id}`))}>${label}</button>`;
  function runRow({ id, name }, run) {
    const [words, look = ''] = RUNS[run.state], time = nearTime(run.at);
    return `<li class="schedule-run" data-key="run:${e(run.id)}"><span class="task-status" data-status="${look}">${words}</span><span class="schedule-at">${capital(time)}</span><p data-selectable>${e(runText(run))}</p><span class="schedule-run-actions">${run.stops ? button('cancel', run.state === 'waiting' ? 'Stop waiting' : 'Stop', `Stop the run of ${name} ${time}`, id, { run: run.id }) : ''}${run.chat ? button('open', 'Open chat', `Open the chat of ${name} ${time}`, id, { run: run.id }) : ''}</span></li>`;
  }
  const trouble = id => `<p class="form-error" role="alert">${e(problems.get(id) || '')}</p>`;
  function card(item) {
    const { id, name, on, when, says, nextAt, runs: [last, ...earlier] } = item;
    return `<li class="schedule-card" data-key="schedule:${e(id)}"><div class="schedule-head">
      <label class="toggle-row"><input type="checkbox" role="switch" data-schedule-turn="${e(id)}" aria-label="${e(name)}" ${on ? 'checked' : ''} ${busyMarkup(busy.has(`turn:${id}`))}></label>
      <div class="schedule-words"><h2>${e(name)}</h2><p class="schedule-says"><span>${when.kind === 'once' ? `Once on ${e(says)}` : e(says)}</span>${on && nextAt && when.kind !== 'once' ? `<span>Next run ${nearTime(nextAt)}</span>` : ''}</p>${who(item)}</div>
      <div class="schedule-actions">${button('run', 'Run now', `Run ${name} now`, id)}${button('edit', 'Edit', `Edit ${name}`, id)}</div></div>${trouble(id)}
      ${last ? `<ul class="schedule-runs" aria-label="Last run of ${e(name)}">${runRow(item, last)}</ul>` : ''}
      ${earlier.length ? `<details data-key="earlier:${e(id)}"><summary aria-label="Earlier runs of ${e(name)}">${earlier.length === 1 ? 'One earlier run' : `${earlier.length} earlier runs`}</summary><ul class="schedule-runs">${earlier.map(run => runRow(item, run)).join('')}</ul></details>` : ''}</li>`;
  }
  /** An agent wrote this, so the person reads all of it before the yes. */
  function suggestion(item) {
    const { id, name, by, text, when, says } = item;
    return `<li class="schedule-card" data-key="suggested:${e(id)}"><div class="schedule-head"><div class="schedule-words"><h3>${e(name)}</h3><p class="schedule-says"><span>${when.kind === 'once' ? `Once on ${e(says)}` : e(says)}</span>${by ? `<span>From the console “${e(by)}”</span>` : ''}</p>${who(item)}</div></div>
      <p class="schedule-message" tabindex="0" role="region" aria-label="Message of ${e(name)}" data-selectable>${e(text)}</p>${trouble(id)}
      <div class="schedule-actions">${button('accept', 'Turn on', `Turn on ${name}`, id, { kind: 'primary' })}${button('edit', 'Edit', `Edit ${name}`, id)}${button('refuse', 'Delete', `Delete ${name}`, id)}</div></li>`;
  }
  const empty = () => `<div class="surface project-empty"><h2>No schedules</h2><p>An agent gets your message at the time you choose, once or again and again. You can start from one of these.</p><div class="schedule-examples">${EXAMPLES.map(({ name, says }, index) => `<button type="button" class="secondary" data-action="schedule-new" data-example="${index}"><strong>${name}</strong><span>${says}</span></button>`).join('')}</div></div>`;
  function render() {
    const suggested = all().filter(item => item.proposed), own = all().filter(item => !item.proposed);
    return `<div class="schedule-page"><header class="page-heading"><h1>Schedules</h1><button type="button" class="primary" data-action="schedule-new">${icon('plus')}New schedule</button></header>
      ${suggested.length ? `<section data-key="suggested" aria-labelledby="schedule-suggested"><h2 id="schedule-suggested">Suggested by your agents</h2><ul class="schedule-list">${suggested.map(suggestion).join('')}</ul></section>` : ''}
      ${own.length ? `<ul class="schedule-list" data-key="own" aria-label="Your schedules">${own.map(card).join('')}</ul>` : suggested.length ? '' : empty()}
      <div class="schedule-note"><p>Schedules run while Paddock is open and this PC is awake.</p>${startOffer()}${trouble('start')}</div></div>`;
  }
  /** What is missing for a schedule after the next start of this PC. */
  const startOffer = () => getState().startsWithWindows === false && all().some(item => item.on) ? button('start', 'Start Paddock with Windows', 'Start Paddock with Windows', '') : '';
  /** After each drawing: a control that took the place of the pressed one gets the focus. */
  function mount() {
    const target = next && document.querySelector(next); if (!target) return;
    next = null; target.focus({ preventScroll: true }); target.closest('.schedule-card')?.scrollIntoView({ block: 'nearest' });
  }

  async function press(key, place, work) {
    if (busy.has(key)) return null;
    busy.add(key); problems.delete(place); draw();
    try { return await work() ?? true; }
    catch (problem) { problems.set(place, problem.message); return null; }
    finally { busy.delete(key); draw(); }
  }
  const act = (name, method, { id, runId = '', ...payload }) => press(`${name}:${runId || id}`, id, () => call(`workbench.schedules.${method}`, { id, ...(runId ? { runId } : {}), ...payload }));
  document.addEventListener('change', async event => {
    const input = event.target, id = input.dataset?.scheduleTurn; if (!id) return;
    // A second press while the first one is on its way changes nothing.
    if (busy.has(`turn:${id}`)) { input.checked = !input.checked; return; }
    if (!await act('turn', 'turn', { id, on: input.checked }) && input.isConnected) input.checked = find(id)?.on === true;
  });
  const clock = setInterval(() => { if (!document.hidden) draw(); }, CLOCK_MS); clock.unref?.();

  return {
    render, mount, submits: { 'schedule-form': async form => submitForm(form, (await editor()).submit) },
    actions: {
      'schedule-new': async button => (await editor()).open(null, button, EXAMPLES[button.dataset.example]),
      async 'schedule-edit'(button) { const { open } = await editor(), item = find(button.dataset.id); if (item) open(item, button); },
      'schedule-close': async () => (await editor()).close(),
      'schedule-remove': async () => (await editor()).discard(),
      'schedule-run': button => act('run', 'run', { id: button.dataset.id }),
      'schedule-cancel': button => act('cancel', 'cancel', { id: button.dataset.id, runId: button.dataset.run }),
      // Its button goes with the yes, and the last schedule stands above it.
      async 'schedule-start'() { if (await press('start:', 'start', () => call('settings', { startWithWindows: true }))) { next = '[data-key=own] > :last-child [data-action=schedule-edit]'; mount(); toast('Paddock starts with Windows now.'); } },
      'schedule-refuse': button => act('refuse', 'remove', { id: button.dataset.id }),
      async 'schedule-accept'(button) { const { id } = button.dataset; if (await act('accept', 'turn', { id, on: true })) { next = turnOf(id); mount(); } },
      async 'schedule-open'(button) { const session = await act('open', 'open', { id: button.dataset.id, runId: button.dataset.run }); if (session?.id) await openConsole(session.id); }
    }
  };
}
