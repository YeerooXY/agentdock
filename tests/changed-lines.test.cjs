'use strict';
// The comparison of a changed file shows the lines that Git names, not the ones that its editor would find by itself.
const { test } = require('node:test'), assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');

test('new, gone and altered lines are the ones of Git, and only altered lines mark their words', async t => {
  const [{ changes }, { Chunk }, { Text }] = await Promise.all([import('../src/code-editor.js'), import('@codemirror/merge'), import('@codemirror/state')]);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-lines-')); t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const look = (before, after) => {
    const [a, b] = [['a', before], ['b', after]].map(([name, text]) => { const file = path.join(folder, name); fs.writeFileSync(file, text); return file; }); let patch = '';
    try { execFileSync('git', ['-c', 'core.autocrlf=false', 'diff', '--no-index', '-U0', a, b], { stdio: ['ignore', 'pipe', 'ignore'] }); } catch (error) { patch = String(error.stdout); }
    const places = [...patch.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)].map(place => place.slice(1).map(value => Number(value ?? 1))), old = Text.of(before.split('\n')), now = Text.of(after.split('\n'));
    return Chunk.build(old, now, { override: changes(places) }).map(chunk => ({ gone: old.sliceString(chunk.fromA, chunk.endA), new: now.sliceString(chunk.fromB, chunk.endB),
      words: chunk.changes.map(word => [old.sliceString(chunk.fromA + word.fromA, chunk.fromA + word.toA), now.sliceString(chunk.fromB + word.fromB, chunk.fromB + word.toB)]).filter(([x, y]) => x || y) }));
  };
  const text = 'import a\n\nfunction one() {\n  return 1;\n}\n\nfunction two() {\n  return 2;\n}\n';
  assert.deepEqual(look(text, text.replace('import a\n', 'import a\nimport b\n')), [{ gone: '', new: 'import b', words: [] }]);
  assert.deepEqual(look(text, text.replace('function two', 'function half() {\n  return 0.5;\n}\n\nfunction two')), [{ gone: '', new: 'function half() {\n  return 0.5;\n}\n', words: [] }], 'the place that Git chose');
  assert.deepEqual(look(text, text.replace('two()', 'second()')), [{ gone: 'function two() {', new: 'function second() {', words: [['two', 'second']] }]);
  assert.deepEqual(look(text, text.replace('  return 1;', '  const list = await load();')), [{ gone: '  return 1;', new: '  const list = await load();', words: [] }], 'another line');
  assert.deepEqual(look(text, text.replace('import a\n\n', '').replace('return 2', 'return 3')).map(item => [item.gone, item.new]), [['import a\n', ''], ['  return 2;', '  return 3;']]);
  assert.deepEqual(look('', 'a\nb\n'), [{ gone: '', new: 'a\nb', words: [] }]); assert.deepEqual(look('a\nb\n', ''), [{ gone: 'a\nb', new: '', words: [] }]);
  assert.deepEqual(look('a\nb', 'a\nb\nc').at(-1).new.split('\n').at(-1), 'c', 'without a line end');
});
