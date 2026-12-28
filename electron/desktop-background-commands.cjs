'use strict';
const fs = require('node:fs'), path = require('node:path');
const { NO_VALUE } = require('./command-result.cjs');
const { moveFileAsync } = require('./move-file.cjs');
const { normalizeOwnPicture } = require('./own-picture.mjs');

const MOST_BYTES = 24 * 1024 * 1024;

// The person's own background picture. The window sends a finished JPEG, which
// stays in the data folder; the settings only name it.
function desktopBackgroundCommands(h) {
  const { root, getSettings, persistSettings, publish } = h;
  const folder = path.join(root, 'backgrounds');
  // A file that stays behind does no harm. The next change tries again.
  async function clean(kept) {
    const files = await fs.promises.readdir(folder).catch(() => []);
    await Promise.all(files.filter(file => file !== kept).map(file => fs.promises.unlink(path.join(folder, file)).catch(() => {})));
  }
  return {
    'background.add': async payload => {
      const bytes = Buffer.from(payload?.bytes || []);
      const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8, file = `background-${Date.now()}.jpg`;
      const look = normalizeOwnPicture({ ...payload?.look, file });
      if (!jpeg || !look || bytes.length > MOST_BYTES) throw new Error('This picture could not be used. Choose another one.');
      await fs.promises.mkdir(folder, { recursive: true });
      const target = path.join(folder, file);
      await fs.promises.writeFile(`${target}.part`, bytes, { mode: 0o600 });
      await moveFileAsync(`${target}.part`, target);
      persistSettings({ ...getSettings(), background: 'own', ownPicture: look }); publish();
      await clean(file);
      return NO_VALUE;
    },
    'background.read': async () => {
      const look = normalizeOwnPicture(getSettings().ownPicture);
      try { return await fs.promises.readFile(path.join(folder, look.file)); }
      catch { throw new Error('Your picture could not be opened. Choose it again.'); }
    },
    'background.remove': async () => {
      persistSettings({ ...getSettings(), background: 'theme', ownPicture: null }); publish();
      await clean();
      return NO_VALUE;
    },
  };
}

module.exports = { desktopBackgroundCommands };
