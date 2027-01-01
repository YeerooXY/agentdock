// The state of a console in its header. While something still runs after the reply, it opens a list of what that is.
// Opening, placement and closing come from account-menu.js. A console whose program is gone has a line below it.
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

/** Why the program of a console is gone, and the way back. Its last words stay above. */
export function syncStopped(panel, session) {
  let bar = panel.querySelector('.stopped-bar');
  if (!session.restoreError) { bar?.remove(); return; }
  if (!bar) {
    const label = session.remote ? 'Reconnect' : 'Try again';
    bar = document.createElement('div'); bar.className = 'stopped-bar';
    bar.innerHTML = `<p role="status"></p><button type="button" class="secondary" data-action="retry-session" data-id="${escape(session.id)}" aria-label="${label}, console ${session.slot}">${label}</button>`;
    panel.querySelector('.console-panel-body').after(bar);
  }
  const reason = bar.querySelector('p'); if (reason.textContent !== session.restoreError) reason.textContent = session.restoreError;
}
