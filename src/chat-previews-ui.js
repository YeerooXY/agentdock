// Pictures and ideas an agent shows in its chat: a bar under the console while they wait, and a
// dialog that puts them side by side. The pick goes to the agent as the owner's next message.
import { setBusy } from './ui/busy.js';
import { renderMarkdown } from './markdown.js';

const letter = index => String.fromCharCode(65 + index);

export function chatPreviews({ call, getState, escape: e, icon, toast, openPicture, focusConsole }) {
  const pictures = new Map();
  const dialog = document.createElement('dialog');
  dialog.className = 'wb-dialog preview-dialog'; dialog.setAttribute('aria-labelledby', 'preview-title');
  document.body.append(dialog);
  let opened = null, drawn = '';
  const all = () => getState()?.workbench?.previews || [];
  // Newest first, as the PC keeps them.
  const ofChat = key => all().filter(set => set.consoleKey === key);
  const find = id => all().find(set => set.id === id);
  const chat = key => (getState()?.sessions || []).find(session => (session.consoleKey || session.id) === key && session.alive);
  const label = (set, item, index) => set.choice ? `${letter(index)}, ${item.title}` : item.title;

  async function loadPictures(root) {
    for (const img of root.querySelectorAll('img[data-picture]:not([src])')) {
      const id = img.dataset.picture, thumbnail = img.dataset.small === 'true', key = `${id}:${thumbnail}`;
      if (!pictures.has(key)) {
        if (pictures.size >= 24) pictures.delete(pictures.keys().next().value);
        pictures.set(key, call('workbench.images.preview', { id, thumbnail }));
      }
      pictures.get(key).then(({ image }) => { if (img.isConnected) { img.onload = () => img.parentElement?.classList.add('loaded'); img.src = image; } })
        .catch(() => { pictures.delete(key); if (img.isConnected) img.parentElement.classList.add('failed'); });
    }
  }
  const picture = (item, text, small = false) => `<span class="preview-frame"${item.ratio ? ` style="--ratio:${Number(item.ratio)}"` : ''}><span class="spinner" aria-hidden="true"></span><img data-picture="${e(item.image)}" data-small="${small}" alt="${e(text)}"><span class="preview-missing">Picture unavailable</span></span>`;

  // The bar under a console while its newest preview is open.
  function syncBar(panel, session, open) {
    let bar = panel.querySelector('.preview-bar');
    if (!open || bar?.dataset.set !== open.id) {
      const hadFocus = bar?.contains(document.activeElement);
      bar?.remove(); bar = null;
      if (hadFocus && !open) focusConsole(session.id);
    }
    if (!open || bar) return;
    bar = document.createElement('div');
    bar.className = 'preview-bar'; bar.dataset.set = open.id;
    bar.innerHTML = `<button type="button" class="preview-open" data-preview-open="${e(open.id)}" aria-label="${open.choice ? 'Choose' : 'View'}: ${e(open.question)}" title="${e(open.question)}">
        <span class="preview-thumbs" aria-hidden="true">${open.items.map((item, index) => `<span class="preview-thumb">${item.image ? picture(item, '', true) : ''}${open.choice ? `<b>${letter(index)}</b>` : item.image ? '' : icon('list')}</span>`).join('')}</span>
        <span class="preview-question">${e(open.question)}</span><span class="preview-verb">${open.choice ? 'Choose' : 'View'}</span></button>
      <button type="button" class="icon-button" data-preview-close="${e(open.id)}" aria-label="Close preview: ${e(open.question)}" title="Close preview">${icon('close')}</button>`;
    panel.querySelector('.console-panel-body').after(bar);
    loadPictures(bar);
  }
  // Earlier previews of this chat stay one click away.
  function syncTool(panel, session, own) {
    const tools = panel.querySelector('.console-tools');
    let tool = panel.querySelector('[data-preview-tool]');
    if (!own.length || !tools) { if (tool === document.activeElement) focusConsole(session.id); tool?.remove(); return; }
    if (!tool) {
      tool = document.createElement('button');
      tool.type = 'button'; tool.className = 'icon-button'; tool.title = 'Previews'; tool.innerHTML = icon('image');
      tools.prepend(tool);
    }
    tool.dataset.previewTool = own[0].id;
    tool.setAttribute('aria-label', `Previews in ${session.name || 'this console'}`);
  }
  function sync(panel, session) {
    const own = session.taskId || session.kind ? [] : ofChat(session.consoleKey || session.id);
    syncBar(panel, session, own.find(set => set.state === 'open'));
    syncTool(panel, session, own);
  }

  // Pictures next to each other share one shape, the tallest of them.
  const shape = set => { const ratios = set.items.map(item => Number(item.ratio)).filter(Boolean); return ratios.length ? ` style="--shape:${Math.min(...ratios)}"` : ''; };
  function card(set, item, index) {
    const chosen = set.state === 'chosen' && set.chosen === index, name = label(set, item, index);
    return `<article class="preview-item"${chosen ? ' data-chosen' : ''}><h3>${set.choice ? `<span class="preview-letter" aria-hidden="true">${letter(index)}</span>` : ''}<span>${e(item.title)}</span>${chosen ? '<span class="preview-chosen">Chosen</span>' : ''}</h3>
      ${item.image ? `<button type="button" class="preview-picture" data-preview="picture" data-id="${e(item.image)}" aria-label="Enlarge ${e(name)}">${picture(item, name)}</button>` : ''}
      ${item.text ? `<div class="preview-text markdown-body">${renderMarkdown(item.text)}</div>` : ''}
      ${set.choice ? `<button type="button" class="primary" data-preview="choose" data-item="${index}">Choose ${letter(index)}</button>` : ''}</article>`;
  }
  function render() {
    const set = find(opened);
    if (!set) { dialog.close(); return; }
    const own = ofChat(set.consoleKey), index = own.indexOf(set), stamp = JSON.stringify([set, own.length, index]);
    if (stamp === drawn) return;
    drawn = stamp;
    const note = dialog.querySelector('input')?.value || '', active = document.activeElement;
    const back = dialog.contains(active) && active !== dialog ? `[data-preview="${active.dataset.preview || ''}"]${active.dataset.item ? `[data-item="${active.dataset.item}"]` : ''}` : null, inNote = active?.name === 'preview-note';
    dialog.innerHTML = `<div class="preview-top"><h2 id="preview-title" tabindex="-1">${e(set.question)}</h2><button type="button" class="subtle" data-preview="close">Close</button></div>
      <div class="preview-items" data-count="${set.items.length}"${shape(set)}>${set.items.map((item, position) => card(set, item, position)).join('')}</div>
      <p class="preview-error" role="alert"></p>
      ${set.choice ? `<div class="preview-answer"><label>Note for the agent<input name="preview-note" maxlength="1000" autocomplete="off" value="${e(note)}"></label><button type="button" class="secondary" data-preview="none">None of these</button></div>` : ''}
      ${own.length > 1 ? `<nav class="preview-history" aria-label="Previews in this chat"><button type="button" class="secondary" data-preview="earlier"${index === own.length - 1 ? ' aria-disabled="true"' : ''}>Earlier</button><span>${own.length - index} of ${own.length}</span><button type="button" class="secondary" data-preview="later"${index ? '' : ' aria-disabled="true"'}>Later</button></nav>` : ''}`;
    loadPictures(dialog);
    if (inNote) dialog.querySelector('input')?.focus({ preventScroll: true });
    else if (back) (dialog.querySelector(back) || dialog.querySelector('#preview-title')).focus({ preventScroll: true });
  }
  function open(id) {
    if (!find(id)) { toast('This preview is no longer available.', true); return; }
    opened = id; drawn = ''; dialog.replaceChildren(); render();
    if (!dialog.open) dialog.showModal();
    // Not a button: a held Enter key must not choose something.
    dialog.querySelector('#preview-title')?.focus({ preventScroll: true });
  }
  async function choose(item, button) {
    const set = find(opened);
    if (!set || dialog.dataset.busy) return;
    const error = dialog.querySelector('.preview-error'), session = chat(set.consoleKey);
    dialog.dataset.busy = 'true'; setBusy(button); error.textContent = '';
    try {
      await call('workbench.previews.choose', { id: set.id, item, note: dialog.querySelector('input')?.value || '' });
      dialog.close();
      if (session) focusConsole(session.id);
      toast(item === null ? `Sent to ${session?.name || 'the agent'}: none of these.` : `Sent to ${session?.name || 'the agent'}: ${label(set, set.items[item], item)}.`);
    } catch (problem) { error.textContent = problem.message; }
    finally { delete dialog.dataset.busy; setBusy(button, false); }
  }
  dialog.addEventListener('close', () => { opened = null; drawn = ''; dialog.replaceChildren(); });
  dialog.addEventListener('click', event => {
    const target = event.target.closest('[data-preview]'); if (!target || target.getAttribute('aria-disabled') === 'true') return;
    const action = target.dataset.preview;
    if (action === 'close') dialog.close();
    if (action === 'picture') openPicture(target.dataset.id, find(opened)?.items.flatMap(item => item.image || [])).catch(error => toast(error.message, true));
    if (action === 'choose') choose(Number(target.dataset.item), target);
    if (action === 'none') choose(null, target);
    if (action === 'earlier' || action === 'later') {
      const own = ofChat(find(opened)?.consoleKey), next = own[own.findIndex(set => set.id === opened) + (action === 'earlier' ? 1 : -1)];
      if (next) { opened = next.id; render(); }
    }
  });
  document.addEventListener('click', event => {
    const opener = event.target.closest?.('[data-preview-open],[data-preview-tool]');
    if (opener) { open(opener.dataset.previewOpen || opener.dataset.previewTool); return; }
    const closer = event.target.closest?.('[data-preview-close]');
    if (!closer || closer.getAttribute('aria-disabled') === 'true') return;
    setBusy(closer);
    call('workbench.previews.close', { id: closer.dataset.previewClose }).catch(error => { toast(error.message, true); setBusy(closer, false); });
  });
  // A click on the "needs your choice" notification leads straight to the choice.
  function openWaiting(id) {
    const session = getState()?.sessions.find(item => item.id === id), set = session && ofChat(session.consoleKey || id).find(item => item.choice && item.state === 'open');
    if (set) open(set.id);
  }
  return { sync, open, openWaiting, receive() { if (dialog.open) render(); } };
}
