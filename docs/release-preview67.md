# Paddock 0.6.0-preview.67

Install the new version on the PC and on the phone. The phone needs both for the chat, previews, documentation and the new account switch.

## Accounts

- Switching a console to another account works from the phone and the PC, there and back, also for very long conversations. Both show which step is running, and the console shows your conversation once afterwards.
- A new console on the phone lists every account with what it has left. The account menu of a console shows the same and says when each limit returns.
- When a switch is not possible, the button says why.
- A console no longer stays on "Working" after a reached limit, Escape or a command such as `/status`. That blocked the switch.
- When Claude Code asks the other account something first, the question opens with the console and you answer it there.

## Consoles as a chat on the phone

- Consoles of Claude Code and Codex open as a chat: your messages, the agent's messages, its plans and one short row for each step. Tap a step to see the command, the changed lines and the result. Preview 60 announced this view, but a mistake on the PC kept it hidden.
- Your message is there as soon as you send it. A clock beside it means that the agent has not read it.
- **⋮ → Show terminal** shows the terminal of a console. **⋮ → View options → Text & display** sets the view for all consoles. When an answer or a question is only in the terminal, the chat says so and has a button that opens it.
- The PC reads the agent's own record of the conversation while the phone shows it. Neither device stores a copy.

## Pictures and choices in a chat

- Agents can show pictures, mockups or written ideas in a chat. With two or more you pick A, B or C on the PC or the phone, add a note if you like, and the agent goes on with your choice.
- **Settings → Devices → Show previews on the phone** keeps them on the PC.

## Plans and local models

- Paddock finds models in Ollama, LM Studio, llama.cpp and Strata. **Use** in **Settings → Models and keys** takes one, and you choose which tasks it gets first.
- While a model on your PC takes tasks, a stronger model writes those tasks as small, exact steps. **Settings → Agents → Delegated tasks → Write plans in small steps** turns this on for every plan, or off.
- A plan that stops says why and offers the ways on: another account, the same worker again, or without that task. This works on the phone too.
- Each task says why it got its account.

## Documentation of a project

- An agent writes what your project does and how it works, for people. You choose the account; the model on your PC can write it too. Read it part by part on the PC or the phone, or as a PDF. With LaTeX on your PC the PDF is made with LaTeX. Without it Paddock makes the PDF itself.
- Paddock marks the parts whose code changed. **Update** rewrites only those.
- You decide who gets a copy, which parts are in it and whether it names code files. Nothing is uploaded.
- **Settings → Projects → Project documentation** has three choices: off, when I ask, automatic.

## On the PC

- The first start, Settings, Projects, Tools and the plan form are clearer, and every control works with the keyboard.
- New consoles start with a smaller text, so more fits in a line. **Settings → Appearance** changes the size. If you use Paddock already, your size stays.
- Paddock looks for a new version once a day and shows it on **Settings**.
- After a very slow start, for example on an older computer, the window sometimes never appeared. It opens now.

## On the phone

- **Please update for this:** a message sent from the phone while Codex asked for permission approved the command. The message now stays in the box until you answer or cancel the question. In an open menu it was lost, and it stays in the box there too.
- Before you allow something you can read all of it: the whole command, the changed lines or the plan.
- When Codex asks for permission, the console says that it needs you and the phone gets an alert.
- You can tap the answers when Codex asks something in Plan mode or asks for permission to use a tool. In small consoles the app says when more answers are hidden.
- A long answer of a question no longer shows as two answers.
- A side answer in Claude Code (`/btw`) is no longer read as a list of choices.
- You can open a task, read its result and stop it.
- Short messages at the bottom look like the rest of the app and no longer cover the message box.

The [user guide](https://github.com/YeerooXY/agentdock/blob/main/docs/guide.md) explains every page.
