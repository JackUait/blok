/**
 * Paste lab, Lane C (Google Docs HTML): real Google Docs clipboards pasted
 * through the full paste path must save like the same content built in Blok.
 * The rows come from fixtures/paste-lab/C.json; their clipboards and expected
 * trees from the gdocs corpus fixture. Runs in the `paste-lab` project.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

import { loadCorpus, pasteCase, warmUp } from '../unit/components/modules/paste/paste-lab/harness';
import type { PasteLabCase } from '../unit/components/modules/paste/paste-lab/harness';

interface Row {
  id: string;
  causes: string[];
  // A question the user has not answered yet, or a row another lane fixes.
  skipped?: string;
}

const manifest = JSON.parse(
  readFileSync(resolve(__dirname, '../unit/components/modules/paste/fixtures/paste-lab/C.json'), 'utf8')
) as Row[];

const CHUNK = 100;
const CHUNK_FILES = 2;

const runnable = manifest.filter((row) => row.skipped === undefined);
const parked = manifest.filter((row) => row.skipped !== undefined);

export const CHUNKS = Math.ceil(runnable.length / CHUNK);

export const describeChunk = (chunk: number): void => {
  describe(`paste lab: Google Docs, chunk ${chunk}`, () => {
    const corpus = new Map(loadCorpus('gdocs').map((row) => [row.id, row]));
    const rows = runnable.slice(chunk * CHUNK, (chunk + 1) * CHUNK).map((row) => {
      const found = corpus.get(row.id);

      if (found === undefined) {
        throw new Error(`${row.id} is not in the gdocs corpus fixture`);
      }

      return { ...found, causes: row.causes } satisfies PasteLabCase;
    });

    beforeAll(warmUp, 60_000);

    it.each(rows.map((row) => [row.id, row] as const))('%s', async (_id, row) => {
      const { diffs, invariants } = await pasteCase(row);

      expect(diffs).toEqual([]);
      expect(invariants).toEqual([]);
    }, 60_000);

    if (chunk === 0) {
      it('has one chunk file per chunk', () => {
        expect(CHUNKS).toBe(CHUNK_FILES);
      });
      it.skip.each(parked.map((row) => [row.id, row.skipped] as const))('%s (%s)', () => undefined);
    }
  });
};
