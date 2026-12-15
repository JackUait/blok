/**
 * Lane A of the paste lab: real BuildIn clipboard captures, pasted through the
 * full paste path, must save exactly what building the same content in Blok saves.
 * Rows come from `fixtures/paste-lab/A.json`; a row with `skipped` waits on a user question.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

import { pasteCase, warmUp } from '../unit/components/modules/paste/paste-lab/harness';
import type { LabCase } from '../unit/components/modules/paste/paste-lab/harness';

interface Row extends LabCase {
  causes: string[];
  skipped?: string;
}

const rows = JSON.parse(
  readFileSync(resolve(__dirname, '../unit/components/modules/paste/fixtures/paste-lab/A.json'), 'utf8')
) as Row[];
const only = process.env.PASTE_LAB_CAUSE;
const selected = only === undefined ? rows : rows.filter((row) => row.causes.includes(only));

describe('BuildIn paste equals native Blok (lane A)', () => {
  beforeAll(async () => {
    await warmUp();
  }, 60_000);

  for (const row of selected) {
    const run = row.skipped === undefined ? it : it.skip;
    const name = row.skipped === undefined ? row.id : `${row.id} (waits on ${row.skipped})`;

    run(name, async () => {
      const result = await pasteCase(row);

      const found = { diffs: result.diffs, invariants: result.invariantFailures };

      expect(found, JSON.stringify(found)).toEqual({ diffs: [], invariants: [] });
    }, 30_000);
  }
});
