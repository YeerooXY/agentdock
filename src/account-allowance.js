// What an account has left, in the few words a console header or menu can hold.
// Freshness and readings come from the server's usageChecks; nothing is guessed.
import { quotaState, remainingPercent } from './quota-state.js';
import { limitAccountId } from './ui/providers.js';
import { usageSpan, windowLabel } from './ui/format.js';

export const LOW_PERCENT = 10, SIGN_IN = 'Sign in needed';
/** { left, low, text } for one account; left is null while it is unknown. */
export function accountAllowance(state, provider, accountId, now = Date.now()) {
  const id = accountId || `${provider}:default`;
  const check = state?.usageChecks?.find(item => item.accountId === id);
  const readings = check?.lastReadings?.length ? check.lastReadings : (state?.limits || []).filter(item => limitAccountId(item) === id);
  const { primary } = quotaState(provider, readings.flatMap(reading => reading.windows || []));
  if (check?.status === 'sign-in' && !primary) return { left: null, low: false, text: SIGN_IN };
  if (primary?.unlimited || check?.status === 'no-quota') return { left: 100, low: false, text: 'No limit' };
  const left = remainingPercent(primary?.usedPercent);
  // Some agents have no limits that Paddock can read.
  if (left === null && ['unsupported', 'not-isolated'].includes(check?.status)) return { left: null, low: false, text: 'Limits unknown' };
  if (left === null || check?.staleReason === 'reset-passed') return { left: null, low: false, text: 'Limits not checked yet' };
  const reset = Number.isFinite(primary.resetsAt) && primary.resetsAt > now ? `, resets in ${usageSpan(primary.resetsAt - now)}` : '';
  const span = primary.label || windowLabel(primary.minutes);
  const amount = left === 0 ? 'Used up' : `${Math.round(left)}% left`;
  return { left, low: left <= LOW_PERCENT, text: `${amount} (${span})${reset}${check?.stale ? ', old reading' : ''}` };
}
/** Accounts with the most left first; unknown ones after the known. */
export const byAllowance = (state, provider) => (a, b) =>
  (accountAllowance(state, provider, b.id).left ?? -1) - (accountAllowance(state, provider, a.id).left ?? -1);
