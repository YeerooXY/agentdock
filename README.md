# Paddock

Paddock is a desktop app for working with several coding agents at once. It runs Claude Code, Codex, GitHub Copilot, Cursor and nine other agents side by side in one window. It shows how much of each account's allowance is left, and it lets one agent hand work to another agent or to a model on your own PC. An Android app opens the same consoles on your phone.

![Five consoles in a grid: two coding agents at work, one that finished, one with a question and a shell](docs/images/consoles.webp)

Paddock is a preview. Things still change between versions.

## Download

Take the newest version from the [releases page](https://github.com/YeerooXY/agentdock/releases).

| Device | File |
| --- | --- |
| Windows 10 or 11, 64-bit | `Paddock-…-Setup-x64.exe` |
| Android 7 or later | `Paddock-…-Android-arm64.apk`. Older 32-bit phones need `armv7`. |
| macOS and Linux | No installer yet. [Run it from source.](#run-it-from-source) |

The Windows installer is not signed yet, so Windows warns about an unknown publisher. Download it only from this page. To check a file, compare the output of `Get-FileHash <file>` in PowerShell with `SHA256SUMS.txt` in the same release.

## What you need

Nothing has to be installed on the PC first. Paddock brings its own Node.js and installs the agents you tick. Antigravity and Kiro need Windows 11.

- **An account** with at least one agent, for example Claude or ChatGPT, or a [model on your PC](docs/local-models.md).
- **[Git](https://git-scm.com/downloads)** for tasks and plans. Consoles work without it.
- **[Tailscale](https://tailscale.com/download)** for the phone, on both devices and with the same account. Connecting the first phone asks once for administrator approval on the PC.

## Start

1. Run the installer. The setup window lists the agents it finds on your PC and can install others.
2. Open a console with **+** and sign in to the agent there, as you would in any terminal. Paddock itself needs no account.
3. Right-click **+** to choose the agent, account, model, project and folder for one console.
4. To use your phone, open **Settings → Devices → Connect a phone**.

The [user guide](docs/guide.md) explains every page.

## What it does

**Consoles.** Up to 64 terminals in a grid you can resize and rearrange. Each header shows the name, the account and whether the agent is working, finished or waiting for you. Closing the window keeps them running in the tray. After a restart Paddock opens them again and continues the chats of agents that support it.

**Accounts and usage.** One page shows what is left of every limit and when it returns, for Claude Code, Codex, Copilot, Cursor, Antigravity, Kimi Code, Kiro, OpenCode and Pi. When one runs low, a Claude Code or Codex chat can move to another of your accounts, and any chat can go on in another agent.

![The usage page with the remaining allowance of four accounts](docs/images/usage.webp)

**Tasks.** An agent can give a task to another agent. Paddock can pick the account by its allowance, run the checks you name and have a second agent review the result. You see every running task, read its changes and can stop it.

**Local models.** Small tasks can go to a model on your PC first, through Ollama, LM Studio, llama.cpp or Strata. That work costs nothing and stays on your PC. A stronger model can plan it in small, exact steps. See [local models](docs/local-models.md).

**Choices with pictures.** An agent can show mockups or ideas in its chat. You pick one on the PC or the phone, and the agent goes on with it.

**Documentation of a project.** An agent reads your project and writes what it does and how it works, in words people understand. You read it part by part or as a PDF, and decide who gets a copy. See [documentation](docs/documentation.md).

**Shared tools.** Set up an MCP server or an API once and every agent can use it. You choose which tools need your approval. Blender, Unity, Meshy AI and others are ready to connect.

**Phone.** Read and answer your consoles, start new ones, check allowances and tasks, and get an alert when an agent needs you. Claude Code, Codex, Antigravity and OpenCode look like a chat there.

![The phone app: a chat with Claude Code, its question before a change, and the choice of another agent for the same chat](docs/images/phone.webp)

## Before you use it

- **Permissions.** Agents start with their own permission prompts. **Settings → Consoles → Permissions → Unrestricted** starts them without prompts. They can then change any file you can.
- **Your phone controls your PC.** A paired phone can type into your consoles. Pair only your own.
- **Provider terms.** Each provider has its own rules for its accounts. OpenAI and Anthropic forbid getting around usage limits. Paddock never switches an account by itself.

## What leaves your PC

Paddock has no server, no account and no telemetry. It connects to:

- the providers of your agents, to read your allowances with the sign-in the agent saved on this PC,
- GitHub and the npm registry, once a day, to look for new versions of Paddock and of your agents,
- your phone, through your own Tailscale network,
- Google, when the phone scans the pairing code: its scanner reports usage data. You can paste the code instead,
- the tools, models and APIs you connect yourself.

The agents send your prompts and files to their providers, as they do in any terminal. When you continue a chat in another agent, its provider gets the chat too. API keys are encrypted with Windows, the macOS Keychain or your Linux keyring. Paddock's data is in `%APPDATA%\Paddock` on Windows. The [guide](docs/guide.md#your-data) lists what each file holds, and [SECURITY.md](SECURITY.md) explains how to report a problem.

## Run it from source

You need Git and Node.js 24.

```sh
git clone https://github.com/YeerooXY/agentdock.git
cd agentdock
npm ci
npm run build
npm start
```

Website reviews and the Meshy tools also need `npm run prepare:runtime`. It downloads a separate Node.js, its tools and test browsers, about 1.5 GB on disk. [CONTRIBUTING.md](CONTRIBUTING.md) covers tests, the Android app and building installers.

## Help

- [User guide](docs/guide.md)
- [All documents](docs/README.md)
- [Report a bug or ask for a feature](https://github.com/YeerooXY/agentdock/issues)

## License

Paddock is open source under the [MIT License](LICENSE). The logos of the agents and tools belong to [their owners](docs/provider-brand-assets.md), and the packages in the installer keep their own licenses.
