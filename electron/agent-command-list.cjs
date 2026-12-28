'use strict';
// Written by scripts/read-agent-commands.cjs from the programs' own menus and Antigravity's reference.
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
  "version": "0.180.0",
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
 },
 "antigravity": {
  "version": "reference of 2026-12-28",
  "commands": [
   {
    "name": "add-dir",
    "about": "Add a directory path to the active workspace",
    "follows": "<path>"
   },
   {
    "name": "agents",
    "about": "Open the Agent Manager panel to switch custom agents and monitor background subagents"
   },
   {
    "name": "agy-customizations",
    "about": "Load the customization reference so the agent can create, fix, or explain rules, skills, plugins, hooks, and MCP servers",
    "follows": "[request]"
   },
   {
    "name": "antigravity-guide",
    "about": "Ask how to use or configure Antigravity and get an answer from the official documentation",
    "follows": "[question]"
   },
   {
    "name": "artifact",
    "about": "Open the Artifact Review panel"
   },
   {
    "name": "boost",
    "about": "Run on-demand multi-agent deep reasoning loops",
    "follows": "<task>"
   },
   {
    "name": "browser",
    "about": "Delegate web browsing, UI verification, and in-browser debugging to the browser subagent",
    "follows": "<task>"
   },
   {
    "name": "btw",
    "about": "Ask a side question in the background without interrupting the main conversation",
    "follows": "<query>"
   },
   {
    "name": "changelog",
    "about": "Open the interactive release notes viewer or print CLI changes in headless mode"
   },
   {
    "name": "clear",
    "about": "Clear the terminal and reset active conversation contexts"
   },
   {
    "name": "compact",
    "about": "Summarize the conversation into a compaction checkpoint to free context, and optionally continue with <message>",
    "follows": "[message]"
   },
   {
    "name": "config",
    "about": "Open the interactive Settings Editor overlay"
   },
   {
    "name": "context",
    "about": "Open the context usage visualization panel"
   },
   {
    "name": "copy",
    "about": "Copy the last agent response, the n-th most recent response, or the latest /btw answer",
    "follows": "[n|btw]"
   },
   {
    "name": "credentials",
    "about": "Manage cloud credentials and secrets in Remote Agents sessions",
    "follows": "[list|delete <credential-id>]"
   },
   {
    "name": "credits",
    "about": "View remaining AI credits and purchase links"
   },
   {
    "name": "detach",
    "about": "Detach from the shared local CLI server, leaving active sessions running in the background"
   },
   {
    "name": "diff",
    "about": "Open the interactive diff viewer to inspect changes, turns, and commits"
   },
   {
    "name": "effort",
    "about": "Set or inspect the active model’s reasoning effort level (low through max, depending on the model)",
    "follows": "[level]"
   },
   {
    "name": "exit",
    "about": "Close the TUI session and restore your host shell"
   },
   {
    "name": "feedback",
    "about": "Open the feedback submission panel"
   },
   {
    "name": "fork",
    "about": "Branch the active conversation into a parallel session, optionally in another project",
    "follows": "[project_id]"
   },
   {
    "name": "goal",
    "about": "Run autonomously until the goal is verified complete, without intermediate pauses",
    "follows": "<objective>"
   },
   {
    "name": "grill-me",
    "about": "Have the agent interview you one question at a time, with a recommended answer for each, before it starts work",
    "follows": "[task]"
   },
   {
    "name": "help",
    "about": "Open the help panel showing commands and shortcuts"
   },
   {
    "name": "hooks",
    "about": "Browse active pre-flight and post-format script hooks"
   },
   {
    "name": "keybindings",
    "about": "Open the interactive Keyboard Shortcut Editor"
   },
   {
    "name": "learn",
    "about": "Capture session corrections as persistent rules or skills through a reviewable proposal",
    "follows": "[instruction]"
   },
   {
    "name": "logout",
    "about": "Disconnect your profile and purge authentication tokens from the secure keyring"
   },
   {
    "name": "mcp",
    "about": "Open the Model Context Protocol (MCP) server manager"
   },
   {
    "name": "migrate-agent-settings",
    "about": "Discover and migrate MCP servers, skills, slash commands, subagents, and instruction files from Claude Code, Codex, Cursor, and Gemini CLI into one Antigravity plugin"
   },
   {
    "name": "model",
    "about": "Choose your preferred reasoning model (persists across sessions)"
   },
   {
    "name": "open",
    "about": "Open the specified path in your default system editor",
    "follows": "<path>"
   },
   {
    "name": "permissions",
    "about": "Open the interactive tool permissions manager panel"
   },
   {
    "name": "plan",
    "about": "Explore the codebase, clarify requirements, and draft a reviewable Implementation Plan",
    "follows": "[task]"
   },
   {
    "name": "plugin",
    "about": "Open the interactive Plugins Manager or run inline install, uninstall, enable, disable, and list commands"
   },
   {
    "name": "projects",
    "about": "Create and edit local projects, or cloud projects during Remote Agents sessions"
   },
   {
    "name": "remote-control",
    "about": "Toggle Remote Control for the active terminal session",
    "follows": "[on/off]"
   },
   {
    "name": "rename",
    "about": "Rename the active session thread",
    "follows": "<name>"
   },
   {
    "name": "resume",
    "about": "Open the conversation picker overlay to select and load previous threads"
   },
   {
    "name": "rewind",
    "about": "Roll back conversation history to a previous message"
   },
   {
    "name": "schedule",
    "about": "Set a one-shot timer or recurring cron schedule that wakes the agent with an instruction",
    "follows": "<when> <task>"
   },
   {
    "name": "skills",
    "about": "Browse loaded local and global Agent Skills"
   },
   {
    "name": "statusline",
    "about": "Open the Status Bar customization overlay"
   },
   {
    "name": "swarm",
    "about": "Run a swarm of named workers and a verifier that coordinate on a shared message board",
    "follows": "<task>"
   },
   {
    "name": "tasks",
    "about": "Open the Task Manager panel to monitor background shell execution logs"
   },
   {
    "name": "teamwork",
    "about": "Launch collaborative multi-agent teams for long-horizon projects (paid plans)",
    "follows": "<task>"
   },
   {
    "name": "theme",
    "about": "Open the interactive Color Scheme picker, switch to a named scheme, or run import, new, and delete for custom color themes",
    "follows": "[scheme]"
   },
   {
    "name": "thinking",
    "about": "Toggle streaming the model’s full thinking in the transcript while it thinks and keeping it expanded when done (saved as showThinking in settings.json)",
    "follows": "[on|off]"
   },
   {
    "name": "title",
    "about": "Toggle or set terminal window title updates",
    "follows": "[on/off]"
   },
   {
    "name": "usage",
    "about": "Display model quota usage"
   },
   {
    "name": "voice",
    "about": "Talk with the agent by voice (/voice live) or dictate a prompt (/voice dictate)"
   }
  ]
 }
};
