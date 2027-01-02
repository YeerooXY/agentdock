// Shared text formatting for desktop pages and console panels.
import { escapeHtml as escape } from '../html-escape.js';

export const number = value => Number.isFinite(value) ? Intl.NumberFormat('en', { notation: value >= 10000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(value) : '—';
export const statusLabels = { open: 'Open', active: 'Thinking', ready: 'Ready', attention: 'Needs you', error: 'Error', limit: 'Limit reached', running: 'Still running', ended: 'Ended', recent: 'Recent', interrupted: 'Interrupted' };
export function age(at) {
  if (!at) return 'Not connected';
  const minutes = Math.max(0, Math.floor((Date.now() - at) / 60000));
  return minutes < 1 ? 'Just updated' : minutes < 60 ? `${minutes}m ago` : `${Math.floor(minutes / 60)}h ago`;
}
export function windowLabel(minutes) { return minutes === 10080 ? 'Weekly' : minutes === 300 ? '5-hour' : minutes == null ? 'Usage window' : minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60}-hour` : `${minutes} min`; }
// Durations read "1d 13h", "5h 1m" or "12m": no zero units, no leading zeros.
// Time until a reset rounds up; time since a reading rounds down.
export function usageSpan(ms, round = Math.ceil) {
  const total = Math.max(1, round(ms / 60000)), d = Math.floor(total / 1440), h = Math.floor(total % 1440 / 60), m = total % 60;
  return d ? (h ? `${d}d ${h}h` : `${d}d`) : h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}
/** What is left of a limit. A last bit of it is not shown as nothing. */
export const amountLeft = left => left === 0 ? 'Used up' : `${left < 1 ? '<1' : Math.round(left)}% left`;
// Dates and times read the same on every page: "26 December 2026", "19:30", "26 Dec 2026, 19:30".
const written = options => at => new Date(at).toLocaleString('en-GB', options);
export const day = written({ day: 'numeric', month: 'long', year: 'numeric' });
export const clock = written({ hour: '2-digit', minute: '2-digit' });
export const dayAndTime = written({ dateStyle: 'medium', timeStyle: 'short' });
/** A time as people say it: "today at 09:00", "Monday at 09:00" within a week, "3 January at 09:00" after that. */
export function nearTime(at, now = Date.now()) {
  const midnight = value => new Date(value).setHours(0, 0, 0, 0), days = Math.round((midnight(at) - midnight(now)) / 86_400_000);
  const year = new Date(at).getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' };
  const name = { '-1': 'yesterday', 0: 'today', 1: 'tomorrow' }[days] || (Math.abs(days) < 7 ? written({ weekday: 'long' }) : written({ day: 'numeric', month: 'long', ...year }))(at);
  return `${name} at ${clock(at)}`;
}
/** The same words at the start of a sentence. */
export const capital = text => text.slice(0, 1).toUpperCase() + text.slice(1);
export function badge(status) { return `<span class="status ${escape(status)}"><span class="dot"></span>${escape(statusLabels[status] || status)}</span>`; }
export function pageHeading(eyebrow, title, description, action = '') {
  return `<div class="page-heading"><div><div class="eyebrow">${eyebrow}</div><h1>${title}</h1><p>${description}</p></div>${action}</div>`;
}
