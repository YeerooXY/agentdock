// Skills and tools picker for one console. Choosing an item types its text
// into the console without sending it, so the user can finish the request.
import { escapeHtml as e } from '../html-escape.js';

export async function skillsPicker(session, trigger, { call, paste, toast }) {
  let list;
  try { list = await call('console.skills', { id: session.id }); }
  catch (error) { toast(error.message, true); return; }
  const items = [...list.skills.map(x => ({ ...x, kind: 'skill' })), ...list.tools.map(x => ({ ...x, kind: 'tool' }))];
  const row = (x, i) => `<li><button type="button" class="skills-row" data-index="${i}"><strong>${e(x.kind === 'skill' ? x.name : x.name)}</strong>${x.description ? `<small>${e(x.description)}</small>` : ''}</button></li>`;
  const group = (kind, title) => {
    const rows = items.map((x, i) => x.kind === kind ? row(x, i) : '').join('');
    return rows ? `<section class="skills-group" data-kind="${kind}"><h3>${title}</h3><ul>${rows}</ul></section>` : '';
  };
  const dialog = document.createElement('dialog');
  dialog.className = 'skills-picker';
  dialog.setAttribute('aria-labelledby', 'skills-picker-title');
  dialog.innerHTML = `<div class="dialog-heading"><h2 id="skills-picker-title">Skills and tools</h2><button type="button" class="subtle" data-close>Close</button></div>
${items.length ? `<label class="skills-search">Search<input type="search" autocomplete="off" spellcheck="false" placeholder="Name or task"></label>
<p class="field-hint">Choose one to type it into the console. Nothing is sent until you press Enter there.</p>
<div class="skills-lists">${group('skill', 'Skills')}${group('tool', 'Tools')}</div><p class="skills-empty" role="status" hidden>No skills or tools match.</p>`
    : '<p class="skills-empty">No skills or tools are installed for this agent. Add them in Settings, Tools &amp; skills.</p>'}`;
  let picked = null;
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (picked) { try { paste(session.id, picked.insert); } catch (error) { toast(error.message, true); } }
    else if (trigger.isConnected) trigger.focus();
  });
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  dialog.addEventListener('click', event => {
    const button = event.target.closest('.skills-row'); if (!button) return;
    picked = items[Number(button.dataset.index)]; dialog.close();
  });
  const search = dialog.querySelector('input[type=search]');
  search?.addEventListener('input', () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const button of dialog.querySelectorAll('.skills-row')) {
      const x = items[Number(button.dataset.index)], text = `${x.name} ${x.id || ''} ${x.description}`.toLowerCase();
      const match = words.every(word => text.includes(word));
      button.parentElement.hidden = !match; shown += match;
    }
    for (const section of dialog.querySelectorAll('.skills-group')) section.hidden = !section.querySelector('li:not([hidden])');
    dialog.querySelector('.skills-empty').hidden = shown > 0;
  });
  // Down from the search field moves into the list; arrows move between rows.
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const rows = [...dialog.querySelectorAll('li:not([hidden]) > .skills-row')];
    if (!rows.length) return;
    const index = rows.indexOf(document.activeElement);
    if (index < 0 && event.target !== search) return;
    event.preventDefault();
    if (index < 0) rows[0].focus();
    else if (event.key === 'ArrowUp' && index === 0) search?.focus();
    else rows[Math.max(0, Math.min(rows.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))].focus();
  });
  document.body.append(dialog); dialog.showModal();
  (search || dialog.querySelector('[data-close]')).focus();
}
