# Release check

Build Paddock with `npm run build`, then run:

```sh
node scripts/release-check/walk.cjs
node scripts/release-check/walk.cjs --only 2.11,5.1 --profiles pc
```

To create the HTML checklist from the existing full walk without launching browsers or replacing evidence, run `node scripts/release-check/walk.cjs --report-only` in the coordinator's environment. This writes only `checklist.html`; it preserves `results.json`, screenshots and `checklist.md`.

Requires installed project dependencies, Playwright Chromium and WebKit, and `artifacts/console-layout/fixture.json` from the existing console-layout checks. Install browser engines separately before an offline run. The walker reads the desktop rows in `docs/release-inventory.md`; section 9 is excluded.

Profiles are PC Chromium (1440 × 1000), Mac Safari engine (1440 × 1000), and narrow Chromium (760 × 900). Mac is emulated. Every automated case starts in Classic; each item's first case also runs in Arctic (`icy`). Appearance cases explicitly select the named theme. All pages request reduced motion and screenshots freeze CSS animations.

Each run replaces `artifacts/release-check/latest/`. Open `checklist.html` in your browser. Screenshots are grouped by case with profile and theme labels; click a thumbnail to inspect the full-size image. Read the findings and manual checks, select **Not seen**, **Looks good**, **Needs work**, or **Cut**, and add decisions and reproduction steps under **Notes**. Scrollable app screens can contain more content than a screenshot shows.

The progress bar counts items with a status other than Not seen. Filter by status or **Has findings** to focus the review; manual checks appear separately from automated findings. Statuses and notes save in localStorage by item number and carry forward in the same browser, so recheck them when the evidence changes. If browser storage is unavailable, the page keeps edits while it remains open and shows a reminder to export them. **Export notes** downloads a Markdown file with every item's status and notes. Export notes and copy the evidence folder before rerunning. The page uses inline CSS and JavaScript and relative image paths; keep the `images/` folder beside it. `checklist.md` remains available for a text review and is not updated by edits in the HTML page.

`results.json` records page errors, document/content overflow measurements, four accessibility checks within the item's main element, incomplete accessibility checks, blocked requests, and missing fixture responses. A check mark means these automated checks found no issue; the human still reviews appearance and behavior. Failed navigation or capture remains visible with any available screenshot. Exit code 1 means evidence could not be completed; visual/accessibility findings are recorded without stopping the remaining cases.

Manual rows explain checks that need the desktop backend, operating system, filesystem or provider. Confirm these in a separate desktop review. No real installs, credentials, SSH connections, model requests or native notifications run here. IPC is an in-memory fake; network access is limited to this run's static server, with WebSockets blocked. The wrong-port preview is intentionally blocked. Results and API replies are synthetic. Account limits remain account-wide; the ledger represents app requests and is not a provider invoice.

Implementation is in `scripts/release-check/items.cjs`, `fixture.cjs`, `walk.cjs`, and the HTML report template `review-html.cjs`. Cases prepare a fresh cloned state, then use the existing renderer controls. Add a case-specific `setup` for interactions after navigation, or `manual: true` with a reason. Set `scrollMain: false` for a case whose popover dismisses on outside scroll. Missing inventory entries fail early. Do not replace failed cases with successful screenshots of a different screen.

Do not run Node or browsers in the authoring sandbox. Run validation and the walk in the coordinator's environment.

## The installed agent programs

`node scripts/agent-programs-check.cjs <paths of claude, codex and opencode>` runs these programs with test data. A small server on this PC answers instead of a model, so the check needs no account and costs nothing. Run it after one of the programs was updated, and name only the ones you have. It takes half a minute.

- Each program reads a project, writes its documentation, corrects an unfinished answer and updates what changed. None of them can change a file.
- Claude Code names its chat without a question, finds Paddock's tools in a chat, shows two ideas and a picture, and gets the choice.

On Windows, `python scripts/hidden-desktop.py 110 "node scripts/agent-programs-check.cjs <paths>"` keeps the app's window off the screen. Write the paths with forward slashes.

`node scripts/background-work-check.cjs <paths of claude and codex>` opens six chats that leave something running after their reply: a command, two commands, a watcher, another agent, a command of Codex and a chat with nothing. Each name must show in the header while it runs and disappear at its end. The check opens the list with the keyboard, looks at the focus and takes pictures into `artifacts/background-work`. It takes one minute. Claude Code and Codex tell what still runs in files of their own, so run it after one of them was updated.

## A day in the real window

`python scripts/hidden-desktop.py 290 "node scripts/everyday-check.cjs <paths of claude and codex>"` works with Paddock like a person, with the mouse and the keyboard, and looks at what the window draws after every step: a console with a chosen account, a message, another account, the same chat in Codex, a new session with a handoff, one console that fills the window, a restart of Paddock, and the end of a console. The installed Claude Code and Codex run with invented accounts, and a small server on this PC answers. It takes one minute, and its pictures are in `artifacts/everyday`. Run it before every release.

`python scripts/hidden-desktop.py 290 "node scripts/schedule-agent-check.cjs <paths of claude and codex>"` makes schedules in the real window and lets the clock start them: a run of Claude Code that first answers a question of the program, two runs of Codex in the same chat, and a chat that goes on by itself once its used up limit is back. It uses invented accounts and a server on this PC, and takes two minutes. Run it after a change to schedules or limits.

`python scripts/hidden-desktop.py 290 "node scripts/unusual-folder-check.cjs <paths of claude and codex>"` copies the packed program from `release/win-unpacked` into the folder of a user whose name has an umlaut, an apostrophe and spaces, with an ampersand in the name of the project. A shell, both agents, the shared tools and an account switch with an unsent message must work there. It takes one minute.

## The setup file

`gh workflow run ci.yml --ref main -f tests=false` builds the setup files on GitHub and uses the one for Windows like a person: on a PC without Paddock, with its shortcuts, the first start and the removal, and over the last public version, whose settings must stay. It takes about 15 minutes. Nothing is installed on this PC.

## The commands behind the slash

`node scripts/read-agent-commands.cjs <paths of claude and codex> antigravity` reads the `/` menu of Claude Code and Codex into `electron/agent-command-list.cjs`, which the phone shows. Antigravity's commands come from its [public reference](https://antigravity.google/docs/cli/reference), because the program does not start without its account. It takes about 15 seconds, needs no account and costs nothing. Run it before a release and commit the changed list.

## The phone app on an Android emulator

Most of these checks start the real app with test data and drive the real phone app. They accept only a device named `emulator-…`, make no model request and delete their data folder at the end. The rows that begin with `python`, and `goal-window-check.cjs`, need no phone.

| Check | What it covers | Time |
| --- | --- | --- |
| `node scripts/phone-emulator-check.cjs` | Pairing, a project's documentation as text and PDF, sharing a copy, changed code, a choice with previews | 2 minutes |
| `node scripts/phone-workers-check.cjs` | Workers of a task below the console that started them, their mark, the console menu | 1 minute |
| `node scripts/phone-settings-check.cjs` | Every page of the phone's settings, Android's Back, a changed switch | 2 minutes |
| `node scripts/phone-reconnect-check.cjs` | How long the phone needs to connect again after it was in the background, also with lost packets and without a network | 1 minute |
| `node scripts/phone-account-check.cjs <path of claude>` | What each account has left in a new console, the chosen account, three account switches with the installed Claude Code and two invented accounts | 3 minutes |
| `node scripts/phone-notification-check.cjs <path of claude>` | Two consoles finish while the phone is put away. Android merges their alerts, and a tap on both shows the list of consoles. A tap on one opens its chat, also from another page and when the app starts with it. Opening the app itself keeps the chat that was open | 2 minutes |
| `python scripts/hidden-desktop.py 80 "node scripts/accounts-check.cjs <path of claude>"` | **Settings → Accounts** in the real window: hide and show an account, the question before one is removed, its console that ends, its chat that moves to the agent's own account, where the focus goes, a new account that opens its sign-in, a sign-in that fails and is tried again with the keyboard, and one that works | 20 seconds |
| `node scripts/phone-running-check.cjs <path of claude>` | A command that goes on after the reply: its name in the chat, the question before an account switch, **Keep running**, the switch, and a command that ends by itself | 2 minutes |
| `node scripts/phone-project-look-check.cjs` | The projects of a new console, a favourite, a row image from Android's photo picker, and a console opened afterwards | 1 minute |
| `node scripts/phone-background-check.cjs` | The Christmas theme and its effects in a console, a picture of one's own from Android's photo picker, dragging it, a restart of the app and Remove | 3 minutes, or half of it for each part |
| `node scripts/phone-model-check.cjs <path of claude>` | The slider of the effort, another model from the list, and the model and effort that the next message really asks for. The effort of the open chat, changed at rest and while it works | 2 minutes |
| `python scripts/hidden-desktop.py 120 "node scripts/effort-check.cjs <paths of claude, codex and opencode>"` | Another effort in an open chat of all three programs, the way the phone asks for it: at rest, while the agent works and beside a draft. The next request must have the new level, and new chats of Claude Code keep theirs. Run it after one of the programs was updated | 1 minute |
| `python scripts/hidden-desktop.py 120 "node scripts/local-goal-check.cjs <path of opencode.exe>"` | The local model as a choice in **New console**, while its server is off and while it is busy. Then Keep going with it as agent and as second agent, in the real window: the list, a failed test that goes back, a question of the agent, a second chat for the second point with the notes of the first, the changed files of the run and of one round, a model that falls silent and gets its task again, a server that goes away and comes back, another time while it works, Pause in the middle of its work, the end of its time, the last check. Then the phone's chat of it, and the same chats and files after a restart of Paddock | 2 minutes |
| `python scripts/hidden-desktop.py 150 "node scripts/local-start-check.cjs <path of opencode.exe>"` | A model of Strata that is off, in the real window with a stand-in for Strata: the console opens at once, Strata gets the RAM that was chosen there and later in Settings, a message sent too early gets its answer without an error in between, Settings stops and starts the model, a stop in the middle of an answer keeps it off, a start that fails gives its reason in the chat, a message starts the model again, also in the console that comes back after a restart, and quitting Paddock stops it | 1 minute |
| `node scripts/phone-opencode-check.cjs <path of opencode.exe>` | A chat of OpenCode with a model on this PC, started with the card **Local model**, first while its server is off: a thought that opens, a step, a question and a command answered with a tap, and the same chat after a restart of Paddock | 3 minutes |
| `node scripts/phone-goals-check.cjs <path of claude or codex>` | Keep going: the sentence, the question, the list, no time limit, the last sign of life, a point that is not true and goes back to the agent, its repair, the changed files since the start and of one round, and the last word of the person | 2 minutes |
| `node scripts/goal-window-check.cjs` | The dialog of Keep going in Chromium and in the engine of Safari, used with the keyboard and the mouse: the time, news while a menu is open, two quick presses of Pause, and the changed files. Build the window first | 20 seconds |
| `node scripts/phone-question-check.cjs <paths of codex and claude>` | The chat of both programs while they work and afterwards. Requests for permission, plans and questions, read in full and answered with a tap and with own words. A message never approves anything. Run it after one of the programs was updated | 4 to 6 minutes for each program |

1. Turn on Tailscale. The emulator reaches this PC at its own Tailscale address.
2. Run `npm run build`.
3. Start an emulator that keeps nothing: `emulator -avd <name> -no-window -no-snapshot -read-only -gpu host`. Without `-gpu host` it can stop in the middle of a check.
4. Build the phone app in `mobile/` with `flutter build apk --release --target-platform android-x64` and install it with `adb install`.
5. Set `PADDOCK_ADB` when `adb` is not on `PATH`, and `PADDOCK_EMULATOR` when the device is not `emulator-5554`.
6. Run the checks one after the other. On Windows, `python scripts/hidden-desktop.py 420 "node scripts/phone-emulator-check.cjs"` keeps the app's window off the screen. The number is the time limit in seconds.

Pictures are saved in `artifacts/phone-emulator/`, `artifacts/phone-settings/`, `artifacts/phone-workers/`, `artifacts/phone-accounts/`, `artifacts/phone-projects/`, `artifacts/phone-backgrounds/`, `artifacts/phone-models/`, `artifacts/phone-goals/`, `artifacts/phone-opencode/` and `artifacts/phone-questions/`.
