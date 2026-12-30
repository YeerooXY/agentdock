'use strict';
// OpenCode tells on a local address what its chat does: that it works, asks the person or is done. Paddock starts it with a
// free address and a password of its own and listens there. A plugin would need a download first, also for a local model.
const net = require('node:net');
const { randomUUID } = require('node:crypto');
const { cliAdapter } = require('./cli.cjs');
const { openAsk, answerTo } = require('./opencode-asks.cjs');

const HOST = '127.0.0.1', PORT = '%PADDOCK_PORT%', START_TRIES = 240, AGAIN_TRIES = 10, PAUSE_MS = 500, LISTEN_MS = 2000, LOOK_MS = 5000, ANSWER_MS = 10000, DRAWN_MS = 400;
const wait = ms => new Promise(resolve => { setTimeout(resolve, ms).unref?.(); });
const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer().once('error', reject);
  server.listen(0, HOST, () => { const { port } = server.address(); server.close(() => resolve(port)); });
});

const letters = text => text.replace(/[^\p{L}\p{N}]+/gu, '');
/** The row under the message box names the model and its level. In a narrow console each part goes on below itself. */
function shownModel(screen) {
  const rows = String(screen || '').split('\n'), end = rows.findLastIndex(row => /^\s*╹/.test(row)), empty = row => /^\s*┃?\s*$/.test(row || '');
  let last = end - 1; while (last > 0 && empty(rows[last])) last--;
  let first = last; while (first > 0 && !empty(rows[first - 1])) first--;
  const dots = [...(rows[first] || '').matchAll(/·/g)].map(dot => dot.index);
  if (end < 1 || !dots.length) return null;
  const part = (from, to) => rows.slice(first, last + 1).map(row => row.slice(from + 1, to).trim()).join('');
  return { name: letters(part(dots[0], dots[1])), effort: dots[1] ? part(dots[1]) : 'default' };
}

/** In a very narrow console the next part can hide a letter of the name, so the closest one counts. */
function named(models, name) {
  const label = model => letters(`${model.name}${model.provider}`), within = whole => [...whole].reduce((at, letter) => at + (letter === name[at]), 0) === name.length;
  return models.find(model => label(model) === name)
    || models.filter(model => within(label(model)) && name.length > label(model).length * .8).sort((a, b) => label(a).length - label(b).length)[0];
}

/** Turns the reports of one console into its state. Helpers of the agent have chats of their own, which do not count.
 *  `asked` keeps what waits for the person, the oldest first, and `working` the chats with a turn. */
function reader(report, asked = new Map(), working = new Set(), helpers = new Set()) {
  const failed = new Map();
  let answer = '', text = '', last = '', open = null, shown = null;
  const tell = (state, fields) => { if (state !== last || state === 'attention') report({ state: last = state, chat: open, ...fields }); };
  // The person hears of one after the other.
  const next = () => {
    const [ask] = asked.values();
    if (ask && ask.id !== shown) tell('attention', { text: ask.says, ask: ask.id });
    else if (!ask && working.size) tell('active');
    shown = ask?.id;
  };
  return ({ type, properties: data = {} } = {}) => {
    const chat = data.sessionID, own = chat && !helpers.has(chat);
    if (type === 'session.created' && data.info?.parentID) helpers.add(data.info.id);
    else if (type === 'message.updated' && own && data.info?.role === 'assistant') {
      answer = data.info.id;
      // A stop in the moment when a command ends is named only here.
      if (data.info.error) failed.set(chat, data.info.error.name);
    }
    else if (type === 'message.part.updated' && data.part?.type === 'text' && data.part.messageID === answer) text = data.part.text || '';
    else if (type === 'session.error' && own) failed.set(chat, data.error?.name || 'error');
    // The questions of a helper stand in the person's chat too.
    else if (['permission.asked', 'question.asked'].includes(type)) { asked.set(data.id, openAsk(data)); next(); }
    else if (['permission.replied', 'question.replied', 'question.rejected'].includes(type)) { if (asked.delete(data.requestID)) next(); }
    else if (type === 'session.status' && own && data.status?.type !== 'idle') {
      if (!working.size) text = '';
      // The person can go on in another chat of the same console.
      if (chat !== open) { open = chat; last = ''; }
      working.add(chat); failed.delete(chat);
      if (!asked.size) tell('active');
    } else if (['session.status', 'session.idle'].includes(type) && own && working.delete(chat) && !working.size) {
      const why = failed.get(chat); failed.clear(); asked.clear(); shown = null;
      tell(!why ? 'ready' : why === 'MessageAbortedError' ? 'open' : 'error', { text });
    }
  };
}

/** A word of the answer, or news of a step. Its heartbeat, its upkeep and the tries to reach a model again are none. */
const alive = ({ type, properties: { part } = {} }) => type === 'message.part.delta' || type === 'message.part.updated' && ['reasoning', 'tool'].includes(part?.type);

/** Listens until the program ends. A program that never opened its address keeps its console without a state.
 *  `link` gets what Paddock can do in it for the person: read and answer a question, open an empty chat, stop a turn.
 *  `link.heard` is the time of the last sign that the agent works. */
async function follow({ port, password, report, link = {}, load = fetch, pause = () => wait(PAUSE_MS), listenMs = LISTEN_MS }) {
  const headers = { Authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}` }, asked = new Map(), working = new Set(), helpers = new Set(), read = reader(report, asked, working, helpers);
  let changes = 0;
  const hear = event => { if (/^session\.(status|idle)$|\.(asked|replied|rejected)$/.test(event.type)) changes++; if (alive(event)) link.heard = Date.now(); read(event); };
  const get = place => load(`http://${HOST}:${port}/${place}`, { headers, signal: AbortSignal.timeout(LOOK_MS) }).then(response => response.ok ? response.json() : null).catch(() => null);
  /** Asks what it does now and reports what was missed, for example while it started. The answer says whether it works, or null. */
  link.look = async () => {
    const before = changes, [status, questions, wishes] = await Promise.all(['session/status', 'question', 'permission'].map(get)), busy = Object.keys(status || {});
    const chats = await Promise.all(busy.filter(chat => !working.has(chat) && !helpers.has(chat)).map(chat => get(`session/${chat}`)));
    const over = await Promise.all([...working].filter(chat => !busy.includes(chat)).map(async chat => [chat, (await get(`session/${chat}/message?limit=1`))?.at?.(-1)]));
    // A report that came in the meantime is newer than these answers.
    if (!status || changes !== before) return null;
    for (const info of chats) if (info?.parentID) read({ type: 'session.created', properties: { info } }); else if (info?.id) read({ type: 'session.status', properties: { sessionID: info.id, status: status[info.id] } });
    for (const [type, list] of [['question.asked', questions], ['permission.asked', wishes]]) for (const ask of list || []) if (!asked.has(ask.id)) read({ type, properties: ask });
    for (const [sessionID, last] of over) {
      if (last) read({ type: 'message.updated', properties: { sessionID, info: last.info } });
      for (const part of last?.parts || []) read({ type: 'message.part.updated', properties: { sessionID, part } });
      read({ type: 'session.idle', properties: { sessionID } });
    }
    return busy.length > 0;
  };
  /** A request that comes in the wrong moment of its start never gets an answer, so the next one follows soon. */
  const listen = async () => {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), listenMs);
    try { return await load(`http://${HOST}:${port}/event`, { headers, signal: stop.signal }); } finally { clearTimeout(timer); }
  };
  const post = (place, body = {}) => load(`http://${HOST}:${port}/${place}`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ANSWER_MS) })
    .then(response => response.ok ? response : null, () => null);
  link.ask = id => asked.get(id) || null;
  link.answer = async ({ request, answers, reply }) => {
    const ask = asked.get(request);
    if (!ask) throw new Error('This question is already answered.');
    if (!await post(...answerTo(ask, { answers, reply }))) throw new Error('OpenCode did not take the answer. Try again, or answer in the terminal.');
    return true;
  };
  /** Opens an empty chat in the console, for its next message, and returns its ID. With a title of its own the model writes none. */
  link.newChat = async title => {
    const made = await post('session', { title }), { id } = made ? await made.json() : {};
    if (!id || !await post('tui/select-session', { sessionID: id })) throw new Error('OpenCode did not open a new chat.');
    // It answers before it has drawn the empty chat, and the next message is typed into what is on the screen.
    await wait(DRAWN_MS);
    return id;
  };
  link.stop = async chat => !!await post(`session/${chat}/abort`);
  /** The models of this console, each with its levels in the order of the program's key. 'default' leaves it to the model. */
  link.models = async () => {
    const { providers = [] } = await (await load(`http://${HOST}:${port}/config/providers`, { headers, signal: AbortSignal.timeout(ANSWER_MS) })).json();
    return providers.flatMap(({ id, name, models }) => Object.values(models).map(model => ({ id: `${id}/${model.id}`, name: model.name, provider: name, efforts: ['default', ...Object.keys(model.variants || {})] })));
  };
  for (let tries = START_TRIES; tries > 0; tries--, await pause()) {
    try {
      const response = await listen();
      if (!response.ok) continue;
      tries = AGAIN_TRIES; void link.look();
      const decoder = new TextDecoder(); let rest = '';
      for await (const part of response.body) {
        const blocks = (rest + decoder.decode(part, { stream: true })).split(/\r?\n\r?\n/); rest = blocks.pop();
        for (const block of blocks) {
          const line = block.split(/\r?\n/).filter(item => item.startsWith('data:')).map(item => item.slice(5)).join('\n');
          try { hear(JSON.parse(line)); } catch {}
        }
      }
    } catch {}
  }
}

function openCodeAdapter(options) {
  const cli = cliAdapter(options);
  return {
    ...cli, label: 'OpenCode',
    // It keeps the level of each model by itself, also for new chats.
    effort: { next: '\x14', listed: true, models: session => session.link?.models(), shown: screen => shownModel(screen)?.effort || null },
    currentModel(screen, models) {
      const shown = shownModel(screen), found = shown && named(models, shown.name);
      return found ? { model: found.id, name: found.name, effort: shown.effort === 'default' ? null : shown.effort } : null;
    },
    isChatId: id => /^ses_[A-Za-z0-9]{8,64}$/.test(id),
    launchArgs: ctx => cli.launchArgs(ctx.purpose === 'agent' ? { ...ctx, firstArgs: ['--port', PORT, '--hostname', HOST, ...ctx.firstArgs || []] } : ctx),
    prepareTracking({ args, hold, options: { env, report, link } = {} }) {
      const place = (args || []).findIndex(arg => String(arg).includes(PORT));
      if (place < 0) return '';
      return (async () => {
        const release = hold();
        try {
          const port = await freePort(), password = env.OPENCODE_SERVER_PASSWORD = randomUUID();
          args[place] = args[place].replace(PORT, port);
          void follow({ port, password, report, link });
          return '';
        } finally { release(); }
      })();
    }
  };
}
module.exports = { openCodeAdapter, follow, reader, shownModel };
