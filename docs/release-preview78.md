# Paddock 0.6.0-preview.78

Install the new version on the PC and on the phone.

## Still running

- **A mark for work that goes on.** A finished chat says **Still running** while a command, a watcher or another agent it started goes on. Click it on the PC to see what. On the phone the names stand at the end of the chat.
- **A question before it stops.** Closing the console, switching its account or model, restarting for an update and quitting Paddock name what still runs and ask first.
- **Keep PC awake while agents work** covers such work too.
- Claude Code and Codex on this PC tell Paddock about it. Other agents do not.

## Effort in the open chat

- On the phone, tap the level beside the model, slide and let go. The chat stays open, also while the agent works, and the next message has the new level.
- For Claude Code, Codex, OpenCode and Antigravity. Until now every change started the agent again and it read the whole chat once more.
- The name of the model still opens the list with all models. When you change only the effort there, it applies at once too.

## Keep going with a model on your PC

- **Keep going until finished** also works in OpenCode consoles, with a model that runs on your own PC as well. A signed-in agent with limit left checks the work. Without one the same model does it, which needs no account and costs nothing.
- **One point at a time.** Such a model gets a new chat for each point of the list, with a share of the time and the notes of the chats before. The bar names the point in work. Point by point it keeps its aim, and its server no longer reads one long chat again after every check.
- OpenCode consoles now show Working, Ready and Needs you, and tell you when they are done or ask something.

## OpenCode as a chat

- On the phone OpenCode consoles open as a chat, with a model on your own PC as well. A thought gets a row of its own: tap it to read it.
- Its questions are answered there with a tap or in your own words. When it wants to run a command or change a file, you allow or reject that with a tap.
- After a restart of Paddock they go on with the same chat. Until now they started empty.
- **Continue in another agent** passes on the whole record of an OpenCode chat instead of the last lines on its screen.

## Fixed

- On the PC the endless loop of **Keep going** is in the header of its consoles. It was missing since preview 74, so the work could only be started on the phone.
- At the end of the time you set, **Keep going** lets the agent come to an end within ten minutes and checks once more how far it is. Until now it said Paused while the agent went on.
- A pause no longer uses up the time of **Keep going**. Until now a run of four hours could have only one left after a long pause.
- The bar of **Keep going** on the PC follows the work. It stayed on an old step until something else in the window changed.
- Commands of Claude Code end with their console. They went on unseen after a console was ended, an account was switched or Paddock was closed.

The [user guide](https://github.com/YeerooXY/agentdock/blob/main/docs/guide.md) explains every page.
