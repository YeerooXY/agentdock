'use strict';
const fs = require('node:fs'), path = require('node:path');
const { readJson, atomicJsonAsync } = require('./storage.cjs');
const { normalizeUsage } = require('./domain.cjs');
const valid = n => Number.isFinite(n) && n >= 0;
function quotaWindows(raw) {
  const windows = Array.isArray(raw) ? raw : [raw?.primary, raw?.secondary];
  return windows.filter(Boolean).flatMap(x => {
    const limitId = String(x.limitId ?? raw?.limit_id ?? raw?.limitId ?? 'account').slice(0, 100);
    const usedPercent = x.usedPercent ?? x.used_percent ?? x.used_percentage;
    const minutes = x.minutes ?? x.window_minutes ?? x.windowDurationMins;
    const resetsAt = x.resetsAt ?? (valid(x.resets_at) ? x.resets_at * 1000 : null);
    return valid(usedPercent) && usedPercent <= 100 && valid(minutes) && minutes > 0 && valid(resetsAt)
      ? [{ usedPercent, minutes, resetsAt, limitId }] : [];
  });
}
function quotaChange(before, after) {
  const start = quotaWindows(before), end = quotaWindows(after);
  return end.map(window => {
    const baseline = start.find(x => x.minutes === window.minutes && x.limitId === window.limitId);
    let reason = !baseline ? 'No starting reading' : baseline.resetsAt !== window.resetsAt ? 'Window reset' : baseline.usedPercent >= 100 ? 'At quota limit' : window.usedPercent < baseline.usedPercent ? 'Quota reading decreased' : '';
    return { minutes: window.minutes, limitId: window.limitId, resetsAt: window.resetsAt, before: baseline?.usedPercent ?? null, after: window.usedPercent,
      changePercent: reason ? null : Math.round((window.usedPercent - baseline.usedPercent) * 10000) / 10000, reason,
      scope: 'account', attribution: 'estimate' };
  });
}
const totals = raw => {
  if (!raw || !valid(raw.input_tokens) || !valid(raw.output_tokens)) return null;
  const input = raw.input_tokens, output = raw.output_tokens, cached = raw.cached_input_tokens;
  return { input, output, cached: valid(cached) ? Math.min(cached, input) : 0, total: input + output };
};
function codexMessages(lines, { complete = false } = {}) {
  let previous = complete ? { input: 0, output: 0, cached: 0, total: 0 } : null, current, model, quota = [], quotaAt = 0;
  const messages = [];
  for (const line of lines) {
    let entry; try { entry = typeof line === 'string' ? JSON.parse(line) : line; } catch { continue; }
    const p = entry.payload || {};
    if (entry.type === 'turn_context') model = p.model || model;
    if (entry.type !== 'event_msg') continue;
    if (p.type === 'task_started') {
      const at = Date.parse(entry.timestamp);
      current = { id: p.turn_id || entry.timestamp, at, baseline: previous, sawUsage: false, quotaBaseline: at >= quotaAt && at - quotaAt <= 120000 ? quota : [], sawQuota: false };
    }
    if (p.type === 'token_count') {
      const next = totals(p.info?.total_token_usage);
      if (next) { previous = next; if (current) current.sawUsage = true; }
      if (p.rate_limits) { quota = quotaWindows(p.rate_limits); quotaAt = Date.parse(entry.timestamp); if (current) current.sawQuota = true; }
    }
    if (['task_complete','task_completed','turn_complete','turn_aborted'].includes(p.type) && current) {
      if (p.turn_id && current.id !== p.turn_id) { current = null; continue; }
      let usage = null;
      if (current.baseline && previous && current.sawUsage) {
        const delta = Object.fromEntries(['input','output','cached','total'].map(key => [key, previous[key] - current.baseline[key]]));
        if (Object.values(delta).every(valid)) usage = delta;
      }
      if (current.id && valid(current.at)) messages.push({ id: String(current.id).slice(0, 150), at: current.at, finishedAt: Date.parse(entry.timestamp), model: model || null, usage, quota: current.sawQuota ? quotaChange(current.quotaBaseline, quota) : [], status: p.type === 'turn_aborted' ? 'interrupted' : 'completed' });
      current = null;
    }
  }
  return messages;
}
function claudeMessage(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file)) return null;
  const fd = fs.openSync(file, 'r'); let lines;
  try { const stat = fs.fstatSync(fd), offset = Math.max(0, stat.size - 2 * 1024 * 1024), buffer = Buffer.alloc(Math.min(stat.size, 2 * 1024 * 1024)); fs.readSync(fd, buffer, 0, buffer.length, offset); lines = buffer.toString('utf8').split('\n'); if (offset) lines.shift(); }
  finally { fs.closeSync(fd); }
  let current = null; const calls = new Map();
  for (const line of lines) {
    let entry; try { entry = JSON.parse(line); } catch { continue; }
    const message = entry.message;
    const user = entry.type === 'user' && !entry.isMeta && !entry.isCompactSummary && message?.role === 'user' && (typeof message.content === 'string' || Array.isArray(message.content) && message.content.some(x => x.type === 'text') && !message.content.some(x => x.type === 'tool_result'));
    if (user) { current = { id: entry.uuid, at: Date.parse(entry.timestamp) }; calls.clear(); }
    if (current && entry.type === 'assistant' && message?.id) {
      const usage = normalizeUsage('anthropic', message.usage);
      const old = calls.get(message.id);
      // A streamed message may appear several times. Keep its latest counters.
      calls.set(message.id, { usage: usage || old?.usage || null, model: message.model || old?.model, at: Date.parse(entry.timestamp) });
    }
  }
  if (!current?.id || !valid(current.at) || !calls.size) return null;
  const values = [...calls.values()];
  const usage = values.every(x => x.usage) ? Object.fromEntries(['input','output','cached','cacheWrite','uncached','total'].map(key => [key, values.reduce((sum, x) => sum + (x.usage[key] || 0), 0)])) : null;
  const lastResponseAt = Math.max(...values.map(value => value.at).filter(valid));
  return { ...current, ...(valid(lastResponseAt) ? { finishedAt: lastResponseAt } : {}), model: [...new Set(values.map(x => x.model).filter(Boolean))].join(', '), usage, status: 'completed', source: 'Claude transcript · main agent' };
}
class MessageUsage {
  constructor(root) {
    this.file = path.join(root, 'message-usage.json');
    this.items = readJson(this.file, []);
    this.byId = new Map(this.items.map(row => [row.id, row]));
    this.saved = this.items;
    this.saving = null;
  }

  record(session, messages) {
    const updates = new Map();
    for (const message of messages || []) {
      if (!message?.id || !valid(message.at)) continue;
      const id = `${session.provider}:${session.providerSessionId || session.id}:${String(message.id).slice(0, 150)}`;
      const usage = message.usage && ['input','output','total'].every(x => valid(message.usage[x])) ? Object.fromEntries(['input','output','total','cached','cacheWrite'].filter(x => valid(message.usage[x])).map(x => [x, message.usage[x]])) : null;
      const prior = updates.get(id) || this.byId.get(id);
      const quota = Array.isArray(message.quota) && message.quota.length ? message.quota.slice(0, 4).filter(x => valid(x.minutes) && x.minutes > 0 && valid(x.resetsAt) && valid(x.after) && x.after <= 100).map(x => ({ minutes: x.minutes, limitId: String(x.limitId || 'account').slice(0, 100), resetsAt: x.resetsAt, before: valid(x.before) && x.before <= 100 ? x.before : null, after: x.after, changePercent: valid(x.changePercent) && x.changePercent <= 100 ? x.changePercent : null, reason: String(x.reason || '').slice(0, 80), scope: 'account', attribution: 'estimate' })) : prior?.quota || [];
      if (quota !== prior?.quota) {
        for (let index = 0; index < quota.length; index++) {
          const reading = quota[index];
          if (reading.changePercent !== null || reading.reason !== 'No starting reading') continue;
          const known = prior?.quota?.find(x => x.minutes === reading.minutes && x.resetsAt === reading.resetsAt && (x.limitId || 'account') === reading.limitId && valid(x.changePercent));
          if (known) quota[index] = known;
        }
      }
      // A later scan can start mid-turn. Preserve measured history, and keep
      // an already attributed turn with its original project when a chat moves.
      const projectId = prior?.projectId || session.projectId || null;
      const projectName = prior?.projectId ? prior.projectName || '' : session.projectName || prior?.projectName || '';
      const row = { id, at: message.at, finishedAt: valid(message.finishedAt) ? message.finishedAt : prior?.finishedAt || null, consoleKey: prior?.consoleKey || session.consoleKey || null, provider: session.provider, model: String(message.model || prior?.model || session.model || session.launchModel || '').slice(0, 200), consoleName: prior?.consoleName || session.name, projectId, projectName, usage: usage || prior?.usage || null, quota, estimatedCost: null, status: message.status, source: String(message.source || 'Codex log').slice(0, 100) };
      if (JSON.stringify(prior) !== JSON.stringify(row)) {
        updates.set(id, row);
      }
    }
    if (!updates.size) return false;
    for (const [id, row] of updates) this.byId.set(id, row);
    const items = [...this.byId.values()].sort((a, b) => b.at - a.at);
    items.length = Math.min(items.length, 5000);
    this.byId = new Map(items.map(row => [row.id, row]));
    if (items.length === this.items.length && items.every((row, index) => row === this.items[index])) return false;
    this.items = items;
    return true;
  }

  flush() {
    if (this.saving) return this.saving;
    if (this.items === this.saved) return Promise.resolve();
    this.saving = this.savePending().finally(() => { this.saving = null; });
    return this.saving;
  }

  async savePending() {
    while (this.items !== this.saved) {
      const items = this.items;
      await atomicJsonAsync(this.file, items);
      this.saved = items;
    }
  }
}
function apiMessages(entries) {
  const groups = new Map();
  for (const entry of entries) { const id = entry.messageId || entry.id; if (!groups.has(id)) groups.set(id, []); groups.get(id).push(entry); }
  return [...groups].map(([id, rows]) => ({ id, at: Math.min(...rows.map(x => x.at)), provider: rows[0].provider, model: rows[0].model, projectId: rows[0].projectId, consoleName: rows[0].consoleName || 'API', steps: rows.length, source: 'Dock API', status: rows.some(x => x.status !== 'completed') ? 'check request' : 'completed', usage: rows.every(x => x.usage) ? Object.fromEntries(['input','output','total','cached','cacheWrite'].map(key => [key, rows.reduce((sum, x) => sum + (x.usage[key] || 0), 0)])) : null, estimatedCost: rows.every(x => valid(x.estimatedCost)) ? rows.reduce((sum,x) => sum + x.estimatedCost, 0) : null }));
}
module.exports = { codexMessages, claudeMessage, MessageUsage, apiMessages, quotaWindows, quotaChange };
