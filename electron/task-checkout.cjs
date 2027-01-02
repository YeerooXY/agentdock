'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { permitted } = require('./code-panel.cjs');
const { localArtifactsPathspec } = require('./capture-files.cjs');
const { takeIgnoredFiles } = require('./worktree-files.cjs');

function linkDependencies(repo, workFolder) {
  const source = path.join(repo, 'node_modules'), target = path.join(workFolder, 'node_modules');
  try {
    if (!fs.existsSync(source) || fs.existsSync(target)) return false;
    fs.symlinkSync(source, target, process.platform === 'win32' ? 'junction' : 'dir');
    return true;
  } catch { return false; }
}

// What a fresh worktree lacks: the installed packages, and the ignored files that the repository names. Returns what the person has to know.
function fillWorktree(repo, workFolder) {
  linkDependencies(repo, workFolder);
  return takeIgnoredFiles(repo, workFolder);
}

async function snapshotCheckout(loop, job, head) {
  const baseline = (await loop.git(job.repo, ['stash', 'create'])).trim() || head;
  const files = (await loop.git(job.repo, ['ls-files', '-z', '--others', '--exclude-standard', '--', localArtifactsPathspec])).split('\0').filter(Boolean);
  const states = [];
  let backup = path.join(loop.root, 'task-snapshots', job.id);
  if (fs.existsSync(backup)) backup = fs.mkdtempSync(backup + '-');
  for (const file of files) {
    const before = await loop.fileStamp(job.repo, file);
    states.push([file, before]);
    if (before?.kind !== 'file' || !permitted(file)) continue;
    const source = path.join(job.repo, file), target = path.join(backup, file);
    if (fs.realpathSync.native(source) !== source) throw Error('A local file changed while the checkout was being saved.');
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    await fs.promises.copyFile(source, target, fs.constants.COPYFILE_EXCL);
    if ((await loop.fileStamp(backup, file))?.hash !== before.hash) throw Error('A local file changed while the checkout was being saved.');
  }
  if ((await loop.git(job.repo, ['rev-parse', 'HEAD'])).trim() !== head || (await loop.git(job.repo, ['branch', '--show-current'])).trim() !== job.checkoutBranch) throw Error('The branch changed while the checkout was being saved.');
  await loop.git(job.repo, ['update-ref', `refs/paddock/snapshots/${job.id}`, baseline]);
  Object.assign(job, { sourceRevision: head, baseline, baselineUntracked: files, baselineUntrackedState: Object.fromEntries(states), snapshotSaved: true, snapshotBackup: path.basename(backup) });
}

function publishScreenshot(job, name) {
  if (typeof name !== 'string' || !/^(?:[\w-]+\/)*[\w.-]+\.png$/i.test(name)) throw Error('Select a PNG relative to .local/verification.');
  const source = path.join(job.workFolder, '.local', 'verification', name);
  const destination = path.join(job.workFolder, 'docs', 'verification', name);
  if (fs.realpathSync.native(source) !== source || !fs.statSync(source).isFile()) throw Error('Select a screenshot stored inside the task folder.');
  let parent = job.workFolder;
  for (const segment of path.relative(job.workFolder, path.dirname(destination)).split(path.sep)) {
    parent = path.join(parent, segment);
    try { fs.mkdirSync(parent); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    if (fs.realpathSync.native(parent) !== parent || !fs.statSync(parent).isDirectory()) throw Error('Choose a screenshot folder inside the task folder.');
  }
  const file = fs.openSync(source, 'r');
  try {
    const signature = Buffer.alloc(8);
    if (fs.readSync(file, signature, 0, signature.length, 0) !== 8 || signature.toString('hex') !== '89504e470d0a1a0a') throw Error('Choose a valid PNG file.');
  } finally { fs.closeSync(file); }
  fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
  return path.relative(job.workFolder, destination).replaceAll('\\', '/');
}

async function recoverFile(loop, job, file, staged) {
  if (typeof file !== 'string' || /[\\:<>|?*"\x00-\x1f]/.test(file) || file.split('/').some(segment => !segment || /[. ]$/.test(segment)) || !permitted(file)) throw Error('Choose a regular project file by its repository-relative path.');
  const hash = staged && job.workflow === 'current' && job.baseline !== job.sourceRevision ? `${job.baseline}^2` : job.baseline;
  if (!/^[a-f0-9]{40,64}(?:\^2)?$/.test(hash)) throw Error('The snapshot revision is unavailable.');
  const entry = await loop.git(job.repo, ['ls-tree', '-z', hash, '--', ':(literal)' + file]);
  const blob = /^100(?:644|755) blob ([a-f0-9]{40,64})\t/.exec(entry)?.[1];
  const backup = path.join(loop.root, 'task-snapshots', path.basename(job.snapshotBackup || job.id), file);
  const contents = blob ? await new Promise((resolve, reject) => loop.run('git', ['cat-file', 'blob', blob], {
    cwd: job.repo, encoding: 'buffer', windowsHide: true, timeout: 20000, maxBuffer: 64 * 1024 * 1024
  }, (error, output) => error ? reject(Error('Git could not read the saved file.')) : resolve(output))) : null;
  if (!contents && (staged || !job.snapshotSaved || !fs.existsSync(backup) || fs.realpathSync.native(backup) !== backup)) throw Error('This file is absent from the selected snapshot.');
  const destination = path.join(loop.root, 'task-recovery', job.id, randomUUID(), file);
  await fs.promises.mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
  if (contents) await fs.promises.writeFile(destination, contents, { flag: 'wx', mode: 0o600 });
  else await fs.promises.copyFile(backup, destination, fs.constants.COPYFILE_EXCL);
  return destination;
}

module.exports = { linkDependencies, fillWorktree, snapshotCheckout, publishScreenshot, recoverFile };
