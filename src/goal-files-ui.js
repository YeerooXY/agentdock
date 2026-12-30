// The files that a run changed: the list on one side and the lines of one file on the other, in the dialog of the run.
import { escapeHtml as e } from './html-escape.js';
import { clock } from './ui/format.js';
import { icon } from './ui/icons.js';
import { changedLines } from './goal-run-view.js';

const KINDS = { added: ['plus', 'New'], removed: ['minus', 'Removed'], renamed: ['arrow', 'Renamed'], changed: ['file', 'Changed'] };
const WHY = { private: 'Its text can hold keys or passwords, so Paddock does not show it.', large: 'Paddock keeps no older version of a file like this, so there is nothing to compare.', binary: 'This file has no text.', folder: 'This folder was removed with everything in it.' };
const parts = file => { const whole = file.replace(/\/$/, ''), at = whole.lastIndexOf('/'); return [whole.slice(at + 1), at < 0 ? '' : whole.slice(0, at)]; };

export function goalFiles({ call, onBack }) {
  let host = null, goal = null, round = null, listed = null, chosen = '', shown = '', editor = null, asked = 0, wanted = 0, open = false;
  const part = name => host.querySelector(`[data-files="${name}"]`);
  const row = file => host.querySelector(`[data-file="${CSS.escape(file)}"]`);
  const say = words => { const place = part('problem'); if (place) place.textContent = words; };

  function drawList() {
    const { files, rounds, more, shared } = listed, picker = part('rounds'), list = part('list'), names = new Set(files.map(file => file.file));
    const words = [{ round: '', text: 'Since the start' }, ...rounds.map(item => ({ round: item.round, text: `Round ${item.round}${item.point ? `: ${goal.points.find(point => point.id === item.point)?.text || ''}` : ''}, ${item.until ? `${clock(item.from)} to ${clock(item.until)}` : `since ${clock(item.from)}`}` }))];
    if (document.activeElement !== picker) picker.innerHTML = words.map(item => `<option value="${item.round}"${String(item.round) === String(round ?? '') ? ' selected' : ''}>${e(item.text)}</option>`).join('');
    picker.hidden = rounds.length < 2;
    // The same rows stay, so that the keyboard and the place in the list do.
    for (const item of [...list.children]) if (!names.has(item.firstElementChild.dataset.file)) { if (item.contains(document.activeElement)) (item.nextElementSibling || item.previousElementSibling)?.firstElementChild.focus(); item.remove(); }
    files.forEach((file, index) => {
      const [name, folder] = parts(file.file), [picture, kind] = KINDS[file.kind], stamp = JSON.stringify(file); let item = row(file.file)?.parentElement;
      if (!item) { item = document.createElement('li'); item.innerHTML = '<button type="button"></button>'; }
      if (list.children[index] !== item) list.insertBefore(item, list.children[index] || null);
      const button = item.firstElementChild; if (button.dataset.stamp === stamp) return;
      Object.assign(button.dataset, { file: file.file, stamp, kind: file.kind }); button.title = file.was ? `${file.was} is now ${file.file}` : file.file;
      button.innerHTML = `<span class="goal-kind">${icon(picture)}</span><span class="goal-name"><strong>${e(name)}</strong>${folder ? `<small>${e(folder)}</small>` : ''}<span class="sr-only">${kind}</span></span>${changedLines(file)}`;
    });
    part('empty').hidden = files.length > 0; part('empty').textContent = round ? 'This round changed no files.' : 'No changed files yet.';
    part('note').textContent = [more ? `${more.toLocaleString('en')} more files are not in this list.` : '', shared ? 'Another console worked in this folder too, so its changes are in here as well.' : ''].filter(Boolean).join(' ');
    host.querySelector('.goal-split').toggleAttribute('data-empty', !files.length);
  }
  async function load() {
    const mine = ++asked, asks = round;
    try {
      const answer = await call('workbench.goals.files', { id: goal.id, ...(asks ? { round: asks } : {}) }); if (mine !== asked || !open) return;
      listed = answer; say(''); drawList();
      const still = listed.files.find(file => file.file === chosen); await show(still ? chosen : listed.files[0]?.file || '');
    } catch (problem) { if (mine === asked && open) { say(problem.message); part('empty').hidden = true; } }
    finally { if (mine === asked && open) host.querySelector('.goal-split').removeAttribute('aria-busy'); }
  }

  async function show(name) {
    const file = listed?.files.find(item => item.file === name), stamp = file ? `${round}:${JSON.stringify(file)}` : ''; chosen = name;
    for (const button of host.querySelectorAll('[data-file]')) { if (button.dataset.file === name) button.setAttribute('aria-current', 'true'); else button.removeAttribute('aria-current'); }
    if (stamp === shown) return; shown = stamp; const mine = ++wanted, same = part('path').dataset.path === name, top = same ? editor?.scrollDOM.scrollTop : 0;
    if (!file) { editor?.destroy(); editor = null; part('path').textContent = ''; part('text').replaceChildren(); return; }
    const place = part('text'), pending = setTimeout(() => { if (mine === wanted) place.innerHTML = '<span class="spinner" role="img" aria-label="Loading"></span>'; }, 200);
    try {
      const answer = await call('workbench.goals.file', { id: goal.id, file: name, whole: true, ...(round ? { round } : {}) }); if (mine !== wanted || !open) return;
      const code = !answer.why && !answer.picture && await import('./code-editor.js'); if (mine !== wanted || !open) return;
      editor?.destroy(); editor = null; Object.assign(part('path'), { innerHTML: `<strong>${e(answer.was ? `${answer.was} is now ${answer.file}` : answer.file)}</strong>${changedLines(answer)}` }).dataset.path = name; clearTimeout(pending); place.replaceChildren();
      if (answer.why) place.innerHTML = `<p>${WHY[answer.why]}</p>`;
      else if (answer.picture) place.innerHTML = `<div class="goal-sides">${[['Before', answer.before], ['Now', answer.after]].filter(([, data]) => data).map(([side, data]) => `<figure><img src="${e(data)}" alt="${side}: ${e(name)}">${answer.before && answer.after ? `<figcaption>${side}</figcaption>` : ''}</figure>`).join('')}</div>`;
      else { editor = await code.comparison(place, answer); if (mine === wanted) editor.scrollDOM.scrollTop = top; }
    } catch (problem) { if (mine === wanted && open) { shown = ''; place.replaceChildren(); say(problem.message); } }
    finally { clearTimeout(pending); }
  }

  function start(into, item) {
    Object.assign(into.dataset, { step: 'files' }); into.classList.add('goal-wide'); host = into; goal = item; round = null; listed = null; chosen = shown = ''; open = true;
    host.innerHTML = `<div class="preview-top"><button type="button" class="icon-button" data-goal="back" aria-label="Back" title="Back">${icon('back')}</button><h2 id="goal-title" tabindex="-1">Changed files</h2><button type="button" class="subtle" data-goal="leave">Close</button></div>
      <p class="preview-error" role="alert" data-files="problem"></p>
      <div class="goal-split" aria-busy="true"><div class="goal-side"><select name="goal-round" aria-label="Changes from" data-files="rounds" hidden></select><p data-files="empty"><span class="spinner" role="img" aria-label="Loading"></span></p><ul data-files="list" aria-label="Changed files"></ul><p data-files="note"></p></div>
      <section class="goal-file" aria-label="Changes in this file"><header data-files="path"></header><div data-files="text"></div></section></div>`;
    host.querySelector('#goal-title').focus({ preventScroll: true }); void load();
  }
  function stop() { if (!open) return; open = false; asked++; wanted++; editor?.destroy(); editor = null; }
  /** One step back, to the run. */
  function back() { stop(); onBack(); }
  function onClick(target) { const button = target.closest('[data-file]'); if (button) void show(button.dataset.file); return !!button; }
  function onChange(target) { if (target.name !== 'goal-round') return false; round = Number(target.value) || null; shown = ''; void load(); return true; }
  function onKey(event) {
    const button = event.target.closest('[data-file]'), rows = button && [...host.querySelectorAll('[data-file]')], to = button && { ArrowDown: rows.indexOf(button) + 1, ArrowUp: rows.indexOf(button) - 1, Home: 0, End: rows.length - 1 }[event.key];
    if (to === undefined || !button || !rows[to]) return; event.preventDefault(); rows[to].focus(); void show(rows[to].dataset.file);
  }
  return { start, stop, back, load, onClick, onChange, onKey, get open() { return open; }, receive(item) { goal = item; } };
}
