# Contributing

Thank you for helping. For anything larger than a small fix, open an issue first so we can agree on the direction.

## Set up

You need Git and Node.js 24.

```sh
npm ci
npm run build
npm start
```

A source build uses the same data folder as an installed Paddock, and only one of them runs at a time. Quit the installed one first.

| Folder | Holds |
| --- | --- |
| `electron/` | The main process: consoles, accounts, tasks, tools, phone connection |
| `src/` | The window |
| `mobile/` | The Android app (Flutter) |
| `tests/` | Unit tests |
| `scripts/` | Desktop tests, rendered checks and build steps |
| `docs/` | [Documents](docs/README.md) |

[Module boundaries](docs/module-boundaries.md) says which file owns what. [State protocol](docs/state-protocol.md) describes how the window and the phone receive changes.

## Tests

```sh
npm run build        # also checks generated files and module boundaries
npm test             # unit tests
npm run test:desktop # opens the real app with test data
```

No test may contact a paid service or use your own data. Tests use temporary folders and mocked requests.

Rendered checks draw the built window with invented data in Chromium and WebKit, at desktop and phone sizes:

```sh
node scripts/busy-workspace-check.cjs   # every page: overflow, cut names, small targets, overlaps
node scripts/release-flow-check.cjs     # keyboard and mouse through the main flows
node scripts/keyboard-press-check.cjs   # presses every control with Enter or Space and watches the focus
node scripts/calm-window-check.cjs      # how often moving looks draw, and when they stand still
```

On Windows a desktop test can run without showing a window:

```sh
python scripts/hidden-desktop.py 280 "node scripts/smoke.cjs"   # 280 seconds at most
```

[Interface coverage](docs/verification/ux-coverage.md) records which screens were checked, and how. Update it when you change a screen.

For the Android app:

```sh
cd mobile
flutter analyze
flutter test
```

## Rules for changes

- Reuse what is there. Keep modules between about 150 and 300 lines.
- Closing, hiding or moving a console must never end it. Ending one needs a clear action by the person.
- Usage is per account. Never add up percentages, guess a limit from token counts or hide that a reading is old or missing.
- Keys stay in the main process and are never written in plain text.
- Interface text is short and direct. An error says what happened and what to do next.
- Keyboard focus never gets lost after an update. Touch targets are at least 44 pixels. [UI rules](docs/ui-rules.md) has the rest.

## Build installers

```sh
npm run dist        # Windows, on Windows
npm run dist:linux  # Linux, on Linux
npm run dist:mac    # macOS, on a Mac
```

Each command first runs `npm run prepare:runtime`, which downloads about 1.5 GB the first time. Every installer is built on its own system. GitHub does it for all three: `gh workflow run ci.yml --ref main -f tests=false` builds them and, on Windows, installs, starts and removes Paddock.

`node scripts/build-android-release.cjs <path of flutter>` builds the three Android files. Release APKs need the release signing key, so only the owner can build them. `node scripts/checksum.cjs` then writes `SHA256SUMS.txt` for all files in `release/`.
