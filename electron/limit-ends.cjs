'use strict';
// When a used up limit has something left again, for everything that waits for it.
const { accountAllowance } = require('./task-routing.cjs');
const { settingsAdapter } = require('./provider-settings.cjs');

const MINUTE = 60_000;

/** The moment in which the used up limit of a chat ends, or null while it has something left. What a chat is opened
 *  with counts like the chat itself: the agent, the account and the model. */
function limitEnds(chat, limits, now = Date.now()) {
  const group = settingsAdapter(chat.provider).limitGroup(chat), { blocked, windows } = accountAllowance(chat.accountId || `${chat.provider}:default`, limits, now, group);
  // A used up limit stays used up until it resets, also when nobody read it since. Without its group a chat can be one
  // of those that still have something left.
  const used = windows.filter(window => window.status !== 'unknown' && window.usedPercent >= 100 && window.resetsAt > now), sure = group || !windows.some(window => window.modelGroup);
  if (!blocked && !(sure && used.length)) return null;
  return Math.max(now + MINUTE, used.length ? Math.max(...used.map(window => window.resetsAt)) + MINUTE : now + 30 * MINUTE);
}
module.exports = { limitEnds };
