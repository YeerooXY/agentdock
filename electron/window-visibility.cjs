'use strict';

function windowPlacement(window, minimizedMaximized) {
  if (window.isFullScreen()) return null;
  const minimized = window.isMinimized();
  const maximized = minimized ? minimizedMaximized ?? window.isMaximized() : window.isMaximized();
  return { bounds: minimized || maximized ? window.getNormalBounds() : window.getBounds(), maximized };
}

/** Returns the placement that showWindow needs to bring the window back. */
function hideWindow(window, minimizedMaximized) {
  const placement = windowPlacement(window, minimizedMaximized);
  window.hide(); window.setSkipTaskbar(true);
  return placement;
}

function showWindow(window, hiddenPlacement, minimizedMaximized) {
  const minimized = window.isMinimized();
  const placement = hiddenPlacement || (minimized ? windowPlacement(window, minimizedMaximized) : null);
  if (hiddenPlacement || minimized || !window.isVisible()) window.setSkipTaskbar(false);
  if (minimized) window.restore();
  if (!window.isVisible()) window.show();
  if (placement && !window.isFullScreen()) {
    // Keep Electron's display-independent bounds and avoid a redundant resize.
    const maximized = window.isMaximized();
    const current = maximized ? window.getNormalBounds() : window.getBounds();
    const moved = Object.keys(placement.bounds).some(key => current[key] !== placement.bounds[key]);
    if (maximized && (moved || !placement.maximized)) window.unmaximize();
    if (moved) window.setBounds(placement.bounds);
    if (placement.maximized && (!maximized || moved)) window.maximize();
  }
  window.focus();
}

module.exports = { hideWindow, showWindow, windowPlacement };
