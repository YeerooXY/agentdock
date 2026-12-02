'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { scriptFindings, inspectShippedCode } = require('../electron/ui-code-rules.cjs');
const { cssFindings } = require('../electron/ui-source-rules.cjs');
const ids = found => found.map(f => f.id);

test('credentials written into browser code are reported; references and placeholders are not', () => {
  assert.deepEqual(ids(scriptFindings('a.js', "const CONFIG = { adminPassword: 'Popcorn!2024', tmdbApiKey: '8f3a9c2e7b1d4f6a' };")), ['hardcoded-secret', 'hardcoded-secret']);
  // A bare "token" name is too common (csrfToken, pageToken) to count; the key format itself is caught.
  const syntheticToken = 'ghp_' + 'X'.repeat(36);
  assert.deepEqual(ids(scriptFindings('a.js', `const token = "${syntheticToken}";`)), ['hardcoded-secret']);
  for (const safe of ["const password = document.getElementById('password').value;", "const apiKey = process.env.API_KEY;",
    "const secret = '';", "const apiKey = 'your-api-key';", "input.type = 'password';", "const passwordLabel = 'Password';"])
    assert.deepEqual(ids(scriptFindings('a.js', safe)), [], safe);
});

test('debug output, TODO notes and blocking dialogs are reported', () => {
  assert.deepEqual(ids(scriptFindings('a.js', "console.log('ready');\n// TODO: move to env\nalert('Saved');\nwindow.confirm('Sure?');")),
    ['debug-leftovers', 'debug-leftovers', 'native-dialogs', 'native-dialogs']);
  assert.deepEqual(ids(scriptFindings('a.js', "logger.alert('x'); const todo = list.filter(t => !t.done);")), []);
});

test('only the scripts and styles a page loads are scanned, and remote ones are reported', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-code-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'index.html'), '<link rel="stylesheet" href="https://fonts.googleapis.com/css2"><script src="app.js"></script><!-- TODO: launch -->');
  fs.writeFileSync(path.join(root, 'app.js'), "const apiKey = 'abcdef123456';");
  fs.writeFileSync(path.join(root, 'tool.js'), "console.log('not loaded by any page');");
  const result = inspectShippedCode(root);
  assert.deepEqual(result.findings.map(f => [f.id, f.count]), [['hardcoded-secret', 1], ['debug-leftovers', 1], ['external-resources', 1]]);
});

test('an infinite animation is reported even when the stylesheet has no reduced-motion block', () => {
  assert.deepEqual(ids(cssFindings('a.css', '.blob { animation: float 8s ease-in-out infinite; }')).sort(), ['looping-animation', 'reduced-motion-missing']);
});
