// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';

type Step = { name?: string; run?: string; uses?: string; if?: string; with?: Record<string, string | boolean | number> };

type Job = {
  name?: string;
  needs?: string | string[];
  if?: string;
  strategy?: { 'fail-fast'?: boolean; matrix?: { include?: Array<Record<string, string>> } };
  steps?: Step[];
};

type Workflow = { jobs: Record<string, Job> };

const root = resolve(__dirname, '../../..');
const dotnetRoot = resolve(root, 'packages/server/dotnet');
const ci = parse(readFileSync(resolve(root, '.github/workflows/ci.yml'), 'utf8')) as Workflow;

const csFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    if (name === 'bin' || name === 'obj') {
      return [];
    }
    const path = join(dir, name);

    if (statSync(path).isDirectory()) {
      return csFiles(path);
    }

    return path.endsWith('.cs') ? [path] : [];
  });

/** One fully qualified name per test class in every .NET test project. */
const testClasses = (): string[] =>
  readdirSync(dotnetRoot)
    .filter((name) => name.endsWith('.Tests'))
    .flatMap((project) => csFiles(join(dotnetRoot, project)))
    .map((file) => ({ file, source: readFileSync(file, 'utf8') }))
    .filter(({ source }) => /\[(Fact|Theory)\b/.test(source))
    .flatMap(({ file, source }) => {
      const namespace = /^namespace\s+([\w.]+)\s*;/m.exec(source)?.[1];

      if (namespace === undefined) {
        throw new Error(`${file}: no file-scoped namespace`);
      }

      return [...source.matchAll(/\bclass\s+(\w+)/g)].map(([, name]) => `${namespace}.${name}.Test`);
    });

/**
 * Evaluates a vstest filter. Only `FullyQualifiedName~x` and `!~x` joined by
 * `&` are allowed: `|` and parentheses would need vstest's precedence rules.
 */
const matches = (filter: string, name: string): boolean =>
  filter.split('&').every((term) => {
    const match = /^FullyQualifiedName(!?~)([\w.]+)$/.exec(term.trim());

    if (match === null) {
      throw new Error(`Unsupported filter term "${term}" in "${filter}"`);
    }

    return match[1] === '~' ? name.includes(match[2]) : !name.includes(match[2]);
  });

const serverParts = (): Array<Record<string, string>> => ci.jobs.server?.strategy?.matrix?.include ?? [];

describe('.NET server test shards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('runs every test class in exactly one Server part', () => {
    const parts = serverParts();
    const classes = testClasses();

    expect(parts.length).toBeGreaterThan(1);
    expect(classes.length).toBeGreaterThan(100);

    const misplaced = classes
      .map((name) => ({ name, parts: parts.filter((part) => matches(part.filter ?? '', name)).map((part) => part.part) }))
      .filter((entry) => entry.parts.length !== 1);

    expect(misplaced).toEqual([]);

    // A typo in one filter still partitions, but leaves its part empty.
    for (const part of parts) {
      expect(classes.some((name) => matches(part.filter ?? '', name)), `part ${part.part} runs no test`).toBe(true);
    }
  });

  it('passes each part its filter and keeps the format check in one part', () => {
    const server = ci.jobs.server;
    const runs = (server?.steps ?? []).map((step) => step.run ?? '').join('\n');

    expect(server?.name).toBe('Server (${{ matrix.part }})');
    expect(server?.strategy?.['fail-fast']).toBe(false);
    expect(runs).toContain('dotnet test packages/server/dotnet/Blok.Server.slnx');
    expect(runs).toContain('--filter "${{ matrix.filter }}"');

    const format = (server?.steps ?? []).find((step) => step.name === 'Check .NET formatting');

    expect(format?.run).toBe('dotnet format packages/server/dotnet/Blok.Server.slnx --verify-no-changes');
    expect(serverParts().filter((part) => part.format === 'true')).toHaveLength(1);
    expect(format?.if).toBe("matrix.format == 'true'");
  });

  it('merges every part\'s coverage before it holds the floor', () => {
    const upload = (ci.jobs.server?.steps ?? []).find((step) => step.uses?.startsWith('actions/upload-artifact@'));

    expect(upload?.with).toMatchObject({
      name: 'server-coverage-${{ strategy.job-index }}',
      path: '.server-test-results/**/*.cobertura.xml',
      'if-no-files-found': 'error',
    });

    const coverage = ci.jobs['server-coverage'];
    const steps = coverage?.steps ?? [];
    const download = steps.find((step) => step.uses?.startsWith('actions/download-artifact@'));
    const runs = steps.map((step) => step.run ?? '').join('\n');

    expect(coverage?.needs).toEqual(['server']);
    expect(download?.with).toMatchObject({ pattern: 'server-coverage-*', path: '.server-test-results' });
    expect(runs).toContain("'-reports:.server-test-results/**/*.cobertura.xml'");
    expect(runs).toContain('node scripts/check-server-coverage.mjs .server-coverage/Cobertura.xml');
  });
});
