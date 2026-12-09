// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { describeFailedJobs } from '../../../scripts/explain-ci-failures.mjs';

const step = (name: string, conclusion: string): { name: string; conclusion: string } => ({ name, conclusion });

describe('describeFailedJobs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('names a time limit as the reason, with the step it stopped in', () => {
    const lines = describeFailedJobs([{
      id: 1,
      name: 'Lint',
      conclusion: 'cancelled',
      started_at: '2026-12-09T07:24:58Z',
      completed_at: '2026-12-09T07:37:14Z',
      steps: [step('ESLint', 'success'), step('Test Rust conformance', 'cancelled')],
    }], {
      1: [
        { annotation_level: 'failure', message: 'The job has exceeded the maximum execution time of 12m0s' },
        { annotation_level: 'failure', message: 'The operation was canceled.' },
      ],
    });

    expect(lines).toEqual([
      'Lint: hit its time limit (The job has exceeded the maximum execution time of 12m0s) in step "Test Rust conformance" after 12m16s',
    ]);
  });

  it('names the failed step and its error messages', () => {
    const lines = describeFailedJobs([{
      id: 2,
      name: 'Unit Tests (3/5)',
      conclusion: 'failure',
      started_at: '2026-12-09T07:00:00Z',
      completed_at: '2026-12-09T07:09:02Z',
      steps: [step('Setup Node.js and Dependencies', 'success'), step('Run Unit Tests with coverage', 'failure')],
    }], {
      2: [
        { annotation_level: 'warning', message: 'Use getByRole() instead' },
        { annotation_level: 'failure', message: 'AssertionError: expected 5 to be 7' },
        { annotation_level: 'failure', message: 'Process completed with exit code 1.' },
      ],
    });

    expect(lines).toEqual([
      'Unit Tests (3/5): failed in step "Run Unit Tests with coverage" after 9m2s: AssertionError: expected 5 to be 7',
    ]);
  });

  // An `::error::` line ends at the first newline, and a test failure can
  // carry hundreds of lines of DOM.
  it('keeps one short line per error message', () => {
    const [line] = describeFailedJobs([{
      id: 4,
      name: 'Storybook Tests',
      conclusion: 'failure',
      started_at: '2026-12-09T07:00:00Z',
      completed_at: '2026-12-09T07:01:42Z',
      steps: [step('Run Storybook Tests', 'failure')],
    }], {
      4: [{ annotation_level: 'failure', message: `AssertionError: \n\n  expected ${'x'.repeat(400)}\n<html>\n<body>` }],
    });

    expect(line).not.toContain('\n');
    expect(line).toMatch(/^Storybook Tests: failed in step "Run Storybook Tests" after 1m42s: AssertionError: expected x+…$/);
    expect(line.length).toBeLessThan(260);
  });

  it('says when a job was cancelled by something other than its time limit', () => {
    const lines = describeFailedJobs([{
      id: 3,
      name: 'Server',
      conclusion: 'cancelled',
      started_at: '2026-12-09T07:00:00Z',
      completed_at: '2026-12-09T07:01:00Z',
      steps: [step('Check .NET formatting', 'cancelled')],
    }], { 3: [{ annotation_level: 'failure', message: 'The operation was canceled.' }] });

    expect(lines).toEqual([
      'Server: cancelled, not by its time limit (a newer push, a manual cancel, or a lost runner) in step "Check .NET formatting" after 1m0s',
    ]);
  });

  it('skips jobs that passed or were skipped, and the gate itself', () => {
    const job = (name: string, conclusion: string): Record<string, unknown> => ({
      id: 9, name, conclusion, started_at: '2026-12-09T07:00:00Z', completed_at: '2026-12-09T07:00:05Z', steps: [],
    });

    expect(describeFailedJobs([
      job('Build', 'success'),
      job('Frontend Coverage', 'skipped'),
      job('Production Readiness', 'failure'),
    ], {})).toEqual([]);
  });
});
