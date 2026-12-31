# Mobile controls

Android preview. Install a compatible APK over your current app to retain pairing and drafts. Updates download from GitHub without a connection to your PC. Do not uninstall or clear app data first.

## The chat of a console

Consoles of Claude Code and Codex open as a chat: your messages, the agent's messages, its steps and plans.

- **Steps** are what the agent did: a name such as Shell, Read or Edit, and one line that says what for. Tap a step for the command, the changed lines and the result. Three or more steps in a row fold into one line, such as "28 steps, 1 failed". While the agent works, its last two steps stay visible. A step with a pause mark waits for your answer, and one with a stop mark was refused or stopped.
- **Your message** appears as soon as the PC has it. A clock beside it means that the agent has not read it, for example because it finishes a step first.
- **Commands.** `!npm test` shows what the command printed. The answer to some commands, such as `/status`, is only on the screen of the program. The chat then says so and offers **Show terminal**.
- **Pictures and choices** of an agent are links in the chat.
- **Old messages.** The chat starts with the last 200 entries. Older ones are on the PC.
- **More options (⋮) → Show terminal** and **Show chat** change one console until the app closes. **⋮ → View options → Text & display** sets the view for every console: Chat, Wrap or Grid.
- After an account switch the chat goes on.

Consoles of other agents, consoles on an SSH host and Claude Code in WSL show the terminal. The chat needs 0.6.0-preview.67 on the PC and the phone.

The PC reads the record that Claude Code or Codex keeps of its conversation, only for the console the phone shows and only when the phone asks. It keeps the entries in memory and stores nothing. The phone stores nothing either. The entries travel over the paired connection, with known keys removed. The reader is `electron/mobile-chat.cjs`, `chat-log.cjs` and `chat-steps.cjs`. The first read covers the last 16 MB of the record.

## Console and chat

The header contains the harness icon, chat name and dropdown, status dot, monitor icon and PC name. Claude and Codex icons are bundled locally. Green pulses while connected and idle, blue indicates work, and red indicates a disconnected or ended console. Status also has an accessibility label. Reduced-motion settings disable the pulse.

The compact message pill stays open beneath the terminal and grows within the existing height limit. Terminal keys, attachments, model/effort and dictation sit beside it. The latest-image shortcut sits inside its right edge, with Send beside the pill. Switching consoles restores that console’s draft, caret and reading position without opening the keyboard.

**All consoles** has one bar with the number of consoles that need you, work or are ready. Tap a number to see only those. A worker that Paddock started for a task stands below the console that handed the task out, with a small robot on its logo. When that console is closed, the worker is under **Workers**. Tap a worker to follow it or to send it a message.

Tap the chat name to switch consoles or choose **New console**. It shows every signed-in account with its plan and limits. Tap an account, then a project. Paddock names the console after its work. Below the accounts are **Local model**, which says whether the model on the PC is ready, busy or not running, and **Terminal**, the shell of the PC. Both need 0.6.0-preview.81 on the PC and the phone. A model of Strata starts when you open a console with it, with the RAM that was chosen on the PC.

- Favourite projects come first, then the ones opened last. The star needs the same version on the PC.
- Hold a project to change its picture and the image behind its row. The project's own page has a button for this too.
- **Options**, at the top right of the project list, holds the model and an isolated worktree.

## Text, files and links

**More options (⋮) → View options** provides:

- **Text & display:** Chat, Wrap or the original terminal Grid, plus the saved text-size slider. Wrap text preserves colors and indentation without changing the PC terminal dimensions. Grid fits all PC columns and can be much smaller.
- **Copy text:** select and copy loaded terminal text without typing into the PC.
- **Console links:** open or copy full HTTP/HTTPS URLs from loaded output. Links are not fetched automatically. Localhost links refer to the phone.
- **Clear mobile history:** drops local scrollback while retaining the active screen, cursor and parser modes. It sends no command to the PC. A later host reset may supply a fresh snapshot including older output.

The **More options (⋮)** menu itself lists the accounts of the console and:

- **Continue in another agent:** lists every agent and account on the PC with what it has left. Your choice opens in the same folder, reads this chat and goes on with it. The old console stays open. Some agents ask something first; the question is in their terminal. When the first message waits in the box of the program, press **Enter** under **Terminal keys**.
- **Show terminal** or **Show chat**.
- **Close console:** asks before stopping that console.
- **App & connection:** previews, app updates and **Reconnect**. It is in the menu of the console overview and the other pages, and on a console while the PC is not connected.

When an account first asks something, such as whether it may use the folder, the notice after a failed switch has a **Set up** button.

An agent names its chat after its current task, unless you gave the chat a name. This needs the same version on the PC.

The menu at the console's name shows the state of every console: **Working**, **Ready** (an answer you have not opened), **Still running** (the reply is finished and a command, a watcher or another agent goes on), **Seen**, **New** (nothing written yet), **Needs you**, **Limit reached** (the account is used up), **Failed** or **Ended**.

In the reply box, **+ → Files** inserts a relative path into the draft. It does not upload the file. **+ → Image** opens Android's image picker, uploads the selected image to the local console's project and inserts its path. Send submits the draft. The thumbnail shortcut attaches the latest image accessible through Android photo permissions, regardless of folder or age. Photo access is requested only after tapping it; denied access opens the image picker. Nothing is uploaded automatically. Upload limits and SSH restrictions remain unchanged.

## Commands with a slash

Type `/` at the start of a message to see the commands of Claude Code, Codex or Antigravity with a short explanation. Letters after it narrow the list. A tap puts the command into the message box; you add what it needs and send it. In Claude Code your own skills follow at the end.

Commands that end the console or sign its account out are left out. The list comes with Paddock and holds the commands of the program's version at the time of the release. It needs 0.6.0-preview.74 on the PC and the phone, and for Antigravity 0.6.0-preview.75 on the PC.

## Model and effort

The message box shows the model of the chat and its effort, each level in a color of its own. On a screen with little height, such as a phone on its side, both are under **+ → Model and effort**.

**Change the effort.** Tap the level, slide and let go. The chat stays open and is not read again, so this also works while the agent works. It counts from your next message, and a text you are writing stays. Claude Code, Codex, OpenCode and Antigravity can do it, for models whose levels they name. Antigravity takes it when it is done.

- Claude Code keeps the level for this chat only. For **Max** it needs an empty message box in its terminal, and older models can ask you first.
- Codex has **Ultra** only in the list of models.
- OpenCode remembers the level for its model, also in new chats. **Default** leaves it to the model.

This needs 0.6.0-preview.78 on the PC and the phone.

**Change the model.** Tap its name and choose a version in the row of its model family, then **Use** with its name. The list has the effort as well; **Default** at the start of its slider leaves the effort to the agent. Closing the list changes nothing. The PC opens the saved conversation again with the new model and keeps the unsent draft. The agent then reads the earlier messages again, which can use extra tokens. A change waits until the agent is done and its question is answered. If it fails, the console goes on as it was.

The list works for Claude Code, Codex and Antigravity. Antigravity has one signed-in account at a time, so its chats change the model but not the account. With a PC before 0.6.0-preview.72 the button opens Antigravity's own list in the terminal instead.

Antigravity counts its Gemini models apart from its Claude and GPT models. The list has a card for each group with what is left of it. When the models of a chat are used up, the console says **Limit reached** and the card above the message box offers **Change model**. This needs 0.6.0-preview.76 on the PC and the phone.

## Tap to choose in CLI dialogs

When Claude or Codex shows a choice dialog (a question, a permission request, a trust prompt, a settings menu), a panel above the message box lists its options. Tap one: Paddock moves the CLI's own selector there one row at a time, waits for the screen to confirm each move, then presses Enter. **Cancel dialog** sends Esc. Showing the panel sends nothing, and Paddock never picks an option for you.

- A row that needs typed text (for example "Type something." or Codex's "None of the above" with its notes) is selected and Enter is not pressed. The message box takes your reply.
- Pick-several questions tick rows with Space and confirm with their Submit or Next row. Several questions in one dialog show which are answered.
- A short terminal hides options. For Claude questions the phone asks the PC for the full question (`console.question`, read on demand from the conversation record, nothing stored). Other dialogs, and older PCs, show **More choices above / below**, which moves the selector to the hidden rows. Claude Code counts the hidden answers of a question on both sides together ("+4 more options"). In a request for permission or a plan it only counts rows, so the phone goes by the last answer: "No", or the one that takes your own words. Codex says "option 1/4" in some questions and draws an arrow in menus. In a request for permission it only drops the empty row above its last line. A question that begins above the first row of the console starts with "…".
- Claude Code draws a low console from its end up. In 9 to 13 rows, the second answer to a command of several lines pushes the question and the marked first answer off the top. The phone still shows the command and offers **Yes**, which Enter gives there. An answer whose beginning is hidden cannot be chosen, because its end does not say what it allows. The phone says so in its place.
- A request for permission says what it is about. A console of a few rows shows neither the command nor the file, so the phone asks the PC for the whole text of a Claude Code request: the command, the changed lines or the plan. **Show all** opens a long one. The hook of Claude Code writes only a fingerprint of the request (`electron/request-digest.cjs`), and the PC finds the text in the conversation record when the phone asks. Several requests can be open at once, also of other agents in the same console. The PC then takes the one whose command or file stands in the question on the screen, and no text when it is not certain. Codex has no such hook. There **Show the whole request** opens the full view of Codex itself, page by page, and **Back to the question** closes it.
- A plan is a message in the chat, and Claude Code's question about it carries the plan too. **Tell Claude what to change** takes your own words. Codex's **No, stay in Plan mode** leaves the plan where it is, and your next message changes it.
- Settings and search lists stay in the terminal.
- OpenCode's questions and its requests for permission do not come from its screen. Paddock hears of them on OpenCode's local address and answers there (`console.answer`), so nothing is typed into the terminal and the size of the console does not matter. An answer in your own words goes into the message box. **Allow always** holds until the console closes.
- A step can wait for an answer to something that the phone cannot read, for example after an update of the CLI. The chat then says that the question is in the terminal, with a button that opens it.
- **Send** waits while a dialog is open, and the message stays in the box. Its Enter would choose in the dialog: Codex 0.179 ran the command it asked about, and a menu took the marked row. A row for a typed answer takes the message. So does Claude Code in its own turn, as the answer to its question, or for later while it asks for permission. That request then stays open, and the console still needs you.
- A step stops if the connection, console or dialog changes. Nothing is replayed.
- Only providers with a profile in `electron/providers/` are read. The reader is `mobile/lib/agent_dialog_parser.dart` (Claude and Codex). Other harnesses keep Terminal keys.

Verified against real captures: Claude trust prompt, `/model`, `/theme` (including the moved check mark) and Codex `/model`, reasoning and `/permissions`, plus Up, Down and Esc behavior in the live CLIs. Claude Code 2.1.353 questions, permission prompts, menus and idle screens were captured in color against a local mock API, at normal and short heights (`mobile/test/fixtures/claude-2.1.353/`), and the question Claude Code 2.1.358 asks at its start in six sizes (`mobile/test/fixtures/claude-2.1.358/`). Its answers have no numbers, a long one goes on in the column of the next answer, and below ten rows only one answer is visible. The questions of Codex 0.179 (a command, a tool, one and two questions in Plan mode, the sandbox at the first start) were captured the same way (`mobile/test/fixtures/codex-0.179/`). `scripts/phone-question-check.cjs` answers questions of both programs on an emulator. See `mobile/test/agent_question_screens_test.dart`, `mobile/test/codex_question_screens_test.dart`, `mobile/test/agent_dialog_test.dart` and `mobile/test/agent_dialog_panel_test.dart`.

Adding a harness: add a profile (selector character, start-up banner), capture each dialog it shows into `mobile/test/fixtures/`, add parser tests per dialog, then simulated tap tests in the panel test.

## Folder trust and permission prompts

Tap **Terminal keys** beneath the output to answer the CLI's current dialog. The sheet shows the selected console, folder and live terminal text. **Up / Down** change a menu selection, **Enter** confirms it, and **Esc** cancels where the CLI supports it. Left, Right, Tab, Space and Ctrl+C are also available for other terminal prompts.

For a prompt asking for a typed answer, enter it in **Reply text**, then tap **Type text**. This sends the text without a newline or chat paste markers. Tap **Enter** separately if the CLI asks for it. A `y`/`n` prompt can therefore receive one key without also submitting an extra Enter. Opening or closing the sheet sends nothing; it never trusts a folder automatically.

Each action sends one input to the original console. Controls stop after switching PCs/consoles, reconnecting or changing sessions. A failed delivery is not replayed. The ordinary chat draft remains separate. This works through the shared terminal transport for Claude, Codex and other harnesses; it does not depend on recognizing a specific permission dialog or receiving a status hook.

## Usage, devices and notifications

Usage shows remaining allowance separately for each account window, with provider icons/colors, reset times and refresh. Missing values remain Unknown and stale readings stay marked. Once the account of a console has 10% or less left, a card above the message box offers **Switch to** another account and **Use another agent**. It can be closed and comes back when the account is used up. A reset time alone never refills the meter. Claude supplies subscription usage through its status-line callback, normally after a response; signing in alone does not produce usage percentages. API amounts remain estimated spending.

**Usage** shows account allowances and API estimates. The PC at the top of **Settings** opens the computers and the phone's name. **Settings → Notifications → Stay connected** turns on alerts and shows a permanent Android notification. Power saving can delay them. **Settings → Appearance** has the text size, the themes and the background: the one of the theme, a picture of yours or none. **Adjust picture** changes its brightness, contrast, color, blur and the part you see. The picture stays on the phone. Tools, Models, Saved keys and Instructions show the selected PC's configuration; edit those settings on the PC. Key values and connection bindings stay on the PC. [Android setup](android-setup.md).

## Verification

Run `flutter test` and `flutter analyze` from `mobile/`. Tests cover layout, ANSI colors, scrolling, draft restoration, input submission, pairing, pending selections, native menu navigation and stale targets. See [interface verification](settings-results-controls-review.md) for actual outcomes and remaining device checks.

The emulator fixture uses loopback TLS, synthetic output and disposable pairing data. It does not connect to a real PC profile or launch an AI request:

```powershell
node scripts/mobile-controls-fixture.cjs
# With AgentDock_Test running as emulator-5554 and a debug APK built:
node scripts/mobile-controls-adb.cjs install
node scripts/mobile-controls-adb.cjs reset
node scripts/mobile-controls-adb.cjs pair
```

The helper refuses physical devices. Create `artifacts/mobile-controls/stop` to stop the fixture; it also expires after 45 minutes. Fixture model selection proves transport and UI behavior, not provider account entitlement or every installed CLI version.


Dictation opens the phone’s speech service and inserts its result at the draft caret. Review or edit it before sending. The speech service may process audio online. Cancellation leaves the draft unchanged; changing the draft or console discards the pending result. Paddock stores no voice recording.
