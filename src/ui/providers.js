// Provider names and console choices read from the current state. The main
// process decides which agents exist; this only names them.
import { localChoice } from '../local-models-ui.js';
export function providerNames(getState) {
  const providerName = value => {
    const state = getState();
    return ({ codex: 'Codex', claude: 'Claude Code', shell: state?.platform && state.platform !== 'win32' ? 'Shell' : 'PowerShell', custom: 'Custom', local: 'Local model', openai: 'OpenAI', anthropic: 'Anthropic' })[value] || state?.agents?.find(x => x.id === value)?.name || value;
  };
  const consoleProviders = () => { const state = getState(); return [...(state?.agents?.length ? state.agents.map(x => x.id) : ['codex', 'claude']), 'shell', 'custom']; };
  // What can open a console on this PC: installed agents, one row per signed-in account, the local model and the shells.
  const startChoices = found => {
    const state = getState();
    const installed = provider => ['shell', 'custom'].includes(provider) || !!state.agents?.find(x => x.id === provider)?.installed || !!state.capabilities?.[provider];
    const rows = consoleProviders().filter(installed).flatMap(provider => {
      const ready = (state.accounts || []).filter(a => a.provider === provider && !a.unavailableReason && (!a.profile || a.loginCompletedAt));
      // A hidden account only counts while the agent has no other.
      const shown = ready.filter(a => !state.settings?.usageHidden?.includes(a.id)), accounts = shown.length ? shown : ready;
      return accounts.length > 1 ? accounts.map(a => ({ provider, accountId: a.id, label: `${providerName(provider)}, ${a.label}` }))
        : [{ provider, accountId: accounts[0]?.id || '', label: providerName(provider) }];
    });
    const local = installed('opencode') && localChoice(state, found);
    if (local) rows.splice(rows.findIndex(row => row.provider === 'shell'), 0, local);
    return rows;
  };
  return { providerName, consoleProviders, startChoices };
}
// Older limit readings carry no accountId. They belong to the provider's default account.
export const limitAccountId = entry => entry.accountId || (entry.provider === 'codex' ? 'codex:default' : entry.provider === 'claude' && entry.id === 'claude:account' ? 'claude:default' : entry.id);
