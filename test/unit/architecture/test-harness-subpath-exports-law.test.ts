import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Test-harness files import package subpaths (`pkg/setup-x`). A major bump can drop a
 * subpath from the package's `exports`; then every suite that loads the file fails at
 * import, before any test runs. Checking the exports map here names the broken import
 * instead of 42 empty suite failures.
 */

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..');

// Vitest configs and setupFiles. Add new harness files here.
const HARNESS_FILES = [
  'vitest.config.ts',
  'vitest.mutation.config.ts',
  'test/unit/vitest.setup.ts',
  'test/unit/angular/setup.ts',
  '.storybook/vitest.setup.ts',
];

const SPECIFIER = /(?:from\s+|import\s+|import\(\s*)['"]([^'"./][^'"]*)['"]/g;

const splitSpecifier = (spec: string): { name: string; subpath: string } => {
  const parts = spec.split('/');
  const nameLength = spec.startsWith('@') ? 2 : 1;

  return {
    name: parts.slice(0, nameLength).join('/'),
    subpath: ['.', ...parts.slice(nameLength)].join('/'),
  };
};

const exportsKeys = (exportsField: unknown): string[] | null => {
  if (exportsField === undefined || exportsField === null) {
    return null;
  }
  if (typeof exportsField === 'string' || Array.isArray(exportsField)) {
    return ['.'];
  }
  const keys = Object.keys(exportsField);

  // A map of conditions only (no "./" keys) describes the root entry.
  return keys.some((key) => key.startsWith('.')) ? keys : ['.'];
};

const subpathExported = (keys: string[], subpath: string): boolean =>
  keys.some((key) => {
    if (!key.includes('*')) {
      return key === subpath;
    }
    const [prefix, suffix] = key.split('*');

    return subpath.startsWith(prefix) && subpath.endsWith(suffix);
  });

const harnessSpecifiers = (): Array<{ file: string; spec: string }> =>
  HARNESS_FILES.filter((file) => existsSync(join(repoRoot, file))).flatMap((file) => {
    const source = readFileSync(join(repoRoot, file), 'utf-8');

    return [...source.matchAll(SPECIFIER)]
      .map((match) => match[1])
      .filter((spec) => !spec.startsWith('node:'))
      .map((spec) => ({ file, spec }));
  });

describe('test harness subpath exports law', () => {
  it('finds bare package imports in the harness files', () => {
    expect(harnessSpecifiers().length).toBeGreaterThan(0);
  });

  it('imports only subpaths each package exports', () => {
    const broken = harnessSpecifiers().flatMap(({ file, spec }) => {
      const { name, subpath } = splitSpecifier(spec);
      const manifestPath = join(repoRoot, 'node_modules', name, 'package.json');

      if (!existsSync(manifestPath)) {
        return [`${file}: ${spec} (package ${name} is not installed)`];
      }
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as { exports?: unknown };
      const keys = exportsKeys(manifest.exports);

      if (keys === null || subpathExported(keys, subpath)) {
        return [];
      }

      return [`${file}: ${spec} (${name} exports ${keys.join(', ')})`];
    });

    expect(broken).toEqual([]);
  });

  it('pins every @analogjs package to one version', () => {
    const manifest = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf-8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const all = { ...manifest.dependencies, ...manifest.devDependencies };
    const versions = new Set(
      Object.entries(all)
        .filter(([name]) => name.startsWith('@analogjs/'))
        .map(([, version]) => version)
    );

    expect(versions.size).toBeLessThanOrEqual(1);
  });
});
