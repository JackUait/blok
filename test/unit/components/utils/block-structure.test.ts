import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../../src/components/block';
import {
  byIdIn, childrenIn, indexIn, knownChildren, nearestChildBefore, noteBlockAdded, noteBlockRemoved, noteParentChange, noteStructureChange,
  registerBlockArray, registerBlockHolder, structureStamp,
} from '../../../../src/components/utils/block-structure';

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

describe('indexIn', () => {
  it('finds a block after others moved in front of it', () => {
    const blocks = list(...Array.from({ length: 200 }, (_, index): [string, null] => [`b${index}`, null]));

    expect(blocks.every((block, index) => indexIn(blocks, block) === index)).toBe(true);

    blocks.unshift(...list(['x', null], ['y', null]));
    expect(blocks.every((block, index) => indexIn(blocks, block) === index)).toBe(true);

    const [moved] = blocks.splice(5, 1);

    blocks.push(moved);
    expect(blocks.every((block, index) => indexIn(blocks, block) === index)).toBe(true);
  });

  it('answers -1 for a block that left', () => {
    const blocks = list(['a', null], ['b', null]);
    const [gone] = [blocks[1]];

    expect(indexIn(blocks, gone)).toBe(1);
    blocks.pop();
    expect(indexIn(blocks, gone)).toBe(-1);
  });
});

describe('knownChildren', () => {
  const live = (id: string, parentId: string | null): Fake => {
    const block: Fake & { holder: HTMLElement } = { id, parentId, holder: document.createElement('div') };

    registerBlockHolder(block.holder, block as unknown as Block);

    return block;
  };
  const reparent = (block: Fake, parentId: string | null): void => {
    const previous = block.parentId;

    Object.assign(block, { parentId });
    noteParentChange(block, previous);
  };

  it('follows blocks as they join, change parents and leave', () => {
    const blocks = [live('a', null), live('b', 'a')];

    registerBlockArray(blocks);
    blocks.forEach((block) => noteBlockAdded(blocks, block));
    expect([...knownChildren(blocks, 'a') ?? []]).toEqual([blocks[1]]);

    const late = live('c', null);

    blocks.push(late);
    noteBlockAdded(blocks, late);
    reparent(late, 'a');
    expect(knownChildren(blocks, 'a')?.size).toBe(2);

    reparent(blocks[1], null);
    expect([...knownChildren(blocks, 'a') ?? []]).toEqual([late]);

    blocks.pop();
    noteBlockRemoved(blocks, late);
    expect(knownChildren(blocks, 'a')?.size).toBe(0);

    reparent(late, 'b');
    expect(knownChildren(blocks, 'b')?.size).toBe(0);
  });

  it('knows nothing once a block that does not report its parent joined', () => {
    const blocks = [live('a', null)];

    registerBlockArray(blocks);
    noteBlockAdded(blocks, blocks[0]);

    const [foreign] = list(['f', 'a']);

    blocks.push(foreign);
    noteBlockAdded(blocks, foreign);
    expect(knownChildren(blocks, 'a')).toBeNull();
  });
});

describe('nearestChildBefore', () => {
  it('finds the nearest earlier block with that parent', () => {
    const blocks = list(['a', null], ['a1', 'a'], ['a2', 'a'], ['b', null]);

    expect(nearestChildBefore(blocks, 'a', 4)).toBe(blocks[2]);
    expect(nearestChildBefore(blocks, 'a', 2)).toBe(blocks[1]);
    expect(nearestChildBefore(blocks, null, 3)).toBe(blocks[0]);
    expect(nearestChildBefore(blocks, null, 99)).toBe(blocks[3]);
    expect(nearestChildBefore(blocks, 'a', 1)).toBeUndefined();
    expect(nearestChildBefore(blocks, 'b', 4)).toBeUndefined();
  });
});

describe('byIdIn', () => {
  it('answers from one map until the array is written to', () => {
    const blocks = list(['a', null], ['b', 'a']);

    registerBlockArray(blocks);

    const first = byIdIn(blocks);

    expect(first.get('b')).toBe(blocks[1]);
    expect(byIdIn(blocks)).toBe(first);

    blocks.splice(1, 1, { id: 'c', parentId: null });
    noteStructureChange();
    expect(byIdIn(blocks).get('b')).toBeUndefined();
    expect(byIdIn(blocks).get('c')).toBe(blocks[1]);
  });

  it('remembers nothing about a list no store registered', () => {
    const blocks = list(['a', null]);

    expect(structureStamp(blocks)).toBeNull();
    expect(byIdIn(blocks).get('a')).toBe(blocks[0]);
    blocks[0] = { id: 'b', parentId: null };
    expect(byIdIn(blocks).get('a')).toBeUndefined();
  });
});
