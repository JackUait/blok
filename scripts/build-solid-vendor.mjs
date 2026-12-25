/**
 * Compiles the Solid e2e fixture app (`packages/solid/test/e2e`) for
 * `test/playwright/fixtures/solid-test.html`, once per major of Solid.
 *
 * The app is JSX, so each major's own plugin compiles it, on the BUILT package,
 * the way a consumer's app does. The core stays external: the fixture's import
 * map points it at /dist.
 *
 * Needs `packages/solid/dist`, and must run after build-react-vendor.mjs, which
 * empties the vendor folder.
 *
 * Output: test/playwright/fixtures/vendor/solid-app.mjs and solid1-app.mjs
 */

import path from 'path';
import { fileURLToPath } from 'url';
import solid2 from '@solidjs/vite-plugin';
import { build } from 'vite';
import solid1 from 'vite-plugin-solid';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = path.resolve(root, 'packages/solid/test/e2e');

const majors = [
  { fileName: 'solid-app.mjs', plugin: solid2(), alias: [] },
  {
    fileName: 'solid1-app.mjs',
    plugin: solid1(),
    // An app on Solid 1 has it as `solid-js`. Here that name is Solid 2.
    alias: [
      { find: /^@bloklabs\/solid$/, replacement: '@bloklabs/solid/solid1' },
      { find: /^solid-js(?=\/|$)/, replacement: 'solid-js-1' },
      { find: /^\.\/major$/, replacement: path.resolve(app, 'major.solid1.jsx') },
    ],
  },
];

for (const { fileName, plugin, alias } of majors) {
  await build({
    configFile: false,
    root,
    logLevel: 'warn',
    publicDir: false,
    plugins: [plugin],
    resolve: { alias },
    // A library build leaves this in the output, and a browser has no `process`.
    define: { 'process.env.NODE_ENV': '"production"' },
    build: {
      outDir: path.resolve(root, 'test/playwright/fixtures/vendor'),
      emptyOutDir: false,
      minify: false,
      lib: {
        entry: path.resolve(app, 'main.jsx'),
        formats: ['es'],
        fileName: () => fileName,
      },
      rolldownOptions: { external: /^@bloklabs\/core(\/|$)/ },
    },
  });

  console.log(`Solid fixture app written to test/playwright/fixtures/vendor/${fileName}`);
}
