// Settings > Tools and Add tools, APIs and Instructions: shared tool
// connections, tool catalogs, API profiles and the shared instructions form.
import { sharedViews } from '../shared-ui.js';
import { apiPresets } from '../setup-ui.js';
import { escapeHtml as escape } from '../html-escape.js';
import { icon } from '../ui/icons.js';
import { pageHeading } from '../ui/format.js';
import { settingsRows } from '../settings-ui.js';
import { localModels } from '../local-models-ui.js';
import { setBusy } from '../ui/busy.js';

function toolPayload(form, data) {
  const parse = (value, field) => { try { return JSON.parse(value || '{}'); } catch { throw new Error(`${field} needs valid JSON.`); } };
  const bindings = parse(data.extraKeys, 'Key bindings');
  if (!bindings || Array.isArray(bindings) || typeof bindings !== 'object') throw new Error('Key bindings must be an object.');
  if (data.keyId) { const target = data.keyTarget.trim() || (data.type === 'stdio' ? 'API_KEY' : 'Authorization'); bindings[target] = { key: data.keyId, prefix: data.type === 'stdio' ? '' : data.keyPrefix }; }
  return { id: data.id, name: data.name, description: data.description, type: data.type, enabled: form.elements.enabled.checked, command: data.command, args: data.args.split(/\r?\n/).filter(x => x !== ''), cwd: data.cwd, url: data.url, method: data.method, ...(data.type === 'stdio' ? { envKeys: bindings } : { headerKeys: bindings, queryKeys: parse(data.queryKeys, 'Query bindings') }), ...(data.type === 'rest' ? { inputSchema: parse(data.inputSchema, 'Input schema') } : {}) };
}
function toolFields() {
  const form = document.querySelector('#tool-form'); if (!form) return;
  const type = form.elements.type.value, local = type === 'stdio';
  form.querySelectorAll('[data-tool-stdio]').forEach(x => x.hidden = !local);
  form.querySelectorAll('[data-tool-http]').forEach(x => x.hidden = local);
  form.querySelector('[data-tool-rest]').hidden = type !== 'rest';
  form.querySelector('[data-key-target]').firstChild.textContent = local ? 'Environment variable' : 'Header name';
  form.elements.keyTarget.placeholder = local ? 'API_KEY' : 'Authorization';
}

// Fresh setup snapshots go through the bootstrap's normal state intake.
export function toolsPage({ getState, receiveState, call, toast, getPage, renderPage, navigate, imageGenerator, submitForm }) {
  const $ = selector => document.querySelector(selector);
  const views = () => sharedViews(getState(), { escape, icon, pageHeading });
  const local = localModels({ getState, call, toast, escape, icon, getPage, refresh(selector, markup) {
    const template = document.createElement('template'); template.innerHTML = settingsRows(markup);
    document.querySelector(selector)?.replaceWith(template.content.firstElementChild);
  } });
  // Connections, integration states and setup requests shown by the Tools lists, without live status.
  const listKey = () => { const state = getState(); return JSON.stringify([state.shared.connections.map(x => [x.id, x.enabled, x.integration]), (state.integrations || []).map(x => [x.id, x.connected, x.ready, x.enabled]), state.workbench?.setupRequests || []]); };
  let renderedList = '';

  const onToolsPage = () => getPage() === 'tools' || getPage() === 'add-tools';
  // One page: connected tools, skills, then tools to add.
  function render() { const v = views(); return v.tools() + v.skills() + v.addTools({ section: true }); }
  // Settings renders either Tools page through here so state updates can tell when the lists changed.
  function renderTracked() { const markup = render(); renderedList = listKey(); return markup; }
  // The page is patched in place, so focus and typed keys stay.
  function refresh() { if (onToolsPage()) renderPage(); }
  // Live connection status while either Tools page is open.
  function receive() {
    if (!onToolsPage()) return;
    const state = getState();
    for (const connection of state.shared.connections) {
      const label = document.querySelector(`[data-tool-status="${connection.id}"]`);
      if (label) { label.textContent = !connection.enabled ? 'Disabled' : connection.status ? connection.status.ok ? `${connection.status.count} tools` : 'Check connection' : 'Ready to connect'; label.classList.toggle('connected', !!connection.status?.ok); }
    }
  }
  // A setup call can return before its state update arrives; redraw once it does.
  function afterReceive() {
    local.afterReceive();
    if (renderedList !== listKey()) refresh();
  }
  // Drawing the page again keeps these nodes, so a form stays in editing and the page does not scroll twice.
  let edited = null, scrolledTo = null;
  const titles = { 'tool-form': ['Connect another tool', 'Edit tool'], 'profile-form': ['Add a model API', 'Edit model API'] };
  function markForms() {
    for (const [id, [add, edit]] of Object.entries(titles)) {
      const form = $('#' + id); if (!form) continue;
      form.elements.id.readOnly = form === edited; form.closest('details').firstElementChild.textContent = form === edited ? edit : add;
    }
    toolFields();
  }
  function clearForm(form) { form.reset(); edited = null; markForms(); }
  /** Opens the part with the form, its title at the top. */
  function showForm(form) { const part = form.closest('details'); part.open = true; part.scrollIntoView({ block: 'start' }); form.elements.name.focus({ preventScroll: true }); }
  function mount() {
    local.mount(); markForms();
    const heading = getPage() === 'add-tools' ? $('#add-tools') : null;
    if (heading && heading !== scrolledTo) heading.scrollIntoView({ block: 'start' });
    scrolledTo = heading;
    if (getPage() !== 'previews') return;
    $('.settings-content .page-heading').insertAdjacentHTML('afterend', settingsRows(imageGenerator().render())); imageGenerator().mount();
  }
  function editTool(id) {
    const item = getState().shared.connections.find(x => x.id === id); if (!item) return;
    if (!$('#tool-form')) navigate('add-tools');
    const form = $('#tool-form'); if (!form) return;
    form.reset(); edited = form;
    for (const key of ['id', 'name', 'description', 'type', 'command', 'cwd', 'url', 'method']) if (item[key]) form.elements[key].value = item[key];
    form.elements.enabled.checked = item.enabled;
    form.elements.args.value = (item.args || []).join('\n');
    const pairs = Object.entries(item.type === 'stdio' ? item.envKeys || {} : item.headerKeys || {});
    if (pairs.length) { const [name, ref] = pairs.shift(); form.elements.keyTarget.value = name; form.elements.keyId.value = ref.key; form.elements.keyPrefix.value = ref.prefix; }
    form.elements.extraKeys.value = JSON.stringify(Object.fromEntries(pairs), null, 2);
    form.elements.queryKeys.value = JSON.stringify(item.queryKeys || {}, null, 2);
    if (item.inputSchema) form.elements.inputSchema.value = JSON.stringify(item.inputSchema, null, 2);
    form.querySelector('.advanced-fields').open = pairs.length > 0 || Object.keys(item.queryKeys || {}).length > 0;
    markForms(); showForm(form);
  }

  document.addEventListener('change', event => {
    const input = event.target;
    if (input.form?.getAttribute('id') === 'tool-form' && input.name === 'type') toolFields();
  });

  // Data-attribute buttons, checked in this order.
  const clicks = [
    ['setupApply', async (button, id) => {
      setBusy(button);
      try { await call('workbench.setup.apply', id); receiveState(await call('state')); renderPage(); toast('Settings saved.'); }
      finally { setBusy(button, false); }
    }],
    ['setupDismiss', async (button, id) => { await call('workbench.setup.dismiss', id); }],
    ['setupKey', async (button, id) => {
      const item = getState().workbench.setupRequests.find(x => x.id === id); if (!item) return;
      const field = button.closest('.setup-request').querySelector('[name=newKey]');
      if (!field.value.trim()) { field.focus(); toast('Paste the key first.', true); return; }
      await call('vault.save', { provider: item.config.id, key: field.value.trim(), label: item.config.name || item.config.id }); field.value = '';
      await call('workbench.setup.dismiss', item.id); toast('Key saved and encrypted.');
    }],
    ['apiPreset', (button, id) => {
      const preset = getState().shared.profiles.find(item => item.id === id) || apiPresets[id];
      if (!preset) return;
      if (!$('#profile-form')) navigate('api-settings');
      const form = $('#profile-form');
      clearForm(form);
      if (!form.elements.keyId.querySelector(`[value="${preset.keyId}"]`)) form.elements.keyId.add(new Option(preset.keyId + ' (paste the key beside this)', preset.keyId));
      for (const [key, value] of Object.entries(preset)) form.elements[key].value = value;
      $('#profile-editor').open = true; form.elements.url.focus();
    }],
    ['removeKey', async (button, id) => { await call('vault.remove', id); renderPage(); toast('Key removed.'); }],
    ['editTool', (button, id) => { editTool(id); }],
    ['removeTool', async (button, id) => {
      await call('tools.remove', id); renderPage(); toast('Tool removed.');
      if (document.activeElement === document.body) (document.querySelector('.connection-list button:not(:disabled)') || document.querySelector('[data-page="add-tools"]') || document.querySelector('[data-integration-refresh]'))?.focus({ preventScroll: true });
    }],
    ['testTool', async (button, id) => {
      setBusy(button); button.textContent = 'Connecting…';
      try { const result = await call('tools.test', id); toast(result.message); }
      finally { setBusy(button, false); button.textContent = 'Test connection'; }
    }],
    ['removeProfile', async (button, id) => { await call('profiles.remove', id); renderPage(); }],
    ['editProfile', (button, id) => {
      const profile = getState().shared.profiles.find(x => x.id === id), form = $('#profile-form');
      form.reset(); edited = form;
      for (const key of ['id','name','protocol','url','keyId']) form.elements[key].value = profile[key];
      markForms(); showForm(form);
    }]
  ];
  // Returns false when no tool button matched, else true or the running promise.
  function click(button) {
    if (local.click(button)) return true;
    for (const [key, run] of clicks) if (button.dataset[key]) return run(button, button.dataset[key]) || true;
    return false;
  }
  const actions = {
    'clear-form': button => clearForm(button.form)
  };
  const submits = {
    'instructions-form': (form, data) => submitForm(form, async () => { await call('shared.instructions', data.instructions); renderPage(); toast('Instructions saved.'); }),
    'tool-form': (form, data) => submitForm(form, async () => { await call('tools.save', toolPayload(form, data)); clearForm(form); renderPage(); toast('Tool saved.'); }),
    'profile-form': (form, data) => submitForm(form, async () => {
      const { newKey, ...profile } = data;
      if (newKey?.trim()) { await call('vault.save', { provider: profile.id, key: newKey.trim(), label: profile.name || profile.id }); profile.keyId = profile.id; }
      await call('profiles.save', profile); clearForm(form); renderPage(); toast('API saved.');
    })
  };
  return {
    render, renderTracked, refresh, receive, afterReceive, mount, click, actions, submits,
    renderApis: () => views().apis(local.render()),
    renderInstructions: () => views().instructions()
  };
}
