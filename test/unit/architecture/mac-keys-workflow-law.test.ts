// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';

const root = resolve(__dirname, '../../..');
const path = '.github/workflows/mac-keys.yml';
const spec = 'test/playwright/tests/modules/mac-text-keys.spec.ts';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const workflow: unknown = existsSync(join(root, path)) ? parse(readFileSync(join(root, path), 'utf8')) : {};
const on = isRecord(workflow) && isRecord(workflow.on) ? workflow.on : {};
const paths = isRecord(on.pull_request) && Array.isArray(on.pull_request.paths) ? on.pull_request.paths.map(String) : [];
const jobs = isRecord(workflow) && isRecord(workflow.jobs) ? Object.values(workflow.jobs).filter(isRecord) : [];
const commands = jobs.flatMap((job) => (Array.isArray(job.steps) ? job.steps.filter(isRecord) : [])).map((step) => step.run);

describe('macOS text keys workflow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // The spec skips itself on every other system and stays green.
  it('runs the key spec on macOS, in Chromium', () => {
    expect(jobs.map((job) => job['runs-on'])).toEqual(['macos-latest']);
    expect(commands).toContain('yarn playwright test --project=chromium-default modules/mac-text-keys');
    expect(existsSync(join(root, spec))).toBe(true);
  });

  // Standard macOS runners cost nothing in a public repository only.
  it('stays out of the private mirror', () => {
    expect(jobs.map((job) => job.if)).toEqual(["github.repository == 'JackUait/blok'"]);
  });

  it('starts only from pull requests that touch the keys, and every path it names exists', () => {
    expect(Object.keys(on)).toEqual(['pull_request']);
    expect(paths).toEqual(expect.arrayContaining([path, spec, 'src/components/utils/shortcut.ts', 'src/components/utils/mod-key.ts']));
    expect(paths.filter((entry) => !existsSync(join(root, entry.replace(/\/\*\*$/, ''))))).toEqual([]);
  });
});
