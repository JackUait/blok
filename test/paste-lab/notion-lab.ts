/**
 * Paste lab, Lane B (Notion v3 parser): real Notion clipboards pasted through
 * the full paste path must save like the same content built in Blok.
 *
 * Not in the `unit` project: about 0.4s a row. It is meant for the planned
 * `paste-lab` vitest project (needs a user OK to edit vitest.config.ts).
 * Each chunk file runs CHUNK rows: jsdom keeps about 8MB per pasted case, so
 * one file with every row runs out of heap.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

import { pasteCase, warmUp } from '../unit/components/modules/paste/paste-lab/harness';
import type { PasteLabCase } from '../unit/components/modules/paste/paste-lab/harness';

interface Row extends Partial<PasteLabCase> {
  id: string;
  causes: string[];
  // A gated question (DECISIONS.md): today's behavior stays until the user answers.
  skipped?: string;
  // Fixed in another lane's file.
  handoff?: string;
}

const manifest = JSON.parse(
  readFileSync(resolve(__dirname, '../unit/components/modules/paste/fixtures/paste-lab/lane-b.json'), 'utf8')
) as { rows: Row[] };

const CHUNK = 100;
const CHUNK_FILES = 5;

const runnable = manifest.rows.filter((row) => row.skipped === undefined && row.handoff === undefined);
const parked = manifest.rows.filter((row) => row.skipped !== undefined || row.handoff !== undefined);

export const CHUNKS = Math.ceil(runnable.length / CHUNK);

/** Declares the rows of one chunk; chunk 0 also lists the parked rows. */
export const describeChunk = (chunk: number): void => {
  describe(`paste lab: Notion v3, chunk ${chunk}`, () => {
    const rows = runnable.slice(chunk * CHUNK, (chunk + 1) * CHUNK);

    beforeAll(warmUp, 60_000);

    it.each(rows.map((row) => [row.id, row] as const))('%s', async (_id, row) => {
      const { diffs, invariants } = await pasteCase(row as PasteLabCase);

      expect(diffs).toEqual([]);
      expect(invariants).toEqual([]);
    }, 60_000);

    if (chunk === 0) {
      it('has one chunk file per chunk', () => {
        // notion-paste-lab-<n>.test.ts, n from 0.
        expect(CHUNKS).toBe(CHUNK_FILES);
      });
      it.skip.each(parked.map((row) => [row.id, row.skipped ?? row.handoff] as const))('%s (%s)', () => undefined);
    }
  });
};
