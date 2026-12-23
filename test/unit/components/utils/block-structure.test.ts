import { beforeEach, describe, expect, it, vi } from 'vitest';

import { childrenIn, noteStructureChange, registerBlockArray } from '../../../../src/components/utils/block-structure';

type Fake = { id: string; parentId: string | null };

const list = (...pairs: Array<[string, string | null]>): Fake[] => pairs.map(([id, parentId]) => ({ id, parentId }));

describe('childrenIn', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns the children in array order, and the root blocks for null', () => {
    const blocks = list(['a', null], ['a1', 'a'], ['b', null], ['a2', 'a']);

    registerBlockArray(blocks);

    expect(childrenIn(blocks, 'a').map((block) => block.id)).toEqual(['a1', 'a2']);
    expect(childrenIn(blocks, null).map((block) => block.id)).toEqual(['a', 'b']);
    expect(childrenIn(blocks, 'missing')).toEqual([]);
  });

  it('sees a write after noteStructureChange, and a length change even without it', () => {
    const blocks = list(['a', null], ['b', null]);

    registerBlockArray(blocks);
    expect(childrenIn(blocks, 'a')).toEqual([]);

    blocks[1].parentId = 'a';
    noteStructureChange();
    expect(childrenIn(blocks, 'a')).toEqual([blocks[1]]);

    blocks.push({ id: 'c', parentId: 'a' });
    expect(childrenIn(blocks, 'a')).toHaveLength(2);
  });

  it('scans a list no store registered', () => {
    const blocks = list(['a', null], ['b', null]);

    expect(childrenIn(blocks, 'a')).toEqual([]);
    blocks[1].parentId = 'a';
    expect(childrenIn(blocks, 'a')).toEqual([blocks[1]]);
  });

  it('walks the document once for any number of lookups', () => {
    const reads = { count: 0 };
    const blocks = Array.from({ length: 200 }, (_, index) => ({
      id: `b${index}`,
      get parentId(): string | null {
        reads.count++;

        return null;
      },
    }));

    registerBlockArray(blocks);
    childrenIn(blocks, 'b0');
    const afterOne = reads.count;

    blocks.forEach((block) => childrenIn(blocks, block.id));

    expect(reads.count).toBe(afterOne);
  });
});
