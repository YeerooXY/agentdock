'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { frontmatter } = require('./skill-packs.cjs');

// The skills and shared tools one console can use, for the PC and phone
// pickers. Each item carries the text to type into the console, so both
// pickers insert the same words. Folders match where each CLI reads skills.
const LIMIT = 200;
const NAME = /^[a-z0-9][a-z0-9._:-]{0,79}$/i;

function skillFolders(session, home) {
  if (session.provider === 'claude') return [path.join(session.accountConfigDir || path.join(home, '.claude'), 'skills')];
  if (session.provider === 'kiro') return [path.join(home, '.kiro', 'skills')];
  const folders = [path.join(home, '.agents', 'skills')];
  if (session.provider === 'codex' && session.accountConfigDir) folders.push(path.join(session.accountConfigDir, 'skills'));
  return folders;
}

function readSkill(folder, entry) {
  if (!entry.isDirectory() || entry.name.startsWith('.')) return null;
  let text;
  try {
    const fd = fs.openSync(path.join(folder, entry.name, 'SKILL.md'), 'r');
    try { const buffer = Buffer.alloc(8192); text = buffer.subarray(0, fs.readSync(fd, buffer, 0, buffer.length, 0)).toString('utf8'); } finally { fs.closeSync(fd); }
  } catch { return null; }
  const meta = frontmatter(text), name = String(meta.name || entry.name);
  if (!NAME.test(name)) return null;
  return { name, description: String(meta.description || '').replace(/^Use when (the task matches|explicitly requested)[:.]\s*/i, '').replace(/\s+/g, ' ').trim().slice(0, 240) };
}

/** Skills installed for [session]'s agent, then the enabled shared tools. */
function consoleSkills(session, { home, connections = [] }) {
  if (!session || session.remote || session.purpose !== 'agent') return { skills: [], tools: [] };
  const found = new Map();
  for (const folder of skillFolders(session, home)) {
    let entries = []; try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch {}
    for (const entry of entries) {
      const skill = found.size < LIMIT && readSkill(folder, entry);
      if (skill && !found.has(skill.name)) found.set(skill.name, skill);
    }
  }
  // Claude Code runs a skill as a slash command; other agents take the name in words.
  const insert = name => session.provider === 'claude' ? `/${name} ` : `Use the ${name} skill. `;
  const skills = [...found.values()].sort((a, b) => a.name.localeCompare(b.name)).map(skill => ({ ...skill, insert: insert(skill.name) }));
  const tools = connections.filter(x => x.enabled).slice(0, 50).map(x => ({
    id: x.id, name: String(x.name || x.id).slice(0, 80), description: String(x.description || '').replace(/\s+/g, ' ').slice(0, 240),
    insert: `Use the ${x.id} tool to `,
  }));
  return { skills, tools };
}

module.exports = { consoleSkills, skillFolders };
