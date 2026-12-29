# Relaunching the development copy

`npm run relaunch` (or `powershell -ExecutionPolicy Bypass -File scripts\relaunch.ps1`) restarts Paddock from this folder with the latest code. With `-Hours` it also keeps it running for that time.

A restart ends every chat with all its commands. The script refuses it while another chat writes a reply, waits for an answer or still runs a command after its reply, and names these chats. It reads them from `running.json` in the data folder, which Paddock keeps up to date, and leaves out the chat that calls the script. `-Anyway` restarts all the same; a script that runs in Git Bash can then go on unseen, because Windows no longer knows that it came from Paddock.

1. Builds the renderer and syntax-checks the main files, then starts the new code against a copy of the real data in test mode (`scripts\relaunch-preflight.cjs`: no consoles, phone port or credential changes). If any of that fails, Paddock is left running and nothing else happens. The fallback copy gets the same check; a failure there is reported as a warning.
2. Prepares a fallback copy: a detached worktree of a known-good commit in `.build\rollback-<commit>`, sharing `node_modules`. The default is the last version that came up healthy (`.build\relaunch\last-good.txt`); `-Fallback <commit>` picks another, `-Fallback none` skips it.
3. Starts `scripts\paddock-supervisor.ps1` as a Windows scheduled task, outside Paddock's process tree, so it survives Paddock closing. It runs without a window. The finished tasks of earlier relaunches are removed from the Task Scheduler.

The supervisor then:

- stops every Paddock main process of either copy, waits up to a minute for Windows to release them and continues regardless;
- starts the new code, in the tray when a game, a film or a presentation fills the screen, and waits until the process stays up and owns the phone listener (only checked when the Tailscale address exists on this PC);
- after two failed starts, switches to the fallback copy;
- for `-Hours` (default 0, which ends the supervision here), checks every minute and starts Paddock again if it is not running; three stops of the new code within 30 minutes switch to the fallback;
- after five failed starts in a row, tries every ten minutes instead of every minute;
- copies Paddock's own startup errors (from `logs\main.log`) into its log after a failed start;
- records a healthy new version in `last-good.txt` for the next relaunch.

Results: `.build\relaunch\<time>\status.json` and `supervisor.log`. To end supervision early, create a file named `stop` in that folder (or delete the scheduled task "Paddock relaunch <time>"). While supervision runs, quitting Paddock makes it start again within a minute.

The 2 November watchdog (`.build\restart-watchdog-20261102-152257`) stopped Paddock, then aborted because the old process was still visible for a moment, and never relaunched. Nothing after the stop step here can abort; every failure leads to another start.

3 November 2026 incident: the first real run also closed a task by rewriting its file in the Paddock data folder. PowerShell 5.1 wrote it with a byte order mark, Paddock refused to start on the unreadable file ("Cannot read ab6d0998….json"), and the fallback copy shares the same data folder, so all 92 starts over 13 hours failed. Since then the supervisor never edits Paddock data, Paddock reads files with a byte order mark, and one damaged task record is set aside as `.corrupt` instead of stopping startup. The rehearsal used stand-in apps that read no data, which is why it passed; a rehearsal for a real relaunch should start the new code against a copy of the data folder.

12 and 13 November 2026: in three relaunches the supervisor itself ended a few seconds after it had started the new version (exit code 0xC000013A, a closed console window). The new version ran, but nothing would have switched back. PowerShell's `-WindowStyle Hidden` shows its window first, on Windows 11 as a Windows Terminal window. Since 26 December the task runs `conhost.exe --headless powershell.exe`, which has no window to close.
