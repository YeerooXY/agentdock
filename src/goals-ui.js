// Keep going: a console works on something until all of a list is true. The button in the console's
// header asks for one sentence, the dialog agrees on the list, and a bar under the console shows how far it is.
import { patchChildren } from './core/dom.js';
import { setBusy } from './ui/busy.js';
import { barLine, goalView, newGoal, progress, running, settingUp } from './goals-view.js';
import { goalFiles } from './goal-files-ui.js';
import { TIMES, timeWords } from './goal-run-view.js';

const SAVE_MS = 500, TICK_MS = 20_000, TOGGLES = { pause: 'resume', resume: 'pause' };

export function goalsUi({ call, getState, escape: e, icon, toast, openPicture, focusConsole }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'wb-dialog preview-dialog goal-dialog'; dialog.setAttribute('aria-labelledby', 'goal-title');
  document.body.append(dialog);
  // The console whose goal is open, its half-written sentences and the answers given so far.
  let opened = null, drawn = {}, ticking = null;
  // The time that the person has just chosen, until the PC has saved it.
  let chosen, saving = null, sliding = false;
  const wishes = new Map(), asked = new Map(), pictures = new Map(), unfolded = new Set();
  const ofConsole = key => (getState()?.workbench?.goals || []).find(goal => goal.consoleKey === key);
  const keyOf = session => session.consoleKey || session.id;
  const console_ = key => (getState()?.sessions || []).find(session => keyOf(session) === key && session.alive);
  const answers = goal => { if (!asked.has(goal.id)) asked.set(goal.id, { at: 0, answers: goal.questions.map(() => null) }); return asked.get(goal.id); };

  function loadPictures() {
    for (const img of dialog.querySelectorAll('img[data-picture]:not([src])')) {
      const id = img.dataset.picture;
      if (!pictures.has(id)) { if (pictures.size >= 24) pictures.delete(pictures.keys().next().value); pictures.set(id, call('workbench.images.preview', { id, thumbnail: false })); }
      pictures.get(id).then(({ image }) => { if (img.isConnected) { img.onload = () => img.parentElement?.classList.add('loaded'); img.src = image; } })
        .catch(() => { pictures.delete(id); if (img.isConnected) img.parentElement.classList.add('failed'); });
    }
  }

  function syncBar(panel, session, goal) {
    let bar = panel.querySelector('.goal-bar');
    if (!goal) { const hadFocus = bar?.contains(document.activeElement); bar?.remove(); if (hadFocus) focusConsole(session.id); return; }
    const [action, label, picture] = goal.state === 'paused' ? ['resume', 'Go on', 'play'] : running(goal) ? ['pause', 'Pause', 'pause'] : ['close', settingUp(goal) ? 'Discard this list' : 'End', 'close'];
    const text = barLine(goal), stamp = JSON.stringify([goal.id, goal.state, text, goal.now, goal.points.map(point => point.status)]);
    if (bar?.dataset.stamp === stamp) return;
    if (!bar) {
      bar = document.createElement('div'); bar.className = 'goal-bar';
      bar.innerHTML = `<button type="button" class="goal-open">${icon('endless')}<span class="goal-words"><span class="goal-headline" role="status"></span></span></button><button type="button" class="icon-button" data-goal-action></button>`;
      panel.querySelector('.console-panel-body').after(bar);
    }
    // The same two buttons stay, so the keyboard keeps its place.
    Object.assign(bar.dataset, { stamp, state: goal.state });
    const open = bar.querySelector('.goal-open'), act = bar.querySelector('[data-goal-action]');
    open.dataset.goalOpen = goal.consoleKey; open.title = goal.text;
    bar.querySelector('.goal-headline').textContent = text;
    bar.querySelector('.goal-progress')?.remove();
    if (!settingUp(goal)) bar.querySelector('.goal-words').insertAdjacentHTML('beforeend', progress(goal));
    if (act.dataset.goalAction !== action) { act.innerHTML = icon(picture); act.dataset.goalAction = action; }
    act.dataset.id = goal.id; act.title = label; act.setAttribute('aria-label', `${label}: ${goal.text}`); setBusy(act, false);
  }
  function syncTool(panel, session, goal) {
    const tools = panel.querySelector('.console-tools');
    let tool = panel.querySelector('[data-goal-tool]');
    if (!session.keepGoing || !tools) { if (tool && tool === document.activeElement) focusConsole(session.id); tool?.remove(); return; }
    if (!tool) {
      tool = document.createElement('button');
      tool.type = 'button'; tool.className = 'icon-button'; tool.title = 'Keep going until finished'; tool.innerHTML = icon('endless');
      tool.setAttribute('aria-haspopup', 'dialog');
      tools.prepend(tool);
    }
    tool.dataset.goalTool = keyOf(session); tool.toggleAttribute('data-on', !!goal && goal.state !== 'done');
    tool.setAttribute('aria-label', `Keep going until finished in ${session.name || 'this console'}`);
  }
  function sync(panel, session) { const goal = ofConsole(keyOf(session)); syncBar(panel, session, goal); syncTool(panel, session, goal); }

  const files = goalFiles({ call, onBack() { delete dialog.dataset.step; render(); (dialog.querySelector('button.goal-files') || dialog.querySelector('#goal-title'))?.focus({ preventScroll: true }); } });
  /** The clock in the dialog, and the files of a run that goes on. */
  function tick() {
    const goal = ofConsole(opened); if (!goal || document.hidden) return;
    if (files.open) { if (running(goal)) void files.load(); } else render();
  }
  function render() {
    const goal = ofConsole(opened), session = console_(opened);
    if (files.open && goal) return files.receive(goal);
    files.stop();
    // Ended here, on the phone, or with its console.
    if (!goal && (!session || (dialog.dataset.step || 'new') !== 'new')) { dialog.close(); return; }
    const view = goal ? goalView(goal, session?.provider || 'custom', goal.state === 'asking' ? answers(goal) : null, unfolded, chosen) : newGoal(wishes.get(opened) || '');
    const parts = { live: view.live || '', body: view.body, below: view.below || '' }, active = dialog.contains(document.activeElement) ? document.activeElement : null, pressed = active?.dataset.goal;
    if (dialog.dataset.step === step(goal)) {
      // News of the same step touch only what they change, so the words being typed, an open menu and the focus stay.
      if (sliding) delete parts.below;
      for (const [name, html] of Object.entries(parts)) if (html !== drawn[name]) patchChildren(dialog.querySelector(`.goal-${name}`), drawn[name] = html);
      if (!active?.isConnected && TOGGLES[pressed]) dialog.querySelector(`[data-goal="${TOGGLES[pressed]}"]`)?.focus({ preventScroll: true });
    } else {
      drawn = parts; dialog.dataset.step = step(goal); dialog.classList.toggle('goal-wide', !!view.wide);
      dialog.innerHTML = `<div class="preview-top"><h2 id="goal-title" tabindex="-1">${e(view.title)}</h2><button type="button" class="subtle" data-goal="leave">Close</button></div>${Object.entries(parts).map(([name, html]) => `${name === 'below' ? '<p class="preview-error" role="alert"></p>' : ''}<div class="goal-${name}">${html}</div>`).join('')}`;
      if (active) (dialog.querySelector('.goal-option') || dialog.querySelector('#goal-title')).focus({ preventScroll: true });
    }
    loadPictures();
  }
  const step = goal => goal ? `${goal.id}:${settingUp(goal) ? goal.state : 'proof'}:${goal.state === 'asking' ? answers(goal).at : ''}` : 'new';
  const named = (name, id) => `[name="${name}"]${id ? `[data-id="${CSS.escape(id)}"]` : ''}`;
  function open(key) {
    opened = key; delete dialog.dataset.step; dialog.replaceChildren(); render();
    if (!opened) return;
    if (!dialog.open) dialog.showModal();
    clearInterval(ticking); ticking = setInterval(tick, TICK_MS);
    // How many files a run has changed by now. The answer comes back with the goal.
    const goal = ofConsole(key); if (goal?.startedAt) call('workbench.goals.files', { id: goal.id }).catch(() => {});
    (dialog.querySelector('[name="goal-text"]') || dialog.querySelector('#goal-title')).focus({ preventScroll: true });
  }

  async function send(button, method, payload) {
    if (dialog.dataset.busy) return false;
    const error = dialog.querySelector('.preview-error');
    dialog.dataset.busy = 'true'; setBusy(button); if (error) error.textContent = '';
    try { await call(`workbench.goals.${method}`, payload); return true; }
    catch (problem) { const place = dialog.querySelector('.preview-error'); if (place) place.textContent = problem.message; else toast(problem.message, true); return false; }
    finally { delete dialog.dataset.busy; setBusy(button, false); }
  }
  const value = name => dialog.querySelector(`[name="${name}"]`)?.value.trim() || '';
  const listed = goal => goal.points.map(point => ({ id: point.id, text: dialog.querySelector(named('goal-point', point.id))?.value.trim() || point.text }));
  async function answer(goal, text, button) {
    const given = answers(goal); given.answers[given.at] = text;
    if (given.at < goal.questions.length - 1) { given.at++; render(); return; }
    await send(button, 'answer', { id: goal.id, answers: given.answers });
  }
  async function act(action, button) {
    const goal = ofConsole(opened), id = goal?.id, key = opened;
    if (action === 'leave') return dialog.close();
    if (action === 'back') return files.back();
    if (action === 'picture') return openPicture(button.dataset.id, goal.points.flatMap(point => point.pictures.map(item => item.id))).catch(problem => toast(problem.message, true));
    if (action === 'start') {
      const text = value('goal-text'), session = console_(key);
      if (!text || !session) return dialog.querySelector('textarea')?.focus();
      if (await send(button, 'start', { consoleId: session.id, text })) { wishes.delete(key); render(); }
      return;
    }
    if (!goal) return;
    if (action === 'files') return files.start(dialog, goal);
    if (action === 'option') return answer(goal, goal.questions[answers(goal).at].options[Number(button.dataset.index)], button);
    if (action === 'own') return value('goal-own') ? answer(goal, value('goal-own'), button) : dialog.querySelector('[name="goal-own"]').focus();
    if (action === 'before') { answers(goal).at--; return render(); }
    if (action === 'notes') { if (!unfolded.delete(button.dataset.id)) unfolded.add(button.dataset.id); return render(); }
    if (action === 'decide') return send(button, 'answer', { id, answers: answers(goal).answers });
    if (action === 'remove') return send(button, 'edit', { id, points: listed(goal).filter(point => point.id !== button.dataset.id) });
    if (action === 'add') {
      const text = value('goal-more'), field = dialog.querySelector('[name="goal-more"]');
      if (text && await send(button, 'edit', { id, points: [...listed(goal), { text }] })) { const now = dialog.querySelector('[name="goal-more"]'); if (now) now.value = ''; }
      return (dialog.querySelector('[name="goal-more"]') || field).focus();
    }
    if (action === 'begin') { if (saving) await keepTime(id); if (await send(button, 'begin', { id })) { dialog.close(); const session = console_(key); if (session) focusConsole(session.id); } return; }
    if (action === 'change') { const text = value('goal-change'); if (!text) return dialog.querySelector('[name="goal-change"]').focus(); if (await send(button, 'change', { id, text })) dialog.close(); return; }
    if (action === 'resume' && saving) await keepTime(id);
    if (await send(button, action, { id }) && action === 'close') dialog.close();
  }

  /** The slider: its words follow at once, and the choice is saved when the hand or the keys rest. */
  function slide(input, done) {
    const goal = ofConsole(opened), words = goal && timeWords(goal, chosen = TIMES[Number(input.value)]); if (!goal) return;
    sliding = !done; input.style.setProperty('--fill', Number(input.value) / Number(input.max)); input.setAttribute('aria-valuetext', words); input.closest('.goal-length').querySelector('output').textContent = words;
    clearTimeout(saving); if (done) saving = setTimeout(() => void keepTime(goal.id), SAVE_MS);
  }
  async function keepTime(id) {
    clearTimeout(saving); saving = null; const minutes = chosen;
    try { await call('workbench.goals.time', { id, minutes }); }
    catch (problem) { const place = dialog.querySelector('.preview-error'); if (place) place.textContent = problem.message; else toast(problem.message, true); }
    // Another choice can have come in the meantime.
    if (chosen === minutes && !saving) { chosen = undefined; if (dialog.open) render(); }
  }
  // A slider that is back where it was tells of no change.
  for (const end of ['pointerup', 'pointercancel']) dialog.addEventListener(end, () => { if (sliding) setTimeout(() => { sliding = false; if (!saving) chosen = undefined; render(); }); });
  // Escape goes one step back first.
  dialog.addEventListener('cancel', event => { if (files.open) { event.preventDefault(); files.back(); } });
  dialog.addEventListener('close', () => {
    clearInterval(ticking); files.stop(); if (saving) void keepTime(ofConsole(opened)?.id); sliding = false;
    // The bar that opened it can be gone by now.
    const session = console_(opened); if (session && document.activeElement === document.body) focusConsole(session.id);
    opened = null; unfolded.clear(); delete dialog.dataset.step; dialog.replaceChildren();
  });
  dialog.addEventListener('click', event => { if (files.open && files.onClick(event.target)) return; const target = event.target.closest('[data-goal]'); if (target && target.getAttribute('aria-disabled') !== 'true') void act(target.dataset.goal, target); });
  dialog.addEventListener('input', event => { if (event.target.name === 'goal-text') wishes.set(opened, event.target.value); if (event.target.name === 'goal-minutes') slide(event.target, false); });
  dialog.addEventListener('change', event => {
    const goal = ofConsole(opened);
    if (files.open && files.onChange(event.target)) return;
    if (event.target.name === 'goal-minutes') return slide(event.target, true);
    if (goal && event.target.name === 'goal-checker') void send(null, 'checker', { id: goal.id, checker: event.target.value });
    if (goal?.state !== 'draft') return;
    if (event.target.name === 'goal-point') { if (event.target.value.trim()) void send(null, 'edit', { id: goal.id, points: listed(goal) }); else event.target.value = goal.points.find(point => point.id === event.target.dataset.id)?.text || ''; }
  });
  // Enter in a field presses the button beside it.
  const enters = { 'goal-own': 'own', 'goal-more': 'add', 'goal-change': 'change' };
  dialog.addEventListener('keydown', event => {
    if (files.open) return files.onKey(event);
    if (event.key !== 'Enter' || event.isComposing) return;
    // A point is one sentence: Enter keeps it.
    if (event.target.name === 'goal-point') { event.preventDefault(); event.target.dispatchEvent(new Event('change', { bubbles: true })); return; }
    const action = enters[event.target.name] || (event.target.name === 'goal-text' && !event.shiftKey ? 'start' : null);
    if (action) { event.preventDefault(); if (!event.repeat) void act(action, dialog.querySelector(`[data-goal="${action}"]`)); }
  });
  document.addEventListener('click', event => {
    const opener = event.target.closest?.('[data-goal-open],[data-goal-tool]');
    if (opener) { open(opener.dataset.goalOpen || opener.dataset.goalTool); return; }
    const button = event.target.closest?.('.goal-bar [data-goal-action]');
    if (!button || button.getAttribute('aria-disabled') === 'true') return;
    setBusy(button);
    call(`workbench.goals.${button.dataset.goalAction}`, { id: button.dataset.id }).catch(problem => toast(problem.message, true)).finally(() => setBusy(button, false));
  });
  return { sync, open, receive() { if (dialog.open) render(); } };
}
