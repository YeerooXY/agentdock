# Security

## Report a problem

Please report security problems privately: open the repository's **Security** tab on GitHub and choose **Report a vulnerability**. Describe the version, what an attacker can do and the steps that show it. Do not put real keys, tokens or other people's data in a report.

Only the newest version gets fixes while Paddock is a preview.

## What Paddock can do on your PC

Paddock starts coding agents in real terminals under your user account. An agent can read and change what you can. Its own permission prompts are the main protection, and they are on unless you choose **Unrestricted**.

## How it protects what it holds

- **API keys** are encrypted with Windows data protection, the macOS Keychain or the Linux keyring. Without one of these Paddock refuses to save a key. The window never gets a saved key back, and keys are not passed to agents or written to logs. Only the tool server you linked a key to receives it.
- **Phone access** listens only on this PC's Tailscale address and accepts only Tailscale devices. Pairing takes a one-time QR code and a six-digit check on both screens. Each phone has its own token, which you can remove at once. The connection uses the PC's own certificate, and the phone checks its fingerprint. Paddock never opens a router port.
- **Tools** can be set to ask you before every call. Setup requests from agents never contain keys and wait for your approval.
- **Updates** come from this repository's GitHub releases. The PC compares size and SHA-256 with GitHub's record before it offers to install, and again before it starts the installer. The installers are not signed yet.
- **The window** shows only Paddock's own files, runs without Node.js access and opens web links in your browser.

## Limits

- Another program running under your user account can read Paddock's files and type into its consoles.
- A paired phone has the same power over your consoles as you do at the PC.
- Paddock cannot judge what an agent, a tool server or a skill does once you allowed it.
