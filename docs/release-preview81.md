# Paddock 0.6.0-preview.81

Install the new version on the PC and on the phone.

## New console

- **Local model.** The model on your PC is a choice of its own. On the PC, right-click **+** and look under **Agent or shell**. On the phone it is a card below your accounts. It needs no account.
- **Its state.** The choice says whether the model is ready, busy or not running. A model of Strata starts by itself when you open a console with it. The console opens at once, and what you write meanwhile is answered when the model is ready, after about a minute. It stops when its consoles are closed, or after 30 minutes without work. **Settings → Models and keys** can start and stop it too. When another model is not running, Paddock says so and opens nothing.
- **Its RAM.** Choose how much RAM a model of Strata gets when you open the console, or later in **Settings → Models and keys**. The slider shows about how many tokens a second it will write and how much RAM stays free. The estimate corrects itself with the speed on your PC.
- **Terminal.** The phone can open the shell of the PC.
- **Continue in another agent** offers the local model too, on the PC and on the phone.

## Settings

- **Shorter pages.** Hints say only what the label cannot, such as costs and what leaves your PC. Long texts and forms for rare cases open with a click on their title.
- **Tasks** is a page of its own. It holds how many tasks run at once, what starts and finishes without your approval, reviews between agents, and which accounts do the work. These settings were spread over **Agents** and **Projects**.
- **Consoles** has **Confirm before ending a console** and **Keep scrollback in Codex consoles** now. **Permissions** is saved with **Save defaults**, like the fields beside it.
- **Appearance** shows **Speed** for light effects that move, and **Replay opening** while console animations are on. The slider for the background is named after what the theme shows: stars, snow, embers, falling data or gold dust.
- **Models and keys.** Editing a model API starts with an empty key field, and **Clear** goes back to adding a new one.

## Fixed

- Paddock could freeze for up to 14 seconds after a start and for up to 3 seconds when you came back to its window. It now reads usage, skills and finished tasks beside the window.
- A question or the end of a reply in OpenCode could go unnoticed when two reports came right after each other.
- In a small window the buttons **Stop** and **Quit Paddock** broke in the middle of a word. The GitHub logo under **Tools & skills** could hardly be seen.

The [user guide](https://github.com/YeerooXY/agentdock/blob/main/docs/guide.md) explains every page.
