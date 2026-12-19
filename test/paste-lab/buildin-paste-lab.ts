/**
 * Lane A of the paste lab: real BuildIn clipboard captures, pasted through the
 * full paste path, must save exactly what building the same content in Blok saves.
 * Rows come from `fixtures/paste-lab/A.json`; a row with `skipped` waits on a user question.
 * The rows run in chunk files: one worker running every row runs out of heap.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

import { pasteCase, warmUp } from '../unit/components/modules/paste/paste-lab/harness';
import type { PasteLabCase as LabCase } from '../unit/components/modules/paste/paste-lab/harness';

interface Row extends LabCase {
  causes: string[];
  /** Waits on a user question. */
  skipped?: string;
  /** Fails for a reason outside this lane; it.fails shows when that is fixed. */
  knownFail?: string;
}

const rows = JSON.parse(
  readFileSync(resolve(__dirname, '../unit/components/modules/paste/fixtures/paste-lab/A.json'), 'utf8')
) as Row[];
const only = process.env.PASTE_LAB_CAUSE;
const selected = only === undefined ? rows : rows.filter((row) => row.causes.includes(only));

export const CHUNKS = 4;

const runnerFor = (row: Row): { run: typeof it.skip; name: string } => {
  if (row.skipped !== undefined) {
    return { run: it.skip, name: `${row.id} (waits on ${row.skipped})` };
  }
  if (row.knownFail !== undefined) {
    return { run: it.fails, name: `${row.id} (known: ${row.knownFail})` };
  }

  return { run: it, name: row.id };
};

/** Runs every CHUNKS-th row, starting at `chunk`. */
export const describeChunk = (chunk: number): void => {
  describe(`BuildIn paste equals native Blok (lane A, chunk ${chunk})`, () => {
    beforeAll(async () => {
      await warmUp();
    }, 60_000);

    for (const row of selected.filter((_, i) => i % CHUNKS === chunk)) {
      const { run, name } = runnerFor(row);

      run(name, async () => {
        const result = await pasteCase(row);
        const found = { diffs: result.diffs, invariants: result.invariants };

        expect(found, JSON.stringify(found)).toEqual({ diffs: [], invariants: [] });
      }, 30_000);
    }
  });
};
