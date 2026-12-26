'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { toTex, toHtml, firstLine, tex } = require('../electron/document-markup.cjs');
const { documentOf, noteParts, folders, privateText } = require('../electron/project-document.cjs');
const { latexDocument } = require('../electron/document-latex.cjs');
const { htmlDocument } = require('../electron/document-html.cjs');
const { documentPdf, findLatex } = require('../electron/document-pdf.cjs');
const part = (id, kind, title, text, more = {}) => ({ id, kind, title, text, at: Date.UTC(2026, 11, 26, 12), changed: false, files: [], links: [], ...more });
const temporary = t => { const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-document-')); t.after(() => fs.rmSync(folder, { recursive: true, force: true })); return folder; };

// Commands a text may turn into. Anything else would mean that a text can steer LaTeX.
const COMMANDS = new Set(['struck', 'textbackslash', 'textasciicircum', 'textasciitilde', 'ensuremath', 'rightarrow', 'leq', 'checkmark', 'allowbreak', 'code', 'textbf', 'emph', 'hskip', 'newline', 'href', 'parthead', 'partsubhead', 'begin', 'end', 'item', 'par',
  'setcounter', 'codeline', 'raggedright', 'raggedleft', 'arraybackslash', 'dimexpr', 'linewidth', 'tabcolsep', 'relax', 'tabularnewline', 'tablerule', 'endhead', 'medskip', '{', '}', '$', '&', '#', '%', '_', ' ']);
const ENVIRONMENTS = new Set(['itemize', 'enumerate', 'codeblock', 'quote', 'longtable']);
function assertPlain(source) {
  for (const [, name] of source.matchAll(/\\([a-zA-Z]+|[\s\S])/g)) assert.ok(COMMANDS.has(name), `\\${name} in ${source.slice(0, 200)}`);
  for (const [, name] of source.matchAll(/\\(?:begin|end)\{([^}]*)\}/g)) assert.ok(ENVIRONMENTS.has(name), name);
  let depth = 0; for (const [mark] of source.replace(/\\[{}]/g, '').matchAll(/[{}]/g)) { depth += mark === '{' ? 1 : -1; assert.ok(depth >= 0, 'an unopened brace'); }
  assert.equal(depth, 0, 'an open brace');
  assert.doesNotMatch(source.replace(/\\[$&#%_]/g, ''), /[$#^~]|%(?![0-9A-F]{2})/, 'a character with a meaning in LaTeX');
}

test('nothing written in a text can act as a LaTeX command', () => {
  const attacks = ['\\input{C:/secret.txt}', '\\write18{calc}', '\\end{document}', '\\csname x\\endcsname', '$x^2$ and $$y$$', '100% & #1 _a_ ~b~ {c}', '^^5cinput{x}', '\\\\[1cm]', '%%% comment', '\\catcode`\\@=11', '}}}{{{', 'a\\', '\\verb|x|', '[label] first'];
  for (const text of attacks) {
    for (const shape of [text, `# ${text}`, `- ${text}`, `1. ${text}`, `> ${text}`, `**${text}**`, `*${text}*`, `~~${text}~~`, `\`${text}\``, `\`\`\`\n${text}\n\`\`\``, `| ${text.replaceAll('|', '')} | b |\n|---|---:|\n| ${text.replaceAll('|', '')} | 1 |`, `[${text}](https://example.com/?q=${encodeURIComponent(text)}&b=%7Bx%7D#a_b)`, `![${text}](x.png)`, `- [ ] ${text}`, `<div>${text}</div>`]) assertPlain(toTex(shape));
    assertPlain(tex(text));
  }
});
test('a text keeps its words, lists, tables, links and code', () => {
  assert.equal(toTex('Uses ~~the *old* store~~ files.'), 'Uses \\struck{the} \\struck{old} \\struck{store} files.');
  assert.equal(toTex('A **bold** and *soft* `src/a_b.js` word.'), 'A \\textbf{bold} and \\emph{soft} \\code{src/\\allowbreak{}a\\_\\allowbreak{}b.\\allowbreak{}js} word.');
  assert.equal(toTex('python/__init__.py calls __main__'), 'python/\\_\\_init\\_\\_.py calls \\_\\_main\\_\\_');
  assert.match(toTex('- [x] saved\n- [ ] sent'), /\\item Done: saved\n\\item Open: sent/);
  assert.match(toTex('5. five\n6. six'), /\\begin\{enumerate\}\n\\setcounter\{enumi\}\{4\}/);
  assert.match(toTex('[docs](https://example.com/a?b=1&c=2#d_e)'), /\\href\{https:\/\/example\.com\/a\?b=1\\&c=2\\#d\\_e\}\{docs\}/);
  assert.equal(toTex('[file](src/app.js) and [bad](javascript:alert(1))'), 'file and bad');
  assert.match(toTex('```\na\n   ├── b\n```'), /\\codeline\{0\}\{a\}\n\\codeline\{3\}\{\|-- b\}/);
  assert.match(toTex('Five < six & "seven" → eight ≤ nine ✓'), /Five < six \\& "seven" \\ensuremath\{\\rightarrow\} eight \\ensuremath\{\\leq\} nine \\ensuremath\{\\checkmark\}/);
  const deep = toTex('- 1\n  - 2\n    - 3\n      - 4\n        - 5\n          - 6');
  assert.equal(deep.match(/\\begin\{itemize\}/g).length, 4); assert.match(deep, /\\par -- 5/); assert.match(deep, /\\par -- 6/);
  assert.equal(firstLine('# Title\n\nThe **first** sentence. The second.'), 'The first sentence.');
});
test('the page version shows markup in a text as words', () => {
  const html = toHtml('<script>alert(1)</script>\n\n<img src=x onerror=1> [x](javascript:alert(1)) ![pic](https://example.com/a.png) __init__');
  assert.doesNotMatch(html, /<script|<img|javascript:|https:\/\/example/);
  assert.match(html, /&lt;script&gt;/); assert.match(html, /\[Picture: pic\]/); assert.match(html, /__init__/);
  const doc = documentOf({ name: '<b>Shop</b>', parts: [part('overview', 'overview', '<i>About</i>', 'Text.')] });
  assert.match(htmlDocument(doc), /&lt;b&gt;Shop&lt;\/b&gt;/); assert.match(htmlDocument(doc), /default-src 'none'/);
});
test('a document has its parts in reading order, with numbers, links and an index of the files it includes', () => {
  const parts = [part('goal', 'goal', 'Fast', 'Quick.'), part('server', 'part', 'Server', 'Answers.', { files: ['server/db.js', 'app.js'], links: ['order', 'gone'], changed: true }), part('order', 'flow', 'An order', '# An order\n\nStep by step.', { files: ['server/db.js'], links: ['server'] }),
    part('overview', 'overview', 'About', 'A shop.', { links: ['order', 'server', 'server'] })];
  const doc = documentOf({ name: 'Shop', parts });
  assert.deepEqual(doc.parts.map(item => [item.number, item.id]), [[1, 'overview'], [2, 'order'], [3, 'server'], [4, 'goal']]);
  assert.equal(doc.parts[1].text, 'Step by step.', 'the title is not repeated in the text');
  assert.deepEqual(doc.parts[2].links.map(item => item.id), ['order']); assert.deepEqual(doc.parts[0].links.map(item => item.id), ['order', 'server']);
  assert.deepEqual(folders(doc.parts).map(({ folder, files }) => [folder, files.map(file => [file.name, file.parts.map(item => item.number)])]), [['', [['app.js', [3]]]], ['server', [['db.js', [2, 3]]]]]);
  const source = latexDocument(doc);
  assert.match(source, /\\entry\{2\}\{An order\}\{part:2\}\{Step by step\.\}/); assert.match(source, /\\changednote/); assert.match(source, /\\section\*\{Files\}/);
  assert.ok(source.indexOf('\\section{About}') < source.indexOf('\\section*{Contents}')); assert.match(source, /Documentation, 26 December 2026/);
  const without = documentOf({ name: 'Shop', parts, ids: ['order', 'overview'], files: false });
  for (const text of [latexDocument(without), htmlDocument(without)]) { assert.doesNotMatch(text, /db\.js|Server|Quick/); assert.match(text, /An order/); }
  const single = latexDocument(documentOf({ name: 'Shop', parts, ids: ['server'] }));
  assert.doesNotMatch(single, /Contents|section\*\{Files\}/); assert.match(single, /\\section\*\{Server\}/);
  assert.throws(() => documentOf({ name: 'Shop', parts, ids: [] }), /Choose at least one part/);
});
test('secrets and the name of the own folder stay out of a document', () => {
  const home = 'C:\\Users\\Someone', text = privateText(`In C:\\Users\\Someone\\shop and c:/users/someone/shop the key is ghp_${'a1B2'.repeat(9)} and password = "hunter22hunter". The token: a random value.`, home);
  assert.equal(text, 'In ~\\shop and ~/shop the key is [removed] and password = "[removed]". The token: a random value.');
  assert.equal(privateText('-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY----- end', home), '[removed] end');
});
test('notes from agents become parts, and entries of the file scan do not', () => {
  const root = 'a'.repeat(64), section = (id, reference, more = {}) => ({ id, version: 1, deleted: false, section: { id, kind: 'interpretation', title: id, summary: `About ${id}.`, provenance: { kind: 'inferred', reference }, sourceRefs: [], flowRefs: [], ...more } });
  const entries = [section('sec_ui', `documentation:responsibility:${root}`, { sourceRefs: ['src_1', 'src_lost'] }), section('area_x', `initialize:${root}`), section('inv', 'inventory:1'), section('flow_buy', `documentation:flow:${root}`),
    section('sec_a', `maintenance:7`), section('sec_overview_' + 'a'.repeat(24), `documentation:overview:${root}`, { flowRefs: ['sec_ui'] }), section('goal', 'owner:1', { kind: 'intent' }), { ...section('old', `documentation:flow:${root}`), deleted: true }];
  const snapshot = { entries, journal: [{ updatedAt: 5, versions: [{ id: 'sec_ui' }] }, { updatedAt: 9, versions: [{ id: 'sec_ui' }, { id: 'sec_a' }] }] };
  const notes = noteParts(snapshot, { paths: new Map([['src_1', 'src/ui.js']]), changed: new Set(['sec_ui']) });
  assert.deepEqual(notes.map(note => [note.kind, note.title]), [['overview', 'sec_overview_' + 'a'.repeat(24)], ['flow', 'flow_buy'], ['part', 'sec_ui'], ['part', 'sec_a'], ['goal', 'goal']]);
  assert.deepEqual({ ...notes[2], text: undefined }, { id: 'note:sec_ui', kind: 'part', title: 'sec_ui', text: undefined, at: 9, changed: true, links: [], files: ['src/ui.js'] });
  assert.deepEqual([...new Set(noteParts(snapshot, { appendix: true }).map(note => note.kind))], ['note', 'goal']);
});
test('LaTeX makes the PDF, and Paddock prints the page itself when LaTeX is missing, fails or lacks a character', async t => {
  const folder = temporary(t), doc = documentOf({ name: 'Shop', parts: [part('overview', 'overview', 'About', 'Text.')] }), calls = [];
  const print = async (file, options) => { assert.match(fs.readFileSync(file, 'utf8'), /<h1>Shop<\/h1>/); calls.push(options); return Buffer.from('printed'); };
  const latex = { program: 'xelatex', options: ['--disable-installer'] };
  const engine = (code, log = '') => async (program, args, { cwd }) => { calls.push(args); fs.writeFileSync(path.join(cwd, 'document.log'), log); fs.writeFileSync(path.join(cwd, 'document.pdf'), '%PDF-1.7'); return { code, output: '' }; };
  assert.deepEqual(await documentPdf(doc, { latex, print, folder, execute: engine(0) }), { pdf: Buffer.from('%PDF-1.7'), latex: true });
  assert.equal(calls.length, 2, 'the page numbers need a second pass');
  assert.ok(calls[0].includes('-no-shell-escape') && calls[0].includes('--disable-installer'));
  for (const options of [{ latex: null }, { latex, execute: engine(1) }, { latex, execute: engine(0, 'Missing character: There is no x') }, { latex, execute: async () => { throw Error('gone'); } }])
    assert.deepEqual(await documentPdf(doc, { print, folder, paper: 'Letter', ...options }), { pdf: Buffer.from('printed'), latex: false });
  assert.deepEqual(calls.at(-1), { title: 'Shop documentation', paper: 'Letter' });
  await assert.rejects(documentPdf(doc, { latex: null, print: async () => { throw Error('gpu'); }, folder }), /The PDF could not be made\. Try again, or save/);
  const found = await findLatex({ find: name => /^lualatex/.test(name) ? '/tex/lualatex' : null, execute: async () => ({ code: 0, output: 'This is LuaHBTeX (TeX Live 2026)' }) });
  assert.deepEqual(found, { name: 'lualatex', program: '/tex/lualatex', options: [] });
  assert.equal(await findLatex({ find: () => null }), null);
});
test('an installed LaTeX accepts every shape of text', async t => {
  const latex = await findLatex(); if (!latex) return t.skip('This computer has no LaTeX.');
  const text = '# One\n\nText with 100% & #1 _a_ ~b~ {c} \\d $e$ ^f^ "g" → ≤ ✓ Árvíztűrő\n\n## Two\n\n- a\n  - b\n    - c\n      - d\n        - e\n\n1. x\n\n| a | b |\n|---|---:|\n| `c_d/e` | 1 |\n\n```\nif (x) {\n   ├── y\n}\n```\n\n> quote\n\n---\n\n' + 'long_name_'.repeat(20);
  const doc = documentOf({ name: '100% & Co. #1_{x}', parts: [part('overview', 'overview', 'About_#', text, { files: ['a_b/c#d.js'], links: ['b'] }), part('b', 'part', '50% \\ b', text, { files: ['a_b/c#d.js'], changed: true })] });
  const made = await documentPdf(doc, { latex, print: async () => assert.fail('LaTeX should make this document'), folder: temporary(t) });
  assert.equal(made.latex, true); assert.ok(made.pdf.length > 5000);
});
