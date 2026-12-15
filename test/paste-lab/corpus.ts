/**
 * Paste Lab full corpus: every captured case, judged against a ratchet
 * baseline (TESTS.md 4.3). Each chunk file calls `runChunk(source, n)`.
 *
 * A case fails when a `pass` case now fails, a `fail` case now passes, or a
 * `fail` case fails differently. Rewrite the baseline of a chunk with
 * PASTE_LAB_UPDATE=1 and review its diff like a snapshot.
 *
 * Runs only in the `paste-lab` Vitest project; that project is not in
 * vitest.config.ts yet.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadCorpus, pasteCase, warmUp } from '../unit/components/modules/paste/paste-lab/harness';
import type { PasteLabResult } from '../unit/components/modules/paste/paste-lab/harness';

export const CHUNK_SIZE = 250;

const FIXTURES = join(__dirname, '..', 'fixtures', 'paste-lab');

type Verdict = 'pass' | { fail: string };

const loadGated = (): Record<string, string[]> =>
  JSON.parse(readFileSync(join(FIXTURES, 'gated.json'), 'utf8')) as Record<string, string[]>;

const baselinePath = (source: string, chunk: number): string =>
  join(FIXTURES, 'baseline', `${source}-${String(chunk).padStart(2, '0')}.json`);

export const fingerprint = (result: PasteLabResult): string => {
  const parts = [
    ...result.diffs.map((d) => `d:${d.path}`),
    ...result.invariantFailures.map((f) => `i:${f.rule}`),
  ].sort();

  return createHash('sha1').update(parts.join('\n')).digest('hex').slice(0, 12);
};

export const verdictOf = (result: PasteLabResult): Verdict =>
  (result.diffs.length === 0 && result.invariantFailures.length === 0 ? 'pass' : { fail: fingerprint(result) });

export const runChunk = (source: string, chunk: number): void => {
  const rows = loadCorpus(source).slice(chunk * CHUNK_SIZE, (chunk + 1) * CHUNK_SIZE);
  const gated = loadGated();
  const updating = process.env.PASTE_LAB_UPDATE === '1';
  const path = baselinePath(source, chunk);
  const baseline: Record<string, Verdict> = existsSync(path)
    ? JSON.parse(readFileSync(path, 'utf8')) as Record<string, Verdict>
    : {};
  const seen: Record<string, Verdict> = {};

  describe(`paste lab corpus: ${source} chunk ${chunk}`, () => {
    beforeAll(async () => {
      await warmUp();
    }, 60_000);

    beforeEach(() => {
      vi.clearAllMocks();
    });

    afterAll(() => {
      vi.restoreAllMocks();
      if (updating) {
        mkdirSync(join(FIXTURES, 'baseline'), { recursive: true });
        const sorted = Object.fromEntries(Object.entries(seen).sort(([a], [b]) => a.localeCompare(b)));

        writeFileSync(path, `${JSON.stringify(sorted, null, 1)}\n`);
      }
    });

    for (const row of rows) {
      const questions = gated[row.id];

      if (questions !== undefined) {
        it.skip(`${row.id} (gated on ${questions.join(', ')})`, () => undefined);
        continue;
      }

      it(row.id, async () => {
        const verdict = verdictOf(await pasteCase(row));

        seen[row.id] = verdict;
        if (!updating) {
          expect(verdict).toEqual(baseline[row.id]);
        }
      }, 30_000);
    }
  });
};
