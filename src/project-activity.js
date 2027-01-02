import { projectResolver } from './project-identity.js';

const runningStates = new Set(['planning', 'reviewing-plan', 'building', 'implementing', 'checking', 'reviewing']);
const attentionStates = new Set(['needs-you', 'needs-verification', 'plan-ready', 'interrupted', 'failed']);
// electron/task-loop.cjs records this error when Paddock closes during a task.
const closedByApp = item => item.state === 'interrupted' && /^Paddock closed before this task finished/.test(item.error || '');
const taskTime = item => item.startedAt || item.finishedAt || 0;

// A task needs attention while it still matters: closing Paddock is not a task
// problem, and a newer task in the same project replaces an older outcome.
// A plan waiting for approval always counts.
function needsAttention(item, newest) {
  if (item.automaticResolution && !item.decisionRequired && item.state !== 'needs-verification') return false;
  if (!attentionStates.has(item.state) || closedByApp(item) || item.acknowledgedAt || item.dismissedAt || item.supersededBy) return false;
  return ['plan-ready', 'needs-verification'].includes(item.state) || taskTime(item) >= newest;
}

export const attentionLabel = count => `${count} ${count === 1 ? 'needs' : 'need'} you`;

/** Running and waiting tasks across every project, with or without a saved project. */
export function taskCounts(state) {
  const tasks = (state.tasks || []).filter(item => !item.parentId), owner = projectResolver(state.projects || []), newest = new Map();
  for (const item of tasks) newest.set(owner(item), Math.max(newest.get(owner(item)) || 0, taskTime(item)));
  return { running: tasks.filter(item => runningStates.has(item.state)).length, attention: tasks.filter(item => needsAttention(item, newest.get(owner(item)))).length };
}

/** Runs of schedules that are at work, and the questions and suggestions that wait for the person. */
export function scheduleCounts(state) {
  const all = state.workbench?.schedules || [], among = states => all.filter(item => states.includes(item.runs[0]?.state)).length;
  return { running: among(['starting', 'working']), attention: among(['asking']) + all.filter(item => item.proposed).length };
}

// Folder matching uses the most specific registered project; explicit bindings win.
export function projectActivity(state) {
  const projects = state.projects || [];
  const owner = projectResolver(projects);
  const activity = new Map(projects.map(p => [p.id, { running: 0, attention: 0, consoles: 0, lastActiveAt: p.lastActiveAt || 0 }]));
  for (const item of state.sessions || []) {
    const current = activity.get(owner(item));
    if (current && item.alive && !item.kind && !item.taskId) current.consoles++;
  }
  const tasks = (state.tasks || []).map(item => [item, owner(item)]).filter(([, id]) => activity.has(id));
  const newest = new Map();
  for (const [item, id] of tasks) newest.set(id, Math.max(newest.get(id) || 0, taskTime(item)));
  for (const [item, id] of tasks) {
    const current = activity.get(id);
    if (runningStates.has(item.state)) current.running++;
    if (needsAttention(item, newest.get(id))) current.attention++;
    current.lastActiveAt = Math.max(current.lastActiveAt, item.updatedAt || item.finishedAt || item.startedAt || 0);
  }
  return activity;
}
