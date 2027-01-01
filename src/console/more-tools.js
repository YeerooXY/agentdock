// "More tools" in a narrow console header. The container rules in theme-system.css hide the
// tools that do not fit; this menu lists exactly those and presses the hidden button itself.
// Opening, placement and arrow keys come from account-menu.js.
import { escapeHtml as escape } from '../html-escape.js';
import { icon } from '../ui/icons.js';

// A gradient defined inside a hidden button does not paint, so its copy uses the text colour.
const picture = tool => tool.innerHTML.replace(/url\(#[^)]+\)/g, 'currentColor');
const hiddenTools = header => [...header.querySelectorAll('.console-tools button, [data-delegate-toggle]')].filter(tool => !tool.getClientRects().length);

/** A tool of a console header, or the menu that holds it while the header is too narrow. */
export const reachableTool = tool => !tool || tool.getClientRects().length ? tool : tool.closest('.console-panel-header')?.querySelector('.console-more-tools > button');

export const moreTools = slot => `<div class="console-more-tools"><button type="button" class="icon-button" data-account-menu-toggle aria-haspopup="menu" aria-expanded="false" aria-controls="more-tools-${slot}" aria-label="More tools for console ${slot}" title="More tools">${icon('more')}</button><div class="account-menu-items" id="more-tools-${slot}" popover="auto" role="menu" aria-label="Tools for console ${slot}"></div></div>`;

export function installMoreTools() {
  let tools = [];
  document.addEventListener('beforetoggle', event => {
    const menu = event.target;
    if (event.newState !== 'open' || !menu.matches?.('.console-more-tools > [popover]')) return;
    tools = hiddenTools(menu.closest('.console-panel-header'));
    menu.innerHTML = tools.map((tool, index) => `<button type="button" role="menuitem" data-header-tool="${index}" aria-disabled="${tool.disabled}"><span aria-hidden="true">${picture(tool)}</span>${escape(tool.title)}</button>`).join('');
  }, true);
  document.addEventListener('click', event => {
    const item = event.target.closest?.('[data-header-tool]'); if (!item) return;
    const menu = item.closest('[popover]'), tool = tools[Number(item.dataset.headerTool)];
    // Text size is pressed several times in a row, so its menu stays open. The menu closes
    // once focus leaves it, and Safari gives a clicked button no focus.
    if (tool?.dataset.textSize) {
      tool.click(); item.focus({ preventScroll: true });
      for (const other of menu.children) other.setAttribute('aria-disabled', String(tools[Number(other.dataset.headerTool)].disabled));
      return;
    }
    // Focus returns to the menu button when the tool's dialog closes.
    const toggle = menu.parentElement.querySelector('[data-account-menu-toggle]');
    menu.hidePopover(); toggle.focus({ preventScroll: true }); tool?.click();
  });
}
