import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Shared with the root vitest.config.ts. Must run before workers start.
import { enableJsdomWebStorageGuard } from '../../scripts/jsdom-webstorage-guard.mjs';

const dirname = path.dirname(fileURLToPath(import.meta.url));

enableJsdomWebStorageGuard();

const core = [
  { find: /^@\/types(?=\/|$)/, replacement: path.resolve(dirname, '../../types') },
  { find: /^@bloklabs\/core\/view$/, replacement: path.resolve(dirname, '../../src/view/index.ts') },
  { find: /^@bloklabs\/core\/adapters$/, replacement: path.resolve(dirname, '../../src/adapters.ts') },
  { find: /^@bloklabs\/core\/locales$/, replacement: path.resolve(dirname, '../../src/locales.ts') },
  { find: /^@bloklabs\/core$/, replacement: path.resolve(dirname, '../../src/blok.ts') },
];

/**
 * Tests are written against the Solid 2 names. Here they get Solid 1: its
 * runtime file, its stores, its core, and its DOM package in place of `@solidjs/web`.
 */
const solid1 = [
  { find: /^(?:\.{1,2}\/)+(?:src\/)?solid-runtime$/, replacement: path.resolve(dirname, 'src/solid-runtime.solid1.ts') },
  {
    find: /^(?:\.{1,2}\/)+(?:fixtures\/)?make-store$/,
    replacement: path.resolve(dirname, 'test/fixtures/make-store.solid1.ts'),
  },
  { find: /^@solidjs\/web$/, replacement: 'solid-js-1/web' },
  { find: /^solid-js(?=\/|$)/, replacement: 'solid-js-1' },
];

const shared = {
  // Off: Vitest never prunes this cache, so it grows without bound.
  fsModuleCache: false,
  root: dirname,
  globals: true,
  setupFiles: [path.resolve(dirname, '../../test/unit/vitest.setup.ts'), path.resolve(dirname, 'test/fixtures/setup.ts')],
  // Node would load Solid's server build, and a second copy beside the aliased one.
  server: { deps: { inline: [/solid-js/, /@solidjs/] } },
};

const majors = [
  { name: 'solid2', alias: core },
  { name: 'solid1', alias: [...solid1, ...core] },
];

/** Each major in a browser build and in its server build. */
export default defineConfig({
  test: {
    projects: majors.flatMap(({ name, alias }) => [
      {
        cacheDir: path.resolve(dirname, `../../node_modules/.vite/blok-solid-${name}`),
        // Solid 2 throws on a bad write only in its development build.
        resolve: { alias, conditions: ['browser', 'development'] },
        test: {
          ...shared,
          name,
          environment: 'jsdom',
          include: ['test/**/*.test.ts'],
          exclude: ['test/**/*.ssr.test.ts'],
        },
      },
      {
        cacheDir: path.resolve(dirname, `../../node_modules/.vite/blok-solid-${name}-ssr`),
        resolve: { alias },
        test: { ...shared, name: `${name}-ssr`, environment: 'node', include: ['test/**/*.ssr.test.ts'] },
      },
    ]),
  },
});
