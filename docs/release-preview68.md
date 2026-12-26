# Paddock 0.6.0-preview.68

Install the new version on the PC and on the phone. The phone needs both for **Continue in another agent** and **Close finished**.

Paddock is now open source under the [MIT License](https://github.com/YeerooXY/agentdock/blob/main/LICENSE).

## A chat goes on in another agent

- Any chat can go on in another agent or account, for example when an allowance runs out. On the PC the button is in the header of the console, or under **More tools** in a narrow one, and in the menu of the account name. On the phone it is in **⋮**.
- The new agent reads the chat first and goes on where it stopped. The old console stays open.
- When 10% or less of an allowance is left, the phone offers both ways above the message box: another account or another agent.

## Tasks

- **Close finished** takes every finished task off the list with one press, on the PC and on the phone. Results of the last seven days that still wait for you stay. Files and reports are kept.

## A new PC

- Setup offers to create a Projects folder and says when Git is missing. Only tasks and plans need Git.
- Agents installed with `npm install -g` start again on Windows. Their console ended at once.

## Fixed

- Codex lost whole answers in low consoles, for example with large text or many rows of consoles, and Claude Code in very low ones. A low console now shows the newest lines, and you can scroll back to the first.
- A console in which you have not written anything can change its account and model, and it opens again after a restart.
- When a shutdown interrupts the update of an agent, the next start brings the old version back. While an agent is being updated, Paddock says so.
- Every usage check left an empty chat in Kiro and Cursor, and often a temporary file in Cursor. Paddock now removes them after the check, also the old ones.
- When an agent asks before it changes a file, the phone names the file from the folder of the console. The change and all answers fit on the screen.
- The list of all consoles on the phone no longer shows the status bar of an agent as its last line. A screen reader now says what the Tasks button is.

The [user guide](https://github.com/YeerooXY/agentdock/blob/main/docs/guide.md) explains every page.
