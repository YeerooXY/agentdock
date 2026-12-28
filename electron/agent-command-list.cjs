'use strict';
// Written by scripts/read-agent-commands.cjs from the programs' own menus.
module.exports = {
 "claude": {
  "version": "2.1.358",
  "commands": [
   {
    "name": "add-dir",
    "about": "Add a working directory"
   },
   {
    "name": "auto-mode-setup",
    "about": "Teach auto mode about your environment",
    "follows": "[--request-id <uuid>] (--wizard posture=… scope=… depth=… --propose | --expect-sha256 <64-hex> --apply-file <path>)"
   },
   {
    "name": "autocompact",
    "about": "Set how full the context gets before auto-summarizing",
    "follows": "[auto|<tokens>]"
   },
   {
    "name": "background",
    "about": "Send this session to the background and free the terminal"
   },
   {
    "name": "batch",
    "about": "Plan a large change; background agents each open a PR",
    "follows": "<instruction>"
   },
   {
    "name": "branch",
    "about": "Create a branch of the current conversation at this point"
   },
   {
    "name": "btw",
    "about": "Ask a side question without interrupting Claude"
   },
   {
    "name": "bug",
    "about": "Report a bug or share your session"
   },
   {
    "name": "cd",
    "about": "Move this session to a new working directory"
   },
   {
    "name": "changelog",
    "about": "View release notes"
   },
   {
    "name": "claude-api",
    "about": "Build and debug apps that use the Claude API"
   },
   {
    "name": "clear",
    "about": "Start a new session with empty context; loops carry over, and the old one stays in /resume",
    "follows": "[name]"
   },
   {
    "name": "code-review",
    "about": "Review the current diff or a PR for bugs",
    "follows": "[low|medium|high|xhigh|max] [--fix] [--comment] [<pr#>|<branch>|<path>] [--include-nits] [--include-pre-existing] [--stack] [--max-findings <n>|all]"
   },
   {
    "name": "color",
    "about": "Set the prompt bar color for this session",
    "follows": "[red|blue|green|yellow|purple|orange|pink|cyan|default]"
   },
   {
    "name": "compact",
    "about": "Free up context by summarizing the conversation so far",
    "follows": "<optional custom summarization instructions>"
   },
   {
    "name": "config",
    "about": "Open settings",
    "follows": "key=value"
   },
   {
    "name": "context",
    "about": "Show what fills the context"
   },
   {
    "name": "copy",
    "about": "Copy the last response to clipboard (/copy 2 for the one before)"
   },
   {
    "name": "dataviz",
    "about": "Chart and dashboard design guidance"
   },
   {
    "name": "debug",
    "about": "Turn on debug logging and investigate problems",
    "follows": "[issue description]"
   },
   {
    "name": "deep-research",
    "about": "Deep research harness — fan-out web searches, fetch sources, adversarially verify claims, synthesize a cited report."
   },
   {
    "name": "diff",
    "about": "Toggle the diff panel showing uncommitted changes"
   },
   {
    "name": "doctor",
    "about": "Health-check your setup and fix issues: installation, unused extensions, duplicated or bloated memory files, slow hooks, updates, permissions",
    "follows": "[prompt-audit [<path>]]"
   },
   {
    "name": "effort",
    "about": "Set the model's effort level",
    "follows": "<low|medium|high|xhigh|max|auto|ultracode [on|off]>"
   },
   {
    "name": "exit",
    "about": "Exit the CLI"
   },
   {
    "name": "export",
    "about": "Export this session to a file or clipboard"
   },
   {
    "name": "fast",
    "about": "Toggle fast mode (Opus 5.5)",
    "follows": "[on|off]"
   },
   {
    "name": "feedback",
    "about": "Send feedback to Anthropic or report a bug"
   },
   {
    "name": "fewer-permission-prompts",
    "about": "Pre-approve safe read-only commands based on your usage"
   },
   {
    "name": "focus",
    "about": "Toggle focus view: just your prompt, summary, and response",
    "follows": "[on|off]"
   },
   {
    "name": "fork",
    "about": "Copy this conversation into a new background session and keep working here"
   },
   {
    "name": "goal",
    "about": "Set a goal Claude checks before stopping"
   },
   {
    "name": "help",
    "about": "Show help and available commands"
   },
   {
    "name": "hooks",
    "about": "View hook configurations for tool events"
   },
   {
    "name": "ide",
    "about": "Manage IDE integrations and show status"
   },
   {
    "name": "init",
    "about": "Initialize a new CLAUDE.md file with codebase documentation"
   },
   {
    "name": "insights",
    "about": "Generate a report analyzing your Claude Code sessions"
   },
   {
    "name": "keybindings",
    "about": "Open your keyboard shortcuts file"
   },
   {
    "name": "list-agents",
    "about": "List subagents, teammates, and other Claude sessions you can message"
   },
   {
    "name": "login",
    "about": "Sign in with your Anthropic account"
   },
   {
    "name": "logout",
    "about": "Sign out from your Anthropic account"
   },
   {
    "name": "loop",
    "about": "Repeat a prompt or command on an interval (e.g. /loop 5m /foo)",
    "follows": "[interval] [prompt]"
   },
   {
    "name": "mcp",
    "about": "Manage MCP servers",
    "follows": "[reconnect|enable|disable [<server>|all]]"
   },
   {
    "name": "memory",
    "about": "Edit CLAUDE.md files and memory settings"
   },
   {
    "name": "mobile",
    "about": "Show QR code to download the Claude mobile app"
   },
   {
    "name": "model",
    "about": "Switch model",
    "follows": "<model>"
   },
   {
    "name": "output-style",
    "about": "List output styles or switch to one",
    "follows": "[style]"
   },
   {
    "name": "permissions",
    "about": "Manage allow and deny tool permission rules"
   },
   {
    "name": "plan",
    "about": "Turn on plan mode or view the plan"
   },
   {
    "name": "plugin",
    "about": "Manage Claude Code plugins"
   },
   {
    "name": "plugin-authoring",
    "about": "Write a mod: a live pane, view or behaviour change in Claude Code"
   },
   {
    "name": "powerup",
    "about": "Learn Claude Code features in short lessons"
   },
   {
    "name": "radio",
    "about": "Listen to Claude FM lo-fi radio"
   },
   {
    "name": "recap",
    "about": "Generate a one-line session recap now"
   },
   {
    "name": "reload-plugins",
    "about": "Activate pending plugin changes in the current session",
    "follows": "[--force]"
   },
   {
    "name": "reload-skills",
    "about": "Pick up skills added or changed on disk during this session"
   },
   {
    "name": "rename",
    "about": "Rename the current conversation",
    "follows": "[name]"
   },
   {
    "name": "resume",
    "about": "Resume a previous session"
   },
   {
    "name": "rewind",
    "about": "Restore earlier code, conversation, or both"
   },
   {
    "name": "run",
    "about": "Launch this project’s app to see your change working"
   },
   {
    "name": "run-skill-generator",
    "about": "Create a skill that knows how to run this project’s app"
   },
   {
    "name": "scroll-speed",
    "about": "Adjust mouse wheel scroll speed"
   },
   {
    "name": "security-review",
    "about": "Complete a security review of the pending changes on the current branch"
   },
   {
    "name": "simplify",
    "about": "Clean up the changed code without changing behavior",
    "follows": "[<target>]"
   },
   {
    "name": "skills",
    "about": "List available skills"
   },
   {
    "name": "status",
    "about": "Show version, account, model, MCP servers, and setup warnings"
   },
   {
    "name": "statusline",
    "about": "Set up the status line"
   },
   {
    "name": "stickers",
    "about": "Check Claude Code sticker availability"
   },
   {
    "name": "subtask",
    "about": "Send a subagent off with your full context; its result comes back here"
   },
   {
    "name": "tasks",
    "about": "View and manage this session's background work"
   },
   {
    "name": "team-onboarding",
    "about": "Help teammates ramp on Claude Code with a guide from your usage"
   },
   {
    "name": "terminal-setup",
    "about": "Set up Shift+Enter for newlines"
   },
   {
    "name": "theme",
    "about": "Change the theme"
   },
   {
    "name": "tui",
    "about": "Set the terminal UI renderer (classic | fullscreen)"
   },
   {
    "name": "update-config",
    "about": "Change settings: hooks, permissions, environment variables"
   },
   {
    "name": "usage",
    "about": "Show session cost, plan usage, and activity stats"
   },
   {
    "name": "verify",
    "about": "Try your change and report if it works"
   },
   {
    "name": "workflow-authoring",
    "about": "Load the reference for writing Workflow tool scripts"
   },
   {
    "name": "workflows",
    "about": "Browse running and completed workflows"
   }
  ]
 },
 "codex": {
  "version": "0.179.0",
  "commands": [
   {
    "name": "agents",
    "about": "Open the agent command center"
   },
   {
    "name": "app",
    "about": "Continue this session in the Desktop app"
   },
   {
    "name": "approve",
    "about": "Approve one retry of a recent auto-review denial"
   },
   {
    "name": "archive",
    "about": "Archive this session"
   },
   {
    "name": "cd",
    "about": "Change the current working directory"
   },
   {
    "name": "clear",
    "about": "Clear the terminal and start a new chat"
   },
   {
    "name": "compact",
    "about": "Summarize conversation to prevent hitting the context limit"
   },
   {
    "name": "config",
    "about": "Configure Codex preferences"
   },
   {
    "name": "copy",
    "about": "Copy the last response or part of it"
   },
   {
    "name": "daemon",
    "about": "Manage the local background server"
   },
   {
    "name": "delete",
    "about": "Permanently delete this session"
   },
   {
    "name": "diff",
    "about": "Show git diff (including untracked files)"
   },
   {
    "name": "exit",
    "about": "Exit Codex"
   },
   {
    "name": "experimental",
    "about": "Toggle experimental features"
   },
   {
    "name": "export",
    "about": "Export the conversation as markdown"
   },
   {
    "name": "feedback",
    "about": "Send logs to maintainers or save a ZIP"
   },
   {
    "name": "fork",
    "about": "Fork the current chat"
   },
   {
    "name": "goal",
    "about": "Use persistent mode for long-running tasks"
   },
   {
    "name": "hooks",
    "about": "View and manage lifecycle hooks"
   },
   {
    "name": "ide",
    "about": "Include current selection, open files, and other context from your IDE"
   },
   {
    "name": "import",
    "about": "Import setup, this project, and recent chats from Claude Code"
   },
   {
    "name": "init",
    "about": "Create an AGENTS.md file with instructions for Codex"
   },
   {
    "name": "keymap",
    "about": "Remap TUI shortcuts"
   },
   {
    "name": "logout",
    "about": "Log out of Codex"
   },
   {
    "name": "mcp",
    "about": "List MCP tools; /mcp verbose or /mcp login <name> [--environment <id>]"
   },
   {
    "name": "memories",
    "about": "Configure memory use and generation"
   },
   {
    "name": "mention",
    "about": "Mention a file"
   },
   {
    "name": "model",
    "about": "Choose model and reasoning effort"
   },
   {
    "name": "new",
    "about": "Start a new chat during a conversation"
   },
   {
    "name": "permissions",
    "about": "Choose what Codex is allowed to do"
   },
   {
    "name": "persistent",
    "about": "Enable persistent mode"
   },
   {
    "name": "pets",
    "about": "Choose or hide the terminal pet"
   },
   {
    "name": "plan",
    "about": "Switch to Plan mode"
   },
   {
    "name": "plugins",
    "about": "Browse plugins"
   },
   {
    "name": "presets",
    "about": "Run or save reusable prompts and slash commands"
   },
   {
    "name": "ps",
    "about": "List background terminals"
   },
   {
    "name": "pwd",
    "about": "Show the current working directory"
   },
   {
    "name": "raw",
    "about": "Toggle raw scrollback mode for copy-friendly terminal selection"
   },
   {
    "name": "rc",
    "about": "Manage remote control for the local background server"
   },
   {
    "name": "recap",
    "about": "Summarize the current conversation now"
   },
   {
    "name": "rename",
    "about": "Rename the current thread"
   },
   {
    "name": "resume",
    "about": "Resume a saved chat"
   },
   {
    "name": "review",
    "about": "Review my current changes and find issues"
   },
   {
    "name": "side",
    "about": "Start a side conversation"
   },
   {
    "name": "skills",
    "about": "Use skills to improve how Codex performs specific tasks"
   },
   {
    "name": "status",
    "about": "Show current session configuration and token usage"
   },
   {
    "name": "statusline",
    "about": "Configure which items appear in the status line"
   },
   {
    "name": "stop",
    "about": "Stop all background terminals"
   },
   {
    "name": "subagents",
    "about": "Switch between this session's subagents"
   },
   {
    "name": "theme",
    "about": "Choose a syntax highlighting theme"
   },
   {
    "name": "title",
    "about": "Configure which items appear in the terminal title"
   },
   {
    "name": "tui",
    "about": "Choose the TUI mode for the next launch"
   },
   {
    "name": "vim",
    "about": "Toggle Vim mode for the composer"
   },
   {
    "name": "voice",
    "about": "Start or stop voice; use /voice settings to choose a voice"
   },
   {
    "name": "warnings",
    "about": "View retained warnings and diagnostic details"
   },
   {
    "name": "worktree",
    "about": "Start or continue a conversation in a new worktree"
   }
  ]
 }
};
