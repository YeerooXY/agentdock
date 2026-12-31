'use strict';
// Stands between OpenCode and a model server that Paddock can start. A message to a model that is off waits here until the
// model answers, so the chat shows no error meanwhile. When it cannot be started, the reason comes back as the answer.
const http = require('node:http'), { pipeline } = require('node:stream');

const HOST = '127.0.0.1', PLACE = '/v1/chat/completions', AGAIN = 3000;
const wait = ms => new Promise(resolve => { setTimeout(resolve, ms); });

class LocalModelRelay {
  /** `start` returns when it is worth asking the server at `origin` again, or throws what the person can do. `had` hears that
   *  the model took a message, and `stopping` says that its server is about to end. */
  constructor({ origin, start, had = () => {}, stopping = () => false, again = AGAIN }) {
    Object.assign(this, { origin, start, had, stopping, again }); this.at = null; this.running = new Set();
    // A connection that breaks on the other side breaks here too, and OpenCode asks again.
    this.server = http.createServer((request, response) => { this.pass(request, response).catch(() => response.destroy()); });
  }
  /** Its own address, for OpenCode. */
  address() {
    this.at ||= new Promise((resolve, reject) => { this.server.once('error', reject).listen(0, HOST, () => resolve(`http://${HOST}:${this.server.address().port}`)).unref(); });
    return this.at;
  }
  async pass(request, response) {
    const { method, url, headers: { origin, host } } = request;
    // Only what OpenCode sends. A page in a browser names its origin with such a request, or another host.
    if (method !== 'POST' || url !== PLACE || origin || `http://${host}` !== await this.address()) { response.writeHead(403).end(); return; }
    const left = new AbortController(), parts = []; response.once('close', () => left.abort());
    for await (const part of request) parts.push(part);
    for (let tries = 0; !left.signal.aborted; tries++) {
      try {
        if (!this.stopping()) { const answer = await this.ask(request, Buffer.concat(parts), left.signal); this.had(); this.send(answer, response); return; }
      } catch (error) {
        if (left.signal.aborted) return;
        if (error.code !== 'ECONNREFUSED') { this.had(); if (!this.stopping()) throw error; }
      }
      if (tries) await wait(this.again);
      try { await this.start(); }
      // OpenCode shows this text and ends its turn. With another status it would ask again and again.
      catch ({ message }) { response.writeHead(400, { 'Content-Type': 'application/json', Connection: 'close' }).end(JSON.stringify({ error: { message, type: 'invalid_request_error' } })); return; }
    }
  }
  /** The answer of the model, as soon as it begins. */
  ask({ headers: { host, connection, 'transfer-encoding': coding, ...headers } }, body, signal) {
    return new Promise((resolve, reject) => {
      const asked = http.request(this.origin + PLACE, { method: 'POST', signal, agent: false, headers: { ...headers, 'content-length': body.length } }, resolve).on('error', reject).once('close', () => this.running.delete(asked));
      this.running.add(asked); asked.end(body);
    });
  }
  /** Ends the answers that the model works on. A server that is told to stop would finish them first. */
  cut() { for (const asked of this.running) asked.destroy(); }
  send(answer, response) {
    const { connection, 'keep-alive': kept, 'transfer-encoding': coding, ...headers } = answer.headers;
    // Each message has a connection of its own, so none meets one that is just being closed.
    response.writeHead(answer.statusCode, { ...headers, connection: 'close' }); response.flushHeaders();
    pipeline(answer, response, () => {});
  }
}
module.exports = { LocalModelRelay };
