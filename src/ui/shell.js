// The static window frame: sidebar, title bar, page regions and the two
// app-level dialogs. Rendered once at startup; pages fill #content.
import { icon, pdMark } from './icons.js';

export function mountShell(root, { consoleProviders, providerName }) {
  root.innerHTML = `
<div id="dashboard" class="app-shell">
  <div class="workspace">
    <header class="titlebar">
  <aside id="sidebar" class="sidebar">
    <button class="brand" data-page="consoles" aria-label="Paddock home"><span class="brand-mark">${pdMark()}</span><span>pad<span class="brand-light">dock</span></span></button>
    <nav aria-label="Main navigation">
      <button data-page="consoles"><span class="notification-icon">${icon('terminal')}<span id="ready-count" class="notification-badge" hidden></span></span>Consoles <span id="nav-count">0</span></button>
      <button data-page="projects"><span class="notification-icon">${icon('folders')}<span id="task-count" class="notification-badge" hidden></span></span>Projects</button>
      <button data-page="usage">${icon('chart')}Usage</button>
    </nav>
    <span class="sidebar-edge" aria-hidden="true"></span>
    <div class="sidebar-bottom"><button data-page="settings"><span class="notification-icon">${icon('settings')}<span id="update-count" class="notification-badge" hidden></span></span>Settings</button></div>
  </aside>
    <div class="window-drag-handle" data-window-drag title="Drag to move. Double-click for fullscreen." aria-hidden="true"></div><button class="titlebar-search" data-action="open-search" aria-label="Search projects, consoles and pages" aria-keyshortcuts="Control+K" aria-haspopup="dialog" title="Search projects, consoles and pages">${icon('search')}<span>Search projects, consoles and pages</span><kbd aria-hidden="true">Ctrl K</kbd></button><div class="window-actions"><button data-action="minimize" aria-label="Minimize">${icon('minus')}</button><button data-action="fullscreen" aria-label="Fullscreen" title="Fullscreen">${icon('expand')}</button><button data-action="tray" aria-label="Hide in system tray" title="Hide in system tray">${icon('close')}</button></div></header>
    <div id="startup-notices" aria-live="polite"></div>
    <main id="content" tabindex="-1"></main>
    <section id="consoles-page" class="console-grid-view" tabindex="-1" hidden aria-label="Consoles"><div class="consoles-only"><div class="session-grid"></div></div><button id="grid-add" class="primary" data-action="new" aria-label="Add console" title="Add console, Ctrl Shift N" hidden>${icon('plus')}</button></section>
    <div id="terminal-cache" hidden></div>
  </div>
</div>
<dialog id="console-chooser" aria-labelledby="console-chooser-title">
  <form id="one-off-console-form">
    <header class="chooser-heading"><span class="chooser-badge">${icon('terminal')}</span><h2 id="console-chooser-title">Open console</h2><button type="button" class="icon-button" data-action="cancel-console" aria-label="Close chooser">${icon('close')}</button></header>
    <div class="chooser-choices">
    <section class="chooser-section" aria-labelledby="chooser-where">
      <h3 id="chooser-where">Where</h3>
      <div class="chooser-grid">
        <label>Computer<select name="remoteHostId" autofocus><option value="">This PC</option></select></label>
        <div class="chooser-field"><label for="chooser-project">Project</label><div class="chooser-project">
          <select id="chooser-project" name="projectId"><option value="">No project</option></select>
          <button type="button" class="secondary" id="chooser-new-project" aria-label="New project" title="New project">${icon('plus')}</button>
        </div></div>
        <label id="chooser-project-folders" class="chooser-wide" hidden>Start in<select name="projectFolder"></select></label>
        <div id="chooser-local-folder" class="chooser-field chooser-wide"><label for="chooser-cwd">Folder</label><div class="folder-input">
          <input id="chooser-cwd" name="cwd" required><button type="button" data-action="pick-folder" aria-label="Choose project folder for this console">${icon('folder')}</button>
        </div></div>
        <label id="chooser-remote-folder" class="chooser-wide" hidden>Linux folder<input name="remoteFolder" value="."></label>
      </div>
    </section>
    <section class="chooser-section" aria-labelledby="chooser-agent">
      <h3 id="chooser-agent">Agent</h3>
      <div class="chooser-grid">
        <div class="shell-field"><span>Agent or shell</span><select name="provider" aria-label="Agent or shell">${consoleProviders().map(provider => `<option value="${provider}">${providerName(provider)}</option>`).join('')}</select><input type="hidden" name="accountId"></div>
        <label id="one-off-model">Model<select name="model"><option value="">Agent default</option><option value="__custom__">Enter a model</option></select></label>
        <div id="one-off-memory"></div>
        <label id="one-off-custom-model" class="chooser-wide" hidden>Model name<input name="customModel" maxlength="200" spellcheck="false" autocomplete="off"></label>
        <label id="one-off-command" class="chooser-wide" hidden>Command<textarea name="command" rows="3" maxlength="4000" spellcheck="false"></textarea></label>
      </div>
    </section>
    <section class="chooser-section" aria-labelledby="chooser-options">
      <h3 id="chooser-options">Options</h3>
      <fieldset id="one-off-permissions"><legend>Permissions</legend>
        <div class="chooser-segments">
          <label><input type="radio" name="permissions" value="unrestricted"><span>Unrestricted</span></label>
          <label><input type="radio" name="permissions" value="default" checked><span>Agent defaults</span></label>
        </div>
      </fieldset>
    </section>
    </div>
    <p class="form-error" role="alert"></p><div class="dialog-footer"><button type="button" class="secondary" data-action="cancel-console">Cancel</button><button type="submit" class="primary">Open console</button></div>
  </form>
</dialog>
<dialog id="account-rename-dialog" aria-labelledby="account-rename-title">
  <form id="account-rename-form">
    <div class="dialog-heading"><div><h2 id="account-rename-title">Rename account</h2></div><button type="button" class="icon-button" data-action="cancel-account-rename" aria-label="Close rename dialog">${icon('close')}</button></div>
    <label>Account name<input name="label" required maxlength="64" autocomplete="off"></label>
    <p class="form-error" role="alert"></p>
    <div class="dialog-footer"><button type="button" class="secondary" data-action="cancel-account-rename">Cancel</button><button type="submit" class="primary">Save name</button></div>
  </form>
</dialog>`;
  const titlebar = root.querySelector('.titlebar');
  titlebar.querySelector('.window-actions').insertAdjacentHTML('beforebegin', '<button id="screenshot-spot" class="screenshot-spot" data-action="paste-screenshot" draggable="true" hidden><img alt="" width="48" height="27"><span>Paste screenshot</span></button>');
  // Rail buttons show their name as a tooltip; the label stays for screen readers.
  root.querySelectorAll('.sidebar [data-page]').forEach(button => {
    if (!button.hasAttribute('aria-label')) button.setAttribute('aria-label', button.textContent.replace(/\d+$/, '').trim());
    const label = document.createElement('span'); label.className = 'rail-tooltip'; label.textContent = button.getAttribute('aria-label');
    for (const node of [...button.childNodes]) if (node.nodeType === Node.TEXT_NODE) node.remove();
    button.append(label);
  });
  root.querySelectorAll('.sidebar button').forEach(button => {
    button.removeAttribute('title');
  });
}
