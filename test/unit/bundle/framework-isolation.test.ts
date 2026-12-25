import { readFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';

/**
 * Framework-weight isolation guard.
 *
 * Each framework adapter ships from its own package entry (`@bloklabs/core`,
 * `/react`, `/vue`, `/svelte`, `/solid`, `/angular`, `/tools`, `/full`, `/markdown`). A consumer who
 * imports one entry must never pull in another framework's code. We prove this
 * at the source level by walking each entry's static + dynamic import graph and
 * asserting it never crosses into a sibling framework's directory and never
 * imports a foreign framework runtime.
 *
 * Source-level is the right altitude: adapter code is inert
 * without importing its runtime, so a source graph that never reaches another
 * adapter dir (and never imports a foreign runtime) cannot produce a bundle that
 * carries that framework's weight. This runs without a build, so it catches
 * regressions the moment they're written.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '..', '..', '..');
const SRC = path.join(REPO, 'src');

const FRAMEWORK_DIRS = {
  react: path.join(REPO, 'packages', 'react', 'src'),
  vue: path.join(REPO, 'packages', 'vue', 'src'),
  svelte: path.join(REPO, 'packages', 'svelte', 'src'),
  solid: path.join(REPO, 'packages', 'solid', 'src'),
  angular: path.join(REPO, 'packages', 'angular', 'src'),
} as const;

const SOURCE_DIRS = [SRC, ...Object.values(FRAMEWORK_DIRS)];

type Framework = keyof typeof FRAMEWORK_DIRS;

const RUNTIME_MATCHERS: Record<Framework, (spec: string) => boolean> = {
  react: (s) => s === 'react' || s.startsWith('react/') || s === 'react-dom' || s.startsWith('react-dom/'),
  vue: (s) => s === 'vue' || s.startsWith('vue/'),
  svelte: (s) => s === 'svelte' || s.startsWith('svelte/'),
  // In the repo Solid 1 is installed as `solid-js-1`.
  solid: (s) => /^solid-js(-1)?(\/|$)/.test(s) || s.startsWith('@solidjs/'),
  angular: (s) => s === '@angular/core' || s.startsWith('@angular/'),
};

/** Extract every static-import, re-export, and dynamic-import specifier. */
function extractSpecifiers(code: string): string[] {
  const out = new Set<string>();
  const staticRe = /(?:import|export)\b[^'"]*?from\s*['"]([^'"]+)['"]/g;
  const sideEffectRe = /import\s*['"]([^'"]+)['"]/g;
  const dynamicRe = /import\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const re of [staticRe, sideEffectRe, dynamicRe]) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(code)) !== null) {
      out.add(m[1]);
    }
  }
  return [...out];
}

/** Resolve a relative specifier to a concrete source file, or null. */
function resolveRelative(fromFile: string, spec: string): string | null {
  const base = path.resolve(path.dirname(fromFile), spec);
  const candidates = [
    // The Svelte package writes `./x.js` for `x.ts`.
    ...(base.endsWith('.js') ? [`${base.slice(0, -3)}.ts`] : []),
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
    base,
  ];
  for (const c of candidates) {
    if (existsSync(c) && statSync(c).isFile()) {
      return c;
    }
  }
  return null;
}

interface Graph {
  /** Files reached under src/ and the adapters. */
  srcFiles: Set<string>;
  /** Bare (non-relative) import specifiers reached. */
  bareImports: Set<string>;
}

/** Split one file's imports into source dependencies and bare specifiers. */
function fileDeps(file: string): { srcDeps: string[]; bare: string[] } {
  let code: string;
  try {
    code = readFileSync(file, 'utf8');
  } catch {
    return { srcDeps: [], bare: [] };
  }
  const srcDeps: string[] = [];
  const bare: string[] = [];
  for (const spec of extractSpecifiers(code)) {
    if (!spec.startsWith('.')) {
      bare.push(spec);
      continue;
    }
    // Type-only `../types` / `@/types` and the external core resolve outside these and are skipped.
    const resolved = resolveRelative(file, spec);
    if (resolved !== null && SOURCE_DIRS.some((dir) => resolved.startsWith(dir + path.sep))) {
      srcDeps.push(resolved);
    }
  }
  return { srcDeps, bare };
}

/** Walk the static + dynamic import graph from an entry, staying inside src/ and the adapters. */
function collectGraph(entry: string): Graph {
  const srcFiles = new Set<string>();
  const bareImports = new Set<string>();
  const stack = [entry];
  while (stack.length > 0) {
    const file = stack.pop() as string;
    if (srcFiles.has(file)) {
      continue;
    }
    srcFiles.add(file);
    const { srcDeps, bare } = fileDeps(file);
    srcDeps.forEach((dep) => stack.push(dep));
    bare.forEach((spec) => bareImports.add(spec));
  }
  return { srcFiles, bareImports };
}

/** Which framework adapter dirs does this graph touch? */
function frameworkDirsTouched(graph: Graph): Framework[] {
  const files = [...graph.srcFiles];
  return (Object.entries(FRAMEWORK_DIRS) as [Framework, string][])
    .filter(([, dir]) => files.some((file) => file.startsWith(dir + path.sep)))
    .map(([fw]) => fw);
}

/** Which framework runtimes does this graph import? */
function frameworkRuntimesImported(graph: Graph): Framework[] {
  const specs = [...graph.bareImports];
  return (Object.keys(RUNTIME_MATCHERS) as Framework[]).filter((fw) =>
    specs.some((spec) => RUNTIME_MATCHERS[fw](spec)),
  );
}

interface EntrySpec {
  name: string;
  file: string;
  /** The single framework this entry is allowed to carry, if any. */
  owns: Framework | null;
}

const ENTRIES: EntrySpec[] = [
  { name: 'vanilla (.)', file: path.join(SRC, 'blok.ts'), owns: null },
  { name: 'tools (./tools)', file: path.join(SRC, 'tools', 'index.ts'), owns: null },
  { name: 'full (./full)', file: path.join(SRC, 'full.ts'), owns: null },
  { name: 'markdown (./markdown)', file: path.join(SRC, 'markdown', 'index.ts'), owns: null },
  { name: 'react (@bloklabs/react)', file: path.join(REPO, 'packages', 'react', 'src', 'index.ts'), owns: 'react' },
  { name: 'vue (@bloklabs/vue)', file: path.join(REPO, 'packages', 'vue', 'src', 'index.ts'), owns: 'vue' },
  { name: 'svelte (@bloklabs/svelte)', file: path.join(REPO, 'packages', 'svelte', 'src', 'index.ts'), owns: 'svelte' },
  { name: 'solid (@bloklabs/solid)', file: path.join(REPO, 'packages', 'solid', 'src', 'index.ts'), owns: 'solid' },
  // The build of /solid1 swaps this file in, so the index does not reach it.
  { name: 'solid1 (@bloklabs/solid/solid1)', file: path.join(REPO, 'packages', 'solid', 'src', 'solid-runtime.solid1.ts'), owns: 'solid' },
  { name: 'angular (@bloklabs/angular)', file: path.join(REPO, 'packages', 'angular', 'src', 'index.ts'), owns: 'angular' },
];

describe('framework-weight isolation', () => {
  for (const entry of ENTRIES) {
    it(`${entry.name} pulls in no foreign framework's source`, () => {
      expect(existsSync(entry.file), `entry exists: ${entry.file}`).toBe(true);
      const graph = collectGraph(entry.file);
      const foreignDirs = frameworkDirsTouched(graph).filter((fw) => fw !== entry.owns);

      expect(foreignDirs, `${entry.name} reaches foreign adapter source: ${foreignDirs.join(', ')}`).toEqual([]);
    });

    it(`${entry.name} imports no foreign framework runtime`, () => {
      const graph = collectGraph(entry.file);
      const foreignRuntimes = frameworkRuntimesImported(graph).filter((fw) => fw !== entry.owns);

      expect(
        foreignRuntimes,
        `${entry.name} imports foreign framework runtime: ${foreignRuntimes.join(', ')}`,
      ).toEqual([]);
    });
  }

  it('follows the Svelte package past its index, into .ts and .svelte files', () => {
    const files = [...collectGraph(path.join(FRAMEWORK_DIRS.svelte, 'index.ts')).srcFiles].map((file) => path.basename(file));

    expect(files).toEqual(expect.arrayContaining(['useBlok.svelte.ts', 'BlokEditor.svelte', 'BlokContent.svelte', 'keys.ts']));
  });

  it.each(['solid-js', 'solid-js/store', 'solid-js-1', 'solid-js-1/web', '@solidjs/web'])('knows %s as Solid', (spec) => {
    expect(frameworkRuntimesImported({ srcFiles: new Set(), bareImports: new Set([spec]) })).toEqual(['solid']);
  });

  it('detectors flag leakage rather than rubber-stamping (guard has teeth)', () => {
    // A synthetic graph that reaches every adapter's source + runtimes — the
    // exact shape a real leak would produce. If the detectors returned [] here,
    // the per-entry assertions above would be meaningless.
    const leaky: Graph = {
      srcFiles: new Set([
        path.join(FRAMEWORK_DIRS.react, 'index.ts'),
        path.join(FRAMEWORK_DIRS.vue, 'index.ts'),
        path.join(FRAMEWORK_DIRS.svelte, 'index.ts'),
        path.join(FRAMEWORK_DIRS.solid, 'index.ts'),
        path.join(FRAMEWORK_DIRS.angular, 'index.ts'),
      ]),
      bareImports: new Set(['react', 'react/jsx-runtime', 'vue', 'svelte/attachments', '@solidjs/web', '@angular/core']),
    };

    expect(frameworkDirsTouched(leaky).sort()).toEqual(['angular', 'react', 'solid', 'svelte', 'vue']);
    expect(frameworkRuntimesImported(leaky).sort()).toEqual(['angular', 'react', 'solid', 'svelte', 'vue']);

    // And a clean graph trips nothing.
    const clean: Graph = {
      srcFiles: new Set([path.join(SRC, 'blok.ts')]),
      bareImports: new Set(['@bloklabs/core', 'js-cookie']),
    };
    expect(frameworkDirsTouched(clean)).toEqual([]);
    expect(frameworkRuntimesImported(clean)).toEqual([]);
  });
});
