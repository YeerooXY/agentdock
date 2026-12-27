'use strict';
const mobileProjects = require('./mobile-projects.cjs');
const workspace = require('./mobile-project-workspace.cjs');
const { settingsSummary } = require('./mobile-settings.cjs');
const { resumableImageJob } = require('./mobile-images.cjs');
const { turnPage } = require('./mobile-usage.cjs');
const { closeFinished } = require('./task-management.cjs');

const previewsOff = 'Previews on the phone are off. Turn them on under Settings, Devices on your PC.';

// Read models, project/result content and account-level phone actions. These
// handlers never receive desktop administration services or vault credentials.
function mobileContentCommands(h) {
  return {
    'state': async () => h.publicState(),
    'device.rename': async (client, payload) => h.renameDevice(client, payload.name),
    'devices.list': async client => h.devices(client),
    'devices.remove': async (client, payload) => h.removeDevice(client, payload.device),
    'projects.list': async () => mobileProjects.readProjects(h.sessions),
    'projects.detail': async (_client, payload) => {
      const value = mobileProjects.readProjects(h.sessions, payload.id, true);
      if (payload.opened === true) h.sessions.projects.markOpened?.(payload.id);
      return h.knowledge ? { ...value, workspace: true, knowledge: { mode: h.knowledge.enabled(payload.id) ? h.knowledge.automatic(payload.id) ? 'automatic' : 'read' : 'off', ...(h.knowledge.enabled(payload.id) && typeof h.knowledge.state === 'function' ? { application: h.knowledge.state(payload.id) } : {}), items: [], status: 'idle' } } : value;
    },
    'projects.look': async (_client, payload) => {
      mobileProjects.readProjects(h.sessions, payload.id, true);
      if (typeof h.sessions.projects.look !== 'function') throw new Error('Update Paddock on your PC to change project pictures.');
      h.sessions.projects.look(payload.id, { picture: payload.picture, banner: payload.banner }); return true;
    },
    'projects.star': async (_client, payload) => {
      mobileProjects.readProjects(h.sessions, payload.id, true);
      if (typeof h.sessions.projects.star !== 'function') throw new Error('Update Paddock on your PC to keep favourites.');
      h.sessions.projects.star(payload.id, payload.starred); return true;
    },
    ...workspace.documentCommands(h),
    'projects.knowledge': async (_client, payload) => workspace.knowledge(h, payload.id, payload),
    'projects.knowledge.read': async (_client, payload) => { workspace.project(h, payload.id); if (!h.knowledge?.enabled(payload.id)) throw Error('Documentation is off for this project.'); return h.knowledge.read(payload.id, { ids: payload.ids, revision: payload.revision, maxBytes: 64000 }); },
    'prompts.save': async (_client, payload) => {
      const prompts = h.prompts();
      if (!prompts) throw new Error('Update Paddock on your PC to manage prompts.');
      const scope = payload.scope === undefined ? (payload.projectId == null ? 'global' : 'project') : payload.scope;
      if (!['global', 'project'].includes(scope) || (scope === 'global' && payload.projectId != null)) throw new Error('Choose This PC or a project for the prompt.');
      const projectId = scope === 'project' ? payload.projectId : null;
      const project = typeof projectId === 'string' && /^[\w-]{1,64}$/.test(projectId) ? h.sessions.projects?.get(projectId) : null;
      if (scope === 'project' && (!project || project.status === 'archived')) throw new Error('Choose an existing project on this PC.');
      return prompts.save({ name: payload.name, text: payload.text, projectId });
    },
    'prompts.remove': async (_client, payload) => {
      const prompts = h.prompts();
      if (!prompts) throw new Error('Update Paddock on your PC to manage prompts.');
      prompts.remove(payload.id); return true;
    },
    'settings.summary': async () => {
      const getSettings = h.settings();
      if (!getSettings) throw new Error('PC settings are unavailable. Update Paddock on your PC.');
      return settingsSummary({ ...getSettings(), capabilities: h.toolsStatus() ? ['tools.status'] : [] });
    },
    'code.list': (client, payload) => codeRead(h, 'code.list', client, payload),
    'code.read': (client, payload) => codeRead(h, 'code.read', client, payload),
    'image.resume': async (_client, payload) => {
      const concepts = h.concepts;
      if (!concepts) throw new Error('Image jobs are unavailable.');
      if (typeof payload.id !== 'string' || !/^[a-f0-9-]{36}$/.test(payload.id) || Object.keys(payload).some(key => key !== 'id')) throw new Error('Invalid image job.');
      const job = concepts.items.find(x => x.id === payload.id);
      if (!resumableImageJob(job)) throw new Error('This image job cannot be resumed.');
      concepts.resume(job.id); return true;
    },
    'images.preview': async (_client, payload) => {
      if (typeof payload.id !== 'string' || !/^[a-f0-9-]{36}$/.test(payload.id)) throw new Error('Choose a result.');
      if (payload.thumbnail !== undefined && typeof payload.thumbnail !== 'boolean') throw new Error('Invalid thumbnail option.');
      if (!h.chatPreviews() && h.results.items?.some(item => item.id === payload.id && item.kind === 'preview')) throw new Error(previewsOff);
      const value = await h.results.preview(payload.id, payload.thumbnail !== false, payload.entry, false, 3 * 1024 * 1024 - 64);
      if (JSON.stringify(value).length > 3 * 1024 * 1024) throw new Error('This preview is too large. Open it on your PC.');
      return value;
    },
    'previews.choose': async (_client, payload) => {
      if (typeof payload.id !== 'string' || !(payload.item === null || Number.isInteger(payload.item))) throw new Error('Choose one of the shown items.');
      if (payload.note !== undefined && typeof payload.note !== 'string') throw new Error('Enter your note as text.');
      if (!h.chatPreviews()) throw new Error(previewsOff);
      return h.chatPreviews().choose({ id: payload.id, item: payload.item, note: payload.note });
    },
    'previews.close': async (_client, payload) => {
      if (!h.chatPreviews()) throw new Error(previewsOff);
      h.chatPreviews().close({ id: payload.id }); return true;
    },
    'tasks.seen': async (_client, payload) => {
      const tasks = h.tasks();
      if (!tasks) throw new Error('Tasks are unavailable on this PC.');
      if (typeof payload.id !== 'string' || !tasks.jobs?.has(payload.id)) throw new Error('Task not found.');
      tasks.acknowledge(payload.id); return true;
    },
    'tasks.close': async (_client, payload) => {
      const tasks = h.tasks();
      if (!tasks) throw new Error('Tasks are unavailable on this PC.');
      if (typeof payload.id !== 'string' || !tasks.jobs?.has(payload.id)) throw new Error('Task not found.');
      const reason = typeof payload.reason === 'string' ? payload.reason.trim() : '';
      if (!reason || reason.length > 300) throw new Error('Enter a reason up to 300 characters.');
      return tasks.dismiss(payload.id, { reason, by: 'owner' });
    },
    // The phone shows the numbers and asks before it confirms.
    'tasks.closeFinished': async (_client, payload) => {
      const tasks = h.tasks();
      if (!tasks) throw new Error('Tasks are unavailable on this PC.');
      return closeFinished(tasks, { confirm: payload.confirm === true });
    },
    // The phone asks for confirmation first. Work done so far is kept.
    'tasks.stop': async (_client, payload) => {
      const tasks = h.tasks();
      if (!tasks) throw new Error('Tasks are unavailable on this PC.');
      if (payload.confirm !== true) throw new Error('Confirm stopping the task first.');
      const job = typeof payload.id === 'string' ? tasks.jobs?.get(payload.id) : null;
      if (!job || job.finishedAt) throw new Error('This task is no longer running.');
      await tasks.stop(payload.id); return true;
    },
    // Plan mode from the phone: the selected console's folder and account plan the message, like
    // the desktop Plan mode field. Planning runs on; the task appears in Tasks as it progresses.
    'tasks.plan': async (client, payload) => {
      const tasks = h.tasks();
      if (!tasks?.dispatcher) throw new Error('Plan mode is unavailable on this PC.');
      if (typeof payload.consoleId !== 'string' || client.selected !== payload.consoleId) throw new Error('Select an open console first.');
      const session = h.sessions.items.get(payload.consoleId);
      if (!session?.cwd || !session.alive || session.dismissed || session.remote || session.remoteHostId) throw new Error('Plan mode needs an open local console.');
      if (typeof payload.text !== 'string' || !payload.text.trim() || payload.text.length > 16000) throw new Error('Enter what you want planned, up to 16,000 characters.');
      const launchId = session.launchId;
      const images = await h.attachments.forPlan(client, session, payload.text);
      if (!h.authorized(client) || client.selected !== session.id || h.sessions.items.get(session.id) !== session ||
          !session.alive || session.dismissed || session.launchId !== launchId) throw new Error('Connection or console changed.');
      let onStarted;
      const started = new Promise(resolve => { onStarted = resolve; });
      const planning = tasks.dispatcher.create({ text: payload.text, repo: session.cwd, executionMode: 'serial',
        ...(session.accountId ? { accountId: session.accountId } : {}), ...(session.projectId ? { projectId: session.projectId } : {}),
        ...(images.length ? { images } : {}) }, { onStarted });
      return { id: await Promise.race([started, planning.then(job => job.id)]) };
    },
    'tasks.approve': async (_client, payload) => {
      const tasks = h.tasks();
      if (!tasks) throw new Error('Tasks are unavailable on this PC.');
      const job = typeof payload.id === 'string' ? tasks.jobs?.get(payload.id) : null;
      if (!job || job.state !== 'plan-ready') throw new Error('This plan is no longer waiting for approval.');
      if (job.kind === 'owner-message') await tasks.dispatcher.approve({ id: payload.id });
      else await tasks.approvePlan({ id: payload.id });
      return true;
    },
    // A plan that waits at a task goes on the way the owner chooses.
    'tasks.continue': async (_client, payload) => {
      const tasks = h.tasks();
      if (!tasks?.dispatcher) throw new Error('Tasks are unavailable on this PC.');
      await tasks.dispatcher.continue({ id: payload.id, how: payload.how });
      return true;
    },
    'usage.turns': async (_client, payload) => {
      const getUsageTurns = h.usageTurns();
      if (typeof getUsageTurns !== 'function') throw new Error('Turn usage is unavailable on this host.');
      return turnPage(await getUsageTurns(), h.sessions.projects?.list?.() || [], payload);
    },
    'usage': async (_client, payload) => {
      if (payload.refresh === true) h.refreshUsage()?.().catch(() => {});
      return h.usage();
    },
    'alerts.mode': async (client, payload) => {
      if (typeof payload.direct !== 'boolean') throw new Error('Choose a notification mode.');
      client.device.directAlerts = payload.direct; h.persist(); return true;
    },
    'ping': async () => true
  };
}

async function codeRead(h, method, client, payload) {
  const session = h.sessions.items.get(payload.consoleId);
  if (client.selected !== payload.consoleId) throw new Error('Select an open console first.');
  if (client.codeRequest) throw new Error('Wait for the code request.');
  client.codeRequest = true;
  try {
    const roots = JSON.stringify(h.code.roots(session));
    const value = await h.code.call(method, session, payload.path);
    if (!h.authorized(client) || client.selected !== payload.consoleId || h.sessions.items.get(payload.consoleId) !== session || session.dismissed || JSON.stringify(h.code.roots(session)) !== roots) throw new Error('Console or connection changed. Reopen Code.');
    return value;
  } finally { client.codeRequest = false; }
}

module.exports = { mobileContentCommands };
