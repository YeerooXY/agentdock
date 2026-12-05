import { normalizedColor, openProjectStatus, projectPalette, unusedProjectColor } from '../electron/project-palette.mjs';

export { projectPalette };

export function projectColor(project) {
  return normalizedColor(project?.color) || projectPalette[0][1];
}
export function projectDot(project) {
  return `<span class="project-color-dot" aria-hidden="true" style="--project-color:${projectColor(project)}"></span>`;
}

export function nextProjectColor(projects) {
  return unusedProjectColor(new Set(projects.filter(openProjectStatus).map(projectColor)));
}

export function markProjectSelect(select, project) {
  select.classList.toggle('project-color-select', !!project);
  select.style.setProperty('--project-color', project ? projectColor(project) : '');
}
