import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

// Shared with the root vitest.config.ts. Must run before workers start.
import { enableJsdomWebStorageGuard } from '../../scripts/jsdom-webstorage-guard.mjs';

const dirname = path.dirname(fileURLToPath(import.meta.url));

enableJsdomWebStorageGuard();

const alias = {
  '@/types': path.resolve(dirname, '../../types'),
  '@bloklabs/core/view': path.resolve(dirname, '../../src/view/index.ts'),
  '@bloklabs/core/adapters': path.resolve(dirname, '../../src/adapters.ts'),
  '@bloklabs/core/locales': path.resolve(dirname, '../../src/locales.ts'),
  '@bloklabs/core': path.resolve(dirname, '../../src/blok.ts'),
};

const shared = {
  // Off: Vitest never prunes this cache, so it grows without bound.
  fsModuleCache: false,
  root: dirname,
  globals: true,
  setupFiles: [path.resolve(dirname, '../../test/unit/vitest.setup.ts')],
};

/**
 * Two projects: Svelte ships a browser build and a server build, and picks one
 * by resolve condition. Without `browser`, `mount` throws.
 */
export default defineConfig({
  test: {
    projects: [
      {
        cacheDir: path.resolve(dirname, '../../node_modules/.vite/blok-svelte-pkg'),
        plugins: [svelte({ configFile: false })],
        resolve: { alias, conditions: ['browser'] },
        test: {
          ...shared,
          name: 'client',
          environment: 'jsdom',
          include: ['test/**/*.test.ts'],
          exclude: ['test/**/*.ssr.test.ts'],
        },
      },
      {
        cacheDir: path.resolve(dirname, '../../node_modules/.vite/blok-svelte-pkg-ssr'),
        plugins: [svelte({ configFile: false })],
        resolve: { alias },
        test: {
          ...shared,
          name: 'ssr',
          environment: 'node',
          include: ['test/**/*.ssr.test.ts'],
        },
      },
    ],
  },
});
