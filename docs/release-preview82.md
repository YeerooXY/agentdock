# Paddock 0.6.0-preview.82

Install the new version on the PC and on the phone.

## Consoles

- **Fixed: a console on the PC could freeze.** After a change of the account or the model, its window kept the old picture and showed neither your typing nor the answers, until you opened Paddock again. The chat itself went on.
- **An agent that stops by itself keeps its console.** It used to vanish without a word, for example when the agent had no connection. Now its last words stay, a line below says why it is gone, and **Try again** starts it with the same chat. The line names a folder that was moved.
- A new agent draws its first screen for the real size of its console. It was drawn for another size before, and lines could break in the middle.
- Enter in the name of a console goes on in that console. In a narrow console, the focus goes to **More tools** after a dialog, where its tools are.

## Notifications

- **Each one opens its own chat.** On the phone, a tap used to open the chat that was open last. On the PC, a notification did nothing once its banner was gone.
- **Several on the phone.** Android shows them as one entry. A tap on it opens the list of consoles, and its arrow shows each notification.
- A notification disappears once you look at its console.

## Accounts

- **Settings → Accounts** lists every account. You add, rename, hide and remove them there. **Manage accounts** in the menu of an account name opens the same page.
- **A sign-in tells you its result.** Paddock names the account that is signed in, or says that the sign-in was not completed and offers **Try again**.
- **Removing an account keeps your chats.** The chats of Codex and the chats and notes of Claude Code move to the agent's own account, where `/resume` opens them. Until now they were deleted without a word. Paddock also names the consoles that end with the account, and asks once.
- **Hidden accounts** stay out of **New console** and of the accounts to switch to, as long as the agent has another one.

## Weaker PCs

- **Moving looks** need much less of the processor. With nine consoles, in percent of one core:

  | Look | Before | Now |
  | --- | --- | --- |
  | Default | 27 | 16 |
  | RGB on the whole window | 78 | 22 |
  | Spectrum | 108 | 24 |
  | Christmas with its effects | 98 | 31 |
  | A console that waits for you, without stars | 41 | 5 |

- Consoles you cannot see are not drawn, and the stars stand still while you work in another program.
- **Starting.** Paddock could freeze for about five seconds on a PC that has WSL and no Claude Code on Windows, and for up to a second while many tools connected.
- **Small laptops.** **New console** keeps **Open console** in view at 1366 x 768.
- Closing a busy console on a slow PC no longer leaves its commands running.

## First start

- A new installation starts with four large places instead of nine small ones. A full grid grows by itself.
- Paddock asks about a project after the first message of a chat, and never for a sign-in.
- **Settings → General → Help** has the user guide, a form to report a problem, and the logs.
- The search at the top finds settings by everyday words, such as font, dark, login, pair or keyboard.

## App icon

- The new icon fits the round cut of Android and follows its icon colors from Android 13 on. The phone app starts on a dark screen.

The [user guide](https://github.com/YeerooXY/agentdock/blob/main/docs/guide.md) explains every page.
