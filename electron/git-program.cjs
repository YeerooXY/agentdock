'use strict';
// Git is the one program Paddock neither contains nor installs. Consoles work without it; tasks, plans and worktrees need it.
const fs = require('node:fs');
const path = require('node:path');
const { findProgram } = require('./adapters.cjs');

const MISSING = 'PADDOCK_GIT_MISSING';
const gitMissing = error => error?.code === MISSING;

// A running program does not notice that an installer changed PATH, so Git's own folders on Windows are looked up too.
function findGit({ find = findProgram, env = process.env, platform = process.platform } = {}) {
  const known = find('git');
  if (known || platform !== 'win32') return known;
  const folder = [env.ProgramFiles || 'C:\\Program Files', path.join(env.LOCALAPPDATA || '', 'Programs')]
    .map(parent => path.join(parent, 'Git', 'cmd')).find(item => fs.existsSync(path.join(item, 'git.exe')));
  if (!folder) return null;
  env.PATH = [env.PATH, folder].filter(Boolean).join(path.delimiter);
  return path.join(folder, 'git.exe');
}
// Runs a Git command. Git installed since Paddock started is picked up here, and a missing one is named as the reason.
async function withGit(run, { folder, locate = findGit } = {}) {
  try { return await run(); }
  catch (error) {
    // A working folder that is gone gives the same code as a program that is missing.
    if (error?.code !== 'ENOENT' || (folder && !fs.existsSync(folder))) throw error;
    if (locate()) return run();
    throw Object.assign(new Error('Git is not installed on the PC. Install it from git-scm.com, then try again.'), { code: MISSING });
  }
}

module.exports = { findGit, withGit, gitMissing };
