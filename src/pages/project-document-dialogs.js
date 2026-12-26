// Two dialogs of a project's documentation: one part to read, and the choices for a copy.
import { renderMarkdown } from '../markdown.js';
import { setBusy } from '../ui/busy.js';
import { returnFocus } from '../ui/dialog-focus.js';

function openDialog(name, opener, fallback) {
  const dialog = document.createElement('dialog');
  dialog.className = name; dialog.setAttribute('aria-labelledby', `${name}-title`);
  document.body.append(dialog);
  dialog.addEventListener('close', () => returnFocus(dialog, opener, fallback), { once: true });
  return dialog;
}

/** Shows one part. Its links lead to other parts in the same dialog, and back again. */
export async function readPart({ call, escape: e, id, part, opener, fallback }) {
  const load = wanted => call('documents.read', { id, part: wanted }), trail = [];
  let shown = await load(part);
  const dialog = openDialog('document-reader', opener, fallback);
  function draw() {
    const before = trail.at(-1);
    dialog.innerHTML = `<div class="dialog-heading"><h2 id="document-reader-title" tabindex="-1">${e(shown.title)}</h2><button type="button" class="subtle" data-reader="close">Close</button></div>
      ${shown.changed ? '<p class="document-old">The code behind this part changed after it was written.</p>' : ''}
      <div class="document-text" tabindex="0" role="region" aria-label="Text">${renderMarkdown(shown.text)}
        ${shown.files.length ? `<details><summary>Code files (${shown.files.length})</summary><ul>${shown.files.map(file => `<li><code>${e(file)}</code></li>`).join('')}</ul></details>` : ''}</div>
      ${shown.links.length ? `<nav class="document-links" aria-label="See also"><span>See also</span>${shown.links.map(link => `<button type="button" class="subtle" data-reader="part" data-part="${e(link.id)}">${e(link.title)}</button>`).join('')}</nav>` : ''}
      <p class="form-error" role="alert"></p>
      <div class="document-actions">${before ? `<button type="button" class="subtle" data-reader="back">Back to ${e(before.title)}</button>` : ''}<button type="button" class="secondary" data-reader="pdf">Open this part as PDF</button></div>`;
  }
  const act = {
    close: () => dialog.close(),
    part: async button => { const next = await load(button.dataset.part); trail.push(shown); shown = next; draw(); },
    back: () => { shown = trail.pop(); draw(); },
    pdf: () => call('documents.open', { id, ids: [shown.id] })
  };
  dialog.addEventListener('click', async event => {
    const button = event.target.closest('[data-reader]'); if (!button || button.hasAttribute('data-busy')) return;
    const error = dialog.querySelector('.form-error'); error.textContent = ''; setBusy(button);
    try { await act[button.dataset.reader](button); }
    catch (problem) { error.textContent = problem.message; }
    finally { setBusy(button, false); if (dialog.open && !button.isConnected) dialog.querySelector('h2').focus(); }
  });
  draw(); dialog.showModal(); dialog.querySelector('h2').focus({ preventScroll: true });
}

/** The owner chooses what a copy contains and, in the system's own dialog, where it goes. */
export function saveCopy({ call, escape: e, toast, id, title = 'Save a copy', parts, notes = [], opener, fallback }) {
  const dialog = openDialog('document-copy', opener, fallback);
  const check = (name, value, label) => `<label><input type="checkbox" name="${name}" value="${e(value)}"${name === 'notes' ? '' : ' checked'}><span>${e(label)}</span></label>`;
  dialog.innerHTML = `<form><div class="dialog-heading"><h2 id="document-copy-title" tabindex="-1">${e(title)}</h2><button type="button" class="subtle" data-copy="close">Close</button></div>
    <p class="field-hint">Paddock saves the file on this PC and sends it nowhere. It takes out keys and passwords it recognizes, so read the copy before you pass it on.</p>
    <div class="document-copy-choices"><fieldset><legend>Contents</legend>${parts.length > 1 ? check('all', 'all', 'Everything') : ''}<div class="document-copy-parts">${parts.map(part => check('part', part.id, part.title)).join('')}</div>
      ${notes.length ? check('notes', 'notes', `Notes from agents (${notes.length})`) : ''}${check('files', 'files', 'Names of the code files')}</fieldset></div>
    <label class="document-format">Format<select name="format"><option value="pdf">PDF</option><option value="tex">LaTeX source</option></select></label>
    <p class="form-error" role="alert"></p><div class="document-actions"><span class="document-status" role="status"></span><button type="submit" class="primary">Save</button></div></form>`;
  const form = dialog.querySelector('form'), all = form.elements.all, boxes = [...form.querySelectorAll('[name=part]')], submit = form.querySelector('[type=submit]');
  form.addEventListener('change', event => {
    if (event.target === all) for (const box of boxes) box.checked = all.checked;
    const chosen = boxes.filter(box => box.checked).length;
    if (all) { all.checked = chosen === boxes.length; all.indeterminate = chosen > 0 && chosen < boxes.length; }
  });
  dialog.querySelector('[data-copy=close]').addEventListener('click', () => dialog.close());
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (submit.hasAttribute('data-busy')) return;
    const error = form.querySelector('.form-error'), status = form.querySelector('.document-status'), format = form.elements.format.value;
    const ids = [...boxes.filter(box => box.checked).map(box => box.value), ...(form.elements.notes?.checked ? notes.map(note => note.id) : [])];
    error.textContent = ids.length ? '' : 'Choose at least one part.'; if (!ids.length) return;
    setBusy(submit); status.innerHTML = `<span class="spinner" aria-hidden="true"></span><span>${format === 'pdf' ? 'Making the PDF' : 'Writing the file'}</span>`;
    try {
      const saved = await call('documents.save', { id, ids, files: form.elements.files.checked, format });
      if (saved) { dialog.close(); toast(`Saved as ${saved.name}.`); }
    } catch (problem) { error.textContent = problem.message; }
    finally { setBusy(submit, false); status.replaceChildren(); }
  });
  dialog.showModal(); dialog.querySelector('h2').focus({ preventScroll: true });
}
