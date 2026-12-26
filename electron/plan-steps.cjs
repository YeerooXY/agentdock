'use strict';
// Plans that a small model can carry out. Such a model sees one part of the plan
// and nothing else. The planner therefore reads the code first and writes down
// the files and the steps, and Paddock measures the files before a part goes to
// the model on this PC.
const fs = require('node:fs/promises'), path = require('node:path');
const { contextLabel } = require('./local-models.cjs');
const { defaults, routingPool } = require('./task-routing.cjs');
const { validGlob } = require('./task-ownership.cjs');

// auto: while the model on this PC is ready to take tasks.
const MODES = ['auto', 'always', 'never'];
const normalizePlanSteps = value => MODES.includes(value) ? value : 'auto';

// OpenCode's tool descriptions (about 15K tokens), the answer and the task itself
// stay free. A file is read once and often written once, so half of the rest is
// for files. Small models lose details in a long text: a big context is not filled.
const RESERVED = 34000, MOST = 40000, BYTES_PER_TOKEN = 3.5;
const roomFor = context => Math.round(Math.max(0, Math.min(MOST, (context - RESERVED) / 2)) * BYTES_PER_TOKEN);
const sizeText = bytes => `${Math.max(1, Math.round(bytes / 1024))} KB`;
const isPattern = name => /[*?{]/.test(name);

/** Whether plans are written in steps now, and the model on this PC that takes parts of them. */
function planStyle(loop) {
  const settings = loop.getSettings(), mode = normalizePlanSteps(settings.planSteps), routing = settings.routing || defaults, candidates = loop.candidates(), now = loop.now();
  const found = candidates.find(item => item.local && item.readiness === 'ready' && item.available === true);
  const sizes = found ? ['small', 'medium', 'large'].filter(size => routingPool(size, candidates, routing, now).some(entry => entry.accountId === found.id)) : [];
  const local = sizes.length ? { id: found.id, name: found.label, context: found.context || 262144, sizes } : null;
  return { steps: mode === 'always' || mode === 'auto' && !!local, local, room: roomFor(local ? local.context : Infinity) };
}

/** What a planner needs to know about the models that carry out its small items. */
function stepRules({ local, room }, { checks = '', rated = false } = {}) {
  return [
    `${local ? `${local.name}, a model with ${contextLabel(local.context)} of context,` : 'A small model'} carries out the small items. It sees its own item and the contracts, nothing else of this request. Read the repository before you answer, so that every file, function and name in the plan is real.`,
    `A small item is one change in at most 3 files. "owns" names these files exactly, without patterns. "read" lists up to 6 existing files to read first, the closest existing example on top. The files in owns and read have at most ${sizeText(room)} together. "steps" has 2 to 8 short instructions; each names the file, the function or selector, and the exact names, values and texts to use. "criteria" lists results that can be checked without judgement.`,
    `Decide names, data shapes and texts that several items share, and write them into contracts word for word. An item that creates something comes before the items that use it, and they depend on it. Every item leaves the project working${checks ? `, because \`${checks}\` runs after each one` : ''}.`,
    `Give an item ${rated ? 'a difficulty or complexity of 3 or more' : 'the size medium or large'} when it needs judgement across many files or does not fit these limits. Do not force it into small steps.`
  ].join('\n');
}
const repairPrompt = (prompt, answer, problems) => `${prompt}\n\nYour previous answer:\n${String(answer).slice(0, 60000)}\n\nCorrect these problems and return the whole plan again:\n${problems.map(problem => `- ${problem}`).join('\n')}`;

/** Files to read and steps for one part, as a planner or an agent wrote them. */
function partErrors({ read, steps } = {}) {
  const errors = [];
  if (read !== undefined && (!Array.isArray(read) || read.length > 10 || read.some(file => !validGlob(file) || isPattern(file)))) errors.push('read must list up to 10 exact files in this repository.');
  if (steps !== undefined && (!Array.isArray(steps) || steps.length > 12 || steps.some(step => typeof step !== 'string' || !step.trim() || step.length > 800 || step.includes('\0')))) errors.push('steps must list up to 12 instructions of up to 800 characters.');
  return errors;
}
/** The same two lists, cleaned, or nothing. */
const partFields = ({ read, steps } = {}) => ({ ...(read?.length ? { read: [...new Set(read)] } : {}), ...(steps?.length ? { steps: steps.map(step => step.trim()) } : {}) });
/** How a worker reads them. */
function partBrief({ read = [], steps = [] } = {}) {
  return [
    read.length ? `Read these files first:\n${read.join('\n')}` : '',
    steps.length ? `Do these steps in order:\n${steps.map((step, index) => `${index + 1}. ${step}`).join('\n')}` : ''
  ].filter(Boolean).join('\n\n');
}

/** Bytes of the files a part names. A file that an item creates may not exist yet. */
async function measurePart(folder, { owns = [], read = [] }, created = new Set()) {
  const found = { bytes: 0, missing: [], open: [] };
  for (const name of new Set([...owns, ...read])) {
    const stat = await fs.stat(path.join(folder, name)).catch(() => null);
    if (stat?.isFile()) found.bytes += stat.size;
    else if (stat || isPattern(name)) found.open.push(name);
    else if (!owns.includes(name) && !created.has(name.toLowerCase())) found.missing.push(name);
  }
  return found;
}
/** Measures every part and names what the planner has to correct. */
async function checkParts(folder, subtasks, { steps, local, room }) {
  const work = subtasks.filter(sub => !['question', 'design'].includes(sub.kind)), problems = [], parts = new Map();
  if (!steps && !local) return { problems, parts };
  const created = new Set(work.flatMap(sub => sub.owns).map(name => name.toLowerCase()));
  for (const sub of work) {
    const { bytes, missing, open } = await measurePart(folder, sub, created), unclear = [];
    if (steps && sub.size === 'small') {
      if (open.length) unclear.push(`name exact files instead of ${open.join(', ')}.`);
      if (missing.length) unclear.push(`${missing.join(', ')} ${missing.length === 1 ? 'does' : 'do'} not exist.`);
      if (!sub.steps) unclear.push('add 2 to 8 steps.');
      problems.push(...unclear.map(problem => `${sub.id}: ${problem}`));
      if (bytes > room) problems.push(`${sub.id}: its files have about ${sizeText(bytes)} and the limit is ${sizeText(room)}. Split it or rate it higher.`);
    }
    // A pattern has no known size, so a part with one never claims to be measured.
    if (local) parts.set(sub.id, { bytes, room, fits: bytes <= room && !unclear.length, measured: !open.length });
  }
  return { problems, parts };
}
/** Assigns a part. One that the model on this PC cannot carry out goes to another account. */
function routePart(route, part, local) {
  if (!part || !local || part.fits) return route();
  const other = route(entry => entry.accountId !== local.id);
  const reason = part.bytes > part.room ? `Its files have about ${sizeText(part.bytes)} and ${local.name} can take ${sizeText(part.room)} at once` : `The plan names no exact files and steps for ${local.name}`;
  if (other.implementer) return { ...other, reasons: [`${other.reasons[0]} ${reason}, so another account does it.`, ...other.reasons.slice(1)] };
  const only = route();
  return only.implementer?.accountId === local.id ? { ...only, warnings: [`${reason}. No other account is free, so the result may be incomplete.`, ...only.warnings] } : only;
}
/** Refuses a part that an agent gave to the model on this PC although its files cannot fit. */
async function assertPartFits(folder, part, { local, room }) {
  if (!local) return;
  const { bytes, missing } = await measurePart(folder, part);
  if (missing.length) throw Error(`${missing.join(', ')} ${missing.length === 1 ? 'does' : 'do'} not exist. List files of this repository in read.`);
  if (bytes > room) throw Error(`The named files have about ${sizeText(bytes)} and ${local.name} can take ${sizeText(room)} at once. Split the task, name fewer files or choose another account.`);
}
/** For agents that split work themselves: what the model on this PC can take and how to write a part for it. */
function partGuide({ local, room }) {
  if (!local) return null;
  return { accountId: local.id, name: local.name, contextTokens: local.context, takes: local.sizes, maxFileKB: Math.round(room / 1024),
    writeParts: `One change in at most 3 files. Name them in owns without patterns. List existing files to read first in read, the closest example on top. Give 2 to 8 steps, each with the file, the function or selector, and the exact names, values and texts. All named files together stay under ${sizeText(room)}. Decide what several parts share yourself and repeat it word for word in each part. Keep work that needs judgement across many files for a stronger model.` };
}

module.exports = { normalizePlanSteps, planStyle, stepRules, repairPrompt, partErrors, partFields, partBrief, checkParts, routePart, assertPartFits, partGuide, sizeText };
