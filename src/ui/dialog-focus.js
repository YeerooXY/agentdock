/** Gives the keyboard focus back when a dialog closes: to the button that opened it, or to what
    stands in its place after the page was redrawn. A focus the person moved already stays. */
export function returnFocus(dialog, opener, fallback) {
  const active = document.activeElement;
  const moved = active && active !== document.body && !dialog.contains(active) && active.isConnected && !active.disabled && active.getClientRects().length;
  dialog.remove();
  if (moved) return;
  const target = [opener, ...[fallback?.()].flat(), ...document.querySelectorAll('button, a[href], [tabindex="0"]')]
    .find(el => el?.isConnected && !el.disabled && el.getClientRects().length && !el.closest('[hidden], dialog:not([open])'));
  target?.focus();
}
