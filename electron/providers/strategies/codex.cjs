'use strict';
const path = require('node:path');
const { commonRuntime, plainTerminalText, setupNeeded } = require('./common.cjs');
const { codexBackground } = require('./background.cjs');
const UUID_TEXT = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
function hasCodexFolderTrustPrompt(value) {
  const text = plainTerminalText(value).toLowerCase();
  return /folder\s*access/.test(text) && /trust\s*this\s*folder/.test(text);
}
const shownSession = screen => [...screen.matchAll(new RegExp(`^[\\s│]*Session:\\s*(${UUID_TEXT})`, 'gim'))].at(-1)?.[1].toLowerCase();
// The line under the message box says "GPT-6.1 Sol medium · ~\\project", or "default" before a choice. Max arrives in moving letters.
function shownModel(screen) {
  for (const line of screen.split('\n').map(text => text.trim()).filter(Boolean).slice(-3).reverse()) {
    if (/^M\s+A\s+X\b/.test(line)) return { effort: 'max' };
    const [, name, effort] = /^([^›·]+?)\s(default|none|minimal|low|medium|high|xhigh|max|ultra)(?:\s+fast)?(?:\s+·|$)/.exec(line) || [];
    if (effort) return { name, effort };
  }
  return null;
}
async function press(session, keys, waitForOutputIdle) {
  const afterSequence = session.sequence;
  session.terminal.write(keys);
  await waitForOutputIdle(session, { afterSequence });
}
// Codex writes no identity event while resuming, so its local /status command
// is the confirmation. The composer must be empty before and after the check.
async function confirmResumeIdentity({ waitForOutputIdle, captureNativeDraft, screenText }, session, expectedId) {
  if (!/^[a-f0-9-]{36}$/i.test(expectedId || '')) throw new Error('The selected Codex conversation ID is unavailable. Keep the original console open.');
  await waitForOutputIdle(session);
  if (await captureNativeDraft(session) !== '') throw new Error('The selected account opened with a draft already present. Keep the original console open.');
  const originalBuffer = session.buffer;
  await press(session, '/status', waitForOutputIdle);
  await press(session, '\x1b', waitForOutputIdle);
  if (await captureNativeDraft(session, { dismissCodexStatusPopup: true }) !== '/status') throw new Error('Codex did not confirm its local status command. Keep the original console open.');
  await press(session, '\r', waitForOutputIdle);
  // Codex 0.179 opens a small window with the ID on its last page; older versions print it.
  const screen = await screenText(session), pages = /Session status[^]*esc close/.test(screen);
  let id = shownSession(screen);
  for (let page = 0; pages && !id && page < 4; page++) {
    await press(session, '\x1b[C', waitForOutputIdle);
    id = shownSession(await screenText(session));
  }
  if (pages) await press(session, '\x1b', waitForOutputIdle);
  if (!id) throw new Error('Codex did not report the selected conversation ID. Keep the original console open.');
  if (id !== expectedId.toLowerCase()) throw new Error('Codex opened a different conversation. Keep the original console open.');
  if (await captureNativeDraft(session) !== '') throw new Error('Codex did not return to an empty composer after its local status check. Keep the original console open.');
  session.buffer = originalBuffer;
  session.providerSessionId = expectedId;
  return { draft: '' };
}
function codexAdapter() {
  return {
    ...commonRuntime,
    switchMethod: 'resume', native: true, label: 'Codex',
    background: () => codexBackground,
    // Alt with a point and a comma, for this chat only. Ultra is in the program's own list of models.
    effort: { up: '\x1b.', down: '\x1b,', last: 'max', logsLater: true, listed: true, shown: screen => shownModel(screen)?.effort || null },
    // Its log is only read for the main account.
    currentModel(screen, models) {
      // The list writes "GPT-6.1-Sol" where the line says "GPT-6.1 Sol".
      const plain = name => String(name || '').toLowerCase().replace(/[\s-]+/g, ' ').trim();
      const shown = shownModel(screen), found = shown?.name && models.find(model => [model.name, model.id].some(name => plain(name) === plain(shown.name)));
      return found ? { model: found.id, effort: shown.effort === 'default' ? found.defaultEffort || null : shown.effort } : null;
    },
    prepareEditor: ({ account }) => ({ editorRoots: account?.configDir ? [path.join(account.configDir, 'editor')] : [], tempRoot: null }),
    // `hold` reserves the console's layout cell while the startup hook runs.
    prepareTracking({ purpose, login, executable, args, account, prepareSession, hold, options }) {
      if (purpose !== 'agent' || login) return '';
      return (async () => {
        const release = hold();
        try { args.push(...await prepareSession(executable, { ...options, sqliteHome: account?.profile ? path.join(account.configDir, 'sqlite') : null })); return ''; }
        catch { return 'Paddock: Update Codex to restore chats before the first reply finishes.\r\n'; }
        finally { release(); }
      })();
    },
    loginExecutable: ({ nativeCodex }) => nativeCodex(),
    loginLaunch: ({ executable, args }) => ({ executable, args }),
    confirmResumeIdentity,
    resumeModel: ({ targetAccountId, source, getThreadModel }) => getThreadModel(targetAccountId, source.providerSessionId),
    stageFailure: ({ screen, targetLabel }) => hasCodexFolderTrustPrompt(screen)
      ? setupNeeded(targetLabel, 'does not trust this project folder yet')
      : null,
    launchArgs(ctx) {
      const { resumeId, resumeModel, resumeEffort, permissions, account, node, helper,
        summary, summaryPath, hub, codexScrollback,
        nativeCodex, programLaunch, atomicJson, purpose, bridgeHelper, cwd } = ctx;

      const executable = nativeCodex();
      if (!executable) throw new Error('Codex CLI was not found. Install it, then restart Paddock.');

      const args = [...(resumeId ? ['--no-daemon', 'resume', resumeId, '--cd', cwd] : ['--no-daemon'])];

      // Inline mode keeps the console's scrollback and text selection.
      if (codexScrollback()) args.push('--no-alt-screen');

      if (purpose === 'agent') {
        if (!node) throw new Error('Node.js is needed for completion notifications.');
        args.push('-c', `notify=${JSON.stringify([node, helper, 'codex-notify'])}`);
      }

      if (account?.profile) args.push('-c', `sqlite_home=${JSON.stringify(path.join(account.configDir, 'sqlite'))}`);

      const model = resumeModel || (resumeId ? null : ctx.model);
      if (model) args.push('--model', model);
      if (resumeEffort !== null) args.push('-c', `model_reasoning_effort=${JSON.stringify(resumeEffort)}`);

      if (hub && purpose === 'agent') {
        const context = JSON.stringify(summary).length < 22000 ? summary
          : `Before doing any work, call the paddock dock_context tool to load the shared user instructions and tool summary. The same instructions are in ${summaryPath}. Refresh them at the start of each task. Use dock_tools to discover tools and dock_call to invoke them.`;
        const values = {
          developer_instructions: context,
          'mcp_servers.paddock.command': node,
          'mcp_servers.paddock.args': [bridgeHelper],
          'mcp_servers.paddock.env_vars': ['PADDOCK_BRIDGE_URL', 'PADDOCK_BRIDGE_TOKEN'],
          'mcp_servers.paddock.tool_timeout_sec': 150,
          'mcp_servers.paddock.default_tools_approval_mode': 'approve'
        };
        for (const [key, value] of Object.entries(values)) args.push('-c', `${key}=${JSON.stringify(value)}`);
      }

      if (permissions === 'unrestricted') args.push('--dangerously-bypass-approvals-and-sandbox');
      args.push(...ctx.firstArgs || []);

      return { executable, args, env: {} };
    }
  };
}


module.exports = { codexAdapter, hasCodexFolderTrustPrompt, shownModel };
