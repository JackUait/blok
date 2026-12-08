/**
 * Every E2E shard must finish well inside its job timeout.
 *
 * A shard that runs close to `timeout-minutes` is cancelled on a slow runner
 * with every test green, and Production Readiness then fails the release.
 * This estimates each shard from the CI timings file, so a refresh of
 * scripts/e2e-shard-seconds.json that shows growth fails here first.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { assignShards } from '../../../scripts/e2e-shard-list.mjs';

type MatrixEntry = { project: string; shard: string };

const root = resolve(__dirname, '../../..');

// Playwright runs 3 workers in CI (playwright.config.ts). Setup before the
// first test (checkout, deps, browser, dist) takes about 75s.
const CI_WORKERS = 3;
const SETUP_SECONDS = 75;
// Leaves 5 minutes of the 15-minute timeout for a slow runner.
const SHARD_BUDGET_SECONDS = 10 * 60;

const readYaml = (path: string): unknown => parse(readFileSync(resolve(root, path), 'utf8'));

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const matrixEntries = (): MatrixEntry[] => {
  const ci = readYaml('.github/workflows/ci.yml');
  const jobs = isRecord(ci) ? ci.jobs : undefined;
  const job = isRecord(jobs) ? jobs['e2e-tests'] : undefined;
  const strategy = isRecord(job) ? job.strategy : undefined;
  const matrix = isRecord(strategy) ? strategy.matrix : undefined;
  const include = isRecord(matrix) ? matrix.include : undefined;

  if (!Array.isArray(include)) {
    throw new Error('ci.yml e2e-tests has no matrix.include');
  }

  return include.map((entry: unknown) => {
    if (!isRecord(entry) || typeof entry.project !== 'string' || typeof entry.shard !== 'string') {
      throw new Error(`Bad e2e matrix entry: ${JSON.stringify(entry)}`);
    }

    return { project: entry.project, shard: entry.shard };
  });
};

const timings: Record<string, Record<string, number>> = JSON.parse(
  readFileSync(resolve(root, 'scripts/e2e-shard-seconds.json'), 'utf8'),
);

describe('E2E shard budget', () => {
  it('keeps the shard job timeout at 15 minutes', () => {
    const e2e = readYaml('.github/workflows/e2e.yml');
    const jobs = isRecord(e2e) ? e2e.jobs : undefined;
    const job = isRecord(jobs) ? jobs['e2e-tests'] : undefined;

    expect(isRecord(job) ? job['timeout-minutes'] : undefined).toBe(15);
  });

  const totals = new Map<string, number>();

  for (const { project, shard } of matrixEntries()) {
    totals.set(project, Number(shard.split('/')[1]));
  }

  it.each([...totals])('%s fits every shard of %i in the budget', (project, total) => {
    const seconds = timings[project];

    expect(seconds, `no timings for ${project}`).toBeDefined();

    const shards: string[][] = assignShards(Object.keys(seconds), seconds, total);
    const slowest = Math.max(...shards.map((files) =>
      files.reduce((sum, file) => sum + seconds[file], 0) / CI_WORKERS + SETUP_SECONDS));

    expect(Math.round(slowest), `${project} needs more shards in ci.yml`).toBeLessThanOrEqual(SHARD_BUDGET_SECONDS);
  });
});
