import { afterEach, describe, expect, it, vi } from 'vitest';

import { resolveMoveDestination, sourcesAreLive } from '../../../../../../src/components/modules/drag/utils/moveDestination';
import { DATA_ATTR } from '../../../../../../src/components/constants';
import type { Block } from '../../../../../../src/components/block';
import { indexIn, noteStructureChange, registerBlockArray } from '../../../../../../src/components/utils/block-structure';

const createHolder = (): HTMLElement => {
  const holder = document.createElement('div');

  // Every block's holder carries this mark.
  holder.setAttribute(DATA_ATTR.element, '');

  return holder;
};

const createBlock = (id: string, parentId: string | null = null): Block => ({
  id,
  name: 'paragraph',
  parentId,
  contentIds: [],
  holder: createHolder(),
} as unknown as Block);

/** A live array that counts how often a block is read from it. */
const countedArray = (blocks: Block[]): { blocks: Block[]; reads: { count: number } } => {
  const reads = { count: 0 };
  const counted = new Proxy(blocks, {
    get: (target, key): unknown => {
      reads.count += typeof key === 'string' && /^\d+$/.test(key) ? 1 : 0;

      return Reflect.get(target, key) as unknown;
    },
  });

  registerBlockArray(counted);

  return { blocks: counted, reads };
};

describe('work for a drag of many blocks', () => {
  const SIZE = 400;
  const page = (): Block[] => Array.from({ length: SIZE }, (_, index) => createBlock(`b${index}`));

  it('compares no dragged block with every other one', () => {
    const blocks = page();
    const contains = blocks.map(block => vi.spyOn(block.holder, 'contains'));

    resolveMoveDestination(blocks, blocks.slice(0, SIZE - 1), blocks[SIZE - 1], 'bottom');

    expect(contains.reduce((total, spy) => total + spy.mock.calls.length, 0)).toBeLessThanOrEqual(SIZE);
  });

  it('reads a few blocks per move after the first one', () => {
    const { blocks, reads } = countedArray(page());
    const sources = blocks.slice(0, SIZE - 2);

    expect(resolveMoveDestination(blocks, sources, blocks[SIZE - 1], 'bottom')?.finalFirstIndex).toBe(2);
    // The place of a block not asked about yet takes one native search.
    indexIn(blocks, blocks[SIZE - 2]);
    reads.count = 0;

    expect(resolveMoveDestination(blocks, sources, blocks[SIZE - 2], 'bottom')?.finalFirstIndex).toBe(1);
    expect(sourcesAreLive(blocks, sources)).toBe(true);
    expect(reads.count).toBeLessThan(100);
  });

  it('sees a source that left the document', () => {
    const blocks = page();
    const sources = blocks.slice(0, 3);

    registerBlockArray(blocks);
    expect(sourcesAreLive(blocks, sources)).toBe(true);

    blocks.splice(1, 1);
    noteStructureChange();

    expect(sourcesAreLive(blocks, sources)).toBe(false);
  });
});

describe('resolveMoveDestination', () => {
  it('asks no other block whether a block without nested ones carries it', () => {
    const blocks = Array.from({ length: 30 }, (_, index) => createBlock(`b${index}`));
    const holders = vi.spyOn(blocks[2].holder, 'contains');

    expect(resolveMoveDestination(blocks, [blocks[2]], blocks[20], 'bottom')?.footprint).toEqual([blocks[2]]);
    expect(holders).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: 'single source before target',
      order: ['S', 'A', 'T', 'B', 'C'],
      sources: ['S'],
      expectedIndex: 2,
    },
    {
      name: 'single source after target',
      order: ['A', 'T', 'B', 'S', 'C'],
      sources: ['S'],
      expectedIndex: 2,
    },
    {
      name: 'multiple sources before target',
      order: ['S1', 'S2', 'A', 'T', 'B', 'C'],
      sources: ['S1', 'S2'],
      expectedIndex: 2,
    },
    {
      name: 'multiple sources after target',
      order: ['A', 'T', 'B', 'S1', 'S2', 'C'],
      sources: ['S1', 'S2'],
      expectedIndex: 2,
    },
    {
      name: 'single source before bottom-most target',
      order: ['S', 'A', 'B', 'T'],
      sources: ['S'],
      expectedIndex: 3,
    },
    {
      name: 'multiple sources before bottom-most target',
      order: ['S1', 'S2', 'A', 'T'],
      sources: ['S1', 'S2'],
      expectedIndex: 2,
    },
  ])('$name resolves the first moved block final index', ({ order, sources, expectedIndex }) => {
    const byId = new Map(order.map(id => [id, createBlock(id)]));
    const blocks = order.map(id => byId.get(id)!);
    const sourceBlocks = sources.map(id => byId.get(id)!);
    const target = byId.get('T')!;

    expect(resolveMoveDestination(blocks, sourceBlocks, target, 'bottom')).toMatchObject({
      rawInsertionIndex: blocks.indexOf(target) + 1,
      finalFirstIndex: expectedIndex,
      total: blocks.length,
    });
  });

  it('counts unselected descendants carried by a selected root in the effective footprint', () => {
    const root = createBlock('root');
    const child = createBlock('child', root.id);
    const sibling = createBlock('sibling');
    const target = createBlock('target');

    root.contentIds = [child.id];
    root.holder.appendChild(child.holder);

    const result = resolveMoveDestination(
      [root, child, sibling, target],
      [root],
      target,
      'bottom'
    );

    expect(result?.footprint).toEqual([root, child]);
    expect(result?.finalFirstIndex).toBe(2);
  });

  it('keeps a logical child with a sibling holder as an explicit move root', () => {
    const root = createBlock('root');
    const flatChild = createBlock('flat-child', root.id);
    const sibling = createBlock('sibling');
    const target = createBlock('target');

    root.contentIds = [flatChild.id];

    const result = resolveMoveDestination(
      [root, flatChild, sibling, target],
      [root, flatChild],
      target,
      'bottom'
    );

    expect(result?.sourceRoots).toEqual([root, flatChild]);
    expect(result?.footprint).toEqual([root, flatChild]);
    expect(result?.finalFirstIndex).toBe(2);
  });

  it('rejects a target inside the moved footprint', () => {
    const root = createBlock('root');
    const childTarget = createBlock('child', root.id);

    root.contentIds = [childTarget.id];
    root.holder.appendChild(childTarget.holder);

    expect(
      resolveMoveDestination([root, childTarget], [root], childTarget, 'bottom')
    ).toBeNull();
  });

  it('rejects a logical descendant target even when its holder is a sibling', () => {
    const root = createBlock('root');
    const childTarget = createBlock('child', root.id);

    root.contentIds = [childTarget.id];

    expect(
      resolveMoveDestination([root, childTarget], [root], childTarget, 'bottom')
    ).toBeNull();
  });

  it('rejects stale sources and targets', () => {
    const source = createBlock('source');
    const target = createBlock('target');
    const stale = createBlock('stale');

    expect(resolveMoveDestination([source, target], [stale], target, 'top')).toBeNull();
    expect(resolveMoveDestination([source], [source], target, 'top')).toBeNull();
  });
});

describe('resolveMoveDestination while one drag goes on', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('works out what the drag carries once, until a block moves', () => {
    const blocks = Array.from({ length: 50 }, (_, index) => createBlock(`b${index}`));
    const sources = [ blocks[0] ];
    const contains = vi.spyOn(blocks[0].holder, 'contains');

    registerBlockArray(blocks);
    expect(resolveMoveDestination(blocks, sources, blocks[5], 'bottom')?.finalFirstIndex).toBe(5);

    const first = contains.mock.calls.length;

    expect(resolveMoveDestination(blocks, sources, blocks[9], 'bottom')?.finalFirstIndex).toBe(9);
    expect(resolveMoveDestination(blocks, sources, blocks[0], 'bottom')).toBeNull();
    expect(contains.mock.calls.length).toBe(first);

    // A block from outside now sits in the dragged one.
    blocks[0].holder.appendChild(blocks[1].holder);
    blocks[1].parentId = 'b0';
    noteStructureChange();

    expect(resolveMoveDestination(blocks, sources, blocks[1], 'bottom')).toBeNull();
    expect(resolveMoveDestination(blocks, sources, blocks[5], 'bottom')?.footprint).toEqual([blocks[0], blocks[1]]);
  });
});
