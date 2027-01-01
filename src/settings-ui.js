export const settingsSections = [
  ['general-settings', 'General'], ['appearance', 'Appearance'],
  ['console-settings', 'Consoles'], ['agent-settings', 'Agents'], ['account-settings', 'Accounts'], ['task-settings', 'Tasks'], ['project-settings', 'Projects'], ['devices', 'Devices'],
  ['tools', 'Tools & skills'], ['api-settings', 'Models and keys'],
  ['instructions', 'Instructions'], ['previews', 'Previews'],
];
// Checkbox rows use the same right-aligned switch as the toggle rows.
export const settingsRows = html => html.replace(/class="check-row"/g, 'class="check-row toggle-row"');
// Keys are entered on the tool or API that needs them; old links to the
// Keys page open Tools, which lists saved keys.
// Add tools is a section of Tools & skills; its old page name scrolls there.
export const isSettingsPage = page => page === 'settings' || page === 'vault' || page === 'add-tools' || settingsSections.some(([id]) => id === page);
// Settings open as a separate layer over the app: categories on the left,
// a scrolling content pane and a close button that also answers to Esc.
export function settingsShell(page, content, closeIcon = '×', theme = 'classic') {
  if (page === 'settings') page = 'general-settings';
  if (page === 'add-tools') page = 'tools';
  const name = settingsSections.find(([id]) => id === page)?.[1] || 'General';
  const body = settingsRows(content.replaceAll('<h1>', '<h2>').replaceAll('</h1>', '</h2>'));
  return `<div class="settings-overlay settings-workspace" data-frame="${theme}"><div class="settings-backdrop" aria-hidden="true"></div><header class="settings-header"><div><h1 class="settings-title">Settings</h1></div><div class="settings-close"><button type="button" class="icon-button" data-action="close-settings" aria-label="Close settings" title="Close settings (Esc)">${closeIcon}</button></div></header><div class="settings-columns"><div class="settings-rail"><nav class="settings-navigation" aria-label="Settings categories"><h2 class="settings-rail-title sr-only">Categories</h2>${settingsSections.map(([id, label]) => `<button data-page="${id}" ${id === page ? 'aria-current="page" class="selected"' : ''}>${label}</button>`).join('')}</nav></div><div class="settings-stage" tabindex="0" role="region" aria-label="${name} settings"><section class="settings-content" aria-label="${name} settings">${body}</section></div></div></div>`;
}
