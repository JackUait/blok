/**
 * A paste never removes selected blocks (selection RULES E36, as in Notion):
 * over a block selection it lands after the last selected block. Only a cut
 * removes them, and the cut lives outside the paste module.
 *
 * Scans every .ts file under src/components/modules/paste for a call to a
 * BlockManager method that removes the selected blocks.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const PASTE_DIR = resolve(__dirname, '../../../src/components/modules/paste');

const SELECTION_REMOVERS = [ 'replaceSelectedBlocks', 'deleteSelectedBlocksAndInsertReplacement' ];

const filesUnder = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);

  if (statSync(path).isDirectory()) {
    return filesUnder(path);
  }

  return path.endsWith('.ts') ? [ path ] : [];
});

describe('paste keeps the selected blocks (RULES E36)', () => {
  it('scans the paste module', () => {
    expect(filesUnder(PASTE_DIR).length).toBeGreaterThan(5);
  });

  it('no paste path calls a method that removes the selected blocks', () => {
    const hits = filesUnder(PASTE_DIR).flatMap((file) => {
      const source = readFileSync(file, 'utf8');

      return SELECTION_REMOVERS
        .filter((name) => new RegExp(`\\b${name}\\s*\\(`).test(source))
        .map((name) => `${relative(PASTE_DIR, file)}: ${name}`);
    });

    expect(hits).toEqual([]);
  });
});
