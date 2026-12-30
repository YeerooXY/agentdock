'use strict';
// What a run that goes on shows about itself: its last sign of life and the files it changed. Used by the picture checks.
const MINUTE = 60_000;
const oldPage = `import { loadRecipes } from './recipes.js';
import { showRecipe } from './recipe-page.js';

const list = document.querySelector('#recipes');

export function drawRecipe(recipe) {
  const row = document.createElement('li');
  row.dataset.id = recipe.id;
  row.textContent = recipe.name;
  row.addEventListener('click', () => showRecipe(recipe));
  return row;
}

export function season(date = new Date()) {
  const month = date.getMonth();
  if (month < 2 || month === 11) return 'winter';
  if (month < 5) return 'spring';
  if (month < 8) return 'summer';
  return 'autumn';
}

export function fitting(recipes, wanted = season()) {
  return recipes.filter(recipe => !recipe.season || recipe.season === wanted);
}

export async function drawList() {
  const recipes = await loadRecipes();
  list.replaceChildren(...recipes.map(drawRecipe));
}
`;
const newPage = oldPage.replace("import { showRecipe } from './recipe-page.js';\n", "import { showRecipe } from './recipe-page.js';\nimport { favourites, toggleFavourite } from './favourites.js';\n")
  .replace("  row.textContent = recipe.name;\n", "  const star = document.createElement('button');\n  star.type = 'button';\n  star.setAttribute('aria-pressed', String(favourites.has(recipe.id)));\n  star.setAttribute('aria-label', `Save ${recipe.name} as a favourite, so that it also shows on the page of favourites`);\n  star.addEventListener('click', event => { event.stopPropagation(); toggleFavourite(recipe.id); star.setAttribute('aria-pressed', String(favourites.has(recipe.id))); });\n  row.append(star, recipe.name);\n")
  .replace("list.replaceChildren(...recipes.map(drawRecipe));", "const own = recipes.filter(recipe => favourites.has(recipe.id));\n  list.replaceChildren(...[...own, ...recipes.filter(recipe => !own.includes(recipe))].map(drawRecipe));");
const store = `import { readFile, writeFile } from 'node:fs/promises';

const file = 'data/favourites.json';
export const favourites = new Set(JSON.parse(await readFile(file, 'utf8').catch(() => '[]')));

export async function toggleFavourite(id) {
  if (!favourites.delete(id)) favourites.add(id);
  await writeFile(file, JSON.stringify([...favourites]));
}
`;
const PLACES = [[2, 0, 3, 1], [9, 1, 10, 6], [28, 1, 34, 2]];
const picture = fill => `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24"><path d="m12 2 3 7 7 .6-5.400 4.700 1.700 7.200L12 17.600 5.700 21.500l1.700-7.200L2 9.600 9 9z" fill="${fill}"/></svg>`).toString('base64')}`;
const changed = [
  { file: 'src/favourites.js', kind: 'added', added: 9, removed: 0 }, { file: 'src/recipe-list.js', kind: 'changed', added: 9, removed: 2 }, { file: 'src/pages/favourites-page.js', was: 'src/pages/saved.js', kind: 'renamed', added: 14, removed: 6 },
  { file: 'tests/favourites.test.js', kind: 'added', added: 412, removed: 0 }, { file: 'public/star.svg', kind: 'changed', binary: true }, { file: '.env', kind: 'changed', why: 'private' }, { file: 'data/recipes-of-the-last-ten-years.csv', kind: 'changed', why: 'large' },
  { file: 'package.json', kind: 'changed', added: 2, removed: 1 }, { file: 'docs/how-favourites-are-kept-and-why-they-survive-a-restart.md', kind: 'added', added: 38, removed: 0 }, { file: 'src/old/bookmark.js', kind: 'removed', added: 0, removed: 57 }, { file: 'examples/kitchen/', kind: 'removed', why: 'folder' }
];
const files = changed.map((item, index) => ({ ...item, stamp: `s${index}` })), total = { files: files.length, added: 484, removed: 66 };
const rounds = now => [{ round: 4, from: now - 9 * MINUTE, until: null }, { round: 3, from: now - 27 * MINUTE, until: now - 9 * MINUTE }, { round: 2, from: now - 48 * MINUTE, until: now - 27 * MINUTE }, { round: 1, from: now - 72 * MINUTE, until: now - 48 * MINUTE }];

/** The words of a run at this moment: at work, silent, paused, or without its model. */
function runNow(goal, look, now = Date.now()) {
  const base = { ...goal, stopAt: now + 168 * MINUTE, changes: total }, step = (name, summary, minutes) => ({ name, summary, since: now - minutes * MINUTE });
  if (look === 'quiet') return { ...base, state: 'working', pulse: { at: now - 17 * MINUTE, quiet: true, step: step('Bash', 'npm test -- favourites', 17) }, stuck: { at: now - 40 * MINUTE, times: 1 } };
  if (look === 'paused') return { ...base, state: 'paused', reason: 'The agent got stuck twice in a row, also after Paddock had sent the task again.', stopAt: null, left: 131 * MINUTE, endedAt: now - 48 * MINUTE, stuck: { at: now - 48 * MINUTE, times: 3 }, pulse: undefined };
  if (look === 'away') return { ...base, state: 'waiting', reason: 'The model on this PC does not answer. The work goes on by itself once it does.', waitUntil: null, endedAt: now - 4 * MINUTE, pulse: undefined };
  if (look === 'asks') return { ...base, state: 'working', pulse: { at: now - 6 * MINUTE, asks: true }, stopAt: null, minutes: 0 };
  if (look === 'fresh') return { ...base, state: 'working', startedAt: now - 3 * MINUTE, round: 1, changes: { files: 0, added: 0, removed: 0 }, pulse: { at: now - 20_000, step: step('Thinking', '', 0) } };
  if (look === 'reads') return { ...base, pulse: { at: now - 5000, model: { state: 'reading', read: 34210, total: 80400 } } };
  return { ...base, pulse: { at: now - 3 * MINUTE, step: step('Bash', 'npm test -- favourites', 3) } };
}
const runCommands = {
  'workbench.goals.time': (state, { minutes }) => { const [goal] = state.workbench.goals; goal.minutes = minutes; if (!goal.startedAt) return; if (goal.state === 'paused') goal.left = minutes ? minutes * MINUTE : null; else goal.stopAt = minutes ? Date.now() + minutes * MINUTE : null; },
  'workbench.goals.files': (state, { round = null }) => {
    const [goal] = state.workbench.goals, list = goal.changes?.files ? round === 1 ? files.slice(0, 1) : round === 2 ? [] : files : [];
    return { round, rounds: rounds(Date.now()).filter(item => item.round <= goal.round), files: list, more: 0, total: goal.changes, shared: goal.state === 'working' && !!goal.changes?.files };
  },
  'workbench.goals.file': (_state, { file }) => {
    const item = files.find(entry => entry.file === file); if (!item) throw Error('This file is the same again.');
    if (item.why) return item; if (item.file.endsWith('.svg')) return { ...item, picture: true, before: picture('#8b87a0'), after: picture('#ffd166') };
    const count = text => text.split('\n').length - 1, long = item.added > 100 ? store.repeat(46) : store, old = store.repeat(6);
    if (item.kind === 'added') return { ...item, before: '', after: long, places: [[0, 0, 1, count(long)]] }; if (item.kind === 'removed') return { ...item, before: old, after: '', places: [[1, count(old), 0, 0]] };
    // The places are what `git diff -U0` says about these two texts.
    return item.file === 'src/recipe-list.js' ? { ...item, before: oldPage, after: newPage, places: PLACES } : { ...item, before: '{\n  "name": "recipes",\n  "version": "1.4.0"\n}\n', after: '{\n  "name": "recipes",\n  "version": "1.5.0",\n  "type": "module"\n}\n', places: [[3, 1, 3, 2]] };
  }
};
module.exports = { runNow, runCommands };
