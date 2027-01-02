'use strict';
const { normalizeKnowledgeMode, normalizeKnowledgeWorker } = require('./knowledge-policy.cjs');
const { normalizeSkillAuto } = require('./skill-policy.cjs');
const { normalizeDispatcher } = require('./message-dispatcher.cjs');
const { defaults: routingDefaults, migrateRouting, validateRouting } = require('./task-routing.cjs');
const { normalizeOwnPicture } = require('./own-picture.mjs');

function initialSettings(saved, folder, capabilities) {
  // Normalize saved routing before validation so older settings retain their
  // account/model choices instead of falling back to defaults as a whole.
  // A new PC starts without fixed accounts: Paddock finds its own and picks models they offer.
  let routing;
  try { routing = migrateRouting(Object.keys(saved).length ? saved.routing : { ...routingDefaults, small: [], medium: [], large: [] }); } catch { routing = validateRouting(routingDefaults); }
  let knowledgeMode, knowledgeWorker, skillAuto, dispatcher;
  try { dispatcher = normalizeDispatcher(saved.dispatcher); } catch { dispatcher = null; }
  try { knowledgeMode = normalizeKnowledgeMode(saved.knowledgeMode); } catch { knowledgeMode = 'off'; }
  try { knowledgeWorker = normalizeKnowledgeWorker(saved.knowledgeWorker); } catch { knowledgeWorker = null; }
  try { skillAuto = normalizeSkillAuto(saved.skillAuto || {}, { recover: true }); } catch { skillAuto = {}; }
  const defaults = {
    autoResolveTasks: true, autoApproveSmallPlans: false, planSteps: 'auto', notifications: true, restoreConsoles: true, confirmConsoleEnd: true, keepAwakeWhileWorking: true, goOnAfterLimits: false, suggestProjects: true, delegationPanels: true, phonePreviews: true,
    agentPermissions: 'default', codexScrollback: true, sidebarCollapsed: false, trimStyle: 'classic', trimWidth: 1, lighting: 'static', lightingSpeed: 'normal', starDensity: 2, ambientMotion: true, festiveEffects: false, launchEffect: true, cursorBlink: false,
    slotNames: {}, slotTrims: {}, rates: {},
    // A laptop shows enough lines of four consoles. The grid grows with the fifth one.
    grid: Object.keys(saved).length ? { columns: 3, rows: 3 } : { columns: 2, rows: 2 },
    // Pixels. Workspaces from before this setting keep the size their consoles had.
    consoleTextSize: Object.keys(saved).length ? 21 : 13,
    consoleDefaults: { provider: capabilities.codex ? 'codex' : capabilities.claude ? 'claude' : 'shell', cwd: folder, name: '', command: '' }
  };
  return {
    ...defaults, ...saved, routing, knowledgeMode, knowledgeWorker, skillAuto, dispatcher,
    // Existing installs keep the confirmation unless the user explicitly turns it off.
    confirmConsoleEnd: saved.confirmConsoleEnd !== false,
    // Existing installations keep their settings and do not get a welcome screen.
    setupComplete: typeof saved.setupComplete === 'boolean' ? saved.setupComplete : Object.keys(saved).length > 0,
    consoleDefaults: { ...defaults.consoleDefaults, ...saved.consoleDefaults },
    // Stars became a five-step scale; a switched-off sky stays off.
    starDensity: Number.isInteger(saved.starDensity) ? saved.starDensity : saved.panelStars === false ? 0 : 2,
    // One theme now colors the whole window. A saved RGB accent becomes the
    // RGB theme when the consoles still used the default theme.
    trimStyle: saved.accentStyle === 'rgb' && (!saved.trimStyle || saved.trimStyle === 'classic') ? 'gamer' : saved.trimStyle || 'classic',
    // Theme pictures were an on/off switch before a picture of one's own could take their place.
    background: ['theme', 'own', 'none'].includes(saved.background) ? saved.background : saved.themeTextures === false ? 'none' : 'theme',
    ownPicture: normalizeOwnPicture(saved.ownPicture), themeTextures: undefined,
    accentStyle: undefined, panelStars: undefined,
    // Automatic account switching was removed; drop its saved keys.
    accountSwitchThreshold: undefined, autoSwitchAccounts: undefined,
    autoSaveResults: undefined, resultsPolicyVersion: undefined,
    hudAlwaysOnTop: undefined
  };
}
module.exports = { initialSettings };
