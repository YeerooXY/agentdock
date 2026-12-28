'use strict';
// The slash commands of an agent program for the phone's list, which opens when a message starts with "/".
// scripts/read-agent-commands.cjs reads them from the programs' own menus and Antigravity's reference.
const { consoleSkills } = require('./console-skills.cjs');
const PROGRAMS = require('./agent-command-list.cjs');

// They would end the console or sign its account out. Paddock has its own buttons for that.
const LEFT_OUT = new Set(['exit', 'quit', 'login', 'logout', 'delete', 'detach']);

/** The commands of [session]'s program, then the skills that it runs as commands. */
function consoleCommands(session, { home, connections } = {}) {
  if (!session || session.remote || session.purpose !== 'agent') return { commands: [] };
  const commands = (PROGRAMS[session.provider]?.commands || []).filter(item => !LEFT_OUT.has(item.name));
  const known = new Set(commands.map(item => item.name));
  const skills = home ? consoleSkills(session, { home, connections }).skills.filter(skill => skill.insert.startsWith('/') && !known.has(skill.name)) : [];
  return { commands: [...commands, ...skills.map(({ name, description }) => ({ name, about: description }))] };
}
module.exports = { consoleCommands };
