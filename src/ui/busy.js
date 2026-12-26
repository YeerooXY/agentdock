// A busy control keeps the keyboard focus: it is marked instead of disabled, and pressing it does nothing.
export const busyMarkup = on => on ? 'aria-disabled="true" data-busy' : '';

export function setBusy(control, on = true) {
  if (!control) return;
  if (on) { control.setAttribute('aria-disabled', 'true'); control.setAttribute('data-busy', ''); }
  else { control.removeAttribute('aria-disabled'); control.removeAttribute('data-busy'); }
}

// Enter in a text field presses the form's submit button, so this covers forms as well.
export function ignoreBusyPresses() {
  document.addEventListener('click', event => {
    if (event.target.closest?.('button[data-busy],input[data-busy]')) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
}
