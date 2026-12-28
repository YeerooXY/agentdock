// A usage limit as a card: a large number and a row of cells that empties like a tank.
// The phone draws the same one (limit_card.dart). account-menu.css gives it its look.
import { escapeHtml as escape } from '../html-escape.js';
import { amountLeft } from './format.js';

const CELLS = 20;
const capital = text => text.charAt(0).toUpperCase() + text.slice(1);

/** "Gemini weekly" is the weekly limit of the Gemini models. The limit of a whole account has no owner. */
export function limitParts(limit) {
  const parts = /^(.*?)\s*\b(weekly|daily|monthly|\d+[- ]hours?)$/i.exec(limit);
  if (!parts) return { owner: '', span: limit };
  return { owner: parts[1].replaceAll(' / ', ' and '), span: `${capital(parts[2].toLowerCase().replace(/[- ]hours?$/, '-hour'))} limit` };
}

/** What an account has left in the row that switches to it: the amount, and below it which limit that is. */
export function limitLine({ left, low, back, old, limit, text }) {
  if (!limit) return `<small>${escape(text)}</small>`;
  const { owner, span } = limitParts(limit), when = back && `${left === 0 ? 'back' : 'full again'} in ${back}`;
  return `<b${low ? ' class="limit-low"' : ''}>${escape(amountLeft(left))}</b><small>${escape([owner ? `${owner} ${span.toLowerCase()}` : span, when, old && 'old reading'].filter(Boolean).join(', '))}</small>`;
}

/** The allowance comes from account-allowance.js. `name` stands for a limit without an owner, and `more` goes below the cells. */
export function limitCard({ left, low, back, old, limit, text }, { name = '', more = '' } = {}) {
  const { owner, span } = limitParts(limit), title = owner || name || span, used = left === 0;
  const value = !used ? `<b>${left < 1 ? '&lt;1' : Math.round(left)}%</b> left` : back ? `back in <b>${back}</b>` : '<b>Used up</b>';
  const state = !back ? '' : used ? 'used up' : `full again in ${back}`;
  const foot = capital([[title === span ? '' : span, state].filter(Boolean).join(used ? ' ' : ', '), old && 'old reading'].filter(Boolean).join(', '));
  // Something that is left is never shown as empty.
  const lit = used ? 1 : Math.max(1, Math.round(left / 100 * CELLS));
  return `<div class="limit-card${low ? ' limit-low' : ''}" role="group" aria-label="${escape(`${title}, ${text}`)}">
    <p class="limit-head" aria-hidden="true"><strong>${escape(title)}</strong><span>${value}</span></p>
    <p class="limit-cells" aria-hidden="true">${Array.from({ length: CELLS }, (_, at) => at < lit ? `<i style="--at:${at}"></i>` : '<i></i>').join('')}</p>
    ${foot ? `<p class="limit-foot" aria-hidden="true">${escape(foot)}</p>` : ''}${more}</div>`;
}
