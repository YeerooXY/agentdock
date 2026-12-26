'use strict';
// Focuses every control of every screen, presses it with the keyboard and checks where the focus
// is while the answer is on its way and after it arrived. Then focuses each one again while news
// arrives (moveOn in scripts/fixtures/busy-state.cjs). Focus on nothing is a failure.
// Usage: node scripts/keyboard-press-check.cjs [--profile=pc] [--screens=usage,...] [--workers=16]
// Build the renderer first.
const { openWorkspace, serve, PROFILES, SCREENS, CHANGES } = require('./busy-workspace-check.cjs');
const { moveOn } = require('./fixtures/busy-state.cjs');
const argument = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3);

// Every enabled control of the top layer that a person can see. Runs in the page.
const controls = pick => {
  const layer = [...document.querySelectorAll('dialog[open]')].at(-1) || document.querySelector('[popover]:popover-open') || document.querySelector('.settings-overlay') || document.body;
  const found = [...layer.querySelectorAll('button,summary,a[href],input[type=checkbox],input[type=radio]')].filter(node =>
    !node.disabled && node.getAttribute('aria-disabled') !== 'true' && node.tabIndex >= 0 && node.checkVisibility({ visibilityProperty: true }) && !node.closest('[inert],.xterm') && !node.matches('.matrix-cell'));
  if (pick === undefined) return found.length;
  const node = found[pick]; if (!node) return null;
  node.focus();
  return { name: (node.getAttribute('aria-label') || node.closest('label')?.textContent || node.textContent || node.title).trim().replace(/\s+/g, ' ').slice(0, 60), key: node.matches('input') ? 'Space' : 'Enter', taken: document.activeElement === node };
};
const place = () => {
  const node = document.activeElement;
  if (!node || node === document.body || node === document.documentElement) return 'on nothing';
  return node.checkVisibility({ visibilityProperty: true }) || node.closest('.xterm') ? '' : `on a hidden ${node.tagName.toLowerCase()}`;
};

async function main() {
  const [engine, options] = PROFILES[argument('profile') || 'pc'], screens = argument('screens')?.split(',') || Object.keys(SCREENS);
  const server = await serve(), url = `http://127.0.0.1:${server.address().port}/`, browser = await engine.launch(), findings = [], jobs = [];
  let pressed = 0, watched = 0;
  const open = async screen => {
    const errors = [], workspace = await openWorkspace(browser, options, url, errors, CHANGES[screen], 120);
    for (const [selector, click] of SCREENS[screen]) await workspace.page.locator(selector).first().click({ timeout: 8000, ...click });
    await workspace.page.waitForTimeout(350);
    return { ...workspace, errors };
  };
  const side = async run => { await Promise.all(Array.from({ length: Number(argument('workers')) || 16 }, run)); };
  try {
    const waiting = [...screens];
    await side(async () => { for (let screen; (screen = waiting.shift());) {
      const { context, page, state } = await open(screen), count = await page.evaluate(controls);
      for (let index = 0; index < count; index++) {
        jobs.push([screen, index]);
        const control = await page.evaluate(controls, index); if (!control?.taken) continue;
        moveOn(state, index + 1); await page.evaluate(() => window.fixturePublish()); await page.waitForTimeout(30);
        const lost = await page.evaluate(place); watched++;
        if (lost) findings.push(`${screen}: ${control.name}: focus ${lost} when news arrives`);
      }
      await context.close();
    } });
    await side(async () => { for (let job; (job = jobs.shift());) {
      const [screen, index] = job, { context, page, errors } = await open(screen);
      try {
        const control = await page.evaluate(controls, index);
        if (!control?.taken) { if (control) findings.push(`${screen}: ${control.name}: takes no focus`); continue; }
        await page.keyboard.press(control.key); pressed++;
        await page.waitForTimeout(60); const busy = await page.evaluate(place);
        await page.waitForTimeout(500); const after = await page.evaluate(place);
        if (busy) findings.push(`${screen}: ${control.name}: focus ${busy} while waiting`);
        if (after) findings.push(`${screen}: ${control.name}: focus ${after} afterwards`);
        for (const message of errors) findings.push(`${screen}: ${control.name}: page error: ${message}`);
      } catch (error) { findings.push(`${screen}: control ${index}: ${error.message.split('\n')[0]}`); }
      finally { await context.close(); }
    } });
  } finally { await browser.close(); server.close(); }
  console.log([...new Set(findings)].sort().join('\n') || 'No findings.');
  console.log(`${pressed} controls pressed and ${watched} watched on ${screens.length} screens.`);
  if (findings.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
