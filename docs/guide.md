# User guide

This guide covers Paddock on the PC and points to the page for each larger topic. It was checked against version 0.6 on 26 December 2026.

- [Set up](#set-up)
- [Consoles](#consoles)
- [Accounts and usage](#accounts-and-usage)
- [Projects](#projects)
- [Tasks](#tasks)
- [Local models](#local-models)
- [Phone](#phone)
- [Tools, skills and instructions](#tools-skills-and-instructions)
- [Updates](#updates)
- [Your data](#your-data)
- [When something goes wrong](#when-something-goes-wrong)

## Set up

The first start opens a setup window. It lists the agents that are already on the PC and offers to install others from their official sources. Pick the agent or shell that **+** opens, and the folder it starts in. Skip the window with **×** or Escape; **Settings → Agents** offers the same later.

On a new PC Paddock offers to create a Projects folder. [Git](https://git-scm.com/downloads) is the one program it does not bring: tasks and plans need it, consoles work without it. The setup window says when it is missing.

Each agent signs in by itself. Open its console and follow its login. Paddock has no account of its own. The [agent setup page](agent-setup.md) covers every agent.

Closing the window keeps the consoles running in the system tray. **Quit Paddock** in the tray menu or in **Settings → General** ends them.

**Settings → General → Start with Windows** opens Paddock in the tray when you sign in. On a Mac, add Paddock under **System Settings → General → Login Items**. On Linux, add it to the startup programs of your desktop.

## Consoles

| To do this | Do that |
| --- | --- |
| Open a console with your defaults | Click **+** in an empty place, or press Ctrl Shift N |
| Choose the agent, account, model, project or folder | Right-click **+**, or hold it |
| Use the [model on this PC](#local-models) | Right-click **+** and choose **Local model** under **Agent or shell** |
| Rename | Click the name in the header |
| Move or swap | Drag the agent's icon. With the keyboard, focus it and press Alt and a number |
| Resize | Drag an edge |
| Fill the window | The expand button, and again to return |
| Change the text size | **A−** and **A+** in the header. **Settings → Appearance** sets it for all others |
| Start fresh in the same place | **New session** in the header. You can write a handoff for the new chat |
| Go on in a different agent | [**Continue in another agent**](#continue-in-another-agent) in the header or in the menu of the account name |
| Find anything | Ctrl K |

A narrow console keeps the buttons that do not fit under **More tools**.

The dot and the border show the state: working, ready for you, or needs you. The red mark on the agent's icon stays until you look at the console.

**Still running** means that the reply is finished and something it started goes on, such as a download, a watcher or another agent. Click it to see what. Closing the console, switching its account or model, and restarting or quitting Paddock would stop it, so Paddock names it and asks first. Claude Code and Codex on this PC tell Paddock about such work; other agents do not.

**Settings → General** turns the Windows notification on and off, and lists every shortcut. A click on a notification opens its console.

**Settings → Consoles** holds the defaults, the question before a console ends and the grid size, from 2 × 2 to 8 × 8. Click a cell for the size, or use the arrow keys and Enter. A new installation starts with 2 × 2, and a full grid grows by itself. **Permissions** has two choices. **Agent defaults** leaves the agent's own prompts on. **Unrestricted** starts it without them, so it can change any file you can.

After a restart Paddock opens your consoles again. Claude Code, Codex, Antigravity and OpenCode continue their chat; other agents and shells start new. **Settings → General → Restore previous consoles** turns this off.

Consoles can also run on a Linux computer over SSH. See [Linux hosts](ssh-hosts.md).

### Chat names

An agent names its chat after the task it works on and changes the name when you move on to another task. Your own name always stays. Empty the name in the header to let the agent choose again. Agents that use Paddock's tools can do this, also with a local model. They do it with the tool `name_chat`.

### Continue in another agent

Any agent can go on with the chat of any other. The list shows each agent and account on this PC with what it has left. Your choice opens as a new console in the same folder and project, reads the chat and goes on where it stopped. The old console stays open. Stop it first if it is still working, or both change the same files. Consoles over SSH do not offer it.

- **What the new agent gets.** From Claude Code, Codex, Antigravity and OpenCode it is the record of the chat: your messages, the answers and one line for each step, without pictures and command output. A long chat is shortened to your first message, the agent's notes, your later messages and the newest part. From other agents it is what their console showed last.
- **What it may ask first.** Some agents ask whether they may work in the folder or read the chat. Kimi Code keeps the first message in its box until you press Enter.

### Pictures and choices in a chat

An agent can show pictures, mockups or written ideas in its chat. They appear in a bar under the console. Several of them are a choice: **Choose** puts them side by side, you pick A, B or C and add a note if you like. Your pick reaches the agent as your next message. The picture button in the header opens earlier ones.

On the phone they appear above the message box. **Settings → Devices → Show previews on the phone** turns that off. Ask for it in your own words, for example "show me three versions before you build one".

### Keep going until finished

Claude Code, Codex, Antigravity and OpenCode can work on something until it is really finished. Press the endless loop in a console's header, or in the message box on the phone, and say in one sentence what you want.

- **Agree on the list.** A second agent reads your project, asks up to three questions with answers to tap, and writes down what has to be true at the end. Change, remove or add points, then press **Start**. Nothing starts before that. The list also shows the commands Paddock will run.
- **Who checks.** When the agent stops, Paddock tries each point itself: it opens the app in a hidden browser, presses the buttons, restarts it and takes pictures. It also runs your tests. The second agent judges the pictures and reads the code. A point about using the app counts only after it was used there, not because the code looks right. What is not true yet goes back to the agent as its next message. **Checked by** says who the second agent is. **Any agent** takes one that has something left of its limit. When you name one, only that one checks, for example the model on this PC. You can change it while the work goes on.
- **Pages and texts.** In a plain web page Paddock presses every button in every choice by itself, and a new page that breaks goes back at once. When the work is a text, such as a report or a proof, the second agent looks for a case in which a claim of it is false.
- **Follow it.** The bar shows how many points are true. Press it for the pictures. A point about taste waits for you at the end: press **Looks right**, or say what should change.
- **How long.** The slider goes from 30 minutes to 24 hours and ends at **No limit**. You can move it before the start and while the work goes on. A pause and the wait for a limit use up no time.
- **Whether it still works.** Beside the changed files you see when the agent last did something, and what it does: a command, its thoughts, or how much of the chat a model on Strata has read. When nothing comes any more, this place and the bar say since when. That is after 2 minutes with Strata, after 10 with other models and after 15 with one command. A model on this PC gets its task again after 5 minutes with Strata and after 15 with another server. If that does not help, the work pauses and you get a message. For other agents the message comes after 15 minutes, for one command after 30.
- **Changed files.** The list shows every file that changed since the start or in one round, with its new and removed lines. Press a file to compare it. Paddock keeps copies of its own for this, so it also works in a folder without Git, and in a repository nothing is staged or committed. Files that hold keys or passwords, and files over 1 MB, are listed without their text. What you or another console change in the same folder meanwhile is in the list as well. **End** removes the copies.
- **When it stops by itself.** After the time you set, after three rounds without progress, when the agent has a question, and when its console closes. At the end of the time the agent has up to ten minutes to come to an end, and a last check shows how far it is. **Go on** continues. When a limit is used up it waits and continues after the reset. When the server of a model on this PC is gone, it waits too and goes on once the server answers.
- **What it costs.** The agent and the second agent both use your plans. An account that is paid per use never becomes the second agent. With a model on this PC as both, it costs nothing and takes longer.
- **What it can open.** Only apps on this PC, at a local address or as a page in your project. For other programs it runs the tests and reads the code.
- **With a model on this PC** it takes one point after the other. Each gets a chat of its own in the same console, an equal share of the time that is left (15 to 60 minutes) and the notes that the earlier chats wrote at their end. A point that is not true by then waits until the others had their turn. When the work on a point makes the tests fail, the chat of that point repairs them. The bar names the point in work, and the phone shows all these chats as one.

## Accounts and usage

**Usage** shows what is left of each limit and when it returns. A limit belongs to the whole account, so it includes work outside Paddock. An old reading says when it was taken, and a missing one stays unknown.

| Readings | Agents |
| --- | --- |
| Yes | Antigravity, Claude Code, Codex, Copilot, Cursor, Kimi Code, Kiro, OpenCode, Pi |
| Not offered by the agent | Cline, Factory Droid, Grok Build, Qwen Code |

**Settings → Accounts** lists every account. **Manage accounts** in the menu of an account name opens the same page.

- **Add** one for Antigravity, Claude Code, Codex, Grok Build or Pi. Give it a name, and a console opens for its sign-in. Each extra account has a folder of its own on this PC.
- **Remove** an extra account. Paddock first names the consoles that end with it. Its sign-in and settings are deleted. The chats of Codex and the chats and notes of Claude Code move to the agent's own account, where `/resume` opens them. Chats of other agents are deleted with the account.
- **Hide** an agent's own account that you do not use. It leaves **Usage**, and **New console** offers it only while the agent has no other account. Nothing is deleted.

The account name in a console header turns into the amount once 10% or less is left, and into the time until the limit is back once it is used up. Click it to see the limit and your other accounts with what each has left. Claude Code and Codex can continue the same chat there. Paddock starts the chat on the new account first and closes the old one once the new one works. A message you were typing moves along. Paddock never switches by itself.

A chat of Claude Code or Codex that stopped at a used up limit can go on by itself once the limit is back. Click the account name and choose **Go on when it is back**. On the phone, the choice is in the notice above the chat and in the menu of the chat. **Stop waiting** takes it back. **Settings → General → Go on when a limit is back** does it for every chat. Paddock has to run at that time.

Antigravity counts its Gemini models apart from its Claude and GPT models. The header shows the limit of the model in use. Once that is nearly used up, the menu also shows the other limits. Press **Choose a Gemini model** and pick one, or **Change model** on the phone. The chat goes on with it.

No account left? [Continue in another agent](#continue-in-another-agent) works between all agents. On the phone, a card above the message box offers both ways once 10% or less is left.

Your provider's terms apply to every account. OpenAI and Anthropic forbid getting around usage limits. [Account switching](account-switching.md) has the sources.

## Projects

A project groups consoles, tasks and folders under a name, a colour and a picture. Link a console with the folder button in its header, or choose the project when you open it. Deleting a project leaves its files and consoles alone.

**Documentation** is a text about your project that people can read: what it does, how it works and where things are. Press **Documentation** on the project's card, choose who writes it and add your wishes, for example the language or the reader. The agent reads the project and changes no files.

- **Read it** part by part on the PC or on the phone, or open it as a PDF. With LaTeX on this PC the PDF is made with LaTeX. Without it Paddock makes the PDF itself.
- **Keep it current.** Paddock marks the parts whose code changed. **Update** rewrites only those.
- **Give it to somebody.** **Save a copy** on the PC and **Share a copy** on the phone let you choose the parts and whether names of code files are in it. Nothing is uploaded, and only you make copies.

**Settings → Projects → Project documentation** has three choices. *Off* hides it everywhere. *When I ask* writes only when you press the button or ask an agent. *Automatic* also keeps the notes that agents write for each other current, with a local, free or included model. A project can have it off on its own page. [Documentation of a project](documentation.md) has the details, and [project knowledge](project-knowledge.md) describes the notes.

## Tasks

An agent can hand a piece of work to another agent and go on. Ask it to, or press **Plan mode** in a console header, write what you want and approve the plan. The task gets a goal, a command that checks the result and, if you want, a second agent that reviews it.

- **Read the plan first.** It lists each task with its worker, its files and its steps. You can change the command that checks every task before you approve.
- **Small steps for small models.** While a model on this PC takes tasks, a stronger model reads the code and writes the small tasks as exact steps. **Settings → Tasks → Write plans in small steps** can turn this on for every plan, or off.
- **When a task stops.** The plan waits and says why. Give the task to another account, let the same worker try again, or leave it out. This works on the phone too. Nothing goes on by itself.

- **Which account.** Paddock takes a connected account that fits the size of the task and has the most left. **Settings → Tasks → Delegated tasks** can fix accounts and models for small, medium and large tasks, leave models out and say how an account is paid. An account that is paid per use gets a task only when you choose it.
- **Where.** A task works on the current branch, one at a time, or in its own Git worktree, several at once.
- **Files that Git ignores.** A new worktree lacks them, for example `.env`. Write their names into a file called `.worktreeinclude` in the project folder, in the form of a `.gitignore`, and Paddock copies them into each new worktree, up to 1,000 files and 200 MB. Tasks with restricted permissions do not get them.
- **Follow it.** **Projects → Tasks** lists what runs, waits, needs you or is done. Open a task for its progress, checks, review and changes. **Stop** ends it.
- **Finish.** A task counts as done once its checks pass and any review approves it. In a plan, a worker that changed no files is not done until a review or you say so. Changes in a separate worktree wait until you accept them. **Settings → Tasks** can turn the automatic part off, let small plans start without your approval and set how many tasks run together.
- **Clear the list.** **Close finished** takes finished tasks off the list, on the PC and on the phone. Results of the last seven days that still wait for you stay. Files and reports are kept.

## Schedules

Paddock can give an agent a message at a later time, for example every weekday at 8:00. **Schedules** on the **Projects** page shows them all, on the PC and on the phone.

- **When.** Once, or on the days you choose, and every few hours until a time if you want.
- **Who.** Claude Code, Codex, Antigravity, OpenCode or a model on this PC, in a project or a folder. Every run opens a new chat or goes on in the same one.
- **Paddock has to run.** The tray is enough. A run that was missed while the PC was off comes once, at the next start. With a used up limit, a run waits until the limit is back.
- **An agent can suggest a schedule.** Ask it to. Nothing runs before you turn the schedule on.
- **Permissions.** You choose them on the PC. The phone shows them and cannot change them.
- **Look at a run.** Each one shows whether it works, needs you, is done or failed. Press it to open its chat.

## Local models

A model on your PC can run consoles, small tasks and short text jobs. Press **Use** beside a model in **Settings → Models and keys**. Then choose **Local model** for a new console, on the PC or on the phone. The choice says whether the model is ready, busy or not running. A model of Strata starts when you open a console with it, and you choose how much RAM it gets. [Local models](local-models.md) explains the setup and the 64K context that agents need.

## Phone

The Android app shows your consoles, projects, tasks and allowances, and tells you when an agent needs you. It reaches the PC only through [Tailscale](https://tailscale.com/download), at home or away, with no open router port. Pairing uses a QR code and a six-digit check on both screens.

Consoles of Claude Code, Codex, Antigravity and OpenCode open as a chat: messages, short rows for what the agent did, plans and questions with their answers to tap. **⋮ → Show terminal** shows the terminal instead, for example to answer a question of Antigravity, and **⋮ → View options → Text & display** sets the view for every console.

Tap the effort beside the model to change it in the open chat, also while the agent works. It counts from your next message. Tap the name of the model for another one.

A notification opens its own chat. Android shows several as one entry, which opens the list of consoles; the arrow on it shows each one.

A paired phone can type into your consoles. **Settings → Devices** removes a phone at once.

[Set up the phone](android-setup.md) and [phone controls](mobile-controls.md).

## Appearance

**Settings → Appearance** has twelve themes. The color dot in a console's header gives that console its own.

- **Christmas** is one of them, with candle light and gold dust. **Christmas effects** adds snow and fairy lights to every theme.
- **My picture** under **Background** puts a picture of yours behind all consoles, as one picture that runs through them. Paddock sets its brightness, contrast and color so that text stays readable, and you can change them and blur it. **Auto** goes back to what suits the picture. Drag the picture to choose the part you see. **Change picture** and **Remove picture** stand above it.
- **None** leaves plain colors.

The phone has the same choices under **Settings → Appearance**. Each device keeps its own picture. Paddock never sends it anywhere.

## Tools, skills and instructions

**Settings → Tools & skills** connects MCP servers and APIs once for every agent. A tool is either allowed or asks you each time. **Connect another tool** at the end of the page takes any other MCP server or HTTP API. [Tool downloads](tool-downloads.md) lists what Paddock can install. Separate pages cover [MiroFish](mirofish.md), [Reverse Engineer Anything](reverse-engineering.md) and [Upscayl](upscayl.md).

Skills are instructions for a kind of work, such as interface design. Paddock can install them for all your agents and never overwrites a file you changed.

**Settings → Instructions** is text every agent reads. **Settings → Previews** picks the image generator for design ideas; see [screen previews](screen-previews.md).

**Settings → Models and keys** stores API keys, encrypted by your system. Paddock adds a key to a request itself, so agents never see it. Requests with your own API keys cost money at their provider.

## Updates

Paddock looks for a new version once a day and shows a number on **Settings**. **Settings → General → Updates** downloads it, compares its checksum with the one on GitHub and installs it when you say so. Preview versions offer newer previews; a stable version offers only stable ones.

Agents have their own setting under **Settings → Agents**: ask, update by itself when no console or task uses it, or stay on one version. If a shutdown cuts such an update off, the next start brings the old version back.

On the phone, open **Settings → App update**.

## Your data

Everything is on your PC, in `%APPDATA%\Paddock` on Windows, `~/Library/Application Support/Paddock` on macOS and `~/.config/Paddock` on Linux. Uninstalling leaves this folder in place.

| File or folder | Holds |
| --- | --- |
| `settings.json` | Your settings |
| `workspace.json` | The consoles to open again: agent, folder, chat ID, place |
| `projects.json` | Projects |
| `vault.json` | API keys, encrypted by Windows, the macOS Keychain or the Linux keyring |
| `shared.json`, `shared/` | Tools, models and instructions for all agents |
| `agent-accounts/` | The sign-in folder of every extra account, written by the agents |
| `agents/`, `integrations/`, `skill-packs/`, `updates/` | Things Paddock downloaded for you |
| `limits.json`, `message-usage.json`, `ledger.json` | Readings, token counts and costs. No prompts and no answers |
| `mobile.json` | The phone connection and the paired phones, encrypted |
| `schedules.json` | Your schedules with their messages and last runs |
| `limit-waits.json` | The chats that wait for a limit |
| `backgrounds/` | Your own background picture |
| `chat-previews.json` | What agents showed in a chat, for 30 days. The pictures are in `results/` |
| `sessions/`, `tasks/`, `results/`, `screenshots/` | Files of consoles and tasks, pictures and reports |
| `logs/` | Errors, with keys and your user folder removed |

The chats themselves stay where each agent keeps them, for example `~/.claude` or `~/.codex`. The text of a chat that goes on in another agent is only in memory until Paddock quits.

## When something goes wrong

| Problem | Try |
| --- | --- |
| **New console** does not offer an account | It is hidden under **Settings → Accounts**, or it still needs its sign-in |
| An agent you installed is missing | **Settings → Agents → Check for updates** looks for it again. It must start by its name in a new terminal |
| An agent stopped by itself, or a console did not open again | The console shows its last words, and the line below says why. **Try again** starts it with the same chat |
| A sign-in was not completed | **Try again** in its console, or **Settings → Accounts → Sign in** later |
| No usage reading | Open the agent and sign in again, then press **Refresh** on **Usage** |
| The phone does not connect | Both devices need Tailscale turned on and signed in to the same account. Then check **Settings → Devices → Connect a phone → Firewall** |
| Paddock closes while starting | After two failed starts it opens in safe mode, without your consoles. Restart from the message at the top when it is fixed |

Still stuck? **Settings → General → Report a problem** opens a form on GitHub with your version filled in. **Open logs** beside it shows `main.log`; add its last lines. Read them first: keys are removed, project names may not be.
