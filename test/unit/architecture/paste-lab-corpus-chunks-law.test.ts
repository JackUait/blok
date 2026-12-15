/**
 * The Paste Lab corpus runs in chunk files (test/paste-lab/corpus-<source>-NN.test.ts).
 * Each chunk takes CHUNK_SIZE cases by index, so a missing, extra or
 * misnumbered chunk file silently drops or repeats cases.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..');
const CHUNK_DIR = join(ROOT, 'paste-lab');
const FIXTURES = join(ROOT, 'fixtures', 'paste-lab');
// Mirrors CHUNK_SIZE in test/paste-lab/corpus.ts (not imported: it pulls in the editor).
const CHUNK_SIZE = 250;

const corpusSources = (): string[] => readdirSync(FIXTURES)
  .filter((f) => f.endsWith('.json.br'))
  .map((f) => f.replace('.json.br', ''));

describe('Paste Lab corpus chunks', () => {
  it('reads the same chunk size as the runner', () => {
    expect(readFileSync(join(CHUNK_DIR, 'corpus.ts'), 'utf8')).toContain(`export const CHUNK_SIZE = ${CHUNK_SIZE};`);
  });

  it.each(corpusSources())('%s: one chunk file per CHUNK_SIZE cases, each running its own index', (source) => {
    const rows = JSON.parse(brotliDecompressSync(readFileSync(join(FIXTURES, `${source}.json.br`))).toString('utf8')) as unknown[];
    const expected = Array.from({ length: Math.ceil(rows.length / CHUNK_SIZE) }, (_, i) => `corpus-${source}-${String(i).padStart(2, '0')}.test.ts`);
    const files = readdirSync(CHUNK_DIR).filter((f) => f.startsWith(`corpus-${source}-`)).sort();

    expect(files).toEqual(expected);
    files.forEach((file, i) => {
      expect(readFileSync(join(CHUNK_DIR, file), 'utf8')).toContain(`runChunk('${source}', ${i});`);
    });
  });
});
