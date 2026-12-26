# Documentation of a project

A text about your project that people can read: what it does, how it works and where things are. The everyday steps are in the [guide](guide.md#projects). This page says what Paddock does with your files and with the text.

## Who writes it

One agent on this PC reads the project in read-only mode and answers with parts: one overview, the flows (what happens step by step) and the areas of the project. You choose the account and can add wishes, for example the language, the length or the reader. A model on this PC can write too; it gets a shorter task.

- Nothing starts without a click, or without you asking an agent in a chat. An agent uses the tool `dock/write_documentation` for that.
- Writing counts toward the usage of the chosen account. It ends after 20 minutes, or after 45 with a model on this PC.
- An answer that cannot be used is sent back once with the exact problems. After that the run ends, and the text you had stays.
- **Update** asks only for parts whose code changed. Paddock compares the files each part names with the files of today.

## Notes from agents

Agents can also keep notes about the code for each other. They stand below the documentation, and nobody checked them. The writer gets them as material. While nothing else is written, you can make a PDF of the notes. [Project knowledge](project-knowledge.md) describes them.

## The PDF

Paddock uses XeLaTeX or LuaLaTeX when this PC has one of them. Otherwise it prints the PDF itself. Both have a table of contents, links between parts and a list of code files with the parts that describe them. The paper is Letter in the countries that use it and A4 elsewhere.

**Save a copy** also writes the LaTeX source, so you can change the layout and make the PDF yourself.

## What a copy contains

- You choose the parts, and whether the names of code files are in it.
- Paddock takes out private keys, access tokens, passwords written next to their name, and the path of your user folder. It cannot recognize every secret, so read a copy before you pass it on.
- Nothing is uploaded. On the PC you choose where the file goes. The phone gets the PDF from your PC over the paired connection, and Android asks which app opens or receives it.
- Agents have no tool that opens, saves or sends a copy.

## Where it is

`documents/<project>/documentation.json` in Paddock's data folder, with the last PDFs next to it. The project's own files are never changed. Deleting the documentation, or the project in Paddock, deletes both.

**Settings → Projects → Project documentation** turns it off for every project, and the page of a project turns it off for that one. Off hides the text and keeps it.
