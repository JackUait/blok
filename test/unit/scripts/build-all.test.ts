import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildTasks } from '../../../scripts/build-all.mjs';
import { preflightTasks } from '../../../scripts/release-preflight.mjs';

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

interface GraphTask {
  name: string;
  cmd: string;
  deps?: string[];
  timeoutMs?: number;
}

const byName = (tasks: GraphTask[]): Map<string, GraphTask> => new Map(tasks.map((t) => [t.name, t]));

describe('lint script', () => {
  it('uses full-project native caches and bounded ESLint concurrency', () => {
    const manifest = JSON.parse(
      readFileSync(join(process.cwd(), 'package.json'), 'utf8')
    ) as { scripts?: Record<string, string> };
    const lint = manifest.scripts?.lint;

    expect(lint).toContain('ESLINT_CONCURRENCY=off');
    expect(lint).toContain(
      'if [ ! -f node_modules/.cache/blok-eslint ]; then ESLINT_CONCURRENCY=4; ESLINT_CACHE=cold; fi'
    );
    expect(lint).toContain(
      'eslint . --concurrency=$ESLINT_CONCURRENCY --cache --cache-location node_modules/.cache/blok-eslint --cache-strategy content'
    );
    expect(lint).toContain(
      'tsc --noEmit --incremental --tsBuildInfoFile node_modules/.cache/blok-lint.tsbuildinfo'
    );
    expect(lint).toContain('Lint: ESLint');
    expect(lint).toContain('Lint: TypeScript');
    expect(lint).toContain('ESLINT_SECONDS=');
    expect(lint).toContain('TSC_SECONDS=');
    expect(lint).toContain('ESLINT_EXIT=$?');
    expect(lint).toContain('TSC_EXIT=$?');
    expect(lint).toContain(
      'if [ $ESLINT_EXIT -ne 0 ] || [ $TSC_EXIT -ne 0 ]; then exit 1; fi'
    );
  });

  it('restores native lint caches in CI and saves them only after a green run', () => {
    const workflow = readFileSync(
      join(process.cwd(), '.github/workflows/ci.yml'),
      'utf8'
    );

    expect(workflow).toMatch(/uses: actions\/cache\/restore@[0-9a-f]{40} # v6\.1\.0/);
    expect(workflow).toContain('node_modules/.cache/blok-eslint');
    expect(workflow).toContain('node_modules/.cache/blok-lint.tsbuildinfo');
    expect(workflow).toContain('restore-keys:');
    expect(workflow).toMatch(/uses: actions\/cache\/save@[0-9a-f]{40} # v6\.1\.0/);
    // ESLint's cache persists per-file results INCLUDING errors, keyed only on
    // each file's own content — a cache saved from a red run replays stale
    // typed-lint errors on every later run, so saving must be gated on green.
    expect(workflow).toContain("if: success() && steps.lint-cache.outputs.cache-hit != 'true'");
    expect(workflow).toContain('key: ${{ steps.lint-cache.outputs.cache-primary-key }}');
  });
});

describe('buildTasks', () => {
  it('covers every step of the former serial `yarn build` chain, unchanged', () => {
    const cmds = buildTasks({ mode: 'production' }).map((t) => t.cmd);

    expect(cmds).toContain('node scripts/generate-fonts.mjs');
    expect(cmds).toContain('npx vite build --mode production');
    expect(cmds).toContain('npx vite build --config vite.config.iife.mjs --mode production');
    expect(cmds).toContain('npx vite build --config vite.config.umd.mjs --mode production');
    expect(cmds).toContain('node scripts/build-locales.mjs');
    expect(cmds).toContain('node scripts/build-angular.mjs');
    expect(cmds).toContain('yarn workspace @bloklabs/react build');
    expect(cmds).toContain('yarn workspace @bloklabs/vue build');
    expect(cmds).toContain('yarn workspace @bloklabs/svelte build');
    expect(cmds).toContain('yarn workspace @bloklabs/solid build');
    expect(cmds).toContain('yarn workspace @bloklabs/presets build');
    expect(cmds).toContain('yarn workspace @bloklabs/server build');
    expect(cmds).toContain('node scripts/build-server-runtime.mjs');
    expect(cmds).toContain('node scripts/override/generate-override-entries.mjs');
    expect(cmds).toHaveLength(14);
  });

  it('orders dist/ writers after the main build (which empties dist/) and everything after fonts', () => {
    const tasks = byName(buildTasks({ mode: 'production' }));

    expect(tasks.get('main')?.deps).toContain('fonts');

    for (const name of ['iife', 'umd', 'locales', 'angular']) {
      expect(tasks.get(name)?.deps, `${name} must wait for main (emptyOutDir)`).toContain('main');
    }
  });

  it('lets react, vue, svelte and solid build independently of the core dist (core is external)', () => {
    const tasks = byName(buildTasks({ mode: 'production' }));

    expect(tasks.get('react')?.deps ?? []).not.toContain('main');
    expect(tasks.get('vue')?.deps ?? []).not.toContain('main');
    expect(tasks.get('svelte')?.deps ?? []).not.toContain('main');
    expect(tasks.get('solid')?.deps ?? []).not.toContain('main');
  });

  it('includes the CLI build when requested, independent of the core dist', () => {
    const tasks = byName(buildTasks({ mode: 'production', withCli: true }));

    expect(tasks.get('cli')?.cmd).toBe('node scripts/build-cli.mjs');
    expect(tasks.get('cli')?.deps ?? []).not.toContain('main');
    expect(buildTasks({ mode: 'production' }).some((t) => t.name === 'cli')).toBe(false);
  });

  it.each(['production', 'test'])('includes MCP with the CLI in %s mode, independent of core dist', (mode) => {
    const tasks = byName(buildTasks({ mode, withCli: true }));

    expect(tasks.get('mcp')?.cmd).toBe('node scripts/build-mcp.mjs');
    expect(tasks.get('mcp')?.deps).toEqual(['fonts']);
    expect(buildTasks({ mode }).some((task) => task.name === 'mcp')).toBe(false);
  });

  it('gives every build step a hang-guard timeout', () => {
    for (const task of buildTasks({ mode: 'production', withCli: true }) as GraphTask[]) {
      expect(task.timeoutMs, `${task.name} needs a timeout`).toBeGreaterThan(0);
    }
  });

  it('test mode covers every step of the former serial `yarn build:test` chain', () => {
    const tasks = byName(buildTasks({ mode: 'test' }));

    expect(tasks.get('main')?.cmd).toBe('npx vite build --mode test');
    expect(tasks.get('locales')?.cmd).toBe('node scripts/build-locales.mjs test');
    expect(tasks.get('react-vendor')?.cmd).toBe('node scripts/build-react-vendor.mjs');
    expect(tasks.get('vue-vendor')?.cmd).toBe('node scripts/build-vue-vendor.mjs');
    expect(tasks.get('svelte-vendor')?.cmd).toBe('node scripts/build-svelte-vendor.mjs');
    expect(tasks.get('solid-vendor')?.cmd).toBe('node scripts/build-solid-vendor.mjs');
    expect(tasks.get('angular-vendor')?.cmd).toBe('node scripts/build-angular-vendor.mjs');
    expect(tasks.get('override-entries')?.cmd).toBe('node scripts/override/generate-override-entries.mjs');
    expect(tasks.get('override-payload')?.cmd).toBe('node scripts/override/sync.mjs');
    expect(tasks.get('presets')?.cmd).toBe('yarn workspace @bloklabs/presets build');
    expect(tasks.get('server')?.cmd).toBe('yarn workspace @bloklabs/server build');
    expect(tasks.get('server-runtime')?.cmd).toBe('node scripts/build-server-runtime.mjs');
    expect(buildTasks({ mode: 'test' })).toHaveLength(20);
  });

  it('test mode stages the override payload only after every dist writer', () => {
    // sync.mjs mirrors dist/ into the extension for tier-2 routes; running it
    // beside the dist builds staged a half-built tree (blok.umd.js missing).
    const tasks = byName(buildTasks({ mode: 'test' }));

    for (const distWriter of ['main', 'iife', 'umd', 'locales', 'override-entries']) {
      expect(tasks.get('override-payload')?.deps).toContain(distWriter);
    }
  });

  it('test mode orders vendor writers after react-vendor, which rm -rfs the shared vendor dir', () => {
    const tasks = byName(buildTasks({ mode: 'test' }));

    expect(tasks.get('vue-vendor')?.deps).toContain('react-vendor');
    expect(tasks.get('svelte-vendor')?.deps).toContain('react-vendor');
    expect(tasks.get('solid-vendor')?.deps).toContain('react-vendor');
    expect(tasks.get('angular-vendor')?.deps).toContain('react-vendor');
  });

  it('test mode compiles the Svelte and Solid fixtures only after the packages they load are built', () => {
    const tasks = byName(buildTasks({ mode: 'test' }));

    expect(tasks.get('svelte-vendor')?.deps).toContain('svelte');
    expect(tasks.get('solid-vendor')?.deps).toContain('solid');
  });

  it('test mode starts vendor bundles only after fonts, the sole src/ writer', () => {
    // fonts regenerates src/styles/fonts.css; if a vendor artifact could
    // predate it, the e2e freshness check would see src newer than the
    // oldest artifact and rebuild on every run.
    const tasks = byName(buildTasks({ mode: 'test' }));

    expect(tasks.get('react-vendor')?.deps).toContain('fonts');
  });

  it('keeps the e2e vendor bundles and test-arg locales out of the production graph', () => {
    const tasks = buildTasks({ mode: 'production' }) as GraphTask[];

    expect(tasks.some((t) => t.name.includes('vendor'))).toBe(false);
    expect(byName(tasks).get('locales')?.cmd).toBe('node scripts/build-locales.mjs');
  });

  it('runs build:test through the parallel orchestrator and keeps e2e scripts build-free', () => {
    const manifest = JSON.parse(
      readFileSync(join(process.cwd(), 'package.json'), 'utf8')
    ) as { scripts: Record<string, string> };

    expect(manifest.scripts['build:test']).toBe('node scripts/build-all.mjs --mode test');

    // The e2e scripts must NOT rebuild unconditionally — global-setup already
    // performs a staleness-checked build, so a `yarn build:test &&` prefix
    // just re-pays the full build on every invocation.
    for (const [name, script] of Object.entries(manifest.scripts)) {
      if (name === 'e2e' || name.startsWith('e2e:')) {
        expect(script, `${name} must rely on global-setup's staleness-checked build`).not.toContain('build:test');
      }
    }
  });
});

describe('preflightTasks', () => {
  it('runs the exact same checks as the former serial preflight (eslint, tsc, vitest)', () => {
    const tasks = preflightTasks() as GraphTask[];
    const cmds = tasks.map((t) => t.cmd);

    expect(cmds).toContain('npx eslint . --concurrency=4');
    expect(cmds).toContain('npx tsc --noEmit --incremental --tsBuildInfoFile node_modules/.cache/blok-preflight.tsbuildinfo');
    expect(cmds).toContain('npx vitest run --project=unit --project=unit-angular --testTimeout=20000 --reporter=default --reporter=json --outputFile.json=node_modules/.cache/blok-preflight-vitest.json');
    expect(cmds).toHaveLength(3);
  });

  it('declares no dependencies so all three checks run concurrently', () => {
    for (const task of preflightTasks() as GraphTask[]) {
      expect(task.deps ?? []).toEqual([]);
    }
  });
});
