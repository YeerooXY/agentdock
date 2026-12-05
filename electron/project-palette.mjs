export const projectPalette = [
  ['Sky blue', '#89b4ff'], ['Pink', '#f19cda'], ['Mint', '#8bd6b0'],
  ['Amber', '#f0bf78'], ['Lavender', '#b8a0f5'], ['Aqua', '#7ed6d0'],
  ['Coral red', '#ed696b'], ['Lime', '#acd65b'], ['Cobalt', '#5375d8'],
  ['Magenta', '#bf53a1'], ['Teal', '#349787'], ['Orange', '#dc803c'],
  ['Gold', '#ebd55c'], ['Slate', '#8b94a7'], ['Violet', '#8958c9'], ['Rose', '#c94e78'],
];

export function normalizedColor(color) {
  return typeof color === 'string' && /^#[\da-f]{6}$/i.test(color) ? color.toLowerCase() : undefined;
}

export const openProjectStatus = project => ['active', 'planning'].includes(project.status || 'active');

export function unusedProjectColor(used) {
  const unused = projectPalette.find(([, color]) => !used.has(color));
  if (unused) return unused[1];
  // Walk the RGB space when every swatch is taken. An odd step visits every color.
  let value = 0x6daa3e;
  while (used.size < 0x1000000) {
    const color = `#${value.toString(16).padStart(6, '0')}`;
    if (!used.has(color)) return color;
    value = (value + 0x9e3779) & 0xffffff;
  }
  return projectPalette[0][1];
}

export function compareProjects(a, b) {
  return Number(a.status === 'archived') - Number(b.status === 'archived') ||
    (b.lastOpenedAt ?? b.updatedAt ?? b.createdAt ?? 0) - (a.lastOpenedAt ?? a.updatedAt ?? a.createdAt ?? 0);
}
