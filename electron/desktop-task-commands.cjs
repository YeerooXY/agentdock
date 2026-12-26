'use strict';
const { verifyTask } = require('./task-verification.cjs');
const { closeFinished } = require('./task-management.cjs');

function desktopTaskCommands({ tasks, sessions, projects, dialog, getWindow, testMode, workbench }) {
  return {
    'execution.report': async payload => {
      if (!['task', 'review'].includes(payload?.kind)) throw new Error('Invalid report kind.');
      const history = payload.kind === 'task' ? tasks.executionHistory : workbench.delegation.executionHistory;
      return history.read(payload.kind, payload.id, payload);
    },
    'tasks.candidates': async payload => tasks.choices(payload?.implementer, payload || {}),
    'tasks.start': async payload => tasks.start({ ...payload, projectId: projects.forFolder(payload?.repo)?.id || null }),
    'tasks.planMessage': async payload => tasks.dispatcher.create({ ...payload, projectId: projects.forFolder(payload?.repo)?.id || null }),
    'tasks.approveMessage': async payload => tasks.dispatcher.approve(payload),
    'tasks.continueMessage': async payload => tasks.dispatcher.continue(payload),
    'tasks.acknowledge': async payload => tasks.acknowledge(payload?.id),
    'tasks.dismiss': async payload => {
      if (!tasks.dismiss(payload?.id)) throw Error('The task closure could not be saved.');
      return true;
    },
    'tasks.closeFinished': async () => {
      const { finished, waiting } = await closeFinished(tasks);
      if (!finished) throw Error(waiting ? 'These results are from the last seven days and still wait for you. Close them one by one.' : 'There are no finished tasks to close.');
      if (!testMode) {
        const stay = waiting ? ` ${waiting === 1 ? 'One result' : `${waiting} results`} from the last seven days still ${waiting === 1 ? 'waits' : 'wait'} for you and will stay.` : '';
        const { response } = await dialog.showMessageBox(getWindow(), { type: 'question', buttons: ['Keep them', 'Close tasks'], defaultId: 0, cancelId: 0, noLink: true,
          message: `Close ${finished === 1 ? '1 finished task' : `${finished} finished tasks`}?`, detail: `They leave this list. Their files and reports stay on this PC.${stay}` });
        if (response !== 1) return false;
      }
      return closeFinished(tasks, { confirm: true });
    },
    'tasks.approvePlan': async payload => tasks.approvePlan(payload),
    'tasks.resume': async payload => tasks.resume(payload?.id, undefined, { other: payload?.other === true }),
    'tasks.verify': async payload => {
      await verifyTask(tasks, payload?.id);
      return tasks.view(tasks.jobs.get(payload.id));
    },
    'tasks.stop': async payload => {
      const affected = sessions.list().filter(item => item.taskId === payload?.id && item.processAlive);
      if (affected.length && !testMode) {
        const reply = await dialog.showMessageBox(getWindow(), { type: 'question', buttons: ['Keep running', 'Stop workers'], defaultId: 0, cancelId: 0,
          message: 'Stop task workers?', detail: affected.map(item => item.name).join('\n') });
        if (reply.response !== 1) return false;
        const current = sessions.list().filter(item => item.taskId === payload?.id && item.processAlive);
        if (current.length !== affected.length || current.some(item => !affected.some(prior => prior.consoleKey === item.consoleKey && prior.launchId === item.launchId))) {
          throw new Error('The task workers changed. Review Stop again.');
        }
      }
      return tasks.stop(payload?.id);
    },
    'worker.submit': async payload => sessions.workerBridge.submit(payload),
    'worker.stop': async payload => sessions.workerBridge.stopDesktop(payload, { testMode,
      confirm: async item => (await dialog.showMessageBox(getWindow(), { type: 'question', buttons: ['Keep running', 'Stop worker'], defaultId: 0, cancelId: 0,
        message: `Stop worker for ${item.name}?`, detail: 'All work is kept.' })).response === 1 }),
    'tasks.accept': async payload => tasks.applyTask(payload?.id),
    'tasks.list': async () => { await tasks.refresh(); return tasks.snapshot(); }
  };
}

module.exports = { desktopTaskCommands };
