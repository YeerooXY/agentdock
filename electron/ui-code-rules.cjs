'use strict';
// Checks on the code a web page ships to the browser; see docs/ui-rules.md.
// Starts from each HTML page and reads only the local scripts and styles it loads, plus inline blocks.
const fs = require('node:fs');
const path = require('node:path');

const SKIP = new Set(['node_modules', '.git', 'bin', 'obj', 'dist', 'build', 'coverage', 'vendor', 'test-data']);
const MAX_PAGES = 200, MAX_BYTES = 1 << 20;

function pages(root) {
  const found = [], pending = [root];
  while (pending.length && found.length < MAX_PAGES) {
    const dir = pending.pop();
    let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (!SKIP.has(entry.name) && !entry.name.startsWith('.')) pending.push(full); }
      else if (/\.html?$/i.test(entry.name)) found.push(full);
    }
  }
  return found.sort();
}

const read = file => { try { return fs.statSync(file).size <= MAX_BYTES ? fs.readFileSync(file, 'utf8') : ''; } catch { return ''; } };
const lineOf = (text, index) => text.slice(0, index).split('\n').length;

// Names that carry credentials, assigned a literal of six or more characters; and token formats with fixed prefixes.
const SECRET_NAME = /\b([\w$]*(?:password|passwd|pwd|secret|api[_-]?key|apikey|access[_-]?token|auth[_-]?token|private[_-]?key|client[_-]?secret)[\w$]*)\s*[:=]\s*(['"`])([^'"`\s]{6,})\2/gi;
const SECRET_FORMAT = /\b(?:sk_(?:live|test)_[\w]{10,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|xox[abpr]-[\w-]{10,}|AIza[\w-]{30,}|eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,})\b/g;
const PLACEHOLDER_VALUE = /^(?:\$\{|process\.env|<|your[_-]|xxx|changeme$|example)/i;
// Interface wording and references named after a credential: passwordLabel = 'Password', apiKeyField, secretUrl.
const NOT_A_VALUE = /(?:label|text|title|placeholder|hint|message|msg|field|input|selector|element|el|id|name|type|url|path|route)$/i;
const isSecret = (name, value) => !PLACEHOLDER_VALUE.test(value) && !NOT_A_VALUE.test(name) && !/^(?:pass(?:word)?|secret|api[ _-]?key|token)$/i.test(value);

function scriptFindings(file, text, offset = 0, base = '') {
  const found = [], at = index => lineOf(base, offset) + lineOf(text, index) - 1;
  for (const m of text.matchAll(SECRET_NAME)) if (isSecret(m[1], m[3])) found.push({ id: 'hardcoded-secret', file, line: at(m.index), detail: `${m[1]} = ${m[2]}${m[3].slice(0, 3)}…${m[2]}` });
  for (const m of text.matchAll(SECRET_FORMAT)) found.push({ id: 'hardcoded-secret', file, line: at(m.index), detail: `token ${m[0].slice(0, 6)}…` });
  for (const m of text.matchAll(/\bconsole\.(?:log|debug|table)\s*\(|\bdebugger\s*;/g)) found.push({ id: 'debug-leftovers', file, line: at(m.index), detail: m[0].replace(/\s*\($/, '') });
  for (const m of text.matchAll(/\/\/[^\n]*\b(TODO|FIXME|HACK|XXX)\b[^\n]*|\/\*[\s\S]*?\b(TODO|FIXME|HACK|XXX)\b[\s\S]*?\*\//g)) found.push({ id: 'debug-leftovers', file, line: at(m.index), detail: m[0].trim().slice(0, 80) });
  for (const m of text.matchAll(/(?<![\w$.])(?:window\.)?(alert|confirm|prompt)\s*\(/g)) found.push({ id: 'native-dialogs', file, line: at(m.index), detail: `${m[1]}()` });
  return found;
}

function markupFindings(file, html) {
  const found = [];
  for (const m of html.matchAll(/<!--([\s\S]*?)-->/g)) if (/\b(?:TODO|FIXME|HACK|XXX)\b/.test(m[1])) found.push({ id: 'debug-leftovers', file, line: lineOf(html, m.index), detail: m[0].trim().slice(0, 80) });
  for (const m of html.matchAll(/<(?:link|script)\b[^>]*\b(?:href|src)\s*=\s*["'](https?:)?\/\/([^/"']+)[^"']*["']/gi)) found.push({ id: 'external-resources', file, line: lineOf(html, m.index), detail: m[2] });
  for (const m of html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) found.push(...scriptFindings(file, m[1], m.index + m[0].indexOf('>') + 1, html));
  return found;
}

const MESSAGES = {
  'hardcoded-secret': 'A password, API key or token is written into code the browser downloads, where anyone can read it. Move it to the server and rotate it.',
  'debug-leftovers': 'Debug output or TODO notes ship to the browser. Remove console logging, debugger statements and unfinished-work comments.',
  'native-dialogs': 'alert, confirm or prompt blocks the page with a browser dialog. Show the message in the page and announce it with a live region.',
  'external-resources': 'The page loads scripts, styles or fonts from another server. Bundle them locally so the page works offline and leaks no visits.'
};

function inspectShippedCode(root) {
  const found = [], seen = new Set();
  const list = pages(root);
  for (const page of list) {
    const html = read(page), relative = file => path.relative(root, file).replace(/\\/g, '/');
    found.push(...markupFindings(relative(page), html));
    for (const m of html.matchAll(/<(?:script\b[^>]*\bsrc|link\b[^>]*\bhref)\s*=\s*["']([^"'#?]+)/gi)) {
      if (/^(?:[a-z]+:)?\/\//i.test(m[1]) || !/\.(?:m?js|css)$/i.test(m[1])) continue;
      const file = path.resolve(path.dirname(page), m[1]);
      if (seen.has(file) || !file.startsWith(path.resolve(root))) continue;
      seen.add(file);
      const text = read(file);
      if (/\.css$/i.test(file)) { for (const i of text.matchAll(/@import\s+(?:url\()?\s*["']?(?:https?:)?\/\/([^/"')]+)/gi)) found.push({ id: 'external-resources', file: relative(file), line: lineOf(text, i.index), detail: i[1] }); }
      else found.push(...scriptFindings(relative(file), text));
    }
  }
  const findings = Object.keys(MESSAGES).map(id => ({ id, message: MESSAGES[id], locations: found.filter(f => f.id === id).map(({ file, line, detail }) => ({ file, line, detail })) }))
    .filter(f => f.locations.length).map(f => ({ ...f, count: f.locations.length }));
  return { pages: list.length, findings };
}

module.exports = { inspectShippedCode, scriptFindings };
