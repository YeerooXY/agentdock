'use strict';
// Compatibility facade. Provider data selects a validated runtime strategy.
const registry = require('./providers/index.cjs');
const strategies = require('./providers/strategies/index.cjs');
const cached = new Map();
const fallback = strategies.createSettings();
function settingsAdapter(provider) {
  const adapter = registry.byId(provider);
  if (!adapter) return fallback;
  if (!cached.has(provider)) cached.set(provider, strategies.createSettings(adapter.settings));
  return cached.get(provider);
}
// Preserve the generic factory's historical behavior for direct callers too.
function cliAdapter() {
  return { ...fallback, launchArgs(ctx) {
    return strategies.cliAdapter(registry.byId(ctx.provider)?.settings).launchArgs(ctx);
  } };
}
// Whether a running chat can go on with another model. 'model' changes only that, 'resume' the account as well.
const changesModel = provider => ['resume', 'model'].includes(settingsAdapter(provider).switchMethod);
/** An account's models, each with the allowance it counts against where the agent has several. */
function withLimitGroups(provider, models) {
  const { limitGroup } = settingsAdapter(provider);
  return models.map(model => { const group = limitGroup({ modelId: model.id }); return group ? { ...model, limitGroup: group } : model; });
}
/** Whether the program's log names the model of this console. Codex's is read for the main account only. */
const logNamesModel = ({ provider, accountId }) => !!settingsAdapter(provider).effort?.logsLater
  && (!registry.sessionPolicy(provider).recentUsageDefaultOnly || !accountId || accountId === `${provider}:default`);
/** Some programs name the current model only on their screen. It is noted, so that a change of the model keeps the effort. */
function noteShownModel(session, screen, models) {
  if (logNamesModel(session) && session.modelId) return null;
  const shown = settingsAdapter(session.provider).currentModel(screen, models);
  if (shown) { Object.assign(session, { model: shown.name || shown.model, modelId: shown.model, effort: shown.effort, settingsAt: Date.now() }); delete session.shownModel; }
  return shown;
}
module.exports = { settingsAdapter, changesModel, withLimitGroups, logNamesModel, noteShownModel, codexAdapter: strategies.codexAdapter,
  claudeAdapter: strategies.claudeAdapter, cliAdapter };
