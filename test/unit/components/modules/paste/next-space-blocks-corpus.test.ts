/**
 * The BuildIn parser over every captured BuildIn payload (paste lab corpus),
 * against a recorded snapshot of its output. Catches parser changes in about
 * a second; the full paste path is checked by test/paste-lab/corpus-buildin-*.
 *
 * After an intended parser change: PASTE_LAB_UPDATE=1 yarn test <this file>, then review the diff.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { brotliCompressSync, brotliDecompressSync, constants } from 'node:zlib';
import { describe, expect, it } from 'vitest';

import { parseNextSpaceBlocks, parseNextSpaceRange } from '../../../../../src/components/modules/paste/next-space-blocks';

interface CorpusCase {
  id: string;
  flavors: Record<string, string>;
}

const FIXTURES = resolve(__dirname, '../../../../fixtures/paste-lab');
const SNAPSHOT = resolve(FIXTURES, 'buildin.parser.json.br');
const MIMES = ['text/next-space-blocks', 'text/next-space-content', 'text/next-space-cells'];

const unbrotli = (file: string): unknown => JSON.parse(brotliDecompressSync(readFileSync(file)).toString('utf8'));

const outputs = (): Record<string, unknown> => {
  const cases = unbrotli(resolve(FIXTURES, 'buildin.json.br')) as CorpusCase[];
  const out: Record<string, unknown> = {};

  for (const c of cases) {
    const parsed = MIMES.filter((mime) => typeof c.flavors[mime] === 'string').map((mime) => ({
      mime,
      blocks: parseNextSpaceBlocks(c.flavors[mime]),
      range: parseNextSpaceRange(c.flavors[mime]),
    }));

    if (parsed.length > 0) {
      out[c.id] = parsed;
    }
  }

  return out;
};

describe('parseNextSpaceBlocks over the BuildIn corpus', () => {
  it('gives the recorded output for every captured payload', () => {
    const actual = outputs();

    if (process.env.PASTE_LAB_UPDATE === '1') {
      writeFileSync(SNAPSHOT, brotliCompressSync(Buffer.from(JSON.stringify(actual)), {
        params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
      }));
    }

    const recorded = unbrotli(SNAPSHOT) as Record<string, unknown>;
    const changed = Object.keys({ ...recorded, ...actual }).filter((id) => JSON.stringify(recorded[id]) !== JSON.stringify(actual[id]));

    expect(changed).toEqual([]);
    expect(Object.keys(actual).length).toBeGreaterThan(4000);
  }, 60_000);
});
