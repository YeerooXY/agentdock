'use strict';
// Finds tools for an agent that describes what it wants to do. Its words are often not the tool's own.

const FILLER = new Set('a an and another are as at be by can do does for from how i in into is it its me my of on or our please so some that the then this to use using want we what when where which with you your'.split(' '));

const wordsOf = text => String(text || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
const stem = word => word.length > 4 ? word.replace(/(?:ies|ing|ion|ed|es|er|s|e|y)$/, '') : word;
/** "images" and "image", "recovery" and "recover". */
const related = (a, b) => a.length < b.length ? a.length > 3 && b.startsWith(a) : b.length > 3 && a.startsWith(b);
const read = text => { const words = new Set(wordsOf(text)); return { words, stems: [...new Set([...words].map(stem))] }; };
const best = (part, word, exact, near) => part.words.has(word.text) ? exact : part.stems.some(other => related(other, word.stem)) ? near : 0;
const asked = text => ({ text, stem: stem(text) });

// Words that mean the same in a search. The word itself counts more.
const SAME = [
  'restore recover undo revert rollback', 'show share send upload attach display', 'picture image photo screenshot mockup',
  'create make generate add new', 'delete remove clear', 'open start launch run', 'stop cancel interrupt abort end',
  'change edit update modify set', 'check verify test review inspect', 'agent worker subagent', 'limit quota usage allowance',
  'key secret password token credential', 'website page site browser', 'enlarge upscale sharpen', 'mesh model 3d', 'docs documentation manual', 'user owner person',
].map(group => group.split(' ').map(asked));

/** How well one word of a search fits a tool. Its name says more than its description. */
const literal = (tool, word) => best(tool.name, word, 10, 8) || (tool.nameText.includes(word.text) ? 6 : 0) || best(tool.about, word, 4, 3) || (tool.text.includes(word.text) ? 2 : 0);
const similar = (tool, word) => Math.max(0, ...word.same.map(other => best(tool.name, other, 5, 4) || best(tool.about, other, 1.5, 1)));

/** The items that fit a search, best first. `partial` says that none of them has every word. `textOf` gives name and description. */
function searchTools(items, query, textOf = item => item) {
  const all = wordsOf(query), useful = all.filter(word => !FILLER.has(word));
  const words = [...new Set(useful.length ? useful : all)].map(asked);
  for (const word of words) word.same = SAME.find(group => group.some(other => other.text === word.text || related(other.stem, word.stem))) || [];
  const rows = items.map(item => {
    const { name = '', description = '' } = textOf(item);
    const tool = { name: read(name), nameText: name.toLowerCase(), about: read(description), text: `${name} ${description}`.toLowerCase() };
    const own = words.map(word => literal(tool, word));
    return { item, scores: words.map((word, i) => Math.max(own[i], similar(tool, word))), literal: own.every(Boolean) };
  });
  // A word that few tools have says more than one that nearly all have.
  const weight = words.map((_, i) => Math.log(1 + rows.length / (1 + rows.filter(row => row.scores[i]).length)));
  for (const row of rows) row.total = row.scores.reduce((sum, score, i) => sum + score * weight[i], 0);
  const ranked = rows.filter(row => row.total > 0).sort((a, b) => b.total - a.total), complete = ranked.filter(row => row.scores.every(Boolean));
  const kept = complete.length ? complete : ranked;
  return { found: kept.filter(row => row.literal || row.total >= kept[0].total / 2).map(row => row.item), partial: !complete.length && kept.length > 0 };
}

/** The first line of a description, ending at a sentence or a whole word. */
function shortDescription(value, limit) {
  const line = String(value || '').split(/\r?\n/)[0].trim();
  if (line.length <= limit) return line;
  const prefix = line.slice(0, limit);
  const sentences = [...line.matchAll(/[.!?](?=\s|$)/g)];
  const ending = sentences.filter(match => match.index < limit).at(-1) || sentences.find(match => match.index < 300);
  if (ending) return line.slice(0, ending.index + 1);
  return prefix.slice(0, Math.max(0, prefix.lastIndexOf(' ')) || limit - 1).trimEnd() + '…';
}
module.exports = { searchTools, shortDescription };
