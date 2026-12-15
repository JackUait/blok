import path from 'node:path';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import { playwright } from '@vitest/browser-playwright';
import angular from '@analogjs/vite-plugin-angular';
import { enableJsdomWebStorageGuard } from './scripts/jsdom-webstorage-guard.mjs';
const dirname = typeof __dirname !== 'undefined' ? __dirname : path.dirname(fileURLToPath(import.meta.url));
const cliPkg = JSON.parse(readFileSync(path.resolve(dirname, 'packages/cli/package.json'), 'utf-8')) as { version: string };

// Lets jsdom's Web Storage through on Node 26+. Shared with docs/vitest.config.ts —
// see scripts/jsdom-webstorage-guard.mjs for the full mechanism. The helper is
// version-gated: the raw flag is *rejected* by Node 20 ("not allowed in
// NODE_OPTIONS") and kills every worker at startup, which the inline copy this
// replaced did not account for while engines.node still claims ">=20.19.0".
// Must run at config-module evaluation, before the pool spawns any worker.
enableJsdomWebStorageGuard();

// Unit tests that read build output. CI's unit shards start before the build
// and skip them; Workspace Unit Tests runs them after it (ci-critical-path-law).
// The whole build folder, so a new test there cannot land in a shard by mistake.
const DIST_TESTS = [
  'test/unit/build/**',
  'test/unit/architecture/react-fixture-import-map-law.test.ts',
];

// More info at: https://storybook.js.org/docs/next/writing-tests/integrations/vitest-addon
export default defineConfig({
  define: {
    __CLI_VERSION__: JSON.stringify(cliPkg.version),
    // Vue runtime feature flags. The Vue adapter is authored as render functions
    // (no @vitejs/plugin-vue), so these globals aren't replaced by the SFC plugin;
    // defining them here silences Vue's "feature flag undefined" warnings under the
    // `unit` jsdom project where @vue/test-utils mounts the adapter components.
    __VUE_OPTIONS_API__: 'true',
    __VUE_PROD_DEVTOOLS__: 'false',
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
  },
  test: {
    // Off: Vitest never prunes this cache, so it grows without bound.
    fsModuleCache: false,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      thresholds: {
        statements: 85,
        lines: 85,
        functions: 84,
        branches: 80,
      },
      include: ['src/**/*.ts', 'src/**/*.tsx'],
      exclude: ['src/**/*.d.ts', 'src/**/__module.ts', 'src/**/index.ts', 'test/**', 'node_modules/**']
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          globals: true,
          environment: 'jsdom',
          include: ['test/unit/**/*.test.ts', 'test/unit/**/*.test.tsx'],
          // Angular tests need the Angular compiler plugin + zone.js setup, so
          // they run in the dedicated `unit-angular` project below.
          exclude: [
            'test/unit/angular/**',
            ...(process.env.BLOK_UNIT_WITHOUT_DIST === '1' ? DIST_TESTS : []),
          ],
          setupFiles: ['test/unit/vitest.setup.ts']
        },
      },
      {
        extends: true,
        test: {
          // Real app clipboards pasted through the full paste path (paste lab).
          // About 0.4s a case, so it runs apart from `unit`, one chunk file per
          // 100 cases: jsdom keeps about 8MB per pasted case.
          name: 'paste-lab',
          globals: true,
          environment: 'jsdom',
          include: ['test/paste-lab/**/*.test.ts'],
          setupFiles: ['test/unit/vitest.setup.ts']
        },
      },
      {
        extends: true,
        // Angular compiler for the adapter unit tests. NOTE: the plugin runs in
        // JIT mode under vitest (`jit = isTest`), and the signal-based
        // input()/output()/model()/viewChild() APIs are AOT-only — the JIT
        // compiler does not lower them. The adapter therefore uses classic
        // @Input()/@Output()/@ViewChild() decorators with internal
        // signal()/effect() for reactivity — same public template API.
        //
        // (An earlier version of this comment blamed ngtsc's file map not being
        // populated. That was a symptom of tsconfig.spec.json inheriting
        // `noEmit: true`, which starved the plugin's emit-based compile path and
        // killed this whole project — fixed there, not here. The JIT constraint
        // above is the real, still-standing reason.)
        plugins: [angular({ tsconfig: path.resolve(dirname, 'tsconfig.spec.json') })],
        test: {
          name: 'unit-angular',
          globals: true,
          environment: 'jsdom',
          include: ['test/unit/angular/**/*.test.ts'],
          setupFiles: ['test/unit/vitest.setup.ts', 'test/unit/angular/setup.ts']
        },
      },
      {
        extends: true,
        plugins: [
          // The plugin will run tests for the stories defined in your Storybook config
          // See options at: https://storybook.js.org/docs/next/writing-tests/integrations/vitest-addon#storybooktest
          storybookTest({
            configDir: path.join(dirname, '.storybook')
          })
        ],
        test: {
          name: 'storybook',
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({}),
            instances: [{
              browser: 'chromium'
            }]
          },
          setupFiles: ['.storybook/vitest.setup.ts']
        }
      }
    ]
  },
  resolve: {
    alias: {
      '@/types': path.resolve(__dirname, './types'),
      // The Angular adapter imports the Blok runtime via the package's own public
      // specifier (so ng-packagr externalizes it as a peer for consumers). In-repo
      // tests resolve it to the core source; unit tests mock it via vi.mock.
      '@bloklabs/react': path.resolve(__dirname, './packages/react/src/index.ts'),
      '@bloklabs/vue': path.resolve(__dirname, './packages/vue/src/index.ts'),
      '@bloklabs/core/adapters': path.resolve(__dirname, './src/adapters.ts'),
      '@bloklabs/core': path.resolve(__dirname, './src/blok.ts')
    }
  }
});