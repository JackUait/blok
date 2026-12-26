import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../../src/components/block';
import { followsSibling } from '../../../../src/components/utils/follows-sibling';

const tree = (...pairs: Array<[string, string | null]>): Block[] => pairs.map(([id, parentId]) => ({ id, parentId }) as unknown as Block);

describe('followsSibling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('is true below a sibling, also past its children, and false for a first child', () => {
    const blocks = tree(['a', null], ['a1', 'a'], ['a2', 'a'], ['b', null]);

    expect(blocks.map((block) => followsSibling(blocks, block))).toEqual([false, false, true, true]);
    expect(followsSibling(blocks, tree(['x', null])[0])).toBe(false);
  });

  it('does not copy the document', () => {
    const blocks = tree(['a', null], ['b', null]);
    const copy = vi.spyOn(blocks, 'slice');

    expect(followsSibling(blocks, blocks[1])).toBe(true);
    expect(copy).not.toHaveBeenCalled();
  });
});
