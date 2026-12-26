'use strict';
// Documentation is written in Markdown. This turns it into LaTeX or HTML for the project's
// document. Every character of a text is text: nothing in it can act as a command.
const { Marked } = require('marked');

// In a text about code, __init__ is a name and not a bold word.
const names = { emStrong(src) { const name = /^__\w+?__/.exec(src)?.[0]; return name ? { type: 'text', raw: name, text: name } : false; } };
const gfm = new Marked({ gfm: true, tokenizer: names });
const blocks = text => gfm.lexer(String(text || ''));
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };
const decode = text => String(text ?? '').replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name) => ENTITIES[name]);
/** A web address, or nothing for a link into the repository. */
function webLink(href) {
  try { const url = new URL(href); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : ''; } catch { return ''; }
}

const TEX = { '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', $: '\\$', '&': '\\&', '#': '\\#', '%': '\\%', _: '\\_', '^': '\\textasciicircum{}', '~': '\\textasciitilde{}' };
// Latin Modern has no arrows and few relations; the math fonts do.
const MATH = { '→': '\\rightarrow', '←': '\\leftarrow', '↔': '\\leftrightarrow', '⇒': '\\Rightarrow', '⇔': '\\Leftrightarrow', '↑': '\\uparrow', '↓': '\\downarrow', '≤': '\\leq', '≥': '\\geq', '≠': '\\neq', '≈': '\\approx',
  '∞': '\\infty', '∈': '\\in', '∑': '\\sum', '√': '\\surd', '−': '-', '✓': '\\checkmark', '✔': '\\checkmark', '✗': '\\times', '✕': '\\times', '✘': '\\times' };
// Drawings of folders keep their shape with plain characters of the same width.
const LINES = { '─': '-', '━': '-', '│': '|', '┃': '|', '├': '|', '└': '`', '┌': '+', '┐': '+', '┘': '+', '┤': '|', '┬': '+', '┴': '+', '┼': '+' };
const either = table => new RegExp(`[${Object.keys(table).join('')}]`, 'g'), signs = either(MATH), lines = either(LINES);
const tex = value => String(value ?? '').replace(/[\x00-\x08\x0b-\x1f\x7f\u200b-\u200d\ufe0f]/g, '').replace(lines, char => LINES[char])
  .replace(/[\\{}$&#%_^~]/g, char => TEX[char]).replace(signs, char => `\\ensuremath{${MATH[char]}}`);
// A path or a long name may continue on the next line after these characters.
const breakable = value => [...String(value ?? '')].map(char => tex(char) + (/[/\\._:,;=&?()[\]-]/.test(char) ? '\\allowbreak{}' : '')).join('');
const code = value => `\\code{${breakable(value)}}`;
const words = value => decode(value).split(/(\S{31,})/).map((part, index) => index % 2 ? breakable(part) : tex(part)).join('');
const address = url => url.replace(/[\\{}^`~]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`).replace(/[%#&_]/g, '\\$&');

function inlineTex(tokens) {
  return (tokens || []).map(token => {
    if (token.type === 'strong') return `\\textbf{${inlineTex(token.tokens)}}`;
    if (token.type === 'em') return `\\emph{${inlineTex(token.tokens)}}`;
    if (token.type === 'codespan') return code(token.text);
    // A line through each word: a text somebody crossed out never reads like a valid one.
    if (token.type === 'del') return plain(token.tokens).split(/\s+/).filter(Boolean).map(word => `\\struck{${tex(word)}}`).join(' ');
    if (token.type === 'br') return '\\hskip0pt\\newline{}';
    if (token.type === 'image') return tex(`[Picture: ${decode(token.text) || 'without a description'}]`);
    if (token.type === 'link') { const url = webLink(token.href), text = inlineTex(token.tokens); return url ? `\\href{${address(url)}}{${text}}` : text; }
    if (token.tokens?.length) return inlineTex(token.tokens);
    return words(token.type === 'html' ? token.raw : token.text ?? token.raw);
  }).join('');
}
const codeLines = text => String(text).replace(/\t/g, '    ').split('\n').map(line => {
  const indent = line.match(/^ */)[0].length;
  return `\\codeline{${indent}}{${breakable(line.slice(indent)).replace(/ {2,}/g, run => '\\ '.repeat(run.length))}}`;
}).join('\n');
/** Columns share the width by how much they hold. */
function columns(token) {
  const size = cell => Math.min(60, Math.max(10, decode(cell.text).length));
  const weights = token.header.map((cell, index) => Math.max(size(cell), token.rows.reduce((sum, row) => sum + size(row[index] || { text: '' }), 0) / Math.max(1, token.rows.length)));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight, index) => `>{\\ragged${token.align[index] === 'right' ? 'left' : 'right'}\\arraybackslash}p{\\dimexpr ${(weight / total).toFixed(3)}\\linewidth-2\\tabcolsep\\relax}`).join('');
}
function listTex(token, depth) {
  // LaTeX allows four levels of a list. Deeper items stay on the last one.
  const items = token.items.map(item => {
    const text = `${item.task ? item.checked ? 'Done: ' : 'Open: ' : ''}${blocksTex(item.tokens, depth + 1).trim()}`;
    return depth > 3 ? `\\par -- ${text}` : `\\item ${text.startsWith('[') ? '{}' : ''}${text || '{}'}`;
  }).join('\n');
  if (depth > 3) return `${items}\n\n`;
  const kind = token.ordered ? 'enumerate' : 'itemize', start = token.ordered && Number(token.start) > 1 ? `\\setcounter{enum${['i', 'ii', 'iii', 'iv'][depth]}}{${Number(token.start) - 1}}\n` : '';
  return `\\begin{${kind}}\n${start}${items}\n\\end{${kind}}\n\n`;
}
function blocksTex(tokens, depth = 0) {
  const headings = (tokens || []).filter(token => token.type === 'heading').map(token => token.depth), top = Math.min(...headings);
  return (tokens || []).map(token => {
    if (['space', 'def', 'checkbox'].includes(token.type)) return '';
    if (token.type === 'heading') return `\\${token.depth === top ? 'parthead' : 'partsubhead'}{${inlineTex(token.tokens)}}\n\n`;
    if (token.type === 'list') return listTex(token, depth);
    if (token.type === 'code') return `\\begin{codeblock}\n${codeLines(token.text)}\n\\end{codeblock}\n\n`;
    if (token.type === 'blockquote') return `\\begin{quote}\n${blocksTex(token.tokens, depth).trim()}\n\\end{quote}\n\n`;
    if (token.type === 'hr') return '\\medskip\n\n';
    if (token.type === 'table') {
      const row = (cells, bold) => `${token.header.map((_, index) => { const text = inlineTex(cells[index]?.tokens); return bold ? `\\textbf{${text}}` : text; }).join(' & ')}\\tabularnewline`;
      return `\\begin{longtable}{${columns(token)}}\n${row(token.header, true)}\\tablerule\n\\endhead\n${token.rows.map(cells => row(cells)).join('\n')}\n\\end{longtable}\n\n`;
    }
    return `${token.tokens ? inlineTex(token.tokens) : words(token.text ?? token.raw)}${token.type === 'text' ? '\n' : '\n\n'}`;
  }).join('');
}
const toTex = text => blocksTex(blocks(text)).trim();

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const page = new Marked({ gfm: true, tokenizer: names, renderer: {
  html: ({ raw }) => escape(raw),
  heading({ tokens, depth }) { return `<h${Math.min(6, depth + 2)}>${this.parser.parseInline(tokens)}</h${Math.min(6, depth + 2)}>\n`; },
  checkbox: ({ checked }) => checked ? 'Done: ' : 'Open: ',
  image: ({ text }) => escape(`[Picture: ${text || 'without a description'}]`),
  link({ href, tokens }) { const url = webLink(href), text = this.parser.parseInline(tokens); return url ? `<a href="${escape(url)}">${text}</a>` : text; }
} });
const toHtml = text => page.parse(String(text || ''));

const plain = tokens => (tokens || []).map(token => token.type === 'br' ? ' ' : token.type === 'del' ? '' : token.tokens?.length ? plain(token.tokens) : decode(token.text ?? '')).join('');
/** The first sentence of a text, without its marks. */
function firstLine(text, max = 170) {
  const found = blocks(text).find(token => token.type === 'paragraph'), line = plain(found?.tokens).replace(/\s+/g, ' ').trim();
  const sentence = line.match(/^.*?[.!?](?=\s|$)/)?.[0] || line;
  return sentence.length > max ? `${sentence.slice(0, max - 1).trimEnd()}…` : sentence;
}
module.exports = { toTex, toHtml, firstLine, tex, code, escape };
