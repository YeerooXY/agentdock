'use strict';
// npm moves the files of a package aside while it installs another version: .name-hash beside the original.
// It deletes them at the end. When it is stopped in between, the package is gone and the old files are still there.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { moveFile } = require('./move-file.cjs');

// The same name as npm's own (@npmcli/arborist/lib/retire-path.js).
const aside = file => `.${path.basename(file)}-${crypto.createHash('sha1').update(file).digest('base64').replace(/[^a-zA-Z0-9]+/g, '').slice(0, 8)}`;
const list = folder => { try { return fs.readdirSync(folder); } catch { return []; } };

/** Puts the old files back in an npm folder. Returns how many there were. */
function putBack(prefix) {
  const modules = [path.join(prefix, 'node_modules'), path.join(prefix, 'lib', 'node_modules')];
  const folders = [prefix, path.join(prefix, 'bin'), ...modules.flatMap(folder => [folder, path.join(folder, '.bin'), ...list(folder).filter(name => name.startsWith('@')).map(name => path.join(folder, name))])];
  let count = 0;
  for (const folder of folders) for (const name of list(folder)) {
    const original = /^\.(.+)-[a-zA-Z0-9]{1,8}$/.exec(name)?.[1]; if (!original) continue;
    const file = path.join(folder, original);
    // npm can have used the real path of a linked folder.
    if (name !== aside(file) && name !== aside(path.join(fs.realpathSync(folder), original))) continue;
    fs.rmSync(file, { recursive: true, force: true });
    moveFile(path.join(folder, name), file); count++;
  }
  return count;
}

module.exports = { putBack, aside };
