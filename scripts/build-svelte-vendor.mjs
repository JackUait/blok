/**
 * Compiles the Svelte e2e fixture app (`packages/svelte/test/e2e`) for
 * `test/playwright/fixtures/svelte-test.html`.
 *
 * `@bloklabs/svelte` ships uncompiled components, so a page cannot load the
 * package itself. This compiles the BUILT package the way a consumer's app does.
 * The core stays external: the fixture's import map points it at /dist.
 *
 * Needs `packages/svelte/dist`, and must run after build-react-vendor.mjs, which
 * empties the vendor folder.
 *
 * Output: test/playwright/fixtures/vendor/svelte-app.mjs
 */

import path from 'path';
import { fileURLToPath } from 'url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { build } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

await build({
  configFile: false,
  root,
  logLevel: 'warn',
  publicDir: false,
  plugins: [svelte({ configFile: false })],
  // A library build leaves this in the output, and a browser has no `process`.
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: path.resolve(root, 'test/playwright/fixtures/vendor'),
    emptyOutDir: false,
    minify: false,
    lib: {
      entry: path.resolve(root, 'packages/svelte/test/e2e/main.ts'),
      formats: ['es'],
      fileName: () => 'svelte-app.mjs',
    },
    rolldownOptions: { external: /^@bloklabs\/core(\/|$)/ },
  },
});

console.log('Svelte fixture app written to test/playwright/fixtures/vendor/svelte-app.mjs');
