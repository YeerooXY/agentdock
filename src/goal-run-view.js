// What the window says about a run that goes on: how much time it has, when its agent last did something, and how many
// files it changed. Only words and markup, like goals-view.js.
import { escapeHtml as e } from './html-escape.js';
import { clock, usageSpan } from './ui/format.js';
import { icon } from './ui/icons.js';

// The places of the slider in minutes. The last one has no limit.
export const TIMES = [30, 60, 120, 180, 240, 300, 360, 420, 480, 540, 600, 720, 960, 1440, 0];
const DAY = 24 * 60, FRESH_MS = 90_000;
const length = minutes => !minutes ? 'No limit' : minutes < 60 ? `${minutes} minutes` : minutes === 60 ? '1 hour' : minutes % 60 ? usageSpan(minutes * 60_000) : `${minutes / 60} hours`;
const until = (minutes, now) => { const at = now + minutes * 60_000; return minutes < DAY ? clock(at) : new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
const lines = ({ added = 0, removed = 0 }) => `<span class="goal-lines">${added ? `<b data-side="added">+${added.toLocaleString('en')}</b>` : ''}${removed ? `<b data-side="removed">−${removed.toLocaleString('en')}</b>` : ''}</span>`;
export { lines as changedLines };

/** What is left in minutes: all of it before the start, null without a limit. */
function left(goal, now) {
  if (!goal.startedAt) return goal.minutes || null;
  const ms = goal.state === 'paused' ? goal.left : goal.stopAt === null ? null : goal.stopAt - (goal.endedAt || now);
  return ms === null || ms === undefined ? null : Math.max(1, Math.round(ms / 60_000));
}
/** The words beside the slider. Nothing ends while it is paused, so there is no clock time then. */
export function timeWords(goal, chosen, now = Date.now()) {
  const minutes = chosen === undefined ? left(goal, now) : chosen;
  return minutes ? `${length(minutes)}${goal.state === 'paused' ? '' : `, until ${until(minutes, now)}`}` : 'No limit';
}
export function timeSlider(goal, chosen, now = Date.now()) {
  const minutes = chosen === undefined ? left(goal, now) : chosen, at = minutes ? TIMES.findIndex(value => !value || value >= minutes) : TIMES.length - 1, words = timeWords(goal, chosen, now);
  return `<label class="goal-length"><span>${goal.startedAt ? 'Time left' : 'Stop after'}<output>${e(words)}</output></span>
    <input type="range" name="goal-minutes" min="0" max="${TIMES.length - 1}" step="1" value="${at}" style="--fill:${at / (TIMES.length - 1)}" aria-valuetext="${e(words)}"><span class="goal-ends" aria-hidden="true"><i>${length(TIMES[0])}</i><i>No limit</i></span></label>`;
}

const doing = { reading: ({ read, total }) => total ? `Reads the chat, ${read.toLocaleString('en')} of ${total.toLocaleString('en')} tokens` : 'Reads the chat', generating: () => 'Writes' };
/** When the agent last did something, and what. A clock time stays right without counting on. */
export function pulseLine(goal, now = Date.now()) {
  const { pulse } = goal; if (!pulse) return '';
  const ago = now - pulse.at, state = pulse.asks ? 'asks' : pulse.quiet ? 'quiet' : 'alive', step = pulse.step, time = step && now - step.since >= 60_000 ? `, ${usageSpan(now - step.since, Math.floor)}` : '';
  const words = pulse.asks ? 'Waits for your answer in the console' : pulse.quiet ? `Nothing new since ${clock(pulse.at)}` : `Active ${ago < FRESH_MS ? 'just now' : `${usageSpan(ago, Math.floor)} ago`}`;
  const what = pulse.model && !step ? doing[pulse.model.state]?.(pulse.model) : step ? `${step.name === 'Thinking' ? 'Thinks' : step.summary || step.name}${time}` : '';
  return `<div class="goal-pulse" data-state="${state}"><i class="goal-beat" aria-hidden="true"></i><div><strong>${words}</strong>${what && !pulse.asks ? `<span>${e(what)}</span>` : ''}</div></div>`;
}
/** That it got stuck, for the person who looks at it the next morning. A pause gives its own reason. */
export const stuckLine = ({ stuck, state }) => stuck && state !== 'paused' ? `<p class="goal-stuck">${stuck.times === 1 ? `It got stuck at ${clock(stuck.at)}` : `It got stuck ${stuck.times} times, the last time at ${clock(stuck.at)}`}. Paddock sent the task again.</p>` : '';

export function filesRow({ changes, state }) {
  if (changes?.files === 0) return `<p class="goal-files">${icon('file')}<span>No changed files${['working', 'checking', 'waiting'].includes(state) ? ' yet' : ''}</span></p>`;
  // Without a number the PC has not looked yet, or could not. The view says why.
  return `<button type="button" class="goal-files" data-goal="files">${icon('file')}<span>${!changes ? 'Changed files' : changes.files === 1 ? '1 changed file' : `${changes.files.toLocaleString('en')} changed files`}</span>${lines(changes || {})}${icon('down')}</button>`;
}
