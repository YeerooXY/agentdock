'use strict';
// The same document as document-latex.cjs, as a page Paddock prints itself. It is used on a PC
// without LaTeX and for text whose characters the LaTeX fonts do not have.
const { toHtml, escape } = require('./document-markup.cjs');
const { GROUPS, folders, dateText } = require('./project-document.cjs');

const STYLE = `@page { margin: 22mm 24mm 24mm; }
* { box-sizing: border-box; }
body { margin: 0; color: #16181d; font: 10.5pt/1.5 "Segoe UI", system-ui, -apple-system, "Noto Sans", sans-serif; overflow-wrap: anywhere; }
h1, h2, h3, h4, h5, h6 { color: #17233f; line-height: 1.25; break-after: avoid; }
h1 { margin: 0 0 4pt; font-size: 26pt; } .date { margin: 0 0 10pt; padding-bottom: 6pt; border-bottom: 1.4pt solid #2f5fb3; color: #5a6478; }
h2 { margin: 22pt 0 6pt; font-size: 15pt; } h2 .number { margin-right: .6em; color: #5a6478; }
h3, h4, h5, h6 { margin: 12pt 0 3pt; font-size: 11pt; }
p, ul, ol, table, pre, blockquote { margin: 0 0 7pt; } p, li { orphans: 2; widows: 2; } ul, ol { padding-left: 1.5em; }
code, pre { font: .9em/1.45 Consolas, Menlo, "DejaVu Sans Mono", monospace; } pre { padding: 6pt 8pt; background: #f1f4f9; white-space: pre-wrap; }
blockquote { margin-left: 1.5em; } hr { margin: 10pt 0; border: 0; } a { color: #2f5fb3; text-decoration: none; }
table { width: 100%; border-collapse: collapse; } th, td { min-width: 4.5em; padding: 2pt 8pt 2pt 0; vertical-align: top; } th:not([align]) { text-align: left; } th { border-bottom: .6pt solid #16181d; } tr { break-inside: avoid; }
.group { margin: 12pt 0 4pt; color: #2f5fb3; font-size: 11.5pt; } .entry { display: flex; gap: .8em; margin: 0 0 5pt; break-inside: avoid; } .entry > span { min-width: 1.6em; color: #5a6478; }
.entry p { margin: 0; color: #5a6478; font-size: 9.5pt; } .entry a { font-weight: 600; } .contents { break-after: page; }
.changed { color: #8a4b00; font-size: 9.5pt; } .aside { margin-top: 8pt; color: #5a6478; font-size: 9.5pt; } .aside b { margin-right: .7em; }
.files { columns: 2; column-gap: 24pt; font-size: 9.5pt; } .files div { break-inside: avoid-column; margin-bottom: 9pt; } .files b code { font-weight: 700; } .files p { margin: 0; } .files a { margin-left: .5em; }`;

const id = part => `part-${part.number}`, link = (part, text) => `<a href="#${id(part)}">${escape(text)}</a>`;
function partHtml(part, { files, single }) {
  return `<section><h2 id="${id(part)}">${single ? '' : `<span class="number">${part.number}</span>`}${escape(part.title)}</h2>${part.changed ? '<p class="changed">The code changed after this was written.</p>' : ''}${toHtml(part.text)}${
    part.links.length ? `<p class="aside"><b>See also</b>${part.links.map(item => link(item, `${item.number} ${item.title}`)).join(', ')}</p>` : ''}${
    files && part.files.length ? `<p class="aside"><b>Files</b>${part.files.map(file => `<code>${escape(file)}</code>`).join(', ')}</p>` : ''}</section>`;
}
function contentsHtml(parts) {
  return `<section class="contents"><h2>Contents</h2>${GROUPS.map(([kind, name]) => {
    const inside = parts.filter(part => part.kind === kind); if (!inside.length) return '';
    return `${name ? `<h3 class="group">${name}</h3>` : ''}${inside.map(part => `<div class="entry"><span>${part.number}</span><div>${link(part, part.title)}<p>${escape(part.line)}</p></div></div>`).join('')}`;
  }).join('')}</section>`;
}
function filesHtml(parts) {
  const list = folders(parts); if (!list.length) return '';
  return `<section><h2>Files</h2><p>The numbers name the parts that describe a file.</p><div class="files">${list.map(({ folder, files }) => `<div><b>${folder ? `<code>${escape(folder)}/</code>` : 'Top folder'}</b>${
    files.map(file => `<p><code>${escape(file.name)}</code>${file.parts.map(part => link(part, String(part.number))).join('')}</p>`).join('')}</div>`).join('')}</div></section>`;
}
function htmlDocument(doc) {
  const single = doc.parts.length === 1, [first, ...rest] = doc.parts, about = !single && first.kind === 'overview' ? first : null, others = about ? rest : doc.parts;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${escape(doc.name)} documentation</title><style>${STYLE}</style></head>
<body><h1>${escape(doc.name)}</h1><p class="date">Documentation, ${dateText(doc.updatedAt)}</p>
${about ? partHtml(about, { files: false }) : ''}${single ? '' : contentsHtml(others)}
${others.map(part => partHtml(part, { files: doc.files, single })).join('\n')}
${!single && doc.files ? filesHtml(doc.parts) : ''}</body></html>`;
}
module.exports = { htmlDocument };
