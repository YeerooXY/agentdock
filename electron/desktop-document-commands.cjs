'use strict';
const fs = require('node:fs'), path = require('node:path');

/** The documentation of a project on its page. The owner opens the PDF or saves a copy; nothing is sent anywhere. */
function desktopDocumentCommands({ app, dialog, shell, getWindow, workbench }) {
  const documents = workbench.documents;
  return {
    'documents.state': async payload => documents.state(payload?.id),
    'documents.read': async payload => documents.read(payload?.id, payload?.part),
    'documents.write': async payload => documents.write(payload?.id, payload || {}),
    'documents.stop': async payload => documents.stop(payload?.id),
    'documents.remove': async payload => documents.remove(payload?.id),
    'documents.open': async payload => {
      const { file, name } = await documents.pdf(payload?.id, { ids: payload?.ids });
      if (await shell.openPath(file)) throw new Error('No app on this PC opens PDF files. Save a copy and open it in a browser.');
      return { name };
    },
    'documents.save': async payload => {
      const tex = payload?.format === 'tex', options = { ids: payload?.ids, files: payload?.files };
      const made = tex ? await documents.source(payload?.id, options) : await documents.pdf(payload?.id, options);
      const target = await dialog.showSaveDialog(getWindow(), { title: 'Save a copy', defaultPath: path.join(app.getPath('documents'), made.name),
        filters: [tex ? { name: 'LaTeX', extensions: ['tex'] } : { name: 'PDF', extensions: ['pdf'] }] });
      if (target.canceled || !target.filePath) return null;
      if (tex) await fs.promises.writeFile(target.filePath, made.text); else await fs.promises.copyFile(made.file, target.filePath);
      return { name: path.basename(target.filePath) };
    }
  };
}
module.exports = { desktopDocumentCommands };
