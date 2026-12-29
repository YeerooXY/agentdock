# Paddock 0.6.0-preview.78

Install the new version on the PC and on the phone.

## Still running

- **A mark for work that goes on.** A finished chat says **Still running** while a command, a watcher or another agent it started goes on. Click it on the PC to see what. On the phone the names stand at the end of the chat.
- **A question before it stops.** Closing the console, switching its account or model, restarting for an update and quitting Paddock name what still runs and ask first.
- **Keep PC awake while agents work** covers such work too.
- Claude Code and Codex on this PC tell Paddock about it. Other agents do not.

## Keep going with a model on your PC

- **Keep going until finished** also works in OpenCode consoles, with a model that runs on your own PC as well. The same model then checks the work as the second agent. That needs no account and costs nothing.
- OpenCode consoles now show Working, Ready and Needs you, and tell you when they are done or ask something.

## OpenCode as a chat

- On the phone OpenCode consoles open as a chat, with a model on your own PC as well. A thought gets a row of its own: tap it to read it.
- Its questions are answered there with a tap or in your own words. When it wants to run a command or change a file, you allow or reject that with a tap.
- After a restart of Paddock they go on with the same chat. Until now they started empty.
- **Continue in another agent** passes on the whole record of an OpenCode chat instead of the last lines on its screen.

## Fixed

- On the PC the endless loop of **Keep going** is in the header of its consoles. It was missing since preview 74, so the work could only be started on the phone.
- The bar of **Keep going** on the PC follows the work. It stayed on an old step until something else in the window changed.
- Commands of Claude Code end with their console. They went on unseen after a console was ended, an account was switched or Paddock was closed.

The [user guide](https://github.com/YeerooXY/agentdock/blob/main/docs/guide.md) explains every page.
