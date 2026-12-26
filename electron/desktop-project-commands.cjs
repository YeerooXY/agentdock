'use strict';
const { NO_VALUE } = require('./command-result.cjs');

function desktopProjectCommands({ projects, sessions, shell, publish, workbench }) {
  return {
    'projects.knowledgeMode': async payload => { const project = projects.setKnowledgeMode(payload?.id, payload?.mode); publish(); return project; },
    'projects.save': async payload => { const project = projects.save(payload); publish(); return project; },
    'projects.opened': async payload => { projects.markOpened(payload?.id); return NO_VALUE; },
    'open.link': async payload => {
      let url; try { url = new URL(String(payload)); } catch { throw new Error('That link is not valid.'); }
      if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Only web links can be opened.');
      await shell.openExternal(url.href); return NO_VALUE;
    },
    'projects.folder': async payload => {
      const target = projects.folderPath(payload.id, payload.index ?? 0);
      const error = await shell.openPath(target); if (error) throw new Error('The project folder could not be opened.');
      return target;
    },
    'session.project': async payload => sessions.assignProject(payload?.id, payload?.projectId, { useProjectName: payload?.useProjectName }),
    'projects.remove': async payload => {
      projects.remove(payload); await workbench.documents.forget(payload);
      for (const item of sessions.items.values()) if (item.projectId === payload) item.projectId = null;
      sessions.emit('changed'); publish(); return NO_VALUE;
    }
  };
}

module.exports = { desktopProjectCommands };
