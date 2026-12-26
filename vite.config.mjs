import { defineConfig } from 'vite';
// The terminal library is its own chunk, and pictures are files. tests/bundle-budget.test.cjs
// keeps the application chunk from growing unnoticed.
export default defineConfig({ base: './', build: { outDir: 'dist', target: 'chrome130', assetsInlineLimit: 0, rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'xterm', test: /node_modules[\\/]@xterm[\\/]/ }] } } } } });
