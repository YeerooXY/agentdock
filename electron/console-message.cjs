'use strict';
// Sends a message to a console's agent in the person's place: typed into its message box, then Enter.
const { readScreen, menuOpen } = require('./terminal-screen.cjs');

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
// The text goes through a terminal, so only line breaks survive of the control characters.
const typed = text => String(text).replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '');

/** `find` returns the open console, or null when it closed. `then` and `what` name the action in an error. */
async function sendMessage(sessions, find, text, { pause = wait, then = 'then try again', what = 'The message' } = {}) {
  const session = find();
  if (!session) throw new Error(`This chat is closed. Open it again, ${then}.`);
  if (session.switching) throw new Error('Wait until the account change in this chat is finished.');
  const screen = await readScreen(session);
  if (menuOpen(screen.text)) throw new Error(`Answer the open question in this chat first, ${then}.`);
  const launchId = session.launchId, message = typed(text);
  sessions.acknowledge(session.id);
  sessions.write(session.id, screen.bracketedPaste ? `\x1b[200~${message}\x1b[201~` : message.replaceAll('\n', ' '));
  // The CLI takes in the text before Enter.
  await pause(150);
  if (find() !== session || session.launchId !== launchId || session.switching) throw new Error(`${what} was typed but not sent. Check this chat.`);
  sessions.write(session.id, '\r');
}
module.exports = { sendMessage };
