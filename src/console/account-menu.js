// Account menus in console headers: popover markup, placement and
// keyboard handling, which more-tools.js shares. Switching itself goes through the app's click actions.
import { escapeHtml as escape } from '../html-escape.js';
import { accountAllowance, byAllowance, consoleAllowance, otherModels } from '../account-allowance.js';
import { setBusy } from '../ui/busy.js';
import { isAgentChat } from './panels.js';

/** `state` adds what each account has left; without it the menu only names accounts. */
export function accountSwitchMenu(session, hostKey, providerName, state = null) {
  if (session.taskId || session.purpose === 'login') return '';
  const current = state ? consoleAllowance(state, session) : { low: false, text: '' };
  // An agent without account switching has a menu once its account is nearly used up.
  const switches = session.switchMethod === 'resume', goesOn = current.low && isAgentChat(session);
  if (!switches && !goesOn) return '';
  const targets = switches ? (session.switchTargets || []).filter(target => target.ready) : [];
  if (state) targets.sort(byAllowance(state, session.provider));
  // The default account needs no label; a switch menu names it by provider only.
  const isDefault = !session.accountId || /:default$/.test(session.accountId);
  const label = isDefault ? providerName(session.provider) : session.accountLabel || providerName(session.provider);
  // The header shows the allowance only once it is nearly gone.
  const left = current.low ? `<span class="console-account-left">${current.left === 0 ? 'Used up' : `${Math.round(current.left)}% left`}</span>` : '';
  const title = escape([`Account: ${label}`, current.text].filter(Boolean).join('\n'));
  if (session.purpose === 'setup' || !targets.length && !goesOn) return isDefault && !left && session.purpose !== 'setup' ? '' : `<span class="console-account-label" title="${title}">${left || escape(label)}</span>`;
  const available = session.draftSupported === true && !session.switching && !session.switchBlock;
  const menuId = `account-menu-${session.id}-${hostKey}`;
  const unavailable = session.switchBlock || (session.switching ? `${session.switchTitle || 'Switching'}.` : session.draftSupportReason || 'The CLI composer could not be verified for switching.');
  const move = isAgentChat(session) ? `<button role="menuitem" data-action="continue-chat" data-id="${session.id}"><span>Continue in another agent</span></button>` : '';
  // The account has models that count against another limit. The agent's own list offers them.
  const others = current.low ? otherModels(state, session) : null;
  const models = others ? `<p class="account-menu-note">Other models ${others.text ? `have ${escape(others.text)}` : 'use another limit'}. Type /model in the console to choose one.</p>` : '';
  const item = (action, target, text, detail, disabled) => `<button role="menuitem" data-action="${action}" data-id="${session.id}" data-launch-id="${escape(session.launchId || '')}" data-target-account-id="${escape(target.id)}" data-label="${escape(target.label)}" ${disabled ? 'disabled' : ''}><span>${escape(text)}</span>${detail ? `<small>${escape(detail)}</small>` : ''}</button>`;
  return `<div class="console-account-control"><button class="console-account-toggle" type="button" data-account-menu-toggle aria-haspopup="menu" aria-expanded="false" aria-controls="${menuId}" title="${title}" aria-label="${title.replace('\n', ', ')}">${left || escape(label)}</button><div id="${menuId}" class="account-menu-items" popover="auto" role="menu" aria-label="Account">${
    current.text ? `<p class="account-menu-current"><span>${escape(label)}</span><small>${escape(current.text)}</small></p>` : ''}${models}${
    targets.map(target => item('account-switch', target, `Switch to ${target.label}`, state ? accountAllowance(state, session.provider, target.id).text : '', !available)).join('')}${
    available || !targets.length ? '' : `<p class="account-menu-note">${escape(unavailable)}</p>`}${move}${
    targets.length ? `<div class="account-menu-more" role="group" aria-label="Set up an account">${targets.map(target => item('account-setup', target, `Set up ${target.label}`, '', false)).join('')}</div>` : ''}</div></div>`;
}
// Replaces the header control only when its markup changes. While the menu is open,
// new readings update its texts in place, so the menu and its focus stay.
function replaceSwitchControl(host, selector, html, after) {
  const current = host.querySelector(selector), template = document.createElement('template');
  template.innerHTML = html; const next = template.content.firstElementChild;
  if (current && !next) current.remove();
  else if (!current && next) after?.after(next);
  else if (current && next) {
    const stableMarkup = node => {
      const copy = node.cloneNode(true);
      copy.querySelector('[data-account-menu-toggle]')?.setAttribute('aria-expanded', 'false');
      copy.querySelector('.account-menu-items')?.removeAttribute('style');
      return copy.outerHTML;
    };
    if (stableMarkup(current) === stableMarkup(next)) return;
    const key = button => [button.dataset.action, button.dataset.targetAccountId, button.dataset.launchId, button.disabled].join(' ');
    const items = node => new Map([...node.querySelectorAll('[role="menuitem"]')].map(button => [key(button), button]));
    const shown = items(current), wanted = items(next);
    if (current.querySelector('.account-menu-items:popover-open') && shown.size === wanted.size && [...wanted.keys()].every(name => shown.has(name))) {
      for (const [name, button] of wanted) shown.get(name).innerHTML = button.innerHTML;
      return;
    }
    const focused = current.contains(document.activeElement);
    current.replaceWith(next);
    if (focused) next.querySelector('[data-account-menu-toggle]')?.focus({ preventScroll: true });
  }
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
export function installAccountMenus({ call, toast }) {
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
      menu.querySelector('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
    } catch { toast('The account menu could not be opened.'); }
  }, true);
  document.addEventListener('toggle', event => {
    const menu = event.target;
    if (!menu.matches?.('.account-menu-items[popover]')) return;
    const toggle = menu.parentElement?.querySelector('[data-account-menu-toggle]');
    toggle?.setAttribute('aria-expanded', String(menu.matches(':popover-open')));
  }, true);
  document.addEventListener('focusout', event => {
    const menu = event.target.closest?.('.account-menu-items[popover]');
    if (!menu) return;
    closeAccountMenuIfUnfocused(menu);
  }, true);
  document.addEventListener('keydown', event => {
    const menu = event.target.closest?.('.account-menu-items[popover]');
    if (!menu) return;
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation();
      const toggle = menu.parentElement?.querySelector('[data-account-menu-toggle]');
      menu.hidePopover(); toggle?.focus({ preventScroll: true }); return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const items = [...menu.querySelectorAll('[role="menuitem"]:not(:disabled)')];
    if (!items.length) return;
    const current = items.indexOf(document.activeElement);
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
      (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    event.preventDefault(); items[index].focus({ preventScroll: true });
  }, true);
  return {
    async 'account-switch'(button) {
      const label = button.dataset.label; let switched; setBusy(button);
      try { switched = await call('session.switch', { id: button.dataset.id, launchId: button.dataset.launchId, targetAccountId: button.dataset.targetAccountId }); }
      finally { setBusy(button, false); }
      toast(switched?.asks ? `${label} asks a question. Answer it in the console to continue.` : `Switched to ${label}.`);
    },
    async 'account-setup'(button) {
      const setup = await call('accounts.setup', { id: button.dataset.id, launchId: button.dataset.launchId, targetAccountId: button.dataset.targetAccountId });
      leaveAccountMenu(button);
      if (setup?.cwd) toast(`Setup console opened in ${setup.cwd}.`);
    }
  };
}
