import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { vitestRetryCommand, vitestRetryPlan } from '../../../scripts/release-preflight.mjs';

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const ROOT = '/repo';

const report = (results: Array<{ name: string; status: string }>, success = false) => ({
  success,
  testResults: results,
});

describe('vitestRetryPlan', () => {
  it('retries the files that failed, as repo paths', () => {
    const plan = vitestRetryPlan({
      root: ROOT,
      report: report([
        { name: '/repo/test/unit/a.test.ts', status: 'failed' },
        { name: '/repo/test/unit/b.test.ts', status: 'passed' },
      ]),
      output: '',
    });

    expect(plan).toEqual({ kind: 'retry', files: ['test/unit/a.test.ts'] });
  });

  it('also retries the file an unhandled error came from', () => {
    const plan = vitestRetryPlan({
      root: ROOT,
      report: report([{ name: '/repo/test/unit/a.test.ts', status: 'failed' }]),
      output: '\u001b[31mThis error originated in "\u001b[1mtest/unit/tools/x.test.ts\u001b[22m" test file.\u001b[39m',
    });

    expect(plan).toEqual({ kind: 'retry', files: ['test/unit/a.test.ts', 'test/unit/tools/x.test.ts'] });
  });

  it('fails when an unhandled error names no test file', () => {
    const plan = vitestRetryPlan({
      root: ROOT,
      report: report([{ name: '/repo/test/unit/a.test.ts', status: 'failed' }]),
      output: 'Unhandled Rejection\nError: boom\n Errors  1 error',
    });

    expect(plan.kind).toBe('fail');
  });

  it('fails when vitest failed but no file is to blame', () => {
    const plan = vitestRetryPlan({ root: ROOT, report: report([]), output: '' });

    expect(plan.kind).toBe('fail');
  });

  it('fails when there is no report', () => {
    const plan = vitestRetryPlan({ root: ROOT, report: undefined, output: '' });

    expect(plan.kind).toBe('fail');
  });

  it('fails when too many files failed to call it load', () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ name: `/repo/test/unit/f${i}.test.ts`, status: 'failed' }));
    const plan = vitestRetryPlan({ root: ROOT, report: report(many), output: '' });

    expect(plan.kind).toBe('fail');
  });
});

describe('vitestRetryCommand', () => {
  it('reruns only the given files with the same projects and timeout', () => {
    expect(vitestRetryCommand(['test/unit/a.test.ts', 'test/unit/b.test.ts'])).toBe(
      'npx vitest run --project=unit --project=unit-angular --testTimeout=20000 test/unit/a.test.ts test/unit/b.test.ts',
    );
  });
});
