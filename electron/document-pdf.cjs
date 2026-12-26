'use strict';
// Makes the PDF of a document: with LaTeX when this PC has it, otherwise with Paddock's own printer.
const fs = require('node:fs'), path = require('node:path');
const { spawn } = require('node:child_process');
const { killTree } = require('./delegation.cjs');
const { usageEnvironment } = require('./subscription-usage.cjs');
const { findProgram } = require('./adapters.cjs');
const { latexDocument } = require('./document-latex.cjs');
const { htmlDocument } = require('./document-html.cjs');
const PASS_MS = 90000, MAX_LOG = 200000;

/** Runs a program without a window and returns its exit code and output. */
function run(program, args, { cwd, timeout = PASS_MS, spawnProcess = spawn } = {}) {
  return new Promise(resolve => {
    const child = spawnProcess(program, args, { cwd, env: usageEnvironment(), windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'ignore'] });
    let output = '', timer;
    const end = code => { clearTimeout(timer); resolve({ code, output }); };
    timer = setTimeout(() => { killTree(child); end(null); }, timeout);
    child.stdout.on('data', chunk => { output = (output + chunk).slice(-MAX_LOG); });
    child.once('error', () => end(null)); child.once('close', end);
  });
}
/** The LaTeX program of this PC, or null. Looking for it takes a moment, so a caller keeps the answer. */
async function findLatex({ find = findProgram, execute = run } = {}) {
  for (const name of ['xelatex', 'lualatex']) {
    const program = find(process.platform === 'win32' ? `${name}.exe` : name); if (!program) continue;
    const { code, output } = await execute(program, ['--version'], { timeout: 20000 });
    // MiKTeX would otherwise open its own window to install a missing package.
    if (code === 0) return { name, program, options: /miktex/i.test(output) ? ['--disable-installer'] : [] };
  }
  return null;
}
async function compile(latex, source, folder, { execute = run } = {}) {
  const file = path.join(folder, 'document.tex'), log = path.join(folder, 'document.log'), pdf = path.join(folder, 'document.pdf');
  fs.writeFileSync(file, source);
  // The first pass finds the page of every part, the next ones print the numbers.
  for (let pass = 1; pass <= 4; pass++) {
    const { code } = await execute(latex.program, ['-no-shell-escape', ...latex.options, '-interaction=nonstopmode', '-halt-on-error', 'document.tex'], { cwd: folder });
    if (code !== 0) return null;
    const text = fs.readFileSync(log, 'latin1').replace(/\r?\n/g, ' ');
    if (/Missing character:/.test(text)) return null;
    if (pass > 1 && !/Rerun to get|may have changed|widths have changed/.test(text)) break;
  }
  const bytes = fs.readFileSync(pdf);
  return bytes.subarray(0, 5).toString('latin1') === '%PDF-' ? bytes : null;
}
/**
 * @param doc what documentOf() returns
 * @param options.latex the LaTeX program from findLatex(), or null
 * @param options.print prints a page file to PDF bytes
 * @param options.folder an existing empty folder for the files in between
 * @returns the PDF and whether LaTeX made it
 */
async function documentPdf(doc, { latex, print, folder, paper = 'A4', execute } = {}) {
  if (latex) {
    let pdf = null;
    try { pdf = await compile(latex, latexDocument(doc, { paper: paper === 'Letter' ? 'letterpaper' : 'a4paper' }), folder, { execute }); } catch {}
    if (pdf) return { pdf, latex: true };
  }
  const page = path.join(folder, 'document.html');
  fs.writeFileSync(page, htmlDocument(doc));
  try { return { pdf: await print(page, { title: `${doc.name} documentation`, paper }), latex: false }; }
  catch { throw new Error('The PDF could not be made. Try again, or save the documentation as a LaTeX file.'); }
}
module.exports = { findLatex, documentPdf };
