// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { jobLimits, limitFor, slowestSeconds } from '../../../scripts/ci-job-seconds.mjs';

const ci = {
  jobs: {
    lint: { name: 'Lint', 'timeout-minutes': 12 },
    server: { name: 'Server (${{ matrix.part }})', 'timeout-minutes': 10, strategy: { matrix: { part: ['1/3'] } } },
    'server-security': { name: 'Server Security', 'timeout-minutes': 10 },
    unit: { name: 'Unit Tests', 'timeout-minutes': 20, strategy: { matrix: { shard: ['1/5'] } } },
    e2e: { name: 'E2E Tests', uses: './.github/workflows/e2e.yml', strategy: { matrix: { include: [] } } },
  },
};
const called = {
  './.github/workflows/e2e.yml': {
    jobs: { shard: { name: 'E2E (${{ inputs.project }} ${{ inputs.shard }})', 'timeout-minutes': 15 } },
  },
};

describe('ci job seconds', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('finds the time limit of each job by its display name', () => {
    const limits = jobLimits(ci, called);

    expect(limitFor('Lint', limits)).toBe(12);
    expect(limitFor('Server (1/3)', limits)).toBe(10);
    expect(limitFor('Server Security', limits)).toBe(10);
    // GitHub appends the matrix values when the name has no expression.
    expect(limitFor('Unit Tests (1/5)', limits)).toBe(20);
    expect(limitFor('E2E Tests (chromium-default, chromium, 1/7) / E2E (chromium-default 1/7)', limits)).toBe(15);
  });

  it('refuses a name that matches no job', () => {
    expect(() => {
      limitFor('Gone Job', jobLimits(ci, called));
    }).toThrow(/Gone Job/);
  });

  // A job cancelled at its time limit is the slowest run there is; one
  // cancelled early can only be shorter than it needed.
  it('keeps the slowest run of each job, counting cancelled ones', () => {
    const job = (name: string, seconds: number, conclusion = 'success'): Record<string, string> => ({
      name,
      conclusion,
      started_at: '2026-12-09T07:00:00Z',
      completed_at: new Date(Date.parse('2026-12-09T07:00:00Z') + seconds * 1000).toISOString(),
    });

    expect(slowestSeconds([
      [job('Lint', 200), job('Build', 60)],
      [job('Lint', 310), job('Build', 90, 'cancelled')],
      [job('Lint', 250), job('Build', 70)],
      [job('Lint', 720, 'cancelled'), job('Build', 50, 'skipped')],
    ])).toEqual({ Lint: { seconds: 720, runs: 4 }, Build: { seconds: 90, runs: 3 } });
  });

  // A resharded matrix renames its jobs; the old names would be judged against
  // the new limits forever.
  it('drops jobs the newest run no longer has', () => {
    const job = (name: string): Record<string, string> => ({
      name, conclusion: 'success', started_at: '2026-12-09T07:00:00Z', completed_at: '2026-12-09T07:01:00Z',
    });

    expect(Object.keys(slowestSeconds([[job('Shard 1/7')], [job('Shard 1/4'), job('Shard 1/7')]])))
      .toEqual(['Shard 1/7']);
  });
});
