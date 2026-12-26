'use strict';
/** Loads the page of a new window. When the main process was busy for ten seconds or more before, as on a slow computer,
 *  Electron 44 often never answers the first load. The window then stayed hidden for good. A second load works. */
async function loadPage(window, file, { patience = 5000, onRetry = () => {} } = {}) {
  let again = null;
  const late = setTimeout(() => { onRetry(); again = window.loadFile(file); again.catch(() => {}); }, patience);
  // From here on the page is only slow.
  window.webContents.once('did-navigate', () => clearTimeout(late));
  try { await window.loadFile(file); }
  catch (error) { if (!again) throw error; await again; }
  finally { clearTimeout(late); }
}
module.exports = { loadPage };
