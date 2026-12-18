# Paddock 0.6.0-preview.63

## Usage checks

- Codex usage no longer gets stuck after a Codex update. The card also gives the actual reason when a check fails, such as Codex not being found, not starting or not answering in time.
- Usage checks pause for a CLI while Paddock updates it and run again when the update ends. The last reading stays on the card in the meantime.
- Antigravity's free Starter plan is read correctly. It lists only a weekly limit, and the check used to time out waiting for a five-hour one.
- When OpenCode stops accepting a Console sign-in, the card asks you to run `opencode console login`. It used to say a saved key was rejected.
- Saved readings for accounts you removed are cleared when Paddock starts.

The Android apps have no other changes in this version.
