/**
 * Every CI job must finish well inside its time limit.
 *
 * A job that runs close to `timeout-minutes` is cancelled on a slow runner or
 * a cold cache with nothing wrong in the code, and Production Readiness then
 * blocks the release. This checks the slowest recent run of every job, from
 * scripts/ci-job-seconds.json, against its limit. Refresh that file with
 * `node scripts/ci-job-seconds.mjs`; a refresh that shows growth fails here.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';

import { jobLimits, limitFor } from '../../../scripts/ci-job-seconds.mjs';

const root = resolve(import.meta.dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(root, path), 'utf8');

// A slow runner takes up to ~1.8x a fast one (Server Security's Go tests).
const HEADROOM = 0.75;

// Jobs over the headroom when this law landed (2026-12-09). Debt: fix one and
// delete its line. Never add one.
const OVER_HEADROOM: Record<string, string> = {
  'Lint': 'a dependency change lints cold (ESLint ~450s + tsc ~120s); 736s was the 3.0.2 release, fixed by 53d681c4',
  'MCP Conformance (csharp 1/5)': 'one suite (`live`) fills the shard',
  'MCP Conformance (csharp 2/5)': 'C# shards are uneven',
  'MCP Conformance (csharp 3/5)': 'C# shards are uneven',
  'MCP Conformance (go 3/3)': 'Go shards are uneven',
  'Server Delivery': 'C# conformance takes most of it',
  'Server Security': 'Go tests swing 4.5-8 min by runner; being sped up',
  'Visual Regression': 'the 910s run was the macOS runner, before 9559dfe8 moved it to Linux',
  'Workspace Unit Tests': 'Rust server tests swing with the build cache',
};

const timings: Record<string, { seconds: number; runs: number }> = JSON.parse(read('scripts/ci-job-seconds.json'));
const limits = jobLimits(parse(read('.github/workflows/ci.yml')), {
  './.github/workflows/e2e.yml': parse(read('.github/workflows/e2e.yml')),
});

describe('CI job headroom', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('has timings for the jobs Production Readiness waits on', () => {
    for (const name of ['Lint', 'Workflow Lint', 'Server Security', 'Unit Tests (1/5)', 'Build']) {
      expect(timings[name]?.runs, name).toBeGreaterThan(0);
    }
  });

  it('keeps every job\'s slowest run under 75% of its time limit', () => {
    const over = Object.entries(timings)
      .filter(([name, { seconds }]) => seconds > HEADROOM * limitFor(name, limits) * 60)
      .map(([name, { seconds }]) => `${name}: ${seconds}s of ${limitFor(name, limits) * 60}s`)
      .filter(line => !(line.slice(0, line.indexOf(':')) in OVER_HEADROOM));

    expect(over).toEqual([]);
  });

  it('drops a debt line once its job is back under the headroom', () => {
    const settled = Object.keys(OVER_HEADROOM).filter(name =>
      timings[name] !== undefined && timings[name].seconds <= HEADROOM * limitFor(name, limits) * 60);

    expect(settled).toEqual([]);
  });
});
