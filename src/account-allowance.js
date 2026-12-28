// What an account has left, in the few words a console header or menu can hold.
// Freshness and readings come from the server's usageChecks; nothing is guessed.
import { quotaState, remainingPercent } from './quota-state.js';
import { limitAccountId } from './ui/providers.js';
import { amountLeft, usageSpan, windowLabel } from './ui/format.js';

export const LOW_PERCENT = 10, SIGN_IN = 'Sign in needed';
/** The limits of an account that still hold. One that has reset since it was read says nothing about now. Two readings of
 *  one account can differ in age, so each limit keeps the age of its own. */
function accountWindows(state, id, check, now) {
  const readings = check?.lastReadings?.length ? check.lastReadings : (state?.limits || []).filter(item => limitAccountId(item) === id);
  return readings.flatMap(({ windows, staleReason = check?.staleReason }) => (windows || [])
    .filter(window => !(Number.isFinite(window.resetsAt) && window.resetsAt <= now))
    .map(window => ({ ...window, old: !!staleReason && staleReason !== 'reset-passed' })));
}
/** { left, low, text, back, old, limit } for one account. left is null while it is unknown, back is the time until the limit
 *  is full again, such as "4h 12m", limit names it, and text says everything in one line. With the model `group` that a
 *  console uses, only the limits of that group count. */
export function accountAllowance(state, provider, accountId, now = Date.now(), group = null) {
  const id = accountId || `${provider}:default`;
  const check = state?.usageChecks?.find(item => item.accountId === id);
  const { primary } = quotaState(provider, accountWindows(state, id, check, now).filter(window => !group || !window.modelGroup || window.modelGroup === group));
  if (check?.status === 'sign-in' && !primary) return { left: null, low: false, text: SIGN_IN };
  if (primary?.unlimited || check?.status === 'no-quota') return { left: 100, low: false, text: 'No limit' };
  const left = remainingPercent(primary?.usedPercent);
  // Some agents have no limits that Paddock can read.
  if (left === null && ['unsupported', 'not-isolated'].includes(check?.status)) return { left: null, low: false, text: 'Limits unknown' };
  if (left === null) return { left: null, low: false, text: 'Limits not checked yet' };
  const back = Number.isFinite(primary.resetsAt) && primary.resetsAt > now ? usageSpan(primary.resetsAt - now) : '';
  const span = primary.label || windowLabel(primary.minutes);
  return { left, low: left <= LOW_PERCENT, back, old: primary.old, limit: span, text: `${amountLeft(left)} (${span})${back && `, resets in ${back}`}${primary.old ? ', old reading' : ''}` };
}
export const consoleAllowance = (state, session, now) => accountAllowance(state, session.provider, session.accountId, now, session.limitGroup);
/** The limits of the other model groups in a console's account that have something left, the most first, each with its `group`.
 *  Empty while they are unknown, and null for an agent without groups or when those are used up as well. */
export function otherLimits(state, { provider, accountId, limitGroup }, now = Date.now()) {
  if (!limitGroup) return null;
  const id = accountId || `${provider}:default`, windows = accountWindows(state, id, state?.usageChecks?.find(item => item.accountId === id), now);
  const others = [...new Set(windows.map(window => window.modelGroup))].filter(group => group && group !== limitGroup).map(group => ({ group, ...accountAllowance(state, provider, accountId, now, group) }));
  const known = others.filter(({ left }) => left !== null).sort((a, b) => b.left - a.left);
  return known.length && known[0].low ? null : known.filter(({ low }) => !low);
}
/** Accounts with the most left first; unknown ones after the known. */
export const byAllowance = (state, provider) => (a, b) =>
  (accountAllowance(state, provider, b.id).left ?? -1) - (accountAllowance(state, provider, a.id).left ?? -1);
