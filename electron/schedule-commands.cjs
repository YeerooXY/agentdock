'use strict';
// What a person can do with schedules, on the PC and on the phone.
const path = require('node:path');

const METHODS = { 'schedules.put': 'put', 'schedules.turn': 'turn', 'schedules.remove': 'remove', 'schedules.run': 'runNow', 'schedules.cancel': 'cancel', 'schedules.open': 'open' };
function scheduleCommands(getSchedules, prepare = payload => payload) {
  return Object.fromEntries(Object.entries(METHODS).map(([method, action]) => [method, async payload => {
    const schedules = getSchedules();
    if (!schedules) throw new Error('Schedules are unavailable on this PC.');
    if (payload === null || typeof payload !== 'object') throw new Error('Choose a schedule first.');
    return await schedules[action](action === 'put' ? prepare(payload, schedules) : payload) ?? true;
  }]));
}
/** A phone chooses among saved projects, or takes the folder in which its consoles open. It names no path and has no say in the rights. */
function fromPhone({ launch, ...payload }, schedules, defaultFolder) {
  if (!launch) return payload;
  const { provider, accountId, model, effort, projectId, folderIndex = 0 } = launch, project = projectId ? schedules.getSessions().projects?.get(projectId) : null;
  if (projectId && (!project?.folders[folderIndex] || project.status === 'archived')) throw new Error('Choose a project.');
  const place = project ? { projectId, cwd: folderIndex ? project.folders[folderIndex].path : null } : projectId === undefined ? {} : { projectId: null, cwd: defaultFolder() };
  return { ...payload, launch: Object.fromEntries(Object.entries({ provider, accountId, model, effort, ...place }).filter(([, value]) => value !== undefined)) };
}
function mobileSchedules(getSchedules, getDefaults = () => ({})) {
  const commands = scheduleCommands(() => getSchedules?.(), (payload, schedules) => fromPhone(payload, schedules, () => getDefaults().cwd || ''));
  return { ...Object.fromEntries(Object.entries(commands).map(([method, run]) => [method, (_client, payload) => run(payload)])),
    // The console itself comes with the state, without what a phone does not get.
    'schedules.open': async (_client, payload) => ({ id: (await commands['schedules.open'](payload)).id }) };
}
/** The list without paths of this PC: a folder outside of a project is named by its last part. */
const phoneSchedules = schedules => (schedules?.list() || []).map(({ launch: { cwd, ...launch }, ...item }) => ({ ...item, launch: { ...launch, folder: !launch.projectId && cwd ? path.basename(cwd) : '' } }));
module.exports = { scheduleCommands, mobileSchedules, phoneSchedules };
