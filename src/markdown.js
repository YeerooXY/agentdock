import { Marked } from 'marked';
import DOMPurify from 'dompurify';

import { escapeHtml as escape } from './html-escape.js';
// In a text about code, __init__ is a name and not a bold word (electron/document-markup.cjs has the same rule).
const names = { emStrong(src) { const name = /^__\w+?__/.exec(src)?.[0]; return name ? { type: 'text', raw: name, text: name } : false; } };
const markdown = new Marked({ gfm: true, tokenizer: names, renderer: {
  html: ({ text }) => escape(text),
  // Reports must not make network requests simply because someone previews them.
  // Task lists are read-only here; a labelled mark reads better than a disabled, unlabelled checkbox.
  checkbox: ({ checked }) => `<span class="markdown-task" role="img" aria-label="${checked ? 'Done' : 'Not done'}">${checked ? '☑' : '☐'}</span> `,
  image: ({ text }) => `<span class="markdown-image">Image: ${escape(text || 'open the image separately')}</span>`,
  link({ href, tokens }) {
    const label = this.parser.parseInline(tokens);
    try {
      const url = new URL(href);
      if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return `<a href="${escape(url.href)}" rel="noopener noreferrer">${label}</a>`;
    } catch {}
    return `<span title="${escape(href)}">${label}</span>`;
  },
} });

export function renderMarkdown(text) {
  return DOMPurify.sanitize(markdown.parse(String(text || '')), {
    ALLOWED_TAGS: ['p','br','hr','h1','h2','h3','h4','h5','h6','ul','ol','li','strong','em','del','blockquote','pre','code','table','thead','tbody','tr','th','td','a','span','input'],
    ALLOWED_ATTR: ['href','title','rel','class','start','align','type','disabled','checked','role','aria-label'],
    ALLOW_DATA_ATTR: false,
  });
}
