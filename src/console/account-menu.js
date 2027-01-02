// Account menus in console headers: popover markup, placement and
// keyboard handling, which more-tools.js shares. Switching itself goes through the app's click actions.
import { escapeHtml as escape } from '../html-escape.js';
import { accountAllowance, byAllowance, consoleAllowance } from '../account-allowance.js';
import { patchChildren } from '../core/dom.js';
import { limitCard, limitLine } from '../ui/limit-card.js';
import { amountLeft, nearTime } from '../ui/format.js';
import { modelLists, otherModelsMarkup } from './other-models.js';
import { isAgentChat } from './panels.js';

// Beside the number in the header: an hourglass, or cells of which one is left, and a mark when the chat goes on by itself.
const usedUpSign = '<svg viewBox="0 0 12 16" width="11" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 1h9M1.5 15h9M2.5 1c0 4 7 4.5 7 7s-7 3-7 7M9.5 1c0 4-7 4.5-7 7s7 3 7 7"/></svg>';
const lowSign = '<svg viewBox="0 0 22 9" width="22" height="9" fill="currentColor" aria-hidden="true"><rect width="4" height="9" rx="1.3"/><path d="M7.3 0h1.4a1.3 1.3 0 0 1 1.3 1.3v6.4a1.3 1.3 0 0 1-1.3 1.3H7.3A1.3 1.3 0 0 1 6 7.7V1.3A1.3 1.3 0 0 1 7.3 0Zm6 0h1.4A1.3 1.3 0 0 1 16 1.3v6.4a1.3 1.3 0 0 1-1.3 1.3h-1.4A1.3 1.3 0 0 1 12 7.7V1.3A1.3 1.3 0 0 1 13.3 0Zm6 0h1.4A1.3 1.3 0 0 1 22 1.3v6.4A1.3 1.3 0 0 1 20.7 9h-1.4A1.3 1.3 0 0 1 18 7.7V1.3A1.3 1.3 0 0 1 19.3 0Z" opacity=".28"/></svg>';

const goesOnSign = '<svg viewBox="0 0 8 10" width="7" height="9" fill="currentColor" aria-hidden="true"><path d="M1 .9v8.2L7.4 5Z"/></svg>';
/** When a chat goes on by itself, or what it still waits for. */
const goesOnText = ({ at, reason }) => [reason, at ? `This chat goes on by itself ${nearTime(at)}.` : !reason && 'This chat goes on now.'].filter(Boolean).join(' ');

/** `state` adds what each account has left; without it the menu only names accounts. */
export function accountSwitchMenu(session, hostKey, providerName, state = null) {
  if (session.taskId || session.purpose === 'login') return '';
  const current = state ? consoleAllowance(state, session) : { low: false, text: '' };
  // An agent without account switching has a menu once its account is nearly used up.
  const switches = session.switchMethod === 'resume', { goesOn } = session, offers = current.low && isAgentChat(session) || !!goesOn;
  if (!switches && !offers) return '';
  const targets = switches ? (session.switchTargets || []).filter(target => target.ready) : [];
  if (state) targets.sort(byAllowance(state, session.provider));
  // The default account needs no label; a switch menu names it by provider only.
  const isDefault = !session.accountId || /:default$/.test(session.accountId);
  const label = isDefault ? providerName(session.provider) : session.accountLabel || providerName(session.provider);
  // The header shows the allowance only once it is nearly gone.
  const left = current.low ? `<span class="console-account-left">${current.left === 0 ? usedUpSign : lowSign}${escape(current.left === 0 && current.back || amountLeft(current.left))}${goesOn?.at ? goesOnSign : ''}</span>` : '';
  const title = escape([`Account: ${label}`, current.text, goesOn && goesOnText(goesOn)].filter(Boolean).join('\n'));
  if (session.purpose === 'setup' || !targets.length && !offers) return isDefault && !left && session.purpose !== 'setup' ? '' : `<span class="console-account-label" title="${title}">${left || escape(label)}</span>`;
  const available = session.draftSupported === true && !session.switching && !session.switchBlock;
  const menuId = `account-menu-${session.id}-${hostKey}`;
  const unavailable = session.switchBlock || (session.switching ? `${session.switchTitle || 'Switching'}.` : session.draftSupportReason || 'The CLI composer could not be verified for switching.');
  const move = isAgentChat(session) ? `<button role="menuitem" data-action="continue-chat" data-key="continue-chat" data-id="${session.id}"><span>Continue in another agent</span></button>` : '';
  const here = current.limit ? limitCard(current, { name: label }) : current.text ? `<p class="account-menu-current"><span>${escape(label)}</span><small>${escape(current.text)}</small></p>` : '';
  const others = current.low ? otherModelsMarkup(state, session, menuId, !available) : '';
  // An empty chat has nothing to go on with.
  const wait = goesOn || current.left === 0 && session.keepGoing && session.said ? `${goesOn ? `<p class="account-menu-note">${escape(goesOnText(goesOn))}</p>` : ''}<button role="menuitem" data-action="limit-wait" data-key="limit-wait" data-id="${session.id}" data-launch-id="${escape(session.launchId || '')}" data-method="${goesOn ? 'stop' : 'start'}"><span>${goesOn ? 'Stop waiting' : 'Go on when it is back'}</span></button>` : '';
  const item = (action, target, text, detail, disabled) => `<button role="menuitem" data-action="${action}" data-key="${action} ${escape(target.id)}" data-id="${session.id}" data-launch-id="${escape(session.launchId || '')}" data-target-account-id="${escape(target.id)}" data-label="${escape(target.label)}" ${disabled ? 'disabled' : ''}><span>${escape(text)}</span>${detail}</button>`;
  return `<div class="console-account-control"><button class="console-account-toggle" type="button" data-account-menu-toggle aria-haspopup="menu" aria-expanded="false" aria-controls="${menuId}" title="${title}" aria-label="${title.replaceAll('\n', ', ')}">${left || escape(label)}</button><div id="${menuId}" class="account-menu-items" popover="auto" role="menu" aria-label="Account">${here}${wait}${others}${
    targets.map(target => item('account-switch', target, `Switch to ${target.label}`, state ? limitLine(accountAllowance(state, session.provider, target.id)) : '', !available)).join('')}${
    available || !targets.length && !others ? '' : `<p class="account-menu-note">${escape(unavailable)}</p>`}${move}${
    targets.length ? `<div class="account-menu-more" role="group" aria-label="Set up an account">${targets.map(target => item('account-setup', target, `Set up ${target.label}`, '', false)).join('')}</div>` : ''}<button role="menuitem" data-action="manage-accounts" data-key="manage-accounts"><span>Manage accounts</span></button></div></div>`;
}
// Replaces the header control only when its markup changes. An open menu is updated in place, so it and its focus stay.
function replaceSwitchControl(host, selector, html, after) {
  const current = host.querySelector(selector), template = document.createElement('template');
  template.innerHTML = html; const next = template.content.firstElementChild;
  if (!current) { if (next) after?.after(next); return; }
  const stableMarkup = node => {
    const copy = node.cloneNode(true);
    copy.querySelector('[data-account-menu-toggle]')?.setAttribute('aria-expanded', 'false');
    copy.querySelector('.account-menu-items')?.removeAttribute('style');
    return copy.outerHTML;
  };
  if (next && stableMarkup(current) === stableMarkup(next)) return;
  const [toggle, fresh] = [current, next].map(node => node?.querySelector('[data-account-menu-toggle]'));
  if (fresh && current.querySelector('.account-menu-items:popover-open')) {
    toggle.innerHTML = fresh.innerHTML; toggle.title = fresh.title; toggle.setAttribute('aria-label', fresh.getAttribute('aria-label'));
    patchChildren(current.querySelector('.account-menu-items'), next.querySelector('.account-menu-items').innerHTML);
    return;
  }
  const focused = current.contains(document.activeElement);
  if (next) current.replaceWith(next); else current.remove();
  // Without a menu the terminal is what the person goes on with.
  if (focused) (fresh || host.querySelector('.xterm-helper-textarea'))?.focus({ preventScroll: true });
}
// Covers the terminal during a switch: the draft check types into it.
export function syncSwitchCover(body, session) {
  let cover = body.querySelector('.console-cover');
  if (!session.switching) { cover?.remove(); return; }
  if (!cover) {
    body.insertAdjacentHTML('beforeend', '<div class="console-cover" role="status"><span class="spinner" aria-hidden="true"></span><strong></strong><span data-step></span></div>');
    cover = body.lastElementChild;
  }
  for (const [selector, text] of [['strong', session.switchTitle], ['[data-step]', session.switchStep]]) {
    const node = cover.querySelector(selector);
    if (node.textContent !== (text || '')) node.textContent = text || '';
  }
}
export function syncConsoleSwitchUi(host, session, providerName, state) {
  replaceSwitchControl(host, '.console-account-control,.console-account-label', accountSwitchMenu(session, 'panel', providerName, state), host.querySelector('.panel-status'));
}

/** Closes the menu of a pressed item and gives the focus back to the button that opened it, which it returns. */
export function leaveAccountMenu(item) {
  const menu = item.closest('.account-menu-items[popover]'), toggle = menu?.parentElement?.querySelector('[data-account-menu-toggle]');
  menu?.hidePopover(); toggle?.focus({ preventScroll: true });
  return toggle;
}
// Installs the menu listeners and returns the menu item click actions.
export function installAccountMenus({ call, toast, renderPage, manage }) {
  function placeAccountPopover(toggle, menu) {
    const rect = toggle.getBoundingClientRect(), gutter = 8;
    const width = menu.getBoundingClientRect().width || 220;
    const height = menu.getBoundingClientRect().height || 140;
    const left = Math.max(gutter, Math.min(rect.left, window.innerWidth - width - gutter));
    const top = rect.bottom + height + gutter <= window.innerHeight
      ? rect.bottom + gutter
      : Math.max(gutter, rect.top - height - gutter);
    menu.style.left = `${left}px`; menu.style.top = `${top}px`;
    menu.style.maxHeight = `${Math.max(96, window.innerHeight - gutter * 2)}px`;
  }
  function repositionAccountPopovers() {
    for (const menu of document.querySelectorAll('.account-menu-items[popover]:popover-open')) {
      const toggle = menu.parentElement?.querySelector('[data-account-menu-toggle]');
      if (toggle?.getClientRects().length) placeAccountPopover(toggle, menu); else menu.hidePopover();
    }
  }
  const accountMenuPointerGestures = new Map();
  const accountMenuHasPointerGesture = menu => [...accountMenuPointerGestures.values()].includes(menu);
  function closeAccountMenuIfUnfocused(menu) {
    setTimeout(() => {
      if (menu.matches(':popover-open') && !menu.contains(document.activeElement) && !accountMenuHasPointerGesture(menu)) menu.hidePopover();
    }, 0);
  }
  document.addEventListener('pointerdown', event => {
    const menu = event.target.closest?.('.account-menu-items[popover]');
    if (!menu) return;
    accountMenuPointerGestures.set(event.pointerId, menu);
  }, true);
  document.addEventListener('pointerup', event => {
    const menu = accountMenuPointerGestures.get(event.pointerId);
    if (!menu) return;
    setTimeout(() => {
      if (accountMenuPointerGestures.get(event.pointerId) !== menu) return;
      accountMenuPointerGestures.delete(event.pointerId);
      closeAccountMenuIfUnfocused(menu);
    }, 500);
  }, true);
  document.addEventListener('pointercancel', event => {
    const menu = accountMenuPointerGestures.get(event.pointerId);
    if (!menu) return;
    accountMenuPointerGestures.delete(event.pointerId);
    closeAccountMenuIfUnfocused(menu);
  }, true);
  document.addEventListener('click', event => {
    const clickedMenu = event.target.closest?.('.account-menu-items[popover]');
    for (const [pointerId, menu] of accountMenuPointerGestures) if (!clickedMenu || clickedMenu === menu) accountMenuPointerGestures.delete(pointerId);
  }, true);
  window.addEventListener('blur', () => {
    const menus = new Set(accountMenuPointerGestures.values());
    accountMenuPointerGestures.clear();
    for (const menu of menus) if (menu.matches(':popover-open')) menu.hidePopover();
  });
  window.addEventListener('resize', repositionAccountPopovers);
  document.addEventListener('scroll', repositionAccountPopovers, true);
  document.addEventListener('click', event => {
    const toggle = event.target.closest('[data-account-menu-toggle]');
    if (!toggle) return;
    const menu = toggle.parentElement?.querySelector('.account-menu-items');
    if (!menu?.showPopover) { toast('This window cannot open the account menu. Update the Paddock web runtime.'); return; }
    event.preventDefault();
    if (menu.matches(':popover-open')) { menu.hidePopover(); return; }
    try {
      menu.showPopover(); placeAccountPopover(toggle, menu);
      toggle.setAttribute('aria-expanded', 'true');
      // A list without buttons takes the focus itself, so it closes with Escape and Tab like a menu.
      (menu.querySelector('[role="menuitem"]:not(:disabled)') || menu).focus({ preventScroll: true });
    } catch { toast('The account menu could not be opened.'); }
  }, true);
  document.addEventListener('toggle', event => {
    const menu = event.target;
    if (!menu.matches?.('.account-menu-items[popover]')) return;
    const toggle = menu.parentElement?.querySelector('[data-account-menu-toggle]');
    toggle?.setAttribute('aria-expanded', String(menu.matches(':popover-open')));
    if (!menu.matches(':popover-open') && modelLists.delete(menu.id)) renderPage();
  }, true);
  document.addEventListener('focusout', event => {
    const menu = event.target.closest?.('.account-menu-items[popover]');
    if (!menu) return;
    closeAccountMenuIfUnfocused(menu);
  }, true);
  document.addEventListener('keydown', event => {
    const menu = event.target.closest?.('.account-menu-items[popover]');
    // A held Enter presses once. Its repeats would open the closed menu again and press the next item.
    if (event.key === 'Enter' && event.repeat && (menu || event.target.closest?.('[data-account-menu-toggle]'))) { event.preventDefault(); return; }
    if (!menu) return;
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation();
      const toggle = menu.parentElement?.querySelector('[data-account-menu-toggle]');
      menu.hidePopover(); toggle?.focus({ preventScroll: true }); return;
    }
    const forward = ['ArrowDown', 'ArrowRight'].includes(event.key);
    if (!forward && !['ArrowUp', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
    const items = [...menu.querySelectorAll('[role="menuitem"]:not(:disabled)')];
    if (!items.length) return;
    const current = items.indexOf(document.activeElement);
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
      (current + (forward ? 1 : -1) + items.length) % items.length;
    event.preventDefault(); items[index].focus({ preventScroll: true });
  }, true);
  // The menu is as high as what it lists.
  function showModels() { renderPage(); repositionAccountPopovers(); }
  return {
    async 'show-models'(button) {
      const { id, launchId } = button.dataset, menu = button.closest('.account-menu-items'), list = {};
      // The menu closes without focus, and Safari gives a clicked button none.
      button.focus({ preventScroll: true }); modelLists.set(menu.id, list); showModels();
      try { list.models = await call('session.models', { id, launchId }); }
      catch (problem) { modelLists.delete(menu.id); throw problem; }
      finally { showModels(); }
      if (menu.contains(document.activeElement)) menu.querySelector('[data-action="use-model"]')?.focus();
    },
    // The console names each step of a change on a cover of its own.
    async 'use-model'(button) {
      const { id, launchId, model, label } = button.dataset; leaveAccountMenu(button);
      if ((await call('session.settings', { id, launchId, model, confirmConversationReload: true }))?.kept) return;
      toast(`Now using ${label}.`);
    },
    async 'limit-wait'(button) {
      const { id, launchId, method } = button.dataset; leaveAccountMenu(button);
      const { at } = await call(`workbench.waits.${method}`, { id, launchId });
      toast(method === 'stop' ? 'This chat no longer goes on by itself.' : goesOnText({ at }));
    },
    async 'account-switch'(button) {
      const { id, launchId, targetAccountId, label } = button.dataset; leaveAccountMenu(button);
      const switched = await call('session.switch', { id, launchId, targetAccountId });
      if (switched?.kept) return;
      toast(switched?.asks ? `${label} asks a question. Answer it in the console to continue.` : `Switched to ${label}.`);
    },
    async 'account-setup'(button) {
      const setup = await call('accounts.setup', { id: button.dataset.id, launchId: button.dataset.launchId, targetAccountId: button.dataset.targetAccountId });
      leaveAccountMenu(button);
      if (setup?.cwd) toast(`Setup console opened in ${setup.cwd}.`);
    },
    'manage-accounts'(button) { leaveAccountMenu(button); manage(); }
  };
}
