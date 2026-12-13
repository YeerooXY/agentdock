# Paddock 0.6.0-preview.62

## Agent CLI updates

- Settings, Agents shows each installed CLI's version and whether a newer one is out, with Check for updates.
- Each CLI has an update mode:
  - Auto updates at startup and once a day while no console uses that CLI. It is the default for CLIs installed through npm.
  - Notify only shows the update. Choose it to turn automatic updates off.
  - Lock keeps one exact version. For Claude Code it also stops Claude's own updater.
- A notice above the page lists CLIs with updates waiting, with Update all, Agent settings and Dismiss. Dismiss hides it until a newer version comes out. The Settings button shows the number of updates waiting.
- Cursor, Grok, Kiro, Kimi and Antigravity don't publish versions Paddock can check; they keep a Reinstall latest button.
- Updating Codex pauses Paddock's Codex usage reader, which would otherwise keep its files in use.

## Cleanup

- Paddock removes its old Gemini CLI install folder, which nothing uses.
