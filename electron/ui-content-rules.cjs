'use strict';
// Rendered copy, page-fit and accessibility rules; see docs/ui-rules.md.
// inspectContent runs inside the page and must stay self-contained.
const fs = require('node:fs');

function inspectContent() {
  const visible = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility === 'visible' && Number(s.opacity) > 0; };
  const name = el => el.tagName.toLowerCase() + (el.id ? '#' + el.id : [...el.classList].slice(0, 2).map(c => '.' + c).join(''));
  const findings = [];
  const report = (id, items, message, threshold) => { if (items.length) findings.push({ id, count: items.length, ...(threshold ? { threshold } : {}), message, samples: [...new Set(items)].slice(0, 8) }); };
  const all = [...document.querySelectorAll('body *')].filter(el => !['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(el.tagName) && visible(el));
  // Text that belongs to this element rather than to a child with its own rule check.
  const own = el => [...el.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
  const text = el => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  const clip = value => value.length > 70 ? value.slice(0, 67) + '...' : value;
  const blocks = all.filter(el => own(el));

  report('placeholder-text', blocks.filter(el => /\blorem ipsum\b|\b(?:TODO|FIXME|TBD)\b|\bNaN\b|\bundefined\b|\[object Object\]|\{\{\s*\w+\s*\}\}|\bdemo version\b|\bplaceholder text\b/i.test(own(el))).map(el => `${name(el)}: "${clip(own(el))}"`),
    'Placeholder, debug or broken values are visible. Replace them with real content or remove them.');

  // Stock phrases that generated marketing copy reaches for; each says nothing specific about the page.
  const STOCK = /\bunlock (?:the|your)\b|\belevate (?:your|the)\b|\brevolutioni[sz]e\b|\bseamless(?:ly)?\b|\bnot just (?:an? )?[^.!?]{1,40}(?:,|—|–|-)\s*it'?s\b|\bwhether you'?re\b|\bgame[- ]changer\b|\bcutting[- ]edge\b|\bblazing[- ]fast\b|\breimagined\b|\btransform (?:your|the way)\b|\bnext level\b|\blook no further\b|\bpowered by ai\b|\bno credit card required\b|\bjoin (?:thousands|millions)\b|\btrusted by [\d,.]+\+?\b|\bready to (?:get started|transform)\b|\bunforgettable\b|\btimeless masterpiece\b|\bmust-watch\b|\bmade with (?:❤|love)\b|\bembark on\b|\bdelve into\b/i;
  report('stock-phrases', blocks.filter(el => STOCK.test(own(el))).map(el => `${name(el)}: "${clip(own(el))}"`),
    'Generic marketing phrases say nothing specific. State the actual fact, date, name or action instead.');

  // Emoji and pictographs inside headings, buttons and links read as decoration and are announced by screen readers.
  const EMOJI = /\p{Extended_Pictographic}/u;
  report('emoji-in-chrome', all.filter(el => el.matches('h1,h2,h3,h4,h5,h6,button,a[href],[role=button],summary,label') && EMOJI.test(text(el))).map(el => `${name(el)}: "${clip(text(el))}"`),
    'Emoji in headings, buttons or links. Use an icon with a text label, or plain text.');

  const exclaimed = blocks.filter(el => /!/.test(own(el).replace(/!=|<!/g, '')));
  if (exclaimed.length > 2) report('exclamation-overuse', exclaimed.map(el => `${name(el)}: "${clip(own(el))}"`), `${exclaimed.length} text blocks end or shout with "!". Use plain statements.`, 2);

  report('heading-punctuation', all.filter(el => /^H[1-6]$/.test(el.tagName) && /[.!]$/.test(text(el)) && !/\.\.\.$|…$/.test(text(el))).map(el => `${name(el)}: "${clip(text(el))}"`),
    'Headings end with a full stop or exclamation mark. Headings take no closing punctuation.');

  // Middle dots, bullets and em dashes as separators in short labels, metadata and headings.
  report('separator-glyphs', blocks.filter(el => own(el).length <= 80 && /\s[·•—]\s|^[·•]\s/.test(own(el))).map(el => `${name(el)}: "${clip(own(el))}"`),
    'Middle dots, bullets or em dashes separate short items. Use spacing, separate elements or an ordinary sentence.');

  report('instruction-copy', blocks.filter(el => /\b(?:click|tap|press) (?:the|here|below|on)\b|\bclick to\b|\b(?:choose|select|pick) [^.]{0,30}\bbelow\b|\bscroll down\b/i.test(own(el))).map(el => `${name(el)}: "${clip(own(el))}"`),
    'Text explains how to use an obvious control. Label the control clearly and remove the instruction.');

  report('dead-links', all.filter(el => el.matches('a') && (!el.hasAttribute('href') || /^#?$|^javascript:/i.test(el.getAttribute('href').trim())) && !el.getAttribute('role')).map(el => `${name(el)}: "${clip(text(el))}"`),
    'Links lead nowhere (href="#", empty or javascript:). Point them at real content or remove them.');

  // Short answers folded into expanders: facts people need should be visible. One long "more" section is fine.
  const folded = [...document.querySelectorAll('details:not([open])')].filter(d => d.querySelector('summary') && visible(d))
    .filter(d => { const body = (d.textContent || '').replace(d.querySelector('summary').textContent, '').replace(/\s+/g, ' ').trim(); return body && body.length <= 200; });
  if (folded.length >= 2) report('folded-content', folded.map(d => `details: "${clip(text(d.querySelector('summary')))}"`), `${folded.length} short answers are folded into expanders. Show short facts directly; keep expanders for long, secondary text.`, 2);

  // 12-hour clock times; 24-hour times read unambiguously outside US English.
  const lang = (document.documentElement.lang || '').toLowerCase();
  if (lang !== 'en-us') report('clock-format', blocks.filter(el => /\b(?:1[0-2]|0?[1-9])(?::[0-5]\d)?\s?(?:[AaPp]\.?[Mm]\.?)(?![\w])/.test(own(el))).map(el => `${name(el)}: "${clip(own(el))}"`),
    'Times use the 12-hour clock. Write 24-hour times such as 19:30 unless the page language is en-US.');

  report('horizontal-overflow', document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 ? [`page is ${document.documentElement.scrollWidth}px wide in a ${document.documentElement.clientWidth}px viewport`] : [],
    'The page scrolls sideways. Let the layout shrink to the viewport.');

  const viewport = document.querySelector('meta[name=viewport]')?.content || '';
  report('fixed-viewport', viewport && (!/width\s*=\s*device-width/i.test(viewport) || /user-scalable\s*=\s*(?:no|0)|maximum-scale\s*=\s*1(?:\.0)?\b/i.test(viewport)) ? [viewport] : [],
    'The viewport meta tag fixes the width or blocks zooming. Use width=device-width, initial-scale=1 and allow zoom.');

  // Fixed bars at the top hide whatever starts underneath them before any scrolling.
  const bars = all.filter(el => getComputedStyle(el).position === 'fixed' && el.getBoundingClientRect().top <= 0 && el.getBoundingClientRect().height < innerHeight / 2);
  const hidden = bars.flatMap(bar => { const r = bar.getBoundingClientRect();
    return blocks.filter(el => !bar.contains(el) && !el.contains(bar) && !bars.some(b => b.contains(el))).filter(el => { const t = el.getBoundingClientRect(); return t.top < r.bottom - 2 && t.bottom > r.top && t.left < r.right && t.right > r.left; })
      .map(el => `${name(el)} under ${name(bar)}`); });
  report('covered-start', hidden, 'Content at the top of the page sits under a fixed bar. Offset the content by the bar height or make the bar sticky.');

  // Touch targets: 44 px on coarse pointers, 24 px (WCAG 2.5.8) otherwise. Inline links in running text are exempt.
  const minimum = matchMedia('(pointer: coarse)').matches ? 44 : 24;
  const targets = all.filter(el => el.matches('button,a[href],[role=button],input:not([type=hidden]),select,summary,[onclick]') && !(el.matches('a') && el.closest('p,li') && !el.matches('.btn,[class*=button]')));
  // A check box is pressed through its label as well.
  const target = el => (el.matches('[type=checkbox],[type=radio]') && el.labels?.[0] || el).getBoundingClientRect();
  report('small-targets', targets.map(el => [el, target(el)]).filter(([, r]) => r.width < minimum - 0.5 || r.height < minimum - 0.5).map(([el, r]) => `${name(el)} ${Math.round(r.width)}x${Math.round(r.height)}px`),
    `Tap or click targets are smaller than ${minimum} x ${minimum} px. Enlarge the control or its padding.`, minimum);
  return { findings };
}

// axe-core results mapped to stable rule ids; anything else is grouped under accessibility-other.
const AXE = { 'color-contrast': 'low-contrast', 'image-alt': 'image-alt', 'html-has-lang': 'page-lang', 'html-lang-valid': 'page-lang', 'button-name': 'control-name', 'link-name': 'control-name', label: 'control-name', 'select-name': 'control-name' };
const AXE_MESSAGES = {
  'low-contrast': 'Text contrast is below WCAG AA (4.5:1, or 3:1 for large text).',
  'image-alt': 'Images have no alt text. Describe the picture, or use alt="" when it is decorative.',
  'page-lang': 'The page does not declare its language on <html lang>.',
  'control-name': 'Buttons, links or fields have no accessible name.',
  'accessibility-other': 'Other WCAG A/AA failures reported by axe-core.'
};
let axeSource;
async function inspectAccessibility(page) {
  axeSource ||= fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
  await page.addScriptTag({ content: axeSource });
  const violations = await page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] }, resultTypes: ['violations'] }))
    .violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target.join(' ')) })));
  const grouped = new Map();
  for (const v of violations) { const id = AXE[v.id] || 'accessibility-other'; grouped.set(id, [...(grouped.get(id) || []), ...v.nodes.map(node => id === 'accessibility-other' ? `${v.id}: ${node}` : node)]); }
  return { findings: [...grouped].map(([id, samples]) => ({ id, count: samples.length, message: AXE_MESSAGES[id], samples: [...new Set(samples)].slice(0, 8) })) };
}

module.exports = { inspectContent, inspectAccessibility };
