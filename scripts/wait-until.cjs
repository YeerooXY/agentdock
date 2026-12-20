'use strict';
// Playwright's waitForFunction accepts an async predicate's promise as true, so
// it never waits for the answer. This polls until the resolved value is truthy.
async function waitUntil(page, predicate, arg, { timeout = 15000, interval = 100, message = 'Timed out waiting for the page state.' } = {}) {
  const deadline = Date.now() + timeout;
  while (!await page.evaluate(predicate, arg)) {
    if (Date.now() > deadline) throw Error(`${message}\n${predicate}`);
    await new Promise(resolve => setTimeout(resolve, interval));
  }
}
module.exports = { waitUntil };
