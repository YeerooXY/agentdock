'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { main } = require('../scripts/ui-rules-showcase.cjs');

// Every rule that a single snapshot can check. The bad page breaks each once; the good page follows all of them.
const RULES = ['accessibility-other', 'carousel-edge-fade', 'chrome-share', 'clock-format', 'control-alignment', 'control-name', 'control-spacing', 'covered-content', 'covered-start', 'dark-depth', 'dead-links', 'debug-leftovers',
  'emoji-in-chrome', 'exclamation-overuse', 'external-resources', 'fixed-viewport', 'focus-lost', 'focus-without-visible', 'folded-content', 'gradient-interpolation', 'hardcoded-secret', 'heading-punctuation',
  'horizontal-overflow', 'hsl-palette', 'icon-stroke-weight', 'image-alt', 'input-style-outliers', 'instruction-copy', 'low-contrast', 'mixed-tooltips', 'mouse-focus-ring', 'native-dialogs',
  'nested-boxes', 'nested-radius', 'no-focus-indicator', 'opaque-borders', 'page-lang', 'placeholder-text', 'reduced-motion-missing', 'selectable-controls', 'separator-glyphs',
  'sibling-layout', 'small-font', 'small-targets', 'stock-phrases', 'touching-text', 'unanimated-controls', 'unanimated-overlays', 'viewport-height', 'white-image-background'];

test('the bad version of the fixture shop trips every rule and the good version trips none', async t => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-showcase-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const write = process.stdout.write; process.stdout.write = () => true;
  let result; try { result = await main(out); } finally { process.stdout.write = write; }
  assert.deepEqual([...result.bad.keys()].sort(), RULES);
  assert.deepEqual([...result.good.keys()], []);
  assert.ok(fs.existsSync(path.join(out, 'REPORT.md')));
});
