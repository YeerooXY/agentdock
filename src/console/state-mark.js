// The state of a console in its header. While something still runs after the reply, it opens a list of what that is.
// Opening, placement and closing come from account-menu.js.
import { escapeHtml as escape } from '../html-escape.js';
import { patchChildren } from '../core/dom.js';
import { icon } from '../ui/icons.js';
import { badge, statusLabels } from '../ui/format.js';
import { shownState, stillRunning } from './panels.js';

const names = session => JSON.stringify(stillRunning(session));
// The header drops the word when it is narrow, so the list says it there.
const rows = session => `<strong>${statusLabels.running}</strong>` + stillRunning(session).map(name => `<p class="running-row">${icon('terminal')}<span>${escape(name || 'A command in the background')}</span></p>`).join('');

function content(session) {
  const shown = shownState(session);
  if (shown !== 'running') return badge(shown);
  const id = `running-${session.id}`, label = statusLabels.running;
  return `<button type="button" class="status running" data-account-menu-toggle aria-haspopup="dialog" aria-expanded="false" aria-controls="${id}" title="${label}" aria-label="${label}, show what"><span class="dot"></span>${label}</button><div class="account-menu-items running-list" id="${id}" popover="auto" tabindex="-1" role="dialog" aria-label="${label}" data-names="${escape(names(session))}">${rows(session)}</div>`;
}
export const stateMark = session => `<span class="panel-status" data-shown="${shownState(session)}">${content(session)}</span>`;

export function syncStateMark(panel, session) {
  const mark = panel.querySelector('.panel-status'), shown = shownState(session);
  if (mark.dataset.shown === shown) {
    // An open list stays open while one of several commands ends.
    const list = mark.querySelector('.running-list'), now = names(session);
    if (list && list.dataset.names !== now) { patchChildren(list, rows(session)); list.dataset.names = now; }
    return;
  }
  const focused = mark.contains(document.activeElement);
  mark.innerHTML = content(session); mark.dataset.shown = shown;
  // The button is gone, so the person goes on in the terminal.
  if (focused) (mark.querySelector('button') || panel.querySelector('.xterm-helper-textarea'))?.focus({ preventScroll: true });
}
