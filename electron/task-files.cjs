'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { permitted } = require('./code-panel.cjs');
const { workspacePath } = require('./task-permissions.cjs');

const scratchRoot = '.local/paddock-workers';
const maxBytes = 4 * 1024 * 1024;
function validateFiles(files) {
  if (!Array.isArray(files) || files.length < 1 || files.length > 20 || files.some(file =>
    typeof file !== 'string' || !permitted(file) || /[\\:\x00-\x1f]/.test(file) ||
    file.split('/').some(part => !part || /^\.{1,2}$|[. ]$|^\.git$/i.test(part)))) throw Error('Select up to 20 regular repository-relative project files.');
  return [...new Set(files)];
}

async function prepareScratch(git, { workFolder, id }) {
  const relative = `${scratchRoot}/${id}`;
  const exclude = (await git(workFolder, ['rev-parse', '--path-format=absolute', '--git-path', 'info/exclude'])).trim();
  const line = `/${scratchRoot}/`;
  const before = fs.existsSync(exclude) ? fs.readFileSync(exclude, 'utf8') : '';
  if (!before.split(/\r?\n/).includes(line)) {
    fs.mkdirSync(path.dirname(exclude), { recursive: true });
    fs.appendFileSync(exclude, '\n' + line + '\n');
  }
  const scratch = workspacePath(workFolder, relative, { missing: true });
  fs.mkdirSync(scratch, { recursive: true });
  // A tracked path or a later ignore rule can override info/exclude.
  await git(workFolder, ['check-ignore', '--', relative + '/probe']);
  return relative;
}

function copyFile(source, target, replace = false) {
  const contents = fs.readFileSync(source);
  if (contents.length > maxBytes) throw Error('Select files up to 4 MiB each.');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents, { flag: replace ? 'w' : 'wx', mode: fs.statSync(source).mode & 0o777 });
}

async function importChanges(git, repo, folder, base, selected) {
  const files = validateFiles(selected);
  const scopes = files.map(file => ':(literal)' + file);
  const tracked = new Set((await git(repo, ['ls-tree', '-r', '-z', '--name-only', base, '--', ...scopes])).split('\0').filter(Boolean));
  const changed = new Set((await git(repo, ['diff', '--name-only', '-z', '--no-renames', base, '--', ...scopes])).split('\0').filter(Boolean));
  const untracked = new Set((await git(repo, ['ls-files', '-z', '--others', '--exclude-standard', '--', ...scopes])).split('\0').filter(Boolean));
  for (const file of files) {
    if (!changed.has(file) && !untracked.has(file)) throw Error(`Select an uncommitted file: ${file}`);
    const source = workspacePath(repo, file, { missing: true });
    const target = workspacePath(folder, file, { missing: true });
    if (fs.existsSync(source)) {
      const stat = fs.statSync(source);
      if (!stat.isFile() || stat.size > maxBytes) throw Error('Select regular files up to 4 MiB each.');
      copyFile(source, target, tracked.has(file));
      fs.chmodSync(target, stat.mode & 0o777);
    } else if (tracked.has(file)) fs.unlinkSync(target);
    else throw Error('A selected file changed while it was being copied.');
  }
  return files;
}

function shareFiles(job, selected) {
  if (!job.scratch || job.workflow !== 'worktree') throw Error('File sharing requires a task worktree with a scratch folder.');
  const files = validateFiles(selected);
  const relativeFolder = `${job.scratch}/shared/${require('node:crypto').randomUUID()}`;
  for (const file of files) {
    const source = workspacePath(job.repo, file);
    const stat = fs.statSync(source);
    if (!stat.isFile() || stat.size > maxBytes) throw Error('Select regular files up to 4 MiB each.');
    copyFile(source, workspacePath(job.workFolder, relativeFolder + '/' + file, { missing: true }));
  }
  return files.map(file => relativeFolder + '/' + file);
}

module.exports = { prepareScratch, importChanges, shareFiles };
