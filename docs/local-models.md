# Local models

Paddock can use a model that runs on your own PC. It is free to use and your code stays on the PC. Three things use it:

- Consoles. Right-click **+** on the PC, or open **New console** on the phone, and choose **Local model**. It runs in OpenCode and needs no account. A model of Strata starts by itself then, see below. When another model is not running, Paddock says so and opens nothing. While it is busy, a new chat waits for its turn. **Keep going until finished** works there too, also without any account: the same model then checks the work as the second agent. It takes one point of the list after the other, each in a chat of its own, because such a model loses sight of a long list in a long chat. A text that it wrote gets a chat of its own that tries to disprove each claim and number. When the model falls silent, Paddock sends the task again, and when its server is gone, the work waits until it answers. The model gets no pictures, so it judges a layout by what Paddock measures, and what only eyes can tell is left to you. On the phone these consoles open as a chat with the model's thoughts, steps and answers.
- Tasks. Small ones go to it first; you choose which.
- Short text jobs that agents hand over with `dock/local_assist`.

## Set it up

1. Install a model server: [Ollama](https://ollama.com/download), [LM Studio](https://lmstudio.ai/download), llama.cpp or [Strata](https://github.com/Niko1221/Strata). Download a model that can use tools.
2. Give the model a context of 64K tokens or more. Agents send long instructions and files, and [Ollama](https://docs.ollama.com/context-length) starts models with 4K on graphics cards under 24 GB.
   - Ollama: **Settings**, **Context length**, or `OLLAMA_CONTEXT_LENGTH=64000`.
   - LM Studio: **Context Length** when you load the model.
   - llama.cpp: `llama-server -c 64000`.
3. In Paddock, open **Settings**, **Models and keys**. **Local models** lists what it finds. Press **Use** beside a model.
4. Install OpenCode if the card asks for it. Paddock reaches local models through OpenCode.

Paddock looks on the usual ports: 11434 (Ollama), 1234 (LM Studio) and 8080 (llama.cpp, Strata). Enter another address on this PC under **Server at another address**. Addresses on other computers and servers that need a key are refused.

## Starting and stopping

Paddock starts Strata for you on Windows. It takes the setup that you saved in Strata and used last for this address.

- The console opens at once. The model needs about a minute, and a message that you send before that waits for it, so the first answer can take two minutes. A message in a console that came back after a restart starts the model too. When it cannot start, the chat gives the reason.
- Paddock does not start it while another program, such as a game, uses more than a quarter of the graphics memory.
- It stops about 2 minutes after its last console closed, after 30 minutes without work while a console is still open, and when you quit Paddock. The next message in the open console starts it again.
- **Stop the model** in **Settings**, **Models and keys** stops it within seconds, also in the middle of an answer. Use it, or close its consoles, before you start a game. A chat that was at work ends then, and the next message starts the model again. A task or a check that uses the model at that moment gets up to 30 seconds to finish.
- **Start the model** in the same place starts it without a console, for example for tasks. Then it runs until you stop it or quit Paddock.
- Paddock never stops a model that you started in Strata.

Start Ollama, LM Studio and llama.cpp in their own app.

## How much RAM it gets

Choose **RAM** in the new console, or in **Settings**, **Models and keys**. The slider shows the speed to expect and what stays free for other programs. The choice stays for every later start, also from the phone. While the model runs, a change counts from its next start.

The model keeps the weights that it needs most in RAM and reads the others from the disk for every word. More RAM makes it faster and does not change how good its answers are. This is the estimate for a model with 33 GB of weights on an RTX 5080 with 16 GB, a Ryzen 9 9950X and a fast SSD:

| RAM | Tokens a second | Measured |
| --- | --- | --- |
| 12 GB | 40 | 34 to 51 |
| 16 GB | 50 | 39 to 55 |
| 20 GB | 65 | 57 to 73 |
| 22 GB | 70 | 69 to 82, once 40 |
| 26 GB | 90 | 90 to 98 |
| 30 GB | 110 | |
| 34 GB | 130 | |

The measured answers are stories, code and explanations, most of them in a console. Code is usually the slowest.

- Paddock fits the estimate to the size of your model, your graphics card and your RAM. The speed of your processor and disk shows in the first answers, and they correct it. Long answers count more than short ones.
- Until you choose, 8 GB stay free.
- When less is free than you chose, the model takes what is there and leaves 4 GB for other programs.
- It needs 16 GB of free RAM to start.
- The graphics card is always filled almost completely, whatever you choose.
- The slider is there for the models of Strata that can work with a limit. Others start the way they were saved. Ollama, LM Studio and llama.cpp decide for themselves how much RAM they take.

## Which tasks it takes

**Tasks it takes first** has three choices: none, small, or small and medium. Large tasks always go to your accounts. You can also put the model in a list under **Agents**, **Delegated tasks**.

Tasks start on it by themselves only when the server answers, the model can use tools and its context is at least 64K. The card says which of these is missing. A local task runs one checked round. A failed one is never repeated in the cloud by itself.

## How work is split for it

A small model does well with one clear change and badly with a whole request. While it takes tasks, Paddock plans like this:

1. A stronger model reads the code and writes the plan. **Plans are written by** in **Delegated tasks** names it; otherwise it is a model of the console's account, or of another of your accounts when that one has no fitting model. Its provider sees the code it reads. It decides names, texts and data shapes, so the small model does not have to.
2. Each small task names at most 3 files to change, the files to read first and 2 to 8 steps. Work that needs judgement across many files stays with your accounts.
3. Paddock measures the files. With 64K of context, a task can have about 50 KB of them. If a task names no exact files or steps, or its files are too large, the planner corrects the plan once. A task that still does not fit goes to another account.
4. The model gets its own task, your instructions and the names the tasks share. It does not get the rest of the request, skills or design references.
5. The plan's command checks every task. If one stops, the plan waits and **Give it to** another account passes the task on, with a note of what is done and what is open.

**Settings → Agents → Delegated tasks → Write plans in small steps** has three choices: with a model on this PC, always, never. **Always** also helps when small tasks go to a light cloud model.

A plan in steps costs more to write than a short one, because the stronger model reads the code. The small tasks then cost nothing.

## What the card says

| Status | Meaning |
| --- | --- |
| Ready | Consoles and tasks can use it. |
| Not running | The server does not answer. **Start the model** does it for Strata; start other servers in their app. |
| Starting | Strata loads the model. This takes about a minute. |
| Context unknown | The server tells the size once the model is loaded. **Load the model** does that in Ollama. |
| 4K context (or another small size) | Too small for agents. Raise it and load the model again. |
| Text only | The model cannot use tools. Text jobs still work. |
| Not found | The server no longer has the model. Choose another. |

Ollama's cloud models are left out of the list, because they run on Ollama's servers.

## Text jobs

`dock/local_assist` sends one text to the chosen model and returns its answer. Agents use it to extract facts, draft a small part, critique a text or propose compositions. It opens no console, edits no files and calls no tools.

- `requestId`, `purpose` (`extract`, `draft`, `critique`, `creative`) and `prompt` are required. The prompt has at most 24,000 characters.
- `maxOutput` is 256 to 8192 tokens (2048 unless given). `reasoning` is none, low, medium or high (none unless given).
- One job runs at a time and stops waiting after 90 seconds. It is never retried and never sent to the cloud.
- A text that cannot fit the model's context is refused before it is sent.
- The same ID and text in one turn reuse the answer. The ledger records model, tokens and time, never the text.

The answer is unchecked. The agent that asked verifies it before using it.

## Tasks from agents

`dock/task_candidates` lists the local model as `opencode:strata` with model `strata/local`. The names come from Strata, the first server Paddock supported, and mean "the local model" for every server. An agent can assign it in `dock/start_task`:

```json
{ "implementer": { "accountId": "opencode:strata", "model": "strata/local" } }
```

The worker may read and edit files in its folder and run the task's own check command. Other commands and web access stay off.

`dock/task_candidates` also returns `smallParts`: what the model can take and how to write a task for it. `owns` names the files to change, `read` up to 10 files to read first, `steps` up to 12 instructions. Paddock refuses a task whose files do not fit.

```json
{
  "title": "Keep the chosen currency",
  "criteria": "loadCurrency() returns the saved currency, or \"EUR\" when nothing is saved.",
  "owns": ["src/settings/currency.js"],
  "read": ["src/settings/language.js"],
  "steps": ["Create src/settings/currency.js in the style of src/settings/language.js.", "Export loadCurrency() and saveCurrency(code). The storage key is \"shop.currency\"."],
  "implementer": { "accountId": "opencode:strata", "model": "strata/local" }
}
```

## Checks for contributors

```sh
node --test tests/local-runtimes.test.cjs tests/local-models.test.cjs tests/strata-server.test.cjs tests/local-assist.test.cjs tests/plan-steps.test.cjs
npm run build && node scripts/local-models-check.cjs
node scripts/local-worker-check.cjs <path to the OpenCode program>
```

The first uses fake servers. The second drives the settings screen in four browser profiles. The third runs real OpenCode against a scripted model and edits a file in a temporary folder. `node scripts/strata-local-smoke.cjs` talks to a real Strata server on port 8080.
