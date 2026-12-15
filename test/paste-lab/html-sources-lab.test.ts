/**
 * Paste lab, Lane D (other HTML sources): real clipboards from Google Docs,
 * AI chats, GitHub and Notion's HTML fallback, pasted through the full paste
 * path, must save like the same content built in Blok.
 *
 * Not in the `unit` project: about 0.4s a row. It is meant for the planned
 * `paste-lab` vitest project (needs a user OK to edit vitest.config.ts).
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
  // Fixed in another lane's file, or the expected tree needs a fact no flavor carries.
  handoff?: string;
}

const manifest = JSON.parse(
  readFileSync(resolve(__dirname, '../unit/components/modules/paste/fixtures/paste-lab/lane-d.json'), 'utf8')
) as { rows: Row[] };

const runnable = manifest.rows.filter((row) => row.skipped === undefined && row.handoff === undefined);
const parked = manifest.rows.filter((row) => row.skipped !== undefined || row.handoff !== undefined);

describe('paste lab: other HTML sources', () => {
  beforeAll(warmUp, 60_000);

  it.each(runnable.map((row) => [row.id, row] as const))('%s', async (_id, row) => {
    const { diffs, invariants } = await pasteCase(row as PasteLabCase);

    expect(diffs).toEqual([]);
    expect(invariants).toEqual([]);
  }, 60_000);

  it.skip.each(parked.map((row) => [row.id, row.skipped ?? row.handoff] as const))('%s (%s)', () => undefined);
});
