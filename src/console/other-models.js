// Some accounts have a limit for each group of models. Once the one a console uses is nearly used up,
// its account menu shows what the others have left and changes the model.
import { escapeHtml as escape } from '../html-escape.js';
import { otherLimits } from '../account-allowance.js';
import { limitCard, limitParts } from '../ui/limit-card.js';
import { busyMarkup } from '../ui/busy.js';

/** The models an open menu lists, by its id: {} while they are read, then { models }. */
export const modelLists = new Map();

/** In the card of a limit "Gemini Neon" is Neon. The list writes the kind of a model in brackets. */
function shortName(name, owner) {
  const words = name.replace(/ \((.+)\)$/, ' $1').split(' '), said = owner.split(' ');
  while (words.length > 1 && said.includes(words[0])) words.shift();
  return words.join(' ');
}

export function otherModelsMarkup(state, session, menuId, blocked) {
  const limits = otherLimits(state, session);
  if (!limits) return '';
  const list = modelLists.get(menuId), pin = `data-id="${session.id}" data-launch-id="${escape(session.launchId || '')}" ${blocked ? 'disabled' : ''}`;
  const models = (fits, owner = '') => {
    const items = (list?.models || []).filter(model => model.limitGroup && fits(model.limitGroup));
    return items.length ? `<div class="limit-models">${items.map(({ id, name }) =>
      `<button role="menuitem" data-action="use-model" data-key="use-model ${escape(id)}" data-model="${escape(id)}" data-label="${escape(name)}" aria-label="${escape(name)}" ${pin}>${escape(shortName(name, owner))}</button>`).join('')}</div>` : '';
  };
  const owners = limits.map(({ limit }) => limitParts(limit).owner), kind = owners[0]?.split(' ')[0];
  // Gemini and Gemini 4 Argon have a limit each, and both are Gemini models.
  const wanted = !kind || !owners.every(owner => owner.startsWith(kind)) ? 'another model' : `a ${owners.length === 1 ? owners[0].replace(' and ', ' or ') : kind} model`;
  const cards = limits.map((limit, at) => limitCard(limit, { more: models(group => group === limit.group, owners[at]) })).join('') || models(group => group !== session.limitGroup);
  return cards + (list?.models ? '<p class="account-menu-note">After a change the chat reads its earlier messages again, which can use extra tokens.</p>'
    : `<button class="primary" role="menuitem" data-action="show-models" data-key="show-models" ${pin} ${busyMarkup(!!list)}>${list ? '<span class="spinner" aria-hidden="true"></span>' : ''}Choose ${escape(wanted)}</button>`);
}
