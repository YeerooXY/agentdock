'use strict';
// Antigravity has one allowance for its Gemini models and another one for the Claude and GPT models. A console uses the
// one of its model, so it can go on with a model of the other group once its own is used up.
const fs = require('node:fs/promises'), path = require('node:path');

const GEMINI = 'gemini-models', OTHERS = 'claude-and-gpt-models', ARGON = 'gemini-4-argon';
// What each group is called in Antigravity's own list of limits.
const NAMES = { [GEMINI]: 'Gemini', [OTHERS]: 'Claude / GPT', [ARGON]: 'Gemini 4 Argon' };
const SPANS = { weekly: { name: 'weekly', minutes: 10080 }, 'five-hour': { name: '5-hour', minutes: 300 } };
const MINUTE = 60_000, LOG_BYTES = 32 * 1024 * 1024;
const UNITS = { d: 1440 * MINUTE, h: 60 * MINUTE, m: MINUTE, s: 1000 };

/** The allowance a model counts against, by its id or by its name on the screen, or null for a name that says nothing. */
function limitGroup(model) {
  const name = String(model || '');
  return /\bargon\b/i.test(name) ? ARGON : /claude|gpt/i.test(name) ? OTHERS : /gemini|orchestrator/i.test(name) ? GEMINI : null;
}

/** The used-up limit that a message names, such as "5-hour third-party usage limit reached. Switch to Gemini models or
 *  wait for your limit to reset. Resets in 4h13m19s." or "Individual quota reached. Resets in 3h58m47s.", or null for
 *  every other message. `span` is null when the message does not say which limit it is. */
function usedUpLimit(message, { model = '', at = Date.now() } = {}) {
  const text = String(message || '').replace(/\s+/g, ' ');
  if (!/\b(?:usage limit|quota) reached\b/i.test(text)) return null;
  const wait = /\bresets? (?:in|after) ((?:\d+ ?[dhms] ?)+)/i.exec(text)?.[1];
  const ms = [...(wait || '').matchAll(/(\d+) ?([dhms])/gi)].reduce((sum, part) => sum + part[1] * UNITS[part[2].toLowerCase()], 0);
  const span = /\bweekly\b/i.test(text) ? 'weekly' : /\b(?:5|five)[- ]hour\b/i.test(text) ? 'five-hour' : null;
  if (!span && !ms) return null;
  // Without "third-party" a usage limit is the one of Gemini. An agent with another model can have a Gemini helper.
  const own = limitGroup(model) || GEMINI, others = /\bthird-party\b|\bswitch to gemini\b/i.test(text);
  return { group: others ? OTHERS : own === OTHERS && /\busage limit\b/i.test(text) ? GEMINI : own, span, resetsAt: ms ? at + ms : null };
}

const startOf = name => {
  const part = /^cli-(\d{4})(\d\d)(\d\d)_(\d\d)(\d\d)(\d\d)\.log$/.exec(name)?.slice(1).map(Number);
  return part ? new Date(part[0], part[1] - 1, ...part.slice(2)).getTime() : NaN;
};
/** The failure in the last turn of a console, or null. The record of the chat does not have it, the program's own log
 *  does: one file for each start, named after its second. `found` says whether that file is there. */
async function lastFailure({ home, session, since, now }) {
  const folder = path.join(home, '.gemini/antigravity-cli/log');
  const names = (await fs.readdir(folder).catch(() => [])).filter(name => Math.abs(startOf(name) - session.createdAt) < MINUTE);
  for (const name of names) {
    const file = path.join(folder, name), stat = await fs.lstat(file).catch(() => null);
    if (!stat?.isFile() || stat.size > LOG_BYTES) continue;
    const text = await fs.readFile(file, 'utf8').catch(() => '');
    // Two consoles can start in the same minute. Only one of them holds this chat.
    if (!session.providerSessionId || !text.includes(session.providerSessionId)) continue;
    const line = text.split('\n').findLast(row => /^E\d{4} .*\b(?:agent executor error|generating and executing)\b/.test(row));
    const time = /^E(\d\d)(\d\d) (\d\d):(\d\d):(\d\d)/.exec(line || '')?.slice(1).map(Number);
    if (!time) return { found: true, failure: null };
    const at = new Date(new Date(now).getFullYear(), time[0] - 1, ...time.slice(1)).getTime();
    return { found: true, failure: at >= since && at < now + MINUTE ? { text: line, at } : null };
  }
  return { found: false, failure: null };
}

/** The limit that the last turn of a console ran into, or null. `since` is the start of that turn. Without a log only the
 *  end of the screen can name it. */
async function limitThatStopped({ home, session, screen = '', model = '', since = 0, now = Date.now() }) {
  const { found, failure } = await lastFailure({ home, session, since, now });
  if (found) return failure && usedUpLimit(failure.text, { model, at: failure.at });
  const rows = String(screen).split('\n').filter(row => /\S/.test(row)).slice(-12).join(' ').replace(/[\u2500-\u257f\u2800-\u28ff|]+/g, ' ');
  return usedUpLimit(rows, { model, at: now });
}

/** Whether the screen shows the menu that the program opens at a used-up limit. It offers another model, so a change of the
 *  model answers it. A message box stands above "? for shortcuts", and then no menu is open. */
function limitMenu(screen) {
  const rows = String(screen || '').split('\n').filter(row => /\S/.test(row)).slice(-20), text = rows.join('\n');
  return /quota limit reached|out of ai credits|upgrade to keep going/i.test(text) && /switch model|not now/i.test(text) && !/\? for shortcuts/.test(rows.slice(-3).join('\n'));
}

/** The readings of an account after its agent ran into a limit. The other limits keep the time of their own reading. */
function withUsedUp(readings, limit, { id, at = Date.now() }) {
  const known = readings.flatMap(reading => reading.windows || []).filter(window => window.modelGroup === limit.group && !window.notApplicable);
  // A message without a name means the known limit that resets then. A plan can have the weekly one alone.
  const distance = window => Math.abs((window.resetsAt ?? Infinity) - (limit.resetsAt ?? 0));
  const span = limit.span || known.reduce((best, window) => !best || distance(window) < distance(best) ? window : best, null)?.key.slice(limit.group.length + 1) || null;
  const key = `${limit.group}-${span || 'limit'}`, named = SPANS[span];
  const older = readings.map(reading => ({ ...reading, windows: (reading.windows || []).filter(window => window.key !== key) })).filter(reading => reading.windows.length);
  const base = readings[0] || { provider: 'antigravity', name: 'Google Antigravity', funding: 'included' };
  return [...older, { ...base, id, accountId: id, source: 'Antigravity console', observedAt: at,
    windows: [{ key, modelGroup: limit.group, label: [NAMES[limit.group], named?.name].filter(Boolean).join(' '), minutes: named?.minutes ?? null, usedPercent: 100, resetsAt: limit.resetsAt, resetLabel: null }] }];
}
/** The model group whose models alone a window counts for, or null for one that counts for the whole account. */
const groupOf = window => Object.hasOwn(NAMES, window.modelGroup || '') ? window.modelGroup : null;
const written = (at, options) => new Date(at).toLocaleString('en-GB', options);
/** Tells the person that a console stopped because its models have nothing left. */
function limitNotice(session, limit, now = Date.now()) {
  const day = limit.resetsAt - now < 86400000 ? {} : { weekday: 'long' };
  const until = limit.resetsAt ? ` until ${written(limit.resetsAt, { ...day, hour: '2-digit', minute: '2-digit' })}` : '';
  return { key: `limit:${session.id}:${limit.group}:${Math.round((limit.resetsAt || now) / MINUTE / 10)}`, title: `${session.name} reached its limit`,
    message: `${NAMES[limit.group]} models are used up${until}. Choose another model to go on now.`, sessionId: session.id, kind: 'error' };
}

module.exports = { limitGroup, usedUpLimit, limitThatStopped, limitMenu, withUsedUp, groupOf, limitNotice };
