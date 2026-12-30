# Paddock 0.6.0-preview.79

Install the new version on the PC and on the phone.

## Keep going checks more by itself

- **Pages.** Paddock presses every button of a finished page in every choice, on its own and in many orders. A new page that breaks goes back to the agent at once, with the steps that break it. Paddock also measures the page at three sizes: text that is cut, buttons that are too small and things that lie on top of each other.
- **No point is true by reading alone.** What a person does in the app has to be done there: the second agent presses, types and takes pictures. A point that it only read about waits for you.
- **Texts.** A report, a proof or a table of results gets a check of its own. The second agent looks for a case in which a claim is false and names it.
- **Checked by.** You choose who checks: any agent with something left of its limit, one that you name, or the model on this PC. You can change it while the work goes on, on the PC and on the phone. When the chosen one cannot check, the work pauses and says why.
- A model that sees no pictures no longer judges them. It gets the measurements, and what only eyes can tell waits for you.

## Fixed

- Now and then a console of OpenCode said Working without end after its first message, sent no notification, and **Keep going** stood still in it. Paddock's first question had reached OpenCode in the wrong moment of its start and never got an answer. Now it asks again after two seconds, and while a console seems to work it looks every eight seconds whether that is still true.
- With a model on this PC, **Keep going** could spend all the time that was left on one point, when later work made its tests fail. The points after it never got a turn, and the one in work was left to you although nobody had looked at it. Now every point gets its first turn before any gets a second one, and failing tests go back to the work that caused them. Tests that became much slower count as failed. Each chat is told to keep its trial scripts under three minutes and to leave the unfinished points of other chats alone. One chat had waited 25 of its 35 minutes for such scripts.
- OpenCode could say Ready instead of Open after **Pause**, when the pause came just as a command ended.
- Accounts that you left out under **Use every connected account** do not check the work of **Keep going** either.

The [user guide](https://github.com/YeerooXY/agentdock/blob/main/docs/guide.md) explains every page.
