'use strict';
// OpenCode tells on a local address what its chat does: that it works, asks the person or is done. Paddock starts it with a
// free address and a password of its own and listens there. A plugin would need a download first, also for a local model.
const net = require('node:net');
const { randomUUID } = require('node:crypto');
const { cliAdapter } = require('./cli.cjs');
const { openAsk, answerTo } = require('./opencode-asks.cjs');

const HOST = '127.0.0.1', PORT = '%PADDOCK_PORT%', START_TRIES = 240, AGAIN_TRIES = 10, PAUSE_MS = 500, ANSWER_MS = 10000;
const wait = ms => new Promise(resolve => { setTimeout(resolve, ms).unref?.(); });
const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer().once('error', reject);
  server.listen(0, HOST, () => { const { port } = server.address(); server.close(() => resolve(port)); });
});

/** Turns the reports of one console into its state. Helpers of the agent have chats of their own, which do not count.
 *  `asked` keeps what waits for the person, the oldest first. */
function reader(report, asked = new Map()) {
  const helpers = new Set(), working = new Set(), failed = new Map();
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
    else if (type === 'message.updated' && own && data.info?.role === 'assistant') answer = data.info.id;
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

/** Listens until the program ends. A program that never opened its address keeps its console without a state.
 *  `asks` gets the way to read and answer what waits for the person. */
async function follow({ port, password, report, asks = {}, load = fetch, pause = () => wait(PAUSE_MS) }) {
  const headers = { Authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}` }, asked = new Map(), read = reader(report, asked);
  asks.open = id => asked.get(id) || null;
  asks.answer = async ({ request, answers, reply }) => {
    const ask = asked.get(request);
    if (!ask) throw new Error('This question is already answered.');
    const [place, body] = answerTo(ask, { answers, reply });
    const response = await load(`http://${HOST}:${port}/${place}`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ANSWER_MS) }).catch(() => null);
    if (!response?.ok) throw new Error('OpenCode did not take the answer. Try again, or answer in the terminal.');
    return true;
  };
  for (let tries = START_TRIES; tries > 0; tries--, await pause()) {
    try {
      const response = await load(`http://${HOST}:${port}/event`, { headers });
      if (!response.ok) continue;
      tries = AGAIN_TRIES;
      const decoder = new TextDecoder(); let rest = '';
      for await (const part of response.body) {
        const blocks = (rest + decoder.decode(part, { stream: true })).split(/\r?\n\r?\n/); rest = blocks.pop();
        for (const block of blocks) {
          const line = block.split(/\r?\n/).filter(item => item.startsWith('data:')).map(item => item.slice(5)).join('\n');
          try { read(JSON.parse(line)); } catch {}
        }
      }
    } catch {}
  }
}

function openCodeAdapter(options) {
  const cli = cliAdapter(options);
  return {
    ...cli,
    isChatId: id => /^ses_[A-Za-z0-9]{8,64}$/.test(id),
    launchArgs: ctx => cli.launchArgs(ctx.purpose === 'agent' ? { ...ctx, firstArgs: ['--port', PORT, '--hostname', HOST, ...ctx.firstArgs || []] } : ctx),
    prepareTracking({ args, hold, options: { env, report, asks } = {} }) {
      const place = (args || []).findIndex(arg => String(arg).includes(PORT));
      if (place < 0) return '';
      return (async () => {
        const release = hold();
        try {
          const port = await freePort(), password = env.OPENCODE_SERVER_PASSWORD = randomUUID();
          args[place] = args[place].replace(PORT, port);
          void follow({ port, password, report, asks });
          return '';
        } finally { release(); }
      })();
    }
  };
}
module.exports = { openCodeAdapter, follow, reader };
