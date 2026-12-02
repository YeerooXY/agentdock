'use strict';
// Usage: node scripts/ui-rules.cjs <project-root> [url]
// Source and shipped-code checks always run. With a URL, rendered, craft, content, accessibility and motion checks run
// in headless Chromium on a desktop and a phone profile, and the keyboard probe runs on desktop.
const path = require('node:path');
const { inspectSources } = require('../electron/ui-source-rules.cjs');
const { inspectShippedCode } = require('../electron/ui-code-rules.cjs');
const { inspectInterface, probeInteraction, inspectMotion, motionFindings } = require('../electron/ui-rules.cjs');
const { inspectCraft } = require('../electron/ui-craft-rules.cjs');
const { inspectContent, inspectAccessibility } = require('../electron/ui-content-rules.cjs');
const { reviewRuntime } = require('../electron/review-browser.cjs');

const PROFILES = [
  { name: 'desktop', viewport: { width: 1440, height: 1000 } },
  { name: 'phone', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
];

async function inspectPage(browser, url, profile) {
  const context = await browser.newContext({ viewport: profile.viewport, isMobile: !!profile.isMobile, hasTouch: !!profile.hasTouch });
  try {
    const page = await context.newPage();
    page.on('dialog', dialog => void dialog.dismiss());
    await page.goto(url, { waitUntil: 'load', timeout: 15000 });
    const result = {
      rendered: await page.evaluate(inspectInterface),
      craft: await page.evaluate(inspectCraft),
      content: await page.evaluate(inspectContent),
      accessibility: await inspectAccessibility(page)
    };
    const normal = await page.evaluate(inspectMotion);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    result.motion = { findings: motionFindings(normal, await page.evaluate(inspectMotion)) };
    if (profile.name === 'desktop') {
      await page.addStyleTag({ content: '*,*::before,*::after { animation:none!important; transition:none!important; }' });
      result.interaction = await probeInteraction(page);
    }
    return result;
  } finally { await context.close(); }
}

async function main([root, url]) {
  if (!root) throw Error('Usage: node scripts/ui-rules.cjs <project-root> [url]');
  const result = { source: inspectSources(path.resolve(root)), code: inspectShippedCode(path.resolve(root)) };
  if (url) {
    const browser = await reviewRuntime().chromium.launch({ headless: true, chromiumSandbox: true });
    try { for (const profile of PROFILES) result[profile.name] = await inspectPage(browser, url, profile); }
    finally { await browser.close(); }
  }
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

main(process.argv.slice(2)).catch(error => { process.stderr.write(error.message + '\n'); process.exit(1); });
