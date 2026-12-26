# Phone chat view (proposal, 13 December 2026)

Status: the owner chose option 1 on 13 December 2026. Built in 0.6.0-preview.60 (`electron/mobile-chat.cjs`, `mobile/lib/features/console/console_chat_view.dart`). Phones show it since 0.6.0-preview.67: before, the PC never told them that a console has a chat. The first read starts 16 MB from the end of the record, so long records open quickly. [Mobile controls](mobile-controls.md) describes the view.

## Problem

The phone shows the PC's terminal. `electron/mobile-stream.cjs` sends the raw PTY stream of a 110-column terminal, plus a serialized checkpoint of up to 2,000 lines on reconnect. The phone joins soft-wrapped rows and shortens full-width rules (`mobile/lib/terminal_styles.dart`), but it cannot undo layout that the agent's TUI draws for a wide screen: box borders, spinners, status lines, indentation and the input area. On a 390 px phone this takes space and reads poorly.

## Proposal

Add a **Chat** view next to the existing terminal view for Claude Code and Codex consoles. The PC reads the agent's own conversation record and sends the phone structured items:

- user and assistant messages, rendered as Markdown (the phone already renders Markdown for Results);
- tool calls as one collapsed row each (name, target, result state), expandable;
- file edits as a compact diff;
- the live permission or question prompt, which the phone already handles as native dialogs (`agent_dialog.dart`).

The terminal view stays one tap away for anything the chat view does not cover.

Transfer: send new items as they appear, keyed by item ID, and on reconnect send only items after the phone's last ID. This is smaller than a 2,000-line terminal checkpoint.

## Sources on the PC

- Claude Code: the session's JSON-lines transcript (`transcript_path` from the Stop hook, already read for alert summaries in `electron/alert-summary.cjs`).
- Codex: the session rollout file. Compressed histories are not readable today (`electron/account-history.cjs`); those consoles keep the terminal view.
- Other agents: terminal view only.

## Decision needed

Paddock currently keeps agent transcripts out of its own data. `electron/agent-event.cjs` keeps identity only for Antigravity, and `electron/workspace.cjs` saves only launch details and conversation IDs. This proposal would read the transcript on the PC and send its contents to the paired phone over the existing pinned TLS connection. Nothing would be stored by Paddock or sent anywhere else.

Options:

1. **Build it**: read transcripts on demand for the console the phone has open, nothing persisted.
2. **Opt-in setting**: same as 1, off by default, under Phone settings.
3. **Keep the terminal only**: no transcript reading.

## Estimate

PC: a transcript reader per provider and one `console.chat` stream command with resume-from-ID. Phone: a chat list widget, a view switch in the console menu and tests with fixture transcripts. Roughly the size of the agent-dialog work.
