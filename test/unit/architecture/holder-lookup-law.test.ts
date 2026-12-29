import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const COMPONENTS = resolve(__dirname, '../../../src/components');
/** The shared lookup itself: it searches a list no store registered. */
const SHARED = join(COMPONENTS, 'utils/block-structure.ts');

/** `blocks.find(x => x.holder === y)`: a walk over the document for one block. */
const SEARCH = /\bblocks\.(?:find|findIndex)\(\(?(\w+)\)?\s*=>\s*(?:\1\.holder\s*===|\w+\s*===\s*\1\.holder)/;

const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);

  if (entry.isDirectory()) {
    return sources(path);
  }

  return entry.name.endsWith('.ts') && path !== SHARED ? [ path ] : [];
});

describe('holder lookup law', () => {
  it('recognizes a search over all blocks', () => {
    expect('this.blocks.find((block) => block.holder === holder)').toMatch(SEARCH);
    expect('blocks.find(b => b.holder === holder)').toMatch(SEARCH);
    expect('blocks.find(b => b.id === holder.id)').not.toMatch(SEARCH);
  });

  it('every part asks blockAtHolder() for the block of a holder', () => {
    const offenders = sources(COMPONENTS).flatMap((path) => readFileSync(path, 'utf-8').split('\n')
      .flatMap((line, index) => SEARCH.test(line) ? [ `${relative(COMPONENTS, path)}:${index + 1}` ] : []));

    expect(offenders).toEqual([]);
  });
});
