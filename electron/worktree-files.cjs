'use strict';
// A new worktree holds only what Git tracks. Settings kept in ignored files such as .env stay behind, and many projects do not start without them.
// `.worktreeinclude` in the repository names the ones to take along, written like a .gitignore. Claude Code reads the same file.
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { withGit } = require('./git-program.cjs');
const { workspacePath } = require('./task-permissions.cjs');

const LIST = '.worktreeinclude', MAX_FILES = 1000, MAX_MB = 200, MAX_ARGUMENTS = 20000;

const git = (folder, args, input) => withGit(() => new Promise((resolve, reject) => {
  const running = execFile('git', ['-c', 'core.fsmonitor=false', '-C', folder, ...args], { windowsHide: true, timeout: 30000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => error ? reject(error) : resolve(stdout.split('\0').filter(Boolean)));
  running.stdin.on('error', () => {});
  running.stdin.end(input);
}));

/** The ignored folders that a line names. Searching all of them takes seconds and finds the .env files inside other people's packages. */
function namedFolders(folders, list) {
  const lines = list.split(/\r?\n/).map(line => line.trim().replaceAll('\\', '')).filter(line => line && !/^[#!]/.test(line)).map(line => {
    const name = line.replace(/^\/|^(?:\*\*\/)+/, ''), [first] = name.split('/');
    // Without a slash inside, a line means a name at any depth. With one, it is a path from the repository's own folder.
    const anywhere = line.startsWith('**/') || !line.slice(0, -1).includes('/');
    const pattern = first.replace(/\[.*$/, '*').replace(/[.+^${}()|]/g, '\\$&').replace(/\*+/g, '.*').replaceAll('?', '.');
    return { anywhere, first: new RegExp(`^${pattern}$`), fixed: name.split(/[*?[]/)[0] };
  });
  return folders.filter(folder => lines.some(line => line.anywhere
    ? folder.split('/').some(part => part && line.first.test(part))
    : folder.startsWith(line.fixed) || line.fixed.startsWith(folder)));
}

/** Ignored files of the repository that its list names. Git itself decides what a line matches. */
async function listedFiles(repository) {
  const ignored = await git(repository, ['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory']);
  const folder = name => name.endsWith('/');
  const paths = [...ignored.filter(name => !folder(name)), ...namedFolders(ignored.filter(folder), fs.readFileSync(path.join(repository, LIST), 'utf8'))];
  const found = new Set();
  for (let at = 0; at < paths.length;) {
    const part = [];
    for (let length = 0; at < paths.length && (!part.length || length + paths[at].length < MAX_ARGUMENTS); at++) { part.push(paths[at]); length += paths[at].length + 3; }
    for (const name of await git(repository, ['--literal-pathspecs', 'ls-files', '-z', '--others', '--ignored', `--exclude-from=${LIST}`, '--', ...part])) if (!folder(name)) found.add(name);
  }
  return [...found];
}

/** Tells for a folder of the worktree whether a link leads there, such as the packages that tasks share. */
function linkedFolders(worktree) {
  const known = new Map();
  return function linked(folder) {
    if (folder === '.') return false;
    if (!known.has(folder)) known.set(folder, linked(path.posix.dirname(folder)) || !!fs.lstatSync(path.join(worktree, folder), { throwIfNoEntry: false })?.isSymbolicLink());
    return known.get(folder);
  };
}

/** Copies the listed files into a new worktree. Returns what the person has to know about it, or nothing. */
async function takeIgnoredFiles(repository, worktree, { maxFiles = MAX_FILES, maxMegabytes = MAX_MB } = {}) {
  if (!fs.statSync(path.join(repository, LIST), { throwIfNoEntry: false })?.isFile()) return '';
  let copied = 0, bytes = 0, over = 0;
  const failed = [];
  try {
    // What is behind a link is there already, and Git refuses to look at it on Linux and the Mac.
    const linked = linkedFolders(worktree), listed = (await listedFiles(repository)).filter(name => !linked(path.posix.dirname(name)));
    // The worktree has to ignore them too. Otherwise they would stand there as changes, and an agent could commit what is in them.
    const ignored = !listed.length ? [] : await git(worktree, ['check-ignore', '-z', '--stdin'], listed.join('\0')).catch(error => { if (error.code === 1) return []; throw error; });
    for (const [at, name] of ignored.entries()) {
      if (copied === maxFiles) { over += ignored.length - at; break; }
      try {
        const { size } = await fs.promises.lstat(path.join(repository, name));
        if (fs.existsSync(path.join(worktree, name))) continue;
        // Links stay behind: they can lead out of the repository.
        const source = workspacePath(repository, name), target = workspacePath(worktree, name, { missing: true });
        if (bytes + size > maxMegabytes * 1024 * 1024) { over++; continue; }
        await fs.promises.mkdir(path.dirname(target), { recursive: true });
        await fs.promises.copyFile(source, target, fs.constants.COPYFILE_EXCL);
        copied++; bytes += size;
      } catch { failed.push(name); }
    }
  } catch { return `The files named in ${LIST} could not be read. Copy them into this folder yourself: ${worktree}`; }
  return [
    over && `${over === 1 ? '1 file' : `${over} files`} named in ${LIST} stayed behind. A worktree gets up to ${maxFiles} files and ${maxMegabytes} MB.`,
    failed.length && `${failed.slice(0, 3).join(', ').replace(/[\x00-\x1f\x7f]/g, '')}${failed.length > 3 ? ` and ${failed.length - 3} more` : ''} could not be copied. Copy by hand what this worktree needs.`
  ].filter(Boolean).join(' ');
}

module.exports = { takeIgnoredFiles, namedFolders };
