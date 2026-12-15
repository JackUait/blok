/**
 * Every captured Notion v3 payload in the paste lab corpus, run through the
 * parser and compared with a recorded hash of its output. Any parser change
 * shows up here as the list of cases whose output moved.
 *
 * After an intended change: PASTE_LAB_UPDATE=1 yarn test <this file>, then
 * review the listed ids (the full-path lab run says whether they got better).
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

import { NOTION_BLOCKS_V3_MIME, parseNotionBlocksV3 } from '../../../../../../src/components/modules/paste/notion-blocks-v3';

interface CorpusCase {
  id: string;
  flavors: Record<string, string>;
}

const FIXTURES = resolve(__dirname, '../../../../../fixtures/paste-lab');
const BASELINE = resolve(FIXTURES, 'notion-v3-parser.baseline.json');

const corpus = JSON.parse(brotliDecompressSync(readFileSync(resolve(FIXTURES, 'notion.json.br'))).toString('utf8')) as CorpusCase[];

const outputHashes = (): Record<string, string> => Object.fromEntries(corpus
  .filter((entry) => typeof entry.flavors[NOTION_BLOCKS_V3_MIME] === 'string')
  .map((entry) => {
    // The lab's editor has every tool, so no page tool falls back.
    const output = parseNotionBlocksV3(entry.flavors[NOTION_BLOCKS_V3_MIME], () => true);

    return [entry.id, createHash('sha1').update(JSON.stringify(output)).digest('hex').slice(0, 12)];
  }));

const readBaseline = (): Record<string, string> => {
  try {
    return JSON.parse(readFileSync(BASELINE, 'utf8')) as Record<string, string>;
  } catch {
    return {};
  }
};

describe('Notion v3 parser over the paste lab corpus', () => {
  it('has unique case ids', () => {
    expect(new Set(corpus.map((entry) => entry.id)).size).toBe(corpus.length);
  });

  it('gives the recorded output for every captured payload', () => {
    const actual = outputHashes();

    if (process.env.PASTE_LAB_UPDATE === '1') {
      writeFileSync(BASELINE, `${JSON.stringify(actual, null, 1)}\n`);
    }
    const baseline = readBaseline();
    const moved = Object.keys({ ...baseline, ...actual }).filter((id) => baseline[id] !== actual[id]).sort();

    expect(moved).toEqual([]);
  });
});
