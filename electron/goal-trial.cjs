'use strict';
// Tries a web app the way a person does: starts it, opens it in a hidden browser, presses, types and takes pictures.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { checkLaunch } = require('./worker-checks.cjs');
const { usageEnvironment } = require('./subscription-usage.cjs');
const { killTree } = require('./delegation.cjs');
const { inside } = require('./results.cjs');
const { isLocal } = require('./goal-plan.cjs');

const SIZES = { small: { width: 320, height: 640 }, phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 720 } };
const ROLES = ['button', 'link', 'checkbox', 'switch', 'radio', 'tab', 'menuitem', 'option', 'textbox', 'searchbox', 'combobox', 'slider'];
const START_MS = 90_000, STEP_MS = 5000, MAX_STEPS = 20, MAX_PICTURES = 40;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const firstLine = error => String(error?.message || error).split('\n')[0].replace(/^\w+\.\w+: /, '').slice(0, 300);

/** What a person can read and press on this page, as text. Runs inside the page. */
function outline() {
  const seen = element => { const box = element.getBoundingClientRect(), style = getComputedStyle(element); return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && style.opacity !== '0'; };
  const name = element => (element.getAttribute('aria-label') || element.labels?.[0]?.innerText || element.innerText || element.getAttribute('title') || element.placeholder || element.querySelector('img')?.alt || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const controls = [...document.querySelectorAll('a[href],button,input,select,textarea,[role=button],[role=switch],[role=checkbox],[role=tab],[role=menuitem],[role=option],[role=link]')].filter(seen).slice(0, 80).map(element => {
    const kind = element.getAttribute('role') || { A: 'link', BUTTON: 'button', SELECT: 'combobox', TEXTAREA: 'textbox' }[element.tagName] || (['checkbox', 'radio'].includes(element.type) ? element.type : ['button', 'submit'].includes(element.type) ? 'button' : 'textbox');
    const state = [['aria-pressed', 'pressed'], ['aria-checked', 'checked'], ['aria-selected', 'selected'], ['aria-expanded', 'open']].flatMap(([key, word]) => element.hasAttribute(key) ? [`${word}: ${element.getAttribute(key)}`] : []);
    if (['checkbox', 'radio'].includes(element.type)) state.push(`checked: ${element.checked}`); else if (element.value && kind !== 'button') state.push(`value: ${String(element.value).slice(0, 60)}`);
    if (element.disabled || element.getAttribute('aria-disabled') === 'true') state.push('off');
    return `${kind} "${name(element)}"${state.length ? ` (${state.join(', ')})` : ''}`;
  });
  const root = document.documentElement;
  return { title: document.title, address: location.pathname + location.search + location.hash, controls, text: document.body.innerText.replace(/\n{2,}/g, '\n').slice(0, 3000), sideways: root.scrollWidth > root.clientWidth + 1 };
}

class Trial {
  constructor({ app, cwd, folder, signal, runtime = null, launch = spawn, startMs = START_MS }) {
    Object.assign(this, { app, cwd, folder, signal, runtime, launch, startMs }); this.pictures = []; this.errors = []; this.output = '';
  }
  async open() {
    await this.start();
    this.runtime ||= require('./review-browser.cjs').reviewRuntime();
    this.browser = await this.runtime.chromium.launch({ headless: true, chromiumSandbox: true, timeout: 20000 });
    this.context = await this.browser.newContext({ viewport: SIZES.phone, acceptDownloads: false });
    this.context.setDefaultTimeout(STEP_MS);
    // The page may load what it needs, and never leaves for a real website. An empty answer keeps the page that is open.
    await this.context.route('**/*', route => {
      const request = route.request();
      if (!request.isNavigationRequest() || request.frame().parentFrame() || isLocal(request.url())) return route.continue();
      this.outside = new URL(request.url()).host; return route.fulfill({ status: 204 });
    });
    await this.show();
  }
  async show() {
    this.page = await this.context.newPage();
    this.page.on('dialog', dialog => void dialog.accept().catch(() => {}));
    this.page.on('pageerror', error => { if (this.errors.length < 10) this.errors.push(firstLine(error)); });
    await this.page.goto(this.url, { waitUntil: 'load', timeout: 30000 });
    await this.settle();
  }
  settle() { return this.page.waitForLoadState('networkidle', { timeout: 1500 }).catch(() => {}).then(() => this.page.waitForTimeout(250)); }
  answers() { return fetch(this.url, { redirect: 'manual', signal: AbortSignal.timeout(2000) }).then(() => true, () => false); }
  async start() {
    if (this.app.folder) {
      const root = fs.realpathSync(this.cwd), folder = fs.realpathSync(path.join(root, this.app.folder));
      if (folder !== root && !inside(root, folder)) throw new Error('The folder of the app is outside this project.');
      this.server = await require('./screens/capture.cjs').serveDist(folder); this.url = `${this.server.url}/`; return;
    }
    this.url = this.app.url;
    if (await this.answers()) return;
    if (!this.app.start) throw new Error(`Nothing answers at ${this.url}, and Paddock does not know how to start the app.`);
    const { executable, args } = checkLaunch(this.app.start);
    // BROWSER=none: development servers open no window on the person's screen.
    const child = this.child = this.launch(executable, args, { cwd: this.cwd, env: { ...usageEnvironment(process.env), BROWSER: 'none' }, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    let over = false;
    child.once('error', () => { over = true; }); child.once('close', () => { over = true; });
    for (const stream of [child.stdout, child.stderr]) stream?.on('data', chunk => { this.output = (this.output + chunk).slice(-3000); });
    const until = Date.now() + this.startMs;
    while (Date.now() < until && !over && !this.signal?.aborted) { if (await this.answers()) return; await wait(400); }
    throw new Error(`"${this.app.start}" did not bring up ${this.url}.${this.said()}`);
  }
  /** What the program printed, without the lines that only say where in its code it was. */
  said() { const lines = this.output.split('\n').filter(line => line.trim() && !/^\s*at /.test(line)).join('\n').trim().slice(-600); return lines ? ` It said: ${lines}` : ''; }
  async halt() {
    const child = this.child; this.child = null;
    if (child) { const gone = new Promise(resolve => child.once('close', resolve)); killTree(child); await Promise.race([gone, wait(4000)]); }
    await this.server?.close().catch(() => {}); this.server = null;
  }
  /** The control with this name. A name can stand on several, so `nth` counts from 1. */
  async find(on, nth = 1) {
    const page = this.page, at = Math.max(0, (Number(nth) || 1) - 1), name = String(on || '').trim();
    if (!name) throw new Error('The step names no control.');
    if (name.startsWith('css=')) return page.locator(name.slice(4)).nth(at);
    const named = exact => ROLES.map(role => page.getByRole(role, { name, exact })).reduce((all, next) => all.or(next));
    for (const found of [named(true), named(false), page.getByLabel(name), page.getByPlaceholder(name), page.getByText(name, { exact: true }), page.getByText(name)]) if (await found.count() > at) return found.nth(at);
    throw new Error(`Nothing on the page is called "${name}".`);
  }
  async step(step) {
    const page = this.page;
    switch (step.do) {
      case 'open': { const next = new URL(String(step.path || '/'), this.url); if (next.origin !== new URL(this.url).origin) throw new Error('Only pages of this app can be opened.'); await page.goto(next.href, { waitUntil: 'load', timeout: 30000 }); break; }
      case 'press': await (await this.find(step.on, step.nth)).click(); break;
      case 'type': await (await this.find(step.on, step.nth)).fill(String(step.text ?? '').slice(0, 2000)); break;
      case 'choose': await (await this.find(step.on, step.nth)).selectOption(String(step.text ?? '')); break;
      case 'key': await page.keyboard.press(String(step.key || '')); break;
      case 'scroll': await page.evaluate(end => scrollTo(0, end ? document.body.scrollHeight : 0), step.to !== 'top'); break;
      case 'wait': await page.waitForTimeout(Math.min(5000, Math.max(0, Number(step.ms) || 500))); break;
      case 'size': if (!SIZES[step.to]) throw new Error('Choose small, phone or desktop.'); await page.setViewportSize(SIZES[step.to]); break;
      case 'theme': await page.emulateMedia({ colorScheme: step.to === 'dark' ? 'dark' : 'light' }); break;
      // Everything a real restart clears: the page and, when Paddock started it, the program behind it.
      case 'restart': await page.close(); if (this.child) { await this.halt(); await this.start(); } await this.show(); break;
      case 'picture': return this.picture();
      default: throw new Error(`There is no step "${String(step.do).slice(0, 30)}".`);
    }
    await this.settle();
    return null;
  }
  /** Runs the steps in order and stops at the first one that fails, as a person would. */
  async run(steps) {
    const done = [];
    for (const step of steps.slice(0, MAX_STEPS)) {
      if (this.signal?.aborted) throw new Error('Stopped.');
      let picture, error; this.outside = null;
      try { picture = await this.step(step); } catch (failure) { error = firstLine(failure); }
      if (this.outside) error = `This leads to ${this.outside}, outside the app, so it was not opened.`;
      done.push({ step, ok: !error, ...(error ? { error } : {}), ...(picture ? { picture } : {}) });
      if (error) break;
    }
    return done;
  }
  async picture() {
    if (this.pictures.length >= MAX_PICTURES) throw new Error('There are enough pictures.');
    const number = this.pictures.length + 1, file = path.join(this.folder, `picture-${number}.png`);
    await this.page.screenshot({ path: file, animations: 'disabled', timeout: 15000 });
    this.pictures.push(file); return number;
  }
  async state() { return { ...await this.page.evaluate(outline), errors: this.errors.splice(0) }; }
  async close() { await this.browser?.close().catch(() => {}); await this.halt(); }
}
module.exports = { Trial, outline, MAX_STEPS };
