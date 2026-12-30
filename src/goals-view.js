// What the window says about a goal: the words, the pictures and the controls. No state is kept here.
import { accountMark } from './account-identity.js';
import { escapeHtml as e } from './html-escape.js';
import { clock, usageSpan } from './ui/format.js';
import { icon } from './ui/icons.js';
import { filesRow, pulseLine, stuckLine, timeSlider } from './goal-run-view.js';

const CHECKS = { try: ['pointer', 'Paddock tries it'], look: ['image', 'A second agent looks at pictures'], test: ['terminal', ''], read: ['file', 'A second agent reads the code'], claim: ['search', 'A second agent tries to disprove it'], you: ['person', 'You decide'] };
const elapsed = goal => usageSpan((goal.endedAt || Date.now()) - goal.startedAt, Math.floor);
const isTrue = point => point.status === 'ok';
// With one point at a time: the one that the agent has now.
const isNow = (goal, point) => goal.now === point.id && !isTrue(point);
// The key keeps one button from turning into another below the hand when the page is brought up to date.
const button = (action, label, look = 'secondary', more = '', key = action) => `<button type="button" class="${look}" data-goal="${action}" data-key="${key}" ${more}>${label}</button>`;
const picture = (item, label) => `<span class="preview-frame"><span class="spinner" aria-hidden="true"></span><img data-picture="${e(item.id)}" alt="${e(label)}"><span class="preview-missing">Picture unavailable</span></span>`;

export const settingUp = goal => ['planning', 'asking', 'draft', 'failed'].includes(goal.state);
export const running = goal => ['working', 'checking', 'waiting'].includes(goal.state);

/** What happens now, in a few words. */
export function headline(goal) {
  if (goal.state === 'planning') return 'Writing down when it is finished';
  if (goal.state === 'asking') return goal.questions.length === 1 ? 'One question before it starts' : `${goal.questions.length} questions before it starts`;
  if (goal.state === 'draft') return 'The list is ready to start';
  if (goal.state === 'failed') return 'The list could not be written';
  if (goal.state === 'checking') return ({ tests: 'Running the tests', app: 'Trying it in the app', code: 'Reading the code', claims: 'Looking for mistakes in the text' })[goal.stage] || 'Checking the work';
  if (goal.state === 'waiting') return goal.waitUntil ? `Limit used up. Goes on at ${clock(goal.waitUntil)}` : goal.reason ? 'Waiting for the model on this PC' : 'Waiting for the limit';
  if (goal.state === 'paused') return goal.reason || 'Paused';
  if (goal.state === 'yours') return 'Ready for you to look at';
  if (goal.state === 'done') return 'Finished';
  return goal.points.some(isTrue) ? count(goal) : 'Working on it';
}

/** The same for the bar under the console, where nothing else says which point it is, or that nothing comes any more. */
export const barLine = goal => goal.pulse?.quiet ? `Nothing new since ${clock(goal.pulse.at)}` : goal.state === 'working' && goal.points.find(point => isNow(goal, point))?.text || headline(goal);

const count = goal => `${goal.points.filter(isTrue).length} of ${goal.points.length} are true`;
/** One short bar for each point. It is read out where the words beside it name the point. */
export const progress = goal => `<span class="goal-progress" ${goal.points.some(point => isNow(goal, point)) ? `role="img" aria-label="${count(goal)}"` : 'aria-hidden="true"'}>${goal.points.map(point => `<i data-status="${isNow(goal, point) ? 'now' : e(point.status)}"></i>`).join('')}</span>`;

function mark(point, asking, now) {
  const [name, picture, label] = isTrue(point) ? ['ok', 'check', 'True'] : now ? ['now', 'play', 'Working on this now'] : point.status === 'bad' ? ['bad', 'close', 'Not true yet']
    : point.check === 'you' ? ['you', 'person', asking ? 'You decide now' : 'You decide at the end'] : ['wait', '', 'Not checked yet'];
  return `<span class="goal-mark" data-mark="${name}" role="img" aria-label="${label}">${picture ? icon(picture) : ''}</span>`;
}
const how = point => point.check === 'test' ? point.command || '' : CHECKS[point.check]?.[1] || '';

export const newGoal = text => ({ title: 'What should be finished?',
  body: `<textarea name="goal-text" maxlength="4000" rows="4" aria-labelledby="goal-title">${e(text)}</textarea>`, below: button('start', 'Continue', 'primary') });

function waits(goal) {
  const failed = goal.state === 'failed';
  return { title: headline(goal), body: `<p class="goal-wish">${e(goal.text)}</p>${failed ? `<p>${e(goal.reason)}</p>` : `<div class="goal-now">${goal.helper ? accountMark(goal.helper.provider) : ''}<span class="spinner" role="img" aria-label="Working"></span></div>`}`,
    below: failed ? button('retry', 'Try again', 'primary') : '' };
}

function asks(goal, { at, answers }) {
  const { question, options } = goal.questions[at], own = answers[at] && !options.includes(answers[at]) ? answers[at] : '';
  return { title: question,
    body: `<div class="goal-options">${options.map((option, index) => button('option', e(option), 'goal-option', `data-index="${index}"${answers[at] === option ? ' data-chosen' : ''}`, `option${index}`)).join('')}</div>
      <div class="goal-line"><input name="goal-own" maxlength="400" autocomplete="off" aria-label="Another answer" placeholder="Something else" value="${e(own)}">${button('own', 'Use this')}</div>`,
    below: `${at ? button('before', 'Question before') : ''}<span class="goal-count">${goal.questions.length > 1 ? `${at + 1} of ${goal.questions.length}` : ''}</span>${button('decide', 'Decide for me')}` };
}

/** Who checks the work. The first choice takes whoever has something left of the limit. */
const checker = goal => (goal.checkers?.length || 0) < 2 && !goal.checker ? '' : `<label class="goal-by">Checked by<select name="goal-checker">${[{ id: '', label: 'Any agent' }, ...goal.checkers].map(item => `<option value="${e(item.id)}"${item.id === (goal.checker || '') ? ' selected' : ''}>${e(item.label)}</option>`).join('')}</select></label>`;

const agrees = (goal, chosen) => ({ title: 'Finished when all of this is true',
  body: `<ul class="goal-list">${goal.points.map((point, index) => `<li data-key="${e(point.id)}"><span class="goal-kind" data-kind="${e(point.check)}" aria-hidden="true">${icon(CHECKS[point.check]?.[0] || 'file')}</span>
      <div><textarea name="goal-point" data-id="${e(point.id)}" rows="1" maxlength="300" aria-label="Point ${index + 1}">${e(point.text)}</textarea><small>${e(how(point))}</small></div>
      ${goal.points.length > 1 ? `<button type="button" class="icon-button" data-goal="remove" data-id="${e(point.id)}" aria-label="Remove: ${e(point.text)}" title="Remove">${icon('close')}</button>` : ''}</li>`).join('')}</ul>
    ${goal.points.length < 8 ? `<div class="goal-line"><input name="goal-more" maxlength="300" autocomplete="off" aria-label="Another point" placeholder="Something else that has to be true">${button('add', 'Add')}</div>` : ''}
    ${goal.app?.start ? `<p>Paddock opens the app with <code>${e(goal.app.start)}</code></p>` : ''}`,
  below: `${timeSlider(goal, chosen)}${checker(goal)}${button('begin', 'Start', 'primary')}` });

/** One point with its mark and the last finding. With notes for the chats after it, a click shows them below. */
function pointText(point, marked, open) {
  const text = `${marked}<span><strong>${e(point.text)}</strong>${point.note ? `<small>${e(point.note)}</small>` : ''}</span>`;
  if (!point.wrote) return `<div>${text}</div>`;
  return `<button type="button" data-goal="notes" data-id="${e(point.id)}" aria-expanded="${open}">${text}${icon('down')}</button>${open ? `<section aria-label="Notes of the agent"><h3>Notes of the agent</h3><p>${e(point.wrote)}</p></section>` : ''}`;
}

function proof(goal, provider, unfolded, chosen) {
  const shown = goal.points.find(point => point.status === 'bad' && point.pictures?.length) || goal.points.findLast(point => point.pictures?.length);
  const asking = goal.state === 'yours', worker = goal.state === 'checking' ? goal.helper?.provider || provider : provider;
  const frames = (point, list) => list.map((item, index) => `<button type="button" class="preview-picture" data-goal="picture" data-id="${e(item.id)}"${item.ratio ? ` style="--ratio:${Number(item.ratio)}"` : ''} aria-label="Enlarge ${e(point.text)}, picture ${index + 1}">${picture(item, '')}</button>`).join('');
  return { title: goal.text, wide: true,
    live: `<div class="goal-now">${accountMark(worker)}<div><strong role="status">${e(headline(goal))}</strong><span>Round ${goal.round}, ${elapsed(goal)}${goal.state === 'paused' && goal.endedAt ? `, paused at ${clock(goal.endedAt)}` : ''}</span>${goal.state === 'waiting' && goal.reason ? '<span>It goes on by itself once the model answers.</span>' : ''}</div>${['working', 'checking'].includes(goal.state) ? '<span class="spinner" aria-hidden="true"></span>' : ''}</div>
      <div class="goal-run">${pulseLine(goal)}${filesRow(goal)}</div>${stuckLine(goal)}`,
    body: `${shown ? `<div class="goal-shown">${frames(shown, shown.pictures)}</div>` : ''}
      <ul class="goal-points">${goal.points.map(point => `<li data-key="${e(point.id)}">${point.pictures?.length ? frames(point, point.pictures.slice(-1)) : ''}${pointText(point, mark(point, asking, isNow(goal, point)), unfolded.has(point.id))}</li>`).join('')}</ul>`,
    below: running(goal) ? `${timeSlider(goal, chosen)}${checker(goal)}${button('pause', 'Pause')}`
      : goal.state === 'paused' ? `${timeSlider(goal, chosen)}${checker(goal)}${button('close', 'End')}${button('resume', 'Go on', 'primary')}`
      : `<div class="goal-line"><input name="goal-change" maxlength="2000" autocomplete="off" aria-label="What should change?" placeholder="What should change?">${button('change', 'Send')}</div>${asking ? button('approve', 'Looks right', 'primary') : button('close', 'End')}` };
}

/** The dialog for this goal: a title, what goes on right now, what it shows, and the controls below. `chosen` is a time that is not saved yet. */
export const goalView = (goal, provider, asked, unfolded = new Set(), chosen) => goal.state === 'asking' ? asks(goal, asked) : goal.state === 'draft' ? agrees(goal, chosen) : settingUp(goal) ? waits(goal) : proof(goal, provider, unfolded, chosen);
