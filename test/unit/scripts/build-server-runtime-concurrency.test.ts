// @vitest-environment node
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as FsPromises from 'node:fs/promises';

// Holds every copyFile until two have started, so both runs copy before either renames.
let waiting: (() => void)[] = [];

vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof FsPromises>();

  return {
    ...fs,
    copyFile: async (...args: Parameters<typeof fs.copyFile>) => {
      await new Promise<void>((resolve) => {
        waiting.push(resolve);
        if (waiting.length === 2) {
          waiting.forEach((release) => release());
          waiting = [];
        }
      });

      return fs.copyFile(...args);
    },
  };
});

const { writeServerRuntimes } = await import('../../../scripts/build-server-runtime.mjs');

// Blok.Server builds net10.0 and net11.0 at once, and each build runs the script.
describe('writeServerRuntimes run twice at once', () => {
  let outDir: string;

  beforeEach(() => {
    vi.clearAllMocks();
    waiting = [];
    outDir = mkdtempSync(join(tmpdir(), 'blok-server-runtime-race-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(outDir, { recursive: true, force: true });
  });

  it('writes the Go copy from both runs', async () => {
    const dirs = { csharpDir: join(outDir, 'csharp'), goDir: join(outDir, 'go') };
    const results = await Promise.allSettled([writeServerRuntimes(dirs), writeServerRuntimes(dirs)]);

    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(readdirSync(dirs.goDir)).toEqual(['blok-server-runtime.js']);
  });
});
