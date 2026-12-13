'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { consoleSkills } = require('../electron/console-skills.cjs');

function skill(dir, name, description) {
  fs.mkdirSync(path.join(dir, name), { recursive: true });
  fs.writeFileSync(path.join(dir, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\nBody`);
}

test('console skills come from the folder each agent reads, plus enabled tools', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-console-skills-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const profile = path.join(home, 'profile');
  skill(path.join(profile, 'skills'), 'web-ux-ui', 'Design and review interfaces.');
  skill(path.join(home, '.agents', 'skills'), 'ponytail', 'Use when explicitly requested: Reuse existing code.');
  skill(path.join(home, '.agents', 'skills'), 'bad name!', 'Skipped.');
  fs.mkdirSync(path.join(home, '.agents', 'skills', 'empty'));
  const connections = [{ id: 'meshy', name: 'Meshy AI', enabled: true, description: 'Generate 3D assets.' }, { id: 'off', enabled: false }];

  const claude = consoleSkills({ provider: 'claude', purpose: 'agent', accountConfigDir: profile }, { home, connections });
  assert.deepEqual(claude.skills, [{ name: 'web-ux-ui', description: 'Design and review interfaces.', insert: '/web-ux-ui ' }]);
  assert.deepEqual(claude.tools, [{ id: 'meshy', name: 'Meshy AI', description: 'Generate 3D assets.', insert: 'Use the meshy tool to ' }]);

  const codex = consoleSkills({ provider: 'codex', purpose: 'agent' }, { home, connections });
  assert.deepEqual(codex.skills, [{ name: 'ponytail', description: 'Reuse existing code.', insert: 'Use the ponytail skill. ' }]);

  assert.deepEqual(consoleSkills({ provider: 'shell', purpose: 'shell' }, { home, connections }), { skills: [], tools: [] });
  assert.deepEqual(consoleSkills({ provider: 'codex', purpose: 'agent', remote: { hostId: 'x' } }, { home, connections }), { skills: [], tools: [] });
});
