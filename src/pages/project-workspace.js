// The page of a project: its documentation, who writes it, and the ways to the PDF and a copy.
// Pure markup. The controller loads the data and answers the controls.
import { busyMarkup } from '../ui/busy.js';

const GROUPS = [['overview', 'Overview'], ['flow', 'How it works'], ['part', 'Parts'], ['goal', 'Goals']];
const day = at => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const clock = at => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const count = (amount, one, many = `${one}s`) => `${amount} ${amount === 1 ? one : many}`;
const waiting = text => `<span class="spinner" aria-hidden="true"></span><span>${text}</span>`;
// The keys tell the page patcher which control is which, so a pressed button never turns into another one.
const button = (action, label, { kind = 'secondary', busy = false } = {}) => `<button type="button" class="${kind}" data-key="${action}" data-project-document="${action}" ${busyMarkup(busy)}>${label}</button>`;

/** Documentation is on for a project unless the app or the project itself turned it off. */
export const documentationOn = (appMode, project) => ['read', 'automatic'].includes(appMode) && project?.knowledgeMode !== 'off';
/** What people read stands above what agents noted for each other. */
export const documentedParts = data => data.written ? data.parts.filter(part => part.kind !== 'note') : [];
export const agentNotes = data => data.written ? data.parts.filter(part => part.kind === 'note') : data.parts;
/** The account the person chose while it can write, else the one Paddock suggests. */
export const chosenWriter = (data, draft) => data.writers.find(writer => writer.accountId === draft.accountId) || data.writers.find(writer => writer.accountId === data.suggested) || data.writers[0];

export function renderProjectWorkspace({ project, appMode = 'off', data = null, problem = '', draft = {}, busy = '', percent = () => null, escape: e, icon }) {
  const on = documentationOn(appMode, project);

  function rows(parts, id) {
    return `<ul class="document-parts" aria-labelledby="${id}">${parts.map(part => `<li data-key="${e(part.id)}"><button type="button" class="document-part" data-key="read" data-project-document="read" data-part="${e(part.id)}">
      <strong>${e(part.title)}</strong><span>${e(part.line)}</span>${part.changed ? '<em>Code changed</em>' : ''}</button></li>`).join('')}</ul>`;
  }
  function modeControl() {
    const own = project.knowledgeMode || 'inherit', inherited = { off: 'off', read: 'when I ask', automatic: 'automatic' }[appMode] || 'off';
    // Automatic can only be chosen in Settings: a project cannot do more than the app allows.
    const choices = [['inherit', `As in Settings: ${inherited}`], ['off', 'Off'], ...(appMode === 'automatic' || own === 'read' ? [['read', 'When I ask']] : []), ...(own === 'automatic' ? [['automatic', 'Automatic when Settings allow it']] : [])];
    return `<label class="document-mode">Documentation of this project<select data-project-document-mode>${choices.map(([value, label]) => `<option value="${value}"${value === own ? ' selected' : ''}>${label}</option>`).join('')}</select></label>`;
  }
  function off() {
    const everywhere = appMode === 'off';
    return `<section class="surface document-start" data-key="off"><h2 tabindex="-1">Documentation is off${everywhere ? '' : ' for this project'}</h2>
      <p>An agent can read this project and write down what it does, how it works and where things are. You read it here or as a PDF. Nothing is written until you ask for it.</p>
      ${button('on', everywhere ? 'Turn on for all projects' : 'Turn on for this project', { kind: 'primary', busy: busy === 'on' })}</section>`;
  }

  function form(again) {
    if (!data.writers.length) return `<p>No agent can write now. Sign in to one, or wait until its limit resets.</p><button type="button" class="secondary" data-page="agent-settings">Open agent settings</button>`;
    const chosen = chosenWriter(data, draft), minutes = chosen.local ? 45 : 20;
    const left = writer => { const value = writer.local ? null : percent(writer); return value === null ? '' : `, ${Math.round(value)}% left`; };
    return `<form class="document-form" data-project-document-form>
      <label>Written by<select name="accountId">${data.writers.map(writer => `<option value="${e(writer.accountId)}"${writer === chosen ? ' selected' : ''}>${e(writer.local ? writer.label : `${writer.label}, ${writer.model || 'its default model'}`)}${left(writer)}</option>`).join('')}</select></label>
      ${data.folders.length > 1 ? `<label>Folder<select name="folderIndex">${data.folders.map(folder => `<option value="${folder.index}"${folder.index === Number(draft.folderIndex || 0) ? ' selected' : ''}>${e(folder.label)}</option>`).join('')}</select></label>` : ''}
      <label class="document-wish">Your wishes<textarea name="wish" rows="2" maxlength="1000" placeholder="For example: in Hungarian, short, for people who do not write code">${e(draft.wish ?? data.written?.wish ?? '')}</textarea></label>
      <p class="field-hint">The agent reads the project and changes no files. It can take up to ${minutes} minutes${chosen.local ? '' : chosen.funding === 'metered' ? ' and is paid per use on this account' : ' and counts toward the usage of this account'}.${again ? ' The new text replaces this one when it is finished.' : ''}</p>
      <button type="submit" data-key="submit" class="${again ? 'secondary' : 'primary'}" ${busyMarkup(busy === 'write')}>${again ? 'Write a new version' : 'Write the documentation'}</button></form>`;
  }
  function run() {
    const { state, update, by, model, startedAt, error } = data.run;
    if (state === 'writing') return `<div class="surface document-run" data-key="run"><div role="status" tabindex="-1">${waiting(`<strong>${e(by)} is ${update ? 'updating' : 'writing'} the documentation</strong><small>${model ? `${e(model)}, since` : 'Since'} ${clock(startedAt)}. You can leave this page.</small>`)}</div>${button('stop', 'Stop', { busy: busy === 'stop' })}</div>`;
    return `<p class="${state === 'stopped' ? 'field-hint' : 'form-error'}" role="status">${e(error || 'The documentation could not be written.')}</p>`;
  }
  function written() {
    const parts = documentedParts(data), changed = parts.filter(part => part.changed).length, writing = data.run?.state === 'writing', by = chosenWriter(data, draft);
    return `<div class="document-top" data-key="top"><div><h2 tabindex="-1">Documentation</h2><p class="document-status" role="status">${busy === 'open' ? waiting('Making the PDF') : `${day(data.written.updatedAt)}, written by ${e(data.written.by || 'an agent')}`}</p></div>
        <div class="document-actions">${button('save', 'Save a copy')}${button('open', 'Open PDF', { kind: 'primary', busy: busy === 'open' })}</div></div>
      ${data.run ? run() : ''}
      ${changed && !writing ? `<div class="surface document-changes" data-key="changes"><p>${changed === 1 ? 'One part describes' : `${changed} parts describe`} code that changed since.${by?.funding === 'metered' ? ' The update is paid per use.' : ''}</p>${by ? button('update', `Update with ${e(by.label)}`, { busy: busy === 'write' }) : '<p class="field-hint">To update it, sign in to an agent or wait until its limit resets.</p>'}</div>` : ''}
      <div class="surface document-contents" data-key="contents">${GROUPS.map(([kind, title]) => { const group = parts.filter(part => part.kind === kind); return group.length ? `<h3 id="document-${kind}">${title}</h3>${rows(group, `document-${kind}`)}` : ''; }).join('')}</div>
      ${writing ? '' : `<details class="document-more" data-key="again" data-project-document-section="again"${draft.again ? ' open' : ''}><summary>Write it again</summary>${form(true)}</details>`}`;
  }
  function empty() {
    const writing = data.run?.state === 'writing';
    return `${data.run && writing ? run() : ''}${writing ? '' : `<section class="surface document-start" data-key="start"><h2 tabindex="-1">Nothing is written yet</h2>
      <p>An agent can write down what this project does, how it works and where things are. You read it here or as a PDF, and you decide who gets a copy.</p>${data.run ? run() : ''}${form(false)}</section>`}`;
  }
  function notes() {
    const list = agentNotes(data); if (!list.length && !data.upkeep) return '';
    return `<details class="document-more" data-key="notes" data-project-document-section="notes"${draft.notes ? ' open' : ''}><summary>Notes from agents (${list.length})</summary>
      <p class="field-hint">Agents wrote these for each other. Nobody checked them.${data.upkeep ? ` Their automatic update is waiting: ${e(data.upkeep)}` : ''}</p>
      ${list.length && !data.written ? `<div class="document-actions">${button('open', busy === 'open' ? waiting('Making the PDF') : 'Open notes as PDF', { busy: busy === 'open' })}${button('save', 'Save a copy of the notes')}</div>` : ''}
      ${list.length ? `<div class="surface document-contents"><h3 id="document-notes" class="sr-only">Notes from agents</h3>${rows(list, 'document-notes')}</div>` : ''}</details>`;
  }
  function options() {
    const deleting = draft.deleting && data?.written;
    return `<div class="document-options" data-key="options">${modeControl()}${data?.written && data.run?.state !== 'writing' ? `<div>${button('delete', deleting ? 'Confirm delete' : 'Delete documentation', { kind: 'subtle danger', busy: busy === 'delete' })}${deleting ? `<p class="field-hint" role="status">This deletes ${count(documentedParts(data).length, 'part')}. Notes from agents stay.</p>` : ''}</div>` : ''}</div>`;
  }
  const body = () => {
    if (!on) return off();
    if (problem) return `<section class="surface document-start" data-key="problem"><h2 tabindex="-1">Documentation</h2><p role="alert">${e(problem)}</p>${button('retry', 'Try again')}</section>${options()}`;
    if (!data) return `<p class="document-status" role="status">${waiting('Loading the documentation')}</p>`;
    return (data.written ? written() : empty()) + notes() + options();
  };
  return `<div class="project-workspace" data-project-workspace="${e(project.id)}">
    <header class="project-workspace-header"><button type="button" class="subtle" data-project-back>${icon('back')}Projects</button><h1 id="project-workspace-title" tabindex="-1">${e(project.name)}</h1></header>${body()}</div>`;
}
