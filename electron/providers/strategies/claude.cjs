'use strict';
const path = require('node:path');
const { commonRuntime, envValue, setupNeeded } = require('./common.cjs');
const { claudeBackground } = require('./background.cjs');
// The Paddock tools that read or only name the chat. dock_call can reach mutation tools, so it keeps its prompt.
const NO_QUESTION_TOOLS = ['mcp__paddock__dock_context', 'mcp__paddock__dock_tools', 'mcp__paddock__name_chat'];
const WSL_AGENT_VARIABLES = ['PADDOCK_DATA_DIR', 'PADDOCK_SESSION_ID', 'PADDOCK_LAUNCH_ID', 'PADDOCK_ACCOUNT_ID', 'PADDOCK_BRIDGE_URL', 'PADDOCK_BRIDGE_TOKEN', 'PADDOCK_INSTRUCTIONS/p', 'PADDOCK_MCP_CONFIG/p', 'CLAUDE_CODE_NO_FLICKER'];
// The slider that "/effort" opens: a scale with a mark or, in a narrow console, the level between two arrows. Its last line
// names the key that keeps a level for this chat alone: "s", and Enter at the highest one, which new chats never get. Before
// version 2.1.257 there was none.
const KEYS_LINE = /←\/→ to adjust/, flat = text => String(text || '').replace(/\s+/g, ' ');
function sliderKey(screen) {
  const rows = String(screen || '').split('\n'), key = /\b(s|enter) to use this session only\b/.exec(flat(rows.slice(rows.findLastIndex(row => KEYS_LINE.test(row))).join(' ')))?.[1];
  return key === 'enter' ? '\r' : key || null;
}
const sliderKeep = (screen, level) => sliderKey(screen) === (level === 'max' ? '\r' : 's') ? sliderKey(screen) : null;
function sliderLevel(screen) {
  const rows = String(screen || '').split('\n'), keys = rows.findLastIndex(row => KEYS_LINE.test(row));
  if (keys < 0) return null;
  const above = rows.slice(Math.max(0, rows.findLastIndex((row, at) => at < keys && row.trim() === 'Effort')), keys), scale = above.findLastIndex(row => row.includes('▲')), mark = above[scale]?.indexOf('▲');
  const away = found => Math.abs(found.index + found[0].length / 2 - mark), levels = scale < 0 ? [] : [...above[scale + 1].matchAll(/\b(?:low|medium|high|xhigh|max)\b/g)];
  return /‹ (\w+) ›/.exec(above.join('\n'))?.[1] || levels.sort((a, b) => away(a) - away(b))[0]?.[0] || 'unknown';
}
function claudeAdapter() {
  return {
    ...commonRuntime,
    switchMethod: 'resume', native: true, label: 'Claude Code',
    // Claude Code names a conversation at once but saves it with the first message. Until then it starts again under its name.
    namesUnused: true,
    background: () => claudeBackground,
    // The keys change only this chat and leave a draft alone. Claude Code has them since version 2.1.311, not with every
    // account, and they stop below the highest level. Its slider can do the same from an empty message box. A level typed
    // behind the command would also become the one of new chats, so that is only for older versions.
    // The line that names the level is Paddock's own, from agent-event.cjs. Where it does not fit, a sign of Claude Code
    // beside the empty message box does.
    effort: { up: '\x1b[1;2A', down: '\x1b[1;2B', keysEnd: 'xhigh', command: level => `/effort ${level}`, listed: true,
      slider: { open: '/effort\r', left: '\x1b[D', right: '\x1b[C', at: sliderLevel, forChat: screen => !!sliderKey(screen), keep: sliderKeep, took: (screen, level) => flat(screen).includes(`Set effort level to ${level} (`) },
      shown: screen => [...screen.matchAll(/^\s*Paddock \| .+?, (low|medium|high|xhigh|max)\b|[○◐●◉◈] (low|medium|high|xhigh|max) · \/effort/gm)].map(([, line, sign]) => line || sign).at(-1) || null },
    resolveInstall({ claudeTarget, getClaude, findProgram }) {
      const install = claudeTarget || getClaude() || { kind: 'native', path: findProgram('claude') };
      return { install, wsl: install.kind === 'wsl' };
    },
    prepareEditor({ id, launchId, purpose, node, draftBridge, wsl, root, ensureOwnedDirectory }) {
      if (purpose !== 'agent' || !node || !draftBridge || wsl) return { editorRoots: [], tempRoot: null };
      const launchTemp = path.join(root, 'sessions', id, 'draft-editor', launchId);
      ensureOwnedDirectory(path.dirname(path.dirname(launchTemp)), path.dirname(launchTemp));
      ensureOwnedDirectory(path.dirname(launchTemp), launchTemp);
      return { editorRoots: [path.join(launchTemp, 'claude')], tempRoot: launchTemp };
    },
    applyEnvironment(env, { account, wsl, tempRoot, bridge, purpose, wslPath, trustedFolder, trustFolder, updatesLocked }) {
      const editorTemp = tempRoot && bridge;
      // A version lock in Settings keeps Claude's own updater from replacing it.
      if (updatesLocked) env.DISABLE_AUTOUPDATER = '1';
      // WSL Claude reads its config from the Linux home, which Paddock does not edit.
      if (purpose === 'agent' && trustedFolder && !wsl) try { trustFolder?.(env, trustedFolder); } catch {}
      // Fullscreen rendering draws on the alternate screen, which keeps no
      // scrollback: the phone and the PC scrollbar would show one screen only.
      if (purpose === 'agent') env.CLAUDE_CODE_NO_FLICKER = '0';
      if (editorTemp) env.CLAUDE_CODE_TMPDIR = wsl ? wslPath(tempRoot) : tempRoot;
      if (!wsl) return;
      if (account?.profile) {
        const configured = envValue(env, 'CLAUDE_CONFIG_DIR');
        if (configured && path.isAbsolute(configured)) env.CLAUDE_CONFIG_DIR = wslPath(configured);
      }
      const inherited = (env.WSLENV || '').split(':').filter(Boolean).filter(value => purpose !== 'setup' || !value.split('/')[0].toLowerCase().startsWith('paddock_'));
      env.WSLENV = [...new Set([...inherited, ...(purpose === 'agent' ? WSL_AGENT_VARIABLES : []), ...(envValue(env, 'CLAUDE_CONFIG_DIR') ? ['CLAUDE_CONFIG_DIR/p'] : []), ...(editorTemp ? ['CLAUDE_CODE_TMPDIR/p'] : [])])].join(':');
    },
    sessionFields: ({ install, wsl }) => ({ claudeTarget: install, ...(wsl ? { draftSupportReason: 'Account switching is unavailable for Claude Code in WSL.' } : {}) }),
    loginExecutable: ({ getClaude, findProgram }) => getClaude()?.path || findProgram('claude'),
    loginLaunch({ executable, args, env, cwd, getClaude, wslPath }) {
      const install = getClaude() || { kind: 'native', path: executable };
      if (install.kind !== 'wsl') return { executable, args };
      const config = envValue(env, 'CLAUDE_CONFIG_DIR');
      if (config && path.isAbsolute(config)) env.CLAUDE_CONFIG_DIR = wslPath(config);
      env.WSLENV = [...new Set([...(env.WSLENV || '').split(':').filter(Boolean), 'CLAUDE_CONFIG_DIR/p', 'PADDOCK_ACCOUNT_ID'])].join(':');
      return { executable: 'wsl.exe', args: ['-d', install.distro, '--cd', cwd, '--exec', executable, ...args] };
    },
    checkDraft(draft, stage, { hasClaudeEditorContext }) {
      if (!hasClaudeEditorContext(draft)) return;
      const error = new Error(`Turn off "Show last response in external editor" in Claude Code before switching. ${stage === 'source' ? 'The current console and draft are still running.' : 'Keep the original console open.'}`);
      error.code = 'claude-editor-context'; throw error;
    },
    // A large conversation resumed on a model with a cold prompt cache opens a
    // dialog whose default choice is Resume. The composer ignores keys until it is
    // answered, so the replacement console cannot capture a draft behind it.
    resumePromptAnswer: text => /Resume\s*this\s*conversation\?/.test(text) && /[❯>]\s*1\.\s*Resume/.test(text) ? '\r' : null,
    // Continuing shares the history with the other account. Claude Code asks for every chat, and the person decides.
    asksPerChat: screen => /This session belongs to another account/.test(screen.replace(/\s+/g, ' ')),
    // Questions the other account must answer once. Paddock never answers them.
    // An open question ends the screen; a conversation may quote one further up.
    stageFailure({ screen, targetLabel }) {
      // A narrow console breaks a question into several lines.
      const text = screen.replace(/\s+/g, ' ');
      if (!/enter to confirm ?· ?esc to cancel ?$/i.test(text)) return null;
      if (/Bypass Permissions mode/.test(text) && /Yes, I accept/.test(text)) return setupNeeded(targetLabel, 'has not accepted working without permission questions yet');
      return /Trust this folder\?/i.test(text) ? setupNeeded(targetLabel, 'does not trust this project folder yet') : null;
    },
    // The width of the console, so the chat keeps its line breaks. A question of the CLI must fit in completely.
    stageSize: source => ({ cols: Math.max(source.cols || 110, 40), rows: Math.max(source.rows || 30, 40) }),
    resumePath: ({ target, history, selection }) => path.join(target.configDir, 'projects', selection ? history.relative : history.path),
    launchArgs(ctx) {
      const { resumeId, fresh, resumePath, resumeModel, resumeEffort, permissions, node, helper,
        summaryPath, mcpConfig, dir, isWsl, claudeInstall, hub,
        purpose, programLaunch, atomicJson, shQuote, wslPath, cwd } = ctx;

      const claude = claudeInstall?.path;
      if (!claude) throw new Error('Claude Code was not found. Install it, then restart Paddock.');
      if (purpose === 'agent' && !node) throw new Error('Node.js is needed for Claude tracking.');

      const command = mode => isWsl
        ? `${shQuote(wslPath(node))} ${shQuote(helper)} ${mode}`
        : `"${node.replaceAll('\\', '/')}" "${helper.replaceAll('\\', '/')}" ${mode}`;

      const claudeArgs = [];

      if (purpose === 'agent') {
        const hooks = {};
        for (const type of ['SessionStart', 'UserPromptSubmit', 'Stop', 'PermissionRequest', 'Notification', 'StopFailure', 'SessionEnd']) {
          hooks[type] = [{ hooks: [{ type: 'command', command: command(type), timeout: 15 }] }];
        }
        const settings = path.join(dir, 'claude-settings.json');
        atomicJson(settings, { hooks, statusLine: { type: 'command', command: command('statusline') }, ...(hub ? { permissions: { allow: NO_QUESTION_TOOLS } } : {}) });
        claudeArgs.push('--settings', isWsl ? wslPath(settings) : settings);
      }

      const model = resumeModel || (resumeId && !fresh ? null : ctx.model);
      if (model) claudeArgs.push('--model', model);
      if (resumeEffort !== null) claudeArgs.push('--effort', resumeEffort);
      if (resumeId) claudeArgs.push(...fresh ? ['--session-id', resumeId] : ['--resume', resumePath || resumeId]);
      if (hub && purpose === 'agent') {
        claudeArgs.push(
          '--append-system-prompt-file', isWsl ? wslPath(summaryPath) : summaryPath,
          '--mcp-config', isWsl ? wslPath(mcpConfig) : mcpConfig
        );
      }
      if (permissions === 'unrestricted') claudeArgs.push('--dangerously-skip-permissions');
      claudeArgs.push(...ctx.firstArgs || []);

      let executable, args;
      if (isWsl) {
        executable = 'wsl.exe';
        args = ['-d', claudeInstall.distro, '--cd', cwd, '--exec', claude, ...claudeArgs];
      } else {
        ({ executable, args } = programLaunch(claude, claudeArgs));
      }

      return { executable, args, env: {} };
    }
  };
}


module.exports = { sliderLevel, claudeAdapter, NO_QUESTION_TOOLS };
