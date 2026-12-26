# Interface coverage

Which screens were looked at, how, and what is still open. Update this page when a screen changes.

Last full round: 26 December 2026, for 0.6.0-preview.67.

## The window

Every screen below was drawn with invented data (`scripts/fixtures/busy-state.cjs`): three projects, five consoles, seven accounts, six tasks from queued to failed, two phones, two Linux hosts and connected tools.

| Area | Screens |
| --- | --- |
| Consoles | grid, account menu, account switch in progress, More tools menu, console chooser, search |
| Previews in a chat | the bar above the message box, pictures side by side, written ideas |
| Usage | overview, add an account |
| Projects | list, new project, plan form |
| Tasks and plans | tasks, a plan that waits for approval, one that runs, one that stopped |
| Documentation of a project | off, nothing written, being written, contents, one part, writing it again, saving a copy |
| Settings | General, Appearance, Consoles, Agents, Projects, Devices, Tools & skills, Models and keys, Instructions, Previews |
| First start | setup |

| Profile | Engine and size | Kind |
| --- | --- | --- |
| Windows PC | Chromium, 1280 x 720 and 2000 x 1100 | Real engine of the app |
| Smallest window | Chromium, 720 x 520 | Real engine of the app |
| Mac | WebKit, 1440 x 900 | Emulated |
| Android | Chromium, 360 x 740 and 740 x 360 | Emulated |
| iPhone | WebKit, iPhone 13 | Emulated |

The Mac and phone profiles test the markup in other engines and sizes. Paddock itself runs in Chromium on every computer, and the phone has its own app.

| Check | What it looks for | Result |
| --- | --- | --- |
| `scripts/busy-workspace-check.cjs` | Sideways scroll, cut names, covered or small controls, overlaps, page errors on 36 screens and 7 profiles | No findings on the PC and Mac sizes. On touch profiles only the console header, see below |
| `scripts/keyboard-press-check.cjs` | Where the focus is while an answer is on its way, after it arrived and when news redraws the screen | No findings. PC: 900 controls pressed, 901 watched. Mac: 932 and 929 |
| `scripts/release-flow-check.cjs` | Eleven tasks by keyboard and mouse: first start, new project, writing a documentation, reading and copying one, plan form, a running plan, search, More tools, tool form, accounts for delegated tasks, phone setup | 44 of 44 on PC, Mac, Android and iPhone profiles |
| Paddock's own interface rules and axe | Names, roles, contrast, heading order, spacing | axe: no findings on the 36 screens in PC and Android size. The rules left hints only, see below |

Known hints that were left: the console grid has many controls on one screen, and resize handles are thinner than 24 px. In consoles narrower than 400 px the header buttons are smaller than 44 px on touch profiles.

## The real app

- The desktop suites (`setup`, `skill-policy`, `project-workspace`, `task-loop`, `workbench`, `layout` and `smoke`) ran in the real app on Windows 11, on an invisible desktop, with test data.
- `scripts/agent-programs-check.cjs` ran with the installed Claude Code 2.1.358, Codex 0.179 and OpenCode 1.19.6. A small server answered instead of a model.
- Account switches ran with the installed Claude Code and Codex and invented accounts, with consoles from 48 x 8 to 200 x 50 characters, a draft in the message box and several switches in a row. In consoles narrower than 40 characters some lines stay doubled after a switch.

## The Android app

- Widget tests cover every page at 360 x 740, with 1.4 times larger text and at 780 x 360 on its side. They ran on a PC, without a phone.
- `scripts/phone-emulator-check.cjs` and `scripts/phone-account-check.cjs` ran with the release build of the app on an emulator with Android 15 and the real app on the PC: pairing, documentation, PDF, sharing, choices with pictures, what each account has left, and three account switches.

## Not checked

- A real phone, Mac or iPhone with this version.
- The desktop app on macOS and Linux beyond the automatic builds.
- A screen reader. Names and roles were checked by axe only.
- A real local model. The server that answered in its place says what the test wants.

## Outdated scripts

These older picture checks expect screens that changed before 0.6.0-preview.66 and fail there as well: `account-switching`, `appearance-effects`, `code-panel`, `delegation`, `fullscreen-titlebar`, `interface`, `mobile-visual`, `settings-space`, `ssh`, `theme-visual`, `tools-keys-shots`, `tools-visual`, `trim-visual`, `usage-recovery`, `usage-rows`, `usage-sky-preservation` and `usage-subscriptions`. `themed-backgrounds-visual` and `workspace-review` need a data file that no script creates any more.
