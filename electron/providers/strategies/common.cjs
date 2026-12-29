'use strict';
// Default runtime steps for every provider. A strategy overrides only what its
// CLI needs. Hooks receive their dependencies from the session services, so this
// package never imports the launcher, the registry or a facade that loads them.
// Credential stripping, authorization, staging and rollback stay in those
// trusted services; hooks only add a provider's own arguments and variables.
function envValue(env, name) { return Object.entries(env).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1]; }
function plainTerminalText(value) {
  return String(value || '').replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\x1b[()][A-Z0-9]/g, '').replace(/\r/g, '\n');
}

const setupNeeded = (label, reason) => `${label} ${reason}. Select "Set up ${label}" in this console's account menu and answer the question there. This console is still running.`;

const commonRuntime = Object.freeze({
  // Which installation runs this console, and whether it runs through WSL.
  resolveInstall: () => ({ install: null, wsl: false }),
  // Folders the draft editor may touch, and any per-launch temp folder.
  prepareEditor: () => ({ editorRoots: [], tempRoot: null }),
  // Runs last, after the launcher has stripped and granted the environment.
  applyEnvironment() {},
  // A warning for the console buffer, '' for none, or a promise of either.
  // Skipping must stay synchronous: a launch with no await before its spawn is
  // what lets the next launch in the same tick see its slot.
  prepareTracking: () => '',
  sessionFields: () => ({}),
  // Whether this is the name that the program gives a saved chat. It becomes part of the command that goes on with it.
  isChatId: id => /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id),
  loginExecutable: ({ provider, agent, cliSetup, findProgram }) => cliSetup?.executable(provider) || findProgram(agent?.command),
  loginLaunch({ executable, args, programLaunch }) { return programLaunch(executable, args, { bypass: true }); },
  confirmResumeIdentity: (deps, session, expectedId, timeout) => deps.awaitEventIdentity(session, expectedId, timeout),
  // Throws when a captured draft cannot move to the replacement console.
  checkDraft() {},
  // The keys that answer a question the CLI asks before it opens a resumed
  // conversation, from the plain text of its screen, or null when none is shown.
  resumePromptAnswer: () => null,
  resumeModel: async ({ source }) => source.modelId || source.model || null,
  resumePath: () => null,
  // Whether the open question is about this chat, so a setup console would never show it.
  asksPerChat: () => false,
  // The model that the screen of a running console names, as one of the listed models, or null.
  currentModel: () => null,
  // How the open chat changes its effort without a restart, for ConsoleEffort in console-effort.cjs, or null:
  //   shown(screen)     the level that the screen names now, or null
  //   up, down          the keys that change it by one, up to `keysEnd` when they stop below the highest
  //   next              the key that goes through all levels of the model and starts again
  //   command(level)    what sets it from the message box
  //   slider            the program's own list from the message box: its keys, `at(screen)` for the level it stands at,
  //                     `forChat(screen)` whether it can keep one for this chat alone, `keep(screen, level)` for the key
  //                     that does it, and `took(screen, level)` for its answer
  //   last              the highest level that works without the program's own list
  //   logsLater         its log names a new level only with the next message
  //   idle              only while the agent rests
  //   listed            the levels are read when a phone opens the chat, before the person asks for them
  //   models(session)   the list of the running program, where the account has none. Its screen names the model in use
  effort: null,
  // The group of models whose allowance a console uses, for an account that has several, or null.
  limitGroup: () => null,
  // What only the screen or the program's own log says once a turn is over, as { model, limit }.
  afterTurn: async () => ({}),
  // Whether the screen shows a menu that the program opened because a limit is used up.
  limitMenu: () => false,
  // How the program tells what goes on after a reply, see background.cjs, or null.
  background: () => null,
  // The terminal in which a replacement starts and is checked, before it takes over the console.
  stageSize: () => ({ cols: 110, rows: 30 }),
  // A clearer message for a failed replacement, or null to keep the original.
  stageFailure: () => null
});

module.exports = { commonRuntime, envValue, plainTerminalText, setupNeeded };
