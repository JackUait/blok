/**
 * Paste Lab, Lane C: real Google Docs clipboards pasted through the full paste
 * path must save the same tree as the same content built in Blok's UI.
 * fixtures/paste-lab/C.json picks the rows; their clipboards and expected trees
 * come from the corpus fixture (test/fixtures/paste-lab/gdocs.json.br). Rows
 * that wait on a user decision are skipped with their question.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadCorpus, pasteCase, warmUp } from './paste-lab/harness';
import type { PasteLabCase } from './paste-lab/harness';

interface ManifestRow {
  id: string;
  causes: string[];
  skipped?: string;
}

const manifest = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'paste-lab', 'C.json'), 'utf8')) as ManifestRow[];
const corpus = new Map(loadCorpus('gdocs').map((row) => [row.id, row]));

const rows: PasteLabCase[] = manifest.map(({ id, causes, skipped }) => {
  const row = corpus.get(id);

  if (row === undefined) {
    throw new Error(`${id} is not in the gdocs corpus fixture`);
  }

  return { ...row, causes, ...(skipped !== undefined ? { skipped } : {}) };
});

const active = rows.filter((row) => row.skipped === undefined);
const gated = rows.filter((row) => row.skipped !== undefined);

describe('Paste Lab, Google Docs (lane C)', () => {
  beforeAll(async () => {
    await warmUp();
  }, 60_000);

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(active.map((row) => [row.id, row] as const))('%s pastes as if built in Blok', async (_id, row) => {
    const result = await pasteCase(row);

    expect(result.diffs.map((d) => `${d.path}: expected ${String(d.expected)}, got ${String(d.actual)}`)).toEqual([]);
    expect(result.invariantFailures.map((f) => `${f.rule} at ${f.at}: ${JSON.stringify(f.detail)}`)).toEqual([]);
  }, 30_000);

  it.skip.each(gated.map((row) => [row.id, row.skipped] as const))('%s (gated on %s)', () => undefined);
});
