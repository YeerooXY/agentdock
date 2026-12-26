# Interface coverage

Which screens were looked at, how, and what is still open. Update this page when a screen changes.

Last full round: 26 December 2026, for the version after 0.6.0-preview.66.

## The window

Every screen below was drawn with invented data (`scripts/fixtures/busy-state.cjs`): three projects, five consoles, seven accounts, six tasks from queued to failed, two phones, two Linux hosts and connected tools.

| Area | Screens |
| --- | --- |
| Consoles | grid, account menu, More tools menu, console chooser, search |
| Usage | overview, add an account |
| Projects | list, new project, project page, tasks, plan |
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

| Check | What it looks for |
| --- | --- |
| `scripts/busy-workspace-check.cjs` | Sideways scroll, cut names, covered or small controls, overlaps, page errors |
| `scripts/keyboard-press-check.cjs` | Focus while an answer is on its way, after it arrived and when news redraws the screen |
| `scripts/release-flow-check.cjs` | Nine tasks by keyboard and mouse: first start, new project, project knowledge, plan form, search, More tools, tool form, accounts for delegated tasks, phone setup |
| Paddock's own interface rules and axe | Names, roles, contrast, heading order, spacing |

Known hints that were left: the console grid has many controls on one screen, and resize handles are thinner than 24 px. In consoles narrower than 400 px the header buttons are smaller than 44 px on touch profiles.

## The real app

The desktop suites (`setup`, `skill-policy`, `project-workspace`, `task-loop`, `workbench`, `layout` and `smoke`) ran in the real app on Windows 11, on an invisible desktop, with test data.

## The Android app

Widget tests cover every page at 360 x 740, with 1.4 times larger text and at 780 x 360 on its side. They ran on a PC, without a phone.

## Not checked

- A real Mac, iPhone or Android phone with this version.
- The desktop app on macOS and Linux beyond the automatic builds.
- A screen reader. Names and roles were checked by axe only.

## Outdated scripts

These older picture checks expect screens that changed before 0.6.0-preview.66 and fail there as well: `account-switching`, `appearance-effects`, `code-panel`, `delegation`, `fullscreen-titlebar`, `interface`, `mobile-visual`, `settings-space`, `ssh`, `theme-visual`, `tools-keys-shots`, `tools-visual`, `trim-visual`, `usage-recovery`, `usage-rows`, `usage-sky-preservation` and `usage-subscriptions`.
