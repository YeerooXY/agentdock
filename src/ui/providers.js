// Provider names and console choices read from the current state. The main
// process decides which agents exist; this only names them.
export function providerNames(getState) {
  const providerName = value => {
    const state = getState();
    return ({ codex: 'Codex', claude: 'Claude Code', shell: state?.platform && state.platform !== 'win32' ? 'Shell' : 'PowerShell', custom: 'Custom', openai: 'OpenAI', anthropic: 'Anthropic' })[value] || state?.agents?.find(x => x.id === value)?.name || value;
  };
  const consoleProviders = () => { const state = getState(); return [...(state?.agents?.length ? state.agents.map(x => x.id) : ['codex', 'claude']), 'shell', 'custom']; };
  // What can open a console on this PC: installed agents, one row per signed-in account, and the shells.
  const startChoices = () => {
    const state = getState();
    const installed = provider => ['shell', 'custom'].includes(provider) || !!state.agents?.find(x => x.id === provider)?.installed || !!state.capabilities?.[provider];
    return consoleProviders().filter(installed).flatMap(provider => {
      const accounts = (state.accounts || []).filter(a => a.provider === provider && !a.unavailableReason && (!a.profile || a.loginCompletedAt));
      return accounts.length > 1 ? accounts.map(a => ({ provider, accountId: a.id, label: `${providerName(provider)}, ${a.label}` }))
        : [{ provider, accountId: accounts[0]?.id || '', label: providerName(provider) }];
    });
  };
  return { providerName, consoleProviders, startChoices };
}
// Older limit readings carry no accountId. They belong to the provider's default account.
export const limitAccountId = entry => entry.accountId || (entry.provider === 'codex' ? 'codex:default' : entry.provider === 'claude' && entry.id === 'claude:account' ? 'claude:default' : entry.id);
