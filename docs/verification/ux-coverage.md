# Interface coverage

Which screens were looked at, how, and what is still open. Update this page when a screen changes.

Last full round: 26 December 2026, for 0.6.0-preview.68. The screens that changed for preview 77 were drawn again on 28 December 2026, and those for preview 78 on 29 December 2026.

## The window

Every screen below was drawn with invented data (`scripts/fixtures/busy-state.cjs`): three projects, five consoles, seven accounts, six tasks from queued to failed, two phones, two Linux hosts and connected tools.

| Area | Screens |
| --- | --- |
| Consoles | grid, account menu, account switch in progress, More tools menu, continue in another agent, console chooser, search |
| Previews in a chat | the bar above the message box, pictures side by side, written ideas |
| Keep going | the sentence, questions, list, writing, failed, the bar under a console, the pictures, ready for you |
| Usage | overview, add an account |
| Projects | list, new project, plan form |
| Tasks and plans | tasks, a plan that waits for approval, one that runs, one that stopped |
| Documentation of a project | off, nothing written, being written, contents, one part, writing it again, saving a copy |
| Settings | General, Appearance, Consoles, Agents, Projects, Devices, Tools & skills, Models and keys, Instructions, Previews |
| First start | setup, setup on a PC without Git and agents, an empty project list |

| Profile | Engine and size | Kind |
| --- | --- | --- |
| Windows PC | Chromium, 1280 x 720 and 2000 x 1100 | Real engine of the app |
| Smallest window | Chromium, 720 x 520 | Real engine of the app |
| Mac | WebKit, 1440 x 900 | Emulated |
| Android | Chromium, 360 x 740 and 740 x 360 | Emulated |
| iPhone | WebKit, iPhone 13 | Emulated |

Backgrounds were drawn on 28 December 2026 by `scripts/background-visual-check.cjs` at 1600 x 950, 1280 x 720, 2000 x 1200 and 720 x 520: the Christmas theme in a grid, in one large console, on the other pages and with the stars off; Christmas effects on every theme; a picture of one's own before it is chosen, a file that is no picture, the editor, a damaged file and the picture behind the consoles. The check uses the mouse, the arrow keys, Enter and Space, looks at the focus after every step, and measures that the picture stays in place when consoles move, grow or scroll. With less motion the sky stands still. axe found nothing new in the themes Christmas, Paddock and Redline.

The account menu was built anew for preview 77 and checked on 28 December 2026 by `scripts/limit-menu-check.cjs` in Chromium and in Safari's engine: a used-up limit, two and three limits, accounts with different amounts, a busy console, the list of models with the mouse and the keyboard, a list that cannot be read, a chosen model and the switch of an account. It looks at the focus after every step. Drawn at 1440 x 900, 720 x 520, 2000 x 1200, and with less motion in Void, Redline, Arctic and Christmas. The new layout of the picture page was drawn at 1280 x 720, 2000 x 1200, 720 x 520, in Void at 1000 x 760 and in Redline at 900 x 640. axe found nothing on both in all twelve themes. It skips the contrast of an open menu, so that was measured from pictures: every text has at least 5.1. White text on the main buttons of Void and Redline had 3.2 at the bright end; the gradient starts deeper there now, and the signs on them are white.

The mark for a chat that still runs something after its reply, and the list behind it, were drawn on 29 December 2026 by `scripts/busy-workspace-check.cjs` in all seven profiles, with one short and one long name. `scripts/keyboard-press-check.cjs` pressed all 91 controls of the consoles, the account menu and this list, without findings. `scripts/background-work-check.cjs` ran it in the real app with the installed Claude Code 2.1.358 and Codex 0.180: a command, two commands, a watcher, another agent and a command of Codex were named while they ran and disappeared at their end, and a chat without such work never had the mark. Enter, Space, Escape and Tab were tried there, with the header at 1000, 1280 and 2000 px. Not tried: a request for permission while a command runs.

The Mac and phone profiles test the markup in other engines and sizes. Paddock itself runs in Chromium on every computer, and the phone has its own app.

| Check | What it looks for | Result |
| --- | --- | --- |
| `scripts/busy-workspace-check.cjs` | Sideways scroll, cut names, covered or small controls, overlaps, page errors on 39 screens and 7 profiles | No findings on the PC and Mac sizes. On touch profiles only the console header, see below |
| `scripts/keyboard-press-check.cjs` | Where the focus is while an answer is on its way, after it arrived and when news redraws the screen | No findings. PC: 941 controls pressed, 937 watched. Mac: 953 and 950 |
| `scripts/release-flow-check.cjs` | Eleven tasks by keyboard and mouse: first start, new project, writing a documentation, reading and copying one, plan form, a running plan, search, More tools, tool form, accounts for delegated tasks, phone setup | 44 of 44 on PC, Mac, Android and iPhone profiles |
| Paddock's own interface rules and axe | Names, roles, contrast, spacing | axe 4.14 with the WCAG A and AA rules, 39 screens in PC and Android size: contrast and roles without findings. Two kinds of hints are left, see below |

Known hints that were left: the console grid has many controls on one screen. Resize handles are thinner than 24 px and take 3 px from the button that ends a console. Four kinds of controls have a spoken name that says more than the visible text, for example "Consoles, 2 ready for you". In consoles narrower than 400 px the header buttons are smaller than 44 px on touch profiles.

## The real app

- The desktop suites (`setup`, `skill-policy`, `project-workspace`, `task-loop`, `workbench`, `layout` and `smoke`) ran in the real app on Windows 11, on an invisible desktop, with test data.
- 24 starts were held up for 1 to 25 seconds before the window opens, as on a slow computer. The window appeared every time.
- `scripts/agent-programs-check.cjs` ran with the installed Claude Code 2.1.358, Codex 0.179 and OpenCode 1.19.6. A small server answered instead of a model.
- Account switches ran with the installed Claude Code and Codex and invented accounts, with consoles from 48 x 8 to 200 x 50 characters, a draft in the message box and several switches in a row. In consoles narrower than 40 characters some lines stay doubled after a switch.
- The state of a console was watched in both programs after a reached limit, Escape, `/status`, a request for permission, a refusal and a question. It became free or asked for the person every time.
- Requests for permission of Claude Code were read in consoles from 47 x 9 to 90 x 26 characters: commands of one and many lines, changed and new files, web pages, a tool of another program, two requests at once and those of a second agent. The text for the phone belonged to the question on the screen or was left out.
- Questions of Claude Code itself (short and long answers, two questions, several answers) and its question about a plan were read in consoles from 47 x 9 to 47 x 14 characters, at every answer from the first to the last.
- A chat went on in another agent with the installed Claude Code, Codex, Cline, OpenCode, Qwen Code, Copilot, Grok, Pi and Kimi Code. A small server answered instead of a model. Cursor, Kiro, Droid and Antigravity were checked up to their sign-in.
- Codex and Claude Code showed every answer in full in low consoles, down to 5 rows.
- GitHub's Windows machine ran the setup file, started the installed Paddock and removed it.
- A restart from preview 65 into this version was rehearsed with test data, also with a version that does not start. Preview 65 came back and read the data.

- 28 December 2026: `scripts/appearance-persistence-check.cjs` chose a picture in the real app on an invisible desktop. It was there again after a restart, and Remove deleted its file.
- 29 December 2026: with the installed Claude Code 2.1.358 a command, a script in Git Bash and a watcher ended with an account switch, with their console and with Paddock, while the command of a chat that stayed open went on. A command of Codex 0.180 ended with its switch. Before preview 78 those of Claude Code went on unseen. `tests/end-program.test.cjs` repeats it with a stand-in program on Windows and Linux. Not tried on a Mac.
- 29 December 2026, for preview 78: `scripts/local-goal-check.cjs` ran **Keep going** in the real window with the installed OpenCode 1.19.6 and a server that answered for the model: the button in the header, the list, a failed test that went back, a question of the agent and the bar until Finished. It found that the button never appeared on the PC and that the bar stayed behind, because earlier pictures were drawn from made-up data. Both are repaired. The phone's chat of that console had every message, step and answer, and after a restart of Paddock the console went on with the same chat.
- 29 December 2026, for preview 78: a model on this PC takes one point of the list after the other. The same script then ran two points in two chats of one console: the second had the notes of the first, Pause stopped it in the middle of its work, it went on, it came to an end when it heard that its time is over, and both chats were there after a restart. Before that, Pause sent one Escape and OpenCode went on. `scripts/busy-workspace-check.cjs` draws the bar and the page with the point in work and the notes.
- 29 December 2026, for preview 78: `scripts/effort-check.cjs` changed the effort of open chats with the installed Claude Code 2.1.358, Codex 0.180 and OpenCode 1.19.6 and a server that answered for the models: at rest, while they worked and beside a draft. Each next request had the new level. A change took about 0.1 s, and 0.2 s with the slider of Claude Code. It found that a command typed by Paddock counted as work for ten seconds and that a second account of Codex offered no levels. Then `scripts/phone-model-check.cjs` changed it in the real phone app on an emulator, at rest and while Claude Code worked, in a console of 47 columns and 10 rows. It found that the slider was not recognised in a low console and on the way down from Max, so that the level became the default of new chats, and that the chat showed Paddock's own commands as messages. All of it is repaired, and both scripts pass.
- 28 December 2026: with nine consoles at 1920 x 1080 the Christmas theme takes 16% of the window's main thread and its effects 23%. The blue theme takes 12%.

## The Android app

- 29 December 2026, for preview 78: consoles of OpenCode open as a chat, and a thought is a row that opens to its text. `tests/chat-opencode.test.cjs` reads a database like the one of OpenCode 1.19.6, and `mobile/test/console_chat_test.dart` draws the row. Its questions, and its wishes to run a command or change a file, are answered there: `mobile/test/ask_panel_test.dart` covers one and several questions, answers in own words, an answer that fails, a lost connection, a keyboard and four screen sizes. `scripts/phone-opencode-check.cjs` did it on an Android 15 emulator with the installed OpenCode 1.19.6: a question and a command answered with a tap, a refused one, a message that did not count as a yes, and the same chat after a restart of Paddock. Not seen on a real phone yet.
- 29 December 2026, for preview 78: the level beside the model opens a card with the slider above the message box, and the change applies when the finger leaves it. `mobile/test/model_controls_test.dart` draws it at 360 x 780, 320 x 700, with text 1.6 and 2 times as large, on a tablet, with the keyboard open, for Codex and OpenCode and with an error. It covers a chosen level while the last one is still sent, a refused one, a new start of the chat, Back, Escape, Tab, the arrow keys and where the focus goes. A text that is being written keeps the focus and its keyboard. `mobile/test/goals_test.dart` draws the points of **Keep going** as cards in the chat. The card of the effort was used on an Android 15 emulator with the release APK. Neither was seen on a real phone yet.
- 29 December 2026, for preview 78: a chat that still runs something after its reply says so in its title, in the lists of consoles and at its end. `mobile/test/still_running_test.dart` and `mobile/test/phone_screens_test.dart` draw it at 360 x 740, with larger text and on its side. `scripts/phone-running-check.cjs` used the release build on an emulator with Android 15 and the installed Claude Code: the name in the chat, the question before an account switch, **Keep running**, the switch, and a command that ended by itself. `scripts/phone-account-check.cjs` and `scripts/phone-model-check.cjs` passed with the same build. Not seen on a real phone yet.
- 28 December 2026: Appearance has the background and the page of the own picture. `mobile/test/console_background_visual_test.dart` draws every theme, the Christmas effects, the page and its editor at 384 x 832, 320 x 568, 360 x 740 with text twice as large and 780 x 360. `scripts/phone-background-check.cjs` used the release build on an emulator with Android 15: the Christmas theme in a console, a photo from Android's picker, dragging it, a restart of the app and Remove.
- 28 December 2026: the same release build passed `scripts/phone-settings-check.cjs` and `scripts/phone-emulator-check.cjs`. Icons and pictures in the colors of the theme change with it while their page is open (`mobile/test/theme_change_test.dart`).
- 28 December 2026: the background was recorded on that emulator for 72 seconds in the themes Paddock and Christmas with effects. It showed 59 pictures a second and never started over: the largest step between two pictures was a sixth (Paddock) and half (Christmas, after a pause of 0.2 s) of what a restart of the sky would change. `mobile/test/console_background_test.dart` compares them after minutes and hours in every theme.
- 28 December 2026, for preview 77: the message box shows the model with its effort in the colors of that effort, the effort is one slider with Default as its first step, and a limit is a card with a large number and cells. `mobile/test/model_choices_test.dart` draws the list at 360 x 780, with 1.5 times larger text at 320 x 700, at 780 x 360, on a tablet and in all twelve themes. `mobile/test/model_button_test.dart` draws the button for nine models and efforts, also with 1.5 times larger text, and the notice above the message box at 360, 320, 780 and 640 px. `scripts/phone-model-check.cjs` slides to Max in the real phone app on an emulator, takes another model of the installed Claude Code, and reads from the next request that both were used. The page of the own picture was drawn anew at 384 x 832, 320 x 568, 360 x 740 with text twice as large and 780 x 360. Extra high, Max and Ultra move only without reduced motion.
- 28 December 2026: all consoles, the console menu, tasks, questions, the limit notice, links, notes on code, image jobs, plans, documentation and previews place their buttons in one shared row (`mobile/lib/action_row.dart`): equal widths in one line, or the main one above the others. The filter of all consoles is one bar with the number of consoles in each state. Workers stand below the console that started them, with a robot on their logo. Drawn at 360 x 740, with 1.4 times larger text and at 780 x 360. `mobile/test/action_row_test.dart` and `mobile/test/console_overview_test.dart` cover widths, wrapping, 320 px with text twice as large, and workers without a known console.
- 28 December 2026: the nine pages behind Settings got a picture at the top, and App update shows what is new. `mobile/test/settings_visual_test.dart` draws them in five profiles.
- 28 December 2026: `/` in the message box opens the agent's commands above it. Drawn at 360 x 780 with the keyboard, with 1.5 times larger text at 320 x 700, and at 780 x 360 with and without the keyboard.
- 28 December 2026: Model and effort has the effort at the top and one row for each model family. The message box grows in 220 ms; nothing moves with reduced motion.
- 27 December 2026: Settings became one list, and each row opens its own page. The list and its nine pages were drawn at 360 x 740, with 1.4 times larger text and at 780 x 360, the list also in Inferno, Arctic, Redline and Void. `mobile/test/settings_page_test.dart` opens every page at 320 x 640, with text twice as large and on its side, and goes through the list with Tab and Enter. `scripts/phone-settings-check.cjs` opened every page of the release build of preview 69 on an emulator with Android 15, with the real app on the PC.
- 27 December 2026: in a chat, the agent's logo and three moving dots stand for its work, also while a step runs. Drawn at 360 x 740, with larger text and on its side; still with reduced motion. Not seen on a phone yet.
- 27 December 2026: the console menu, the list of all consoles and the consoles of a project show Working with moving dots, Ready, Needs you, Seen, New, Limit reached, Failed or Ended. The menu was drawn at 360 x 740, with larger text and on its side. Not seen on a phone yet.
- Widget tests cover every page at 360 x 740, with 1.4 times larger text and at 780 x 360 on its side. They ran on a PC, without a phone.
- Three checks ran with the release build of the app on an emulator with Android 15 and the real app on the PC. `scripts/phone-emulator-check.cjs`: pairing, documentation, PDF, sharing and choices with pictures. `scripts/phone-account-check.cjs`: what each account has left and three account switches, after which the chat goes on. `scripts/phone-question-check.cjs`, with the installed Claude Code and Codex: the chat while an agent works and afterwards, and requests, questions and plans that were read in full and answered.
- An update from preview 66 kept the paired PC and the settings of the app.
- On the emulator a chat went on in Codex from the phone, and **Close finished** cleared the list.
- Preview 66 of the phone app found the PC again after the PC's restart into this version, without pairing.
- With preview 65 on the PC the new app shows the terminal, and messages, questions, a new console, the account menu and the other pages work. A switch of accounts needs the new version on the PC as well.

## Not checked

- Backgrounds on a real phone: smoothness, battery and the photo picker of its maker. On a Mac and on Linux: a picture of one's own in the real app.
- The used-up limit of Antigravity in the running program with this version. Its menu and its log were recorded from a real limit on 28 December 2026 and are played back in `tests/antigravity-limits.test.cjs` and `tests/antigravity-model.test.cjs`.
- The change of the model from the PC's account menu in a running Antigravity console. `tests/antigravity-model.test.cjs` plays the recorded program.
- The model button on a real phone. The box and the list were checked in pictures at phone size, with large text and on its side. For Antigravity 1.6.4 the PC changed the model of a real chat twice, with an unsent draft; an answer of the new model was not seen, because the allowance was used up.
- The faster reconnect and the list of phones on a real phone. On the emulator the app connected 0.8 s after it was opened, and about 0.7 s after a pause of 3.5 s in the network ended; before it took up to 4.4 s more. A second phone was only simulated in tests.
- Names that agents give their chats, on an emulator or a real phone. The installed Claude Code set one in the real desktop app; other agents and a real local model were not tried.
- A real phone, Mac or iPhone with this version.
- The desktop app on macOS and Linux beyond the automatic builds.
- A screen reader. Names and roles were checked by axe only.
- The effort of an open chat of Antigravity. Its command is in the program's own list; the program was not started for it.
- A real local model. The server that answered in its place says what the test wants.

## Outdated scripts

These older picture checks expect screens that changed before 0.6.0-preview.66 and fail there as well: `account-switching`, `appearance-effects`, `code-panel`, `console-expansion`, `delegation`, `fullscreen-titlebar`, `interface`, `mobile-visual`, `settings-space`, `ssh`, `theme-visual`, `tools-keys-shots`, `tools-visual`, `trim-visual`, `usage-recovery`, `usage-rows`, `usage-sky-preservation` and `usage-subscriptions`. `settings-theme-live` fails in preview 75 as well, and `release-check/walk` stops because item 2.6 of the inventory has no entry. `themed-backgrounds-visual` and `workspace-review` need a data file that no script creates any more.
