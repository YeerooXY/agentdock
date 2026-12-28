'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { consoleCommands } = require('../electron/agent-commands.cjs');
const names = result => result.commands.map(item => item.name);

test('a console gets the commands of its own program with an explanation', () => {
  const claude = consoleCommands({ provider: 'claude', purpose: 'agent' }), codex = consoleCommands({ provider: 'codex', purpose: 'agent' }), antigravity = consoleCommands({ provider: 'antigravity', purpose: 'agent' });
  assert.ok(['btw', 'compact', 'context', 'code-review'].every(name => names(claude).includes(name)));
  assert.ok(['side', 'review', 'compact'].every(name => names(codex).includes(name)) && !names(codex).includes('btw'));
  assert.ok(['btw', 'compact', 'effort', 'goal', 'usage'].every(name => names(antigravity).includes(name)) && !names(antigravity).includes('review'));
  assert.equal(antigravity.commands.find(item => item.name === 'btw').follows, '<query>');
  for (const { commands } of [claude, codex, antigravity]) assert.equal(new Set(commands.map(item => item.name)).size, commands.length);
  for (const { name, about } of [...claude.commands, ...codex.commands, ...antigravity.commands]) {
    assert.match(name, /^[a-z][\w-]*$/); assert.ok(about.length > 5, name); assert.doesNotMatch(about, /^[a-z]|·|currently/, name);
  }
  // Nothing of the reference's formatting is left.
  for (const { name, about } of antigravity.commands) assert.doesNotMatch(about, /[`*]|\]\(|\.$/, name);
});
test('commands that end the console or sign out are left out', () => {
  for (const provider of ['claude', 'codex', 'antigravity']) for (const name of ['exit', 'login', 'logout', 'delete', 'detach']) assert.ok(!names(consoleCommands({ provider, purpose: 'agent' })).includes(name), `${provider} ${name}`);
});
test('skills that run as commands follow once, and other programs and remote consoles have none', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-commands-')); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  for (const name of ['bakery', 'btw']) { const folder = path.join(home, '.claude', 'skills', name); fs.mkdirSync(folder, { recursive: true }); fs.writeFileSync(path.join(folder, 'SKILL.md'), `---\nname: ${name}\ndescription: Writes the menu of the week.\n---\n`); }
  const { commands } = consoleCommands({ provider: 'claude', purpose: 'agent' }, { home });
  assert.deepEqual(commands.at(-1), { name: 'bakery', about: 'Writes the menu of the week.' });
  assert.equal(commands.filter(item => item.name === 'btw').length, 1);
  assert.deepEqual(consoleCommands({ provider: 'opencode', purpose: 'agent' }, { home }), { commands: [] });
  assert.deepEqual(consoleCommands({ provider: 'claude', purpose: 'agent', remote: { hostId: 'x' } }, { home }), { commands: [] });
  assert.deepEqual(consoleCommands({ provider: 'shell', purpose: 'shell' }, { home }), { commands: [] });
});
