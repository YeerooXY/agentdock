'use strict';
// The documentation of the made-up corner shop, and commands that answer like the PC does.
const part = (id, kind, title, line, text, more = {}) => ({ id, kind, title, line, text, changed: false, files: [], links: [], ...more });
const PARTS = [
  part('overview', 'overview', 'What the shop does', 'Corner shop sells bread and groceries from one small store on the web.', 'Corner shop sells bread and groceries from one small store on the web. A customer fills a basket, chooses a time to collect it and pays in the store.\n\nTwo programs work together:\n\n- **The shop page** shows the shelves and keeps the basket.\n- **The server** saves orders and prints a list for the staff each morning.\n\nStart both with `npm start`. The shop then answers at http://localhost:4000.', { files: ['README.md', 'package.json', 'src/app.js'], links: ['order', 'server'] }),
  part('order', 'flow', 'From the basket to the order', 'The customer chooses a time and sends the basket, and the server saves it as one order.', 'The customer chooses a time and sends the basket, and the server saves it as one order.\n\n1. The page checks that every item is still on the shelf.\n2. The server compares the prices with its own list. A changed price sends the customer back to the basket.\n3. The order gets a number and appears in the staff list.\n\n| Check | Answer to the customer |\n|---|---|\n| Item sold out | The item is marked and can be removed |\n| Store closed at that time | The next free time is offered |', { files: ['src/checkout.js', 'server/orders.js'], links: ['server', 'prices'], changed: true }),
  part('morning', 'flow', 'The list for the morning', 'At five in the morning the server sorts the orders of the day by shelf and sends the list to the printer.', 'At five in the morning the server sorts the orders of the day by shelf and sends the list to the printer.\n\n> Without paper the list waits and is printed later.', { files: ['server/print-list.js'], links: ['server'] }),
  part('page', 'part', 'The shop page', 'It draws the shelves, keeps the basket in the browser and works without an account.', 'It draws the shelves, keeps the basket in the browser and works without an account.', { files: ['src/app.js', 'src/shelves.js', 'src/basket.js'] }),
  part('server', 'part', 'The server', 'One Node program that answers the page and stores everything in a single database file.', 'One Node program that answers the page and stores everything in a single database file.\n\n```\nserver/\n  orders.js      saves and lists orders\n  print-list.js  prints the morning list\n```\n\nIt keeps orders for two years. A copy of the database is made each night.', { files: ['server/index.js', 'server/orders.js', 'server/print-list.js'], links: ['prices'], changed: true }),
  part('prices', 'part', 'Prices and special offers of the week with their start and end', 'The owner changes prices in one table. An offer has a first and a last day.', 'The owner changes prices in one table. An offer has a first and a last day.', { files: ['server/prices.js'] }),
  part('note:goal', 'goal', 'Collecting takes under a minute', 'Orders stand ready with the number on the bag.', 'Orders stand ready with the number on the bag.')
];
const NOTES = [['checkout', 'Checkout state is held in basket.js and mirrored to localStorage'], ['orders', 'Order numbers come from a sequence that never restarts'], ['printer', 'print-list.js retries every ten minutes while the printer is offline']]
  .map(([id, title]) => part(`note:${id}`, 'note', title, 'An agent wrote this while it worked on the project.', 'An agent wrote this while it worked on the project.'));
const WRITERS = [['claude:default', 'claude-sonnet-5-5', 'Claude', 'claude'], ['claude-work', 'claude-sonnet-5-6', 'Work', 'claude'], ['codex:default', 'gpt-6.1-terra', 'Codex', 'codex'], ['opencode:strata', 'strata/local', 'qwen3-coder (local)', 'opencode']]
  .map(([accountId, model, label, provider]) => ({ accountId, model, label, provider, local: provider === 'opencode', funding: provider === 'opencode' ? 'local' : 'included' }));

/** What each project of the busy workspace has: the shop is documented, the game only has notes and two folders. */
const documents = new WeakMap();
function documentOf(state, id) {
  if (!documents.has(state)) documents.set(state, new Map());
  const all = documents.get(state);
  if (!all.has(id)) all.set(id, id === 'p-shop' ? { written: { updatedAt: Date.UTC(2026, 11, 12, 12), by: 'Claude', wish: 'Short, for people who do not write code.' }, run: null, parts: [...PARTS, ...NOTES], folders: ['corner-shop'], upkeep: null }
    : { written: null, run: null, parts: id === 'p-game' ? NOTES.map(note => ({ ...note, kind: 'part' })) : [], folders: id === 'p-game' ? ['Game', 'Level editor'] : ['notes'], upkeep: null });
  return all.get(id);
}
const change = (state, id, values) => { Object.assign(documentOf(state, id), values); state.workbench.documents = { epoch: (state.workbench.documents?.epoch || 0) + 1, writing: [] }; };
const RUN = { state: 'writing', update: false, startedAt: Date.UTC(2026, 11, 12, 12, 5), by: 'Claude', model: 'claude-sonnet-5-5', error: '' };
const documentCommands = {
  'documents.state': (state, { id }) => { const { folders, parts, writers = WRITERS, ...rest } = documentOf(state, id); return { ...rest, writers, suggested: writers[1]?.accountId || null, folders: folders.map((label, index) => ({ index, label })), parts: parts.map(({ id: key, kind, title, line, changed }) => ({ id: key, kind, title, line, changed })) }; },
  'documents.read': (state, { id, part: wanted }) => { const { parts } = documentOf(state, id), found = parts.find(item => item.id === wanted); return { ...found, links: found.links.map(key => { const { id: linked, title } = parts.find(item => item.id === key); return { id: linked, title }; }) }; },
  'documents.write': (state, { id, update, accountId }) => change(state, id, { run: { ...RUN, update: update === true, by: WRITERS.find(writer => writer.accountId === (accountId || WRITERS[1].accountId)).label } }),
  'documents.stop': (state, { id }) => change(state, id, { run: { ...RUN, state: 'stopped', error: 'You stopped the writing. The documentation was not changed.' } }),
  'documents.remove': (state, { id }) => change(state, id, { written: null, run: null, parts: NOTES.map(note => ({ ...note, kind: 'part' })) }),
  'documents.open': () => ({ name: 'Corner shop documentation.pdf' }),
  'documents.save': (_state, { format }) => ({ name: `Corner shop documentation.${format}` })
};
module.exports = { documentCommands, documentOf, changeDocument: change, RUN };
