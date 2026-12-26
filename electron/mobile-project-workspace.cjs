'use strict';
const fs = require('node:fs');

// The phone keeps no more of a PDF in one answer. A documentation without pictures is far smaller.
const PDF_LIMIT = 2 * 1024 * 1024;

function project(h, id) {
  const value = typeof id === 'string' && h.sessions.projects?.get(id);
  if (!value || value.status === 'archived') throw Error('Project not found or archived.');
  return value;
}
/** The list older phone apps show. Newer ones read the documentation. */
function knowledge(h, id, options = {}) {
  project(h, id);
  if (!h.knowledge?.enabled(id)) return { mode: 'off', items: [] };
  return { ...h.knowledge.directory(id, { limit: 20, ...(options.cursor ? { cursor: options.cursor } : {}) }), ...(typeof h.knowledge.state === 'function' ? { application: h.knowledge.state(id) } : {}), mode: h.knowledge.automatic(id) ? 'automatic' : 'read' };
}

/** A project's documentation on the phone: the text and states of the PC's page, and the PDF as data. */
function documentCommands(h) {
  const documents = id => {
    project(h, id);
    if (!h.documents) throw Error('Update Paddock on your PC to read documentation here.');
    return h.documents;
  };
  return {
    'projects.document': async (_client, { id }) => documents(id).state(id),
    'projects.document.read': async (_client, { id, part }) => documents(id).read(id, part),
    'projects.document.pdf': async (_client, { id, ids, files }) => {
      const { file, name } = await documents(id).pdf(id, { ids, files });
      if (fs.statSync(file).size > PDF_LIMIT) throw Error('This PDF is too large for the phone. Share fewer parts, or open it on your PC.');
      return { name, data: (await fs.promises.readFile(file)).toString('base64') };
    },
    'projects.document.write': async (_client, { id, accountId, folderIndex = 0, wish, update }) =>
      documents(id).write(id, { accountId, folderIndex, wish, update: update === true }),
    'projects.document.stop': async (_client, { id }) => { await documents(id).stop(id); return true; }
  };
}
module.exports = { project, knowledge, documentCommands };
