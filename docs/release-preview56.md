# Paddock 0.6.0-preview.56

- Typing in a console no longer waits for Paddock's bookkeeping, so keystrokes appear at once.
- Paddock no longer freezes every few minutes. Project-docs upkeep re-checked every finished task that changed no files by reading the whole repository every 30 seconds; a check that fails now waits 5 minutes, then doubles up to 6 hours. Session events, recent chats and the phone panel's network list no longer block the app either.
- The window opens within a few seconds. Skill updates, task loading, console restore and sign-in checks run after it appears.
- Clicking a notification brings Paddock forward at the same size and position, including maximized, minimized and hidden in the tray.
- Consoles of finished tasks close once their result is saved, so the console count goes down. Your own consoles stay open.
- Projects have 16 distinct colours with swatches in the project editor, and projects that shared a colour get their own. Project lists, pickers and search show the colour and list the most recently opened project first.
- The Open console dialog is redesigned in the active theme. The Name field, subtitle and Git worktree option are removed, and Permissions is a two-option switch.
- Plan mode skips planners that are out of allowance, not set up or missing the chosen model, tries the next eligible one, and passes attached screenshots to the planner.
- Applying a task works when the project ignores a .local folder.
- Support: set the file diagnostics\enable-stall-profiler in Paddock's data folder to record what causes a freeze.
