'use strict';
// Presses everything in a page and tells what breaks it. A mistake in a mode that nobody tried stays hidden otherwise,
// and no model is needed to find it. Only for plain pages: there nothing outside the hidden browser can change.

const TIME_MS = 30_000, VISIT_MS = 10_000, SIDE_BY_SIDE = 3, REPEATS = 3, WALKS = 24, WALK_STEPS = 30, MAX_FAULTS = 3;

/** Notes the errors of the page before its own code runs. */
function listen() {
  const faults = window.paddockFaults = [];
  // A server that is not there and the browser's own notes say nothing about the work.
  const add = message => { const text = String(message || '').replace(/^Uncaught (\(in promise\) )?/, '').trim(); if (text && !/^Script error|failed to fetch|networkerror|load failed|ResizeObserver loop/i.test(text)) faults.push(text.slice(0, 200)); };
  addEventListener('error', event => { if (event.message) add(event.message); });
  addEventListener('unhandledrejection', event => add(event.reason?.message || event.reason));
}

/** Runs inside the page. Does `steps`, or `walk` steps of its own choice, and stops at the one that breaks the page.
 *  Without steps it only tells what there is to press and to choose. */
async function act({ steps, walk = 0, seed = 1, repeats = 1, pause = 15 }) {
  const seen = element => { const box = element.getBoundingClientRect(), style = getComputedStyle(element); return box.width > 0 && box.height > 0 && style.visibility !== 'hidden'; };
  const off = element => element.disabled || element.getAttribute('aria-disabled') === 'true' || element.closest('[inert]');
  const nameOf = element => (element.getAttribute('aria-label') || element.labels?.[0]?.innerText || element.innerText || element.value || element.title || element.id || element.tagName.toLowerCase()).replace(/\s+/g, ' ').trim().slice(0, 60);
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const buttons = () => [...document.querySelectorAll('button,summary,[role=button],[role=switch],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=option],input[type=button],input[type=submit],input[type=checkbox],input[type=radio]')].filter(element => seen(element) && !off(element));
  const lists = () => [...document.querySelectorAll('select')].filter(element => seen(element) && !off(element));
  const press = element => { for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) element.dispatchEvent(new (type.startsWith('p') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, composed: true })); element.focus?.(); element.click(); };
  const choose = (element, value) => { element.value = value; for (const type of ['input', 'change']) element.dispatchEvent(new Event(type, { bubbles: true })); };
  const optionsOf = element => [...element.options].filter(option => !option.disabled).map(option => ({ choose: option.value, words: option.innerText.trim().slice(0, 60), on: nameOf(element), at: lists().indexOf(element) }));
  /** The same name can stand on several controls, so `nth` tells which. */
  const steady = element => { const name = nameOf(element); return { press: name, nth: buttons().filter(other => nameOf(other) === name).indexOf(element) }; };
  const run = async step => {
    if (step.press !== undefined) { const found = buttons().filter(element => nameOf(element) === step.press)[step.nth || 0]; if (!found) return false; press(found); }
    else { const found = lists()[step.at]; if (!found || ![...found.options].some(option => option.value === step.choose)) return false; choose(found, step.choose); }
    await wait(pause); return true;
  };
  const faults = window.paddockFaults || [], done = [];
  if (faults.length) return { done, fault: faults[0] };
  if (!steps && !walk) {
    // Of many that look the same, such as the squares of a board, a few stand for all.
    const kinds = new Map();
    for (const element of buttons()) { const key = [element.tagName, element.className, element.parentElement?.tagName, element.parentElement?.className].join('|'); if (!kinds.has(key)) kinds.set(key, []); kinds.get(key).push(element); }
    const some = [...kinds.values()].flatMap(list => list.length > 12 ? [list[0], list[Math.floor(list.length / 2)], list.at(-1)] : list);
    return { buttons: buttons().filter(element => some.includes(element)).slice(0, 40).map(steady), choices: lists().flatMap(element => optionsOf(element).filter(option => option.choose !== element.value)).slice(0, 40) };
  }
  let state = seed; const random = count => { state = (state * 48271) % 2147483647; return state % count; };
  for (let index = 0; steps ? index < steps.length : index < walk; index++) {
    let step = steps?.[index];
    if (!step) { const all = [...buttons().map(steady), ...lists().flatMap(optionsOf)]; if (!all.length) break; step = all[random(all.length)]; }
    for (let time = 0; time < (step.press !== undefined ? repeats : 1); time++) {
      if (!await run(step)) break;
      done.push(step);
      if (faults.length) return { done, fault: faults[0] };
    }
  }
  await wait(60);
  return { done, fault: faults[0] || '' };
}

const say = step => step.press !== undefined ? `press "${step.press}"` : `choose "${step.words}" in "${step.on}"`;
/** The steps in words. The same one several times in a row is said once. */
function stepsInWords(steps) {
  const lines = [];
  for (const step of steps) { const words = say(step), last = lines.at(-1); if (last?.words === words) last.times++; else lines.push({ words, times: 1 }); }
  return lines.map(({ words, times }) => times > 1 ? `${words} ${times} times` : words).join(', then ');
}
const faultInWords = ({ steps, error }) => `${steps.length ? `This breaks the page: ${stepsInWords(steps)}.` : 'The page breaks when it opens.'} The browser says: ${error}`;

const limit = ms => new Promise(resolve => { setTimeout(resolve, ms).unref(); });

/** Every button, then every button in every choice of every list, then walks at random. Returns at most three faults. */
async function pressEverything({ browser, url, prepare = async () => {}, signal, timeMs = TIME_MS, viewport = { width: 390, height: 844 } }) {
  const until = Date.now() + timeMs, over = () => Date.now() > until || signal?.aborted, faults = [];
  /** One visit in a browser of its own, so nothing is left of the visits before or beside it. */
  const visit = async asked => {
    const context = await browser.newContext({ viewport, acceptDownloads: false });
    try {
      await context.addInitScript(listen); await prepare(context); const page = await context.newPage();
      page.on('dialog', dialog => void dialog.accept().catch(() => {}));
      await page.goto(url, { waitUntil: 'load', timeout: VISIT_MS });
      return await Promise.race([page.evaluate(act, asked), limit(VISIT_MS)]) || {};
    } catch { return {}; /* it went to another page, which tells nothing */ }
    finally { void context.close().catch(() => {}); }
  };
  /** Leaves out every step that the fault does not need. */
  const note = async ({ done = [], fault }) => {
    if (!fault || faults.length >= MAX_FAULTS || faults.some(known => known.error === fault)) return;
    const found = { steps: done, error: fault }; faults.push(found);
    for (let index = found.steps.length - 2; index >= 0 && !over(); index--) { const again = await visit({ steps: found.steps.toSpliced(index, 1) }); if (again.fault === fault) { found.steps = again.done; index = Math.min(index, found.steps.length - 1); } }
  };
  const first = await visit({}); if (first.fault) { await note(first); return faults; }
  const { buttons = [], choices = [] } = first, each = (before, repeats) => buttons.map(button => ({ steps: [...before, button], repeats }));
  // What finds most comes first, in case that the time ends. One button can clear what the next one needs, so both orders.
  const work = async jobs => { let next = 0; await Promise.all(Array.from({ length: SIDE_BY_SIDE }, async () => { while (next < jobs.length && !over() && faults.length < MAX_FAULTS) await note(await visit(jobs[next++])); })); };
  await work([...each([], REPEATS), ...choices.flatMap(choice => [buttons, buttons.toReversed()].map(all => ({ steps: [choice, ...all] }))),
    ...Array.from({ length: buttons.length ? WALKS : 0 }, (_, index) => ({ walk: WALK_STEPS, seed: 7 + index * 7919 }))]);
  // Each choice with each button alone takes longest, so only a page without a fault so far gets that.
  if (!faults.length) await work(choices.flatMap(choice => each([choice], REPEATS)));
  return faults;
}
module.exports = { pressEverything, faultInWords };
