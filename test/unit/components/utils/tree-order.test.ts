import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../../src/components/block';
import { noteBlockAdded, registerBlockArray, registerBlockHolder } from '../../../../src/components/utils/block-structure';
import {
  childrenInTreeOrder,
  dfsOrder,
  flatIndexForPlacement,
  placementImpliedByFlat,
  subtreeEnd
} from '../../../../src/components/utils/tree-order';
import type { BlockTreeView, TreeBlock } from '../../../../src/components/utils/tree-order';

interface Spec {
  id: string;
  parentId?: string | null;
  contentIds?: string[];
}

const tree = (specs: Spec[]): BlockTreeView => {
  const blocks = specs.map(spec => ({ id: spec.id, parentId: spec.parentId ?? null, contentIds: spec.contentIds ?? [] }));
  const byId = new Map(blocks.map(block => [block.id, block]));

  return { blocks, getById: id => byId.get(id) };
};

const ids = (blocks: readonly TreeBlock[]): string[] => blocks.map(block => block.id);

const at = (view: BlockTreeView, id: string): TreeBlock => {
  const block = view.getById(id);

  if (block === undefined) {
    throw new Error(`no block ${id}`);
  }

  return block;
};

/** mulberry32: small, fast, deterministic. */
const rng = (seed: number): () => number => {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;

    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** A random forest, flat array in depth-first order, contentIds matching it. */
const randomTree = (random: () => number): BlockTreeView => {
  const specs: Spec[] = [];
  let counter = 0;

  const make = (parentId: string | null, depth: number): string => {
    const spec: Spec = { id: `b${counter++}`, parentId, contentIds: [] };

    specs.push(spec);
    const childCount = depth >= 3 ? 0 : Math.floor(random() * 3.5);

    spec.contentIds = Array.from({ length: childCount }, () => make(spec.id, depth + 1));

    return spec.id;
  };

  const roots = 1 + Math.floor(random() * 4);

  for (let i = 0; i < roots; i++) {
    make(null, 0);
  }

  return tree(specs);
};

const descendantCount = (view: BlockTreeView, block: TreeBlock): number =>
  view.blocks.filter(candidate => candidate.parentId === block.id)
    .reduce((sum, child) => sum + 1 + descendantCount(view, child), 0);

/** The same blocks as an editor's store holds them, with a count of looks at a block's parent. */
const stored = (view: BlockTreeView): { view: BlockTreeView; looks: { count: number } } => {
  const looks = { count: 0 };
  const blocks: TreeBlock[] = [];
  const byId = new Map<string, TreeBlock>();

  registerBlockArray(blocks);
  view.blocks.forEach(({ id, parentId, contentIds }, index) => {
    const block = {
      id,
      contentIds,
      holder: document.createElement('div'),
      get parentId(): string | null {
        looks.count++;

        return parentId;
      },
    };

    registerBlockHolder(block.holder, block as unknown as Block);
    blocks.push(block);
    noteBlockAdded(blocks, block, index);
    byId.set(id, block);
  });

  return { view: { blocks, getById: id => byId.get(id) }, looks };
};

describe('tree-order', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('subtreeEnd', () => {
    /** The answer by the book: one block after another. */
    const walkedEnd = ({ blocks, getById }: BlockTreeView, index: number): number => {
      const isInside = (block: TreeBlock | undefined, seen: Set<string>): boolean => {
        if (block === undefined || block.parentId === null || seen.has(block.id)) {
          return false;
        }

        return block.parentId === blocks[index].id || isInside(getById(block.parentId), seen.add(block.id));
      };
      const after = blocks.slice(index + 1).findIndex(block => !isInside(block, new Set()));

      return after === -1 ? blocks.length : index + 1 + after;
    };

    it('gives the same answer for long runs of siblings, nested ones and a broken order', () => {
      for (let seed = 1; seed <= 30; seed++) {
        const random = rng(seed);
        const specs: Spec[] = [];
        const grow = (parentId: string | null, depth: number): void => {
          const count = random() < 0.4 ? 20 + Math.floor(random() * 40) : Math.floor(random() * 4);

          Array.from({ length: count }).forEach(() => {
            const id = `b${specs.length}`;

            specs.push({ id, parentId });
            if (depth < 2 && random() < 0.15) {
              grow(id, depth + 1);
            }
          });
        };

        grow(null, 0);
        grow(null, 0);
        if (seed % 3 === 0) {
          Array.from({ length: 3 }).forEach(() => {
            specs.splice(Math.floor(random() * specs.length), 0, ...specs.splice(Math.floor(random() * specs.length), 1));
          });
        }
        const { view } = stored(tree(specs));

        expect([seed, ...view.blocks.map((_, index) => subtreeEnd(view, index))]).toEqual([seed, ...view.blocks.map((_, index) => walkedEnd(view, index))]);
      }
    });

    it('looks at as many blocks in a table of 3,000 cells as in one of 100', () => {
      const looksFor = (cells: number): number => {
        const { view, looks } = stored(tree([
          { id: 'table' },
          ...Array.from({ length: cells }, (_, cell) => ({ id: `c${cell}`, parentId: 'table' })),
          { id: 'after' },
        ]));

        // The first question makes the list of children.
        expect(subtreeEnd(view, 0)).toBe(cells + 1);
        looks.count = 0;
        expect(subtreeEnd(view, 0)).toBe(cells + 1);

        return looks.count;
      };

      expect(looksFor(3000)).toBe(looksFor(100));
    });

    it('ends right after the last descendant', () => {
      const view = tree([
        { id: 'a' },
        { id: 'b', parentId: 'a' },
        { id: 'c', parentId: 'b' },
        { id: 'd' },
      ]);

      expect(subtreeEnd(view, 0)).toBe(3);
      expect(subtreeEnd(view, 1)).toBe(3);
      expect(subtreeEnd(view, 2)).toBe(3);
      expect(subtreeEnd(view, 3)).toBe(4);
    });

    it('stops at the first block outside the subtree even when later blocks are inside it', () => {
      const view = tree([
        { id: 'a' },
        { id: 'x' },
        { id: 'b', parentId: 'a' },
      ]);

      expect(subtreeEnd(view, 0)).toBe(1);
    });

    it('treats a dangling parent as the end of the chain', () => {
      const view = tree([
        { id: 'a' },
        { id: 'b', parentId: 'ghost' },
      ]);

      expect(subtreeEnd(view, 0)).toBe(1);
    });

    it('does not loop on a parent cycle', () => {
      const view = tree([
        { id: 'a' },
        { id: 'p', parentId: 'q' },
        { id: 'q', parentId: 'p' },
      ]);

      expect(subtreeEnd(view, 0)).toBe(1);
    });

    it('throws for an index outside the array', () => {
      const view = tree([{ id: 'a' }]);

      expect(() => subtreeEnd(view, -1)).toThrow(RangeError);
      expect(() => subtreeEnd(view, 1)).toThrow(RangeError);
    });
  });

  describe('flatIndexForPlacement', () => {
    const view = tree([
      { id: 'a', contentIds: ['b', 'd'] },
      { id: 'b', parentId: 'a', contentIds: ['c'] },
      { id: 'c', parentId: 'b' },
      { id: 'd', parentId: 'a' },
      { id: 'e' },
    ]);

    it('puts a first root at index 0', () => {
      expect(flatIndexForPlacement(view, { parentId: null, afterId: null })).toBe(0);
    });

    it('puts a first child right after its parent', () => {
      expect(flatIndexForPlacement(view, { parentId: 'a', afterId: null })).toBe(1);
      expect(flatIndexForPlacement(view, { parentId: 'd', afterId: null })).toBe(4);
    });

    it('puts a block after its previous sibling\'s whole subtree', () => {
      expect(flatIndexForPlacement(view, { parentId: 'a', afterId: 'b' })).toBe(3);
      expect(flatIndexForPlacement(view, { parentId: null, afterId: 'a' })).toBe(4);
      expect(flatIndexForPlacement(view, { parentId: null, afterId: 'e' })).toBe(5);
    });

    it('throws when afterId is not a child of parentId', () => {
      expect(() => flatIndexForPlacement(view, { parentId: 'a', afterId: 'c' })).toThrow(/not a child/);
      expect(() => flatIndexForPlacement(view, { parentId: null, afterId: 'b' })).toThrow(/not a child/);
    });

    it('throws for an unknown parent or sibling', () => {
      expect(() => flatIndexForPlacement(view, { parentId: 'ghost', afterId: null })).toThrow(/ghost/);
      expect(() => flatIndexForPlacement(view, { parentId: null, afterId: 'ghost' })).toThrow(/ghost/);
    });

    it('throws for a parent the lookup knows but the array does not hold', () => {
      const full = tree([{ id: 'a' }, { id: 'b' }]);
      const rest = { blocks: full.blocks.filter(block => block.id !== 'b'), getById: full.getById };

      expect(() => flatIndexForPlacement(rest, { parentId: 'b', afterId: null })).toThrow(/"b"/);
      expect(() => flatIndexForPlacement(rest, { parentId: null, afterId: 'b' })).toThrow(/"b"/);
    });

    it('reads a sibling with a dangling parent as a root', () => {
      const dangling = tree([{ id: 'a' }, { id: 'b', parentId: 'ghost' }]);

      expect(flatIndexForPlacement(dangling, { parentId: null, afterId: 'b' })).toBe(2);
    });
  });

  describe('dfsOrder', () => {
    it('orders children by contentIds, not by the flat array', () => {
      const view = tree([
        { id: 'a', contentIds: ['c', 'b'] },
        { id: 'b', parentId: 'a' },
        { id: 'c', parentId: 'a' },
      ]);

      expect(ids(dfsOrder(view))).toEqual(['a', 'c', 'b']);
    });

    it('keeps roots in array order', () => {
      const view = tree([
        { id: 'y' },
        { id: 'x' },
      ]);

      expect(ids(dfsOrder(view))).toEqual(['y', 'x']);
    });

    it('appends children missing from contentIds after the listed ones, in flat order', () => {
      const view = tree([
        { id: 'a', contentIds: ['d'] },
        { id: 'b', parentId: 'a' },
        { id: 'c', parentId: 'a' },
        { id: 'd', parentId: 'a' },
      ]);

      expect(ids(dfsOrder(view))).toEqual(['a', 'd', 'b', 'c']);
    });

    it('skips contentIds entries that dangle, repeat, or name a block with another parent', () => {
      const view = tree([
        { id: 'a', contentIds: ['ghost', 'c', 'c', 'x'] },
        { id: 'b', parentId: 'a' },
        { id: 'c', parentId: 'a' },
        { id: 'x' },
      ]);

      expect(ids(dfsOrder(view))).toEqual(['a', 'c', 'b', 'x']);
    });

    it('reads a dangling parent as the root', () => {
      const view = tree([
        { id: 'a', contentIds: [] },
        { id: 'b', parentId: 'ghost' },
      ]);

      expect(ids(dfsOrder(view))).toEqual(['a', 'b']);
    });

    it('appends blocks caught in a parent cycle at the end, in flat order', () => {
      const view = tree([
        { id: 'p', parentId: 'q', contentIds: ['q'] },
        { id: 'a' },
        { id: 'q', parentId: 'p', contentIds: ['p'] },
      ]);

      expect(ids(dfsOrder(view))).toEqual(['a', 'p', 'q']);
    });
  });

  describe('childrenInTreeOrder', () => {
    it('lists contentIds first, then unlisted children in flat order, skipping bad entries', () => {
      const view = tree([
        { id: 'a', contentIds: ['d', 'ghost', 'd', 'x'] },
        { id: 'b', parentId: 'a' },
        { id: 'c', parentId: 'a' },
        { id: 'd', parentId: 'a' },
        { id: 'x' },
      ]);

      expect(ids(childrenInTreeOrder(view, at(view, 'a')))).toEqual(['d', 'b', 'c']);
      expect(childrenInTreeOrder(view, at(view, 'x'))).toEqual([]);
    });
  });

  describe('placementImpliedByFlat', () => {
    const view = tree([
      { id: 'a', contentIds: ['b', 'd'] },
      { id: 'b', parentId: 'a', contentIds: ['c'] },
      { id: 'c', parentId: 'b' },
      { id: 'd', parentId: 'a' },
      { id: 'e' },
    ]);

    it('names the previous sibling in flat order', () => {
      expect(placementImpliedByFlat(view, at(view, 'd'))).toEqual({ parentId: 'a', afterId: 'b' });
      expect(placementImpliedByFlat(view, at(view, 'e'))).toEqual({ parentId: null, afterId: 'a' });
    });

    it('names no sibling for a first child or the first root', () => {
      expect(placementImpliedByFlat(view, at(view, 'b'))).toEqual({ parentId: 'a', afterId: null });
      expect(placementImpliedByFlat(view, at(view, 'c'))).toEqual({ parentId: 'b', afterId: null });
      expect(placementImpliedByFlat(view, at(view, 'a'))).toEqual({ parentId: null, afterId: null });
    });

    it('reads a dangling parent as the root', () => {
      const dangling = tree([{ id: 'a' }, { id: 'b', parentId: 'ghost' }]);

      expect(placementImpliedByFlat(dangling, at(dangling, 'b'))).toEqual({ parentId: null, afterId: 'a' });
    });

    it('reads the spot under a parent the block is about to join', () => {
      expect(placementImpliedByFlat(view, at(view, 'e'), 'a')).toEqual({ parentId: 'a', afterId: 'd' });
      expect(placementImpliedByFlat(view, at(view, 'c'), null)).toEqual({ parentId: null, afterId: 'a' });
      expect(placementImpliedByFlat(view, at(view, 'd'), 'b')).toEqual({ parentId: 'b', afterId: 'c' });
    });

    it('throws for a block the array does not hold', () => {
      expect(() => placementImpliedByFlat(view, { id: 'z', parentId: null, contentIds: [] })).toThrow(/"z"/);
    });

    it('reads back only to the nearest sibling, not every block before it', () => {
      const lookups = (before: number): number => {
        const specs: Spec[] = [
          { id: 'q' },
          ...Array.from({ length: before }, (_, i) => ({ id: `p${i}`, parentId: 'q' })),
          { id: 't', contentIds: ['x', 'y'] },
          { id: 'x', parentId: 't' },
          { id: 'y', parentId: 't' },
        ];
        const view = tree(specs);
        const getById = vi.fn(view.getById);

        placementImpliedByFlat({ blocks: view.blocks, getById }, at(view, 'y'));

        return getById.mock.calls.length;
      };

      expect(lookups(500)).toBe(lookups(2));
    });

    it('looks at as many blocks before a long list with 3,000 blocks in front as with 100', () => {
      const looksFor = (before: number): number => {
        const { view, looks } = stored(tree([
          ...Array.from({ length: before }, (_, i) => ({ id: `p${i}` })),
          { id: 'table' },
          ...Array.from({ length: 100 }, (_, cell) => ({ id: `c${cell}`, parentId: 'table' })),
        ]));

        // The first question makes the list of children.
        expect(placementImpliedByFlat(view, at(view, 'c0'))).toEqual({ parentId: 'table', afterId: null });
        looks.count = 0;
        expect(placementImpliedByFlat(view, at(view, 'c0'))).toEqual({ parentId: 'table', afterId: null });

        return looks.count;
      };

      expect(looksFor(3000)).toBe(looksFor(100));
    });

    it('gives the answer of a walk over every earlier block, also in a broken order', () => {
      for (let seed = 1; seed <= 20; seed++) {
        const random = rng(seed);
        const specs: Spec[] = [{ id: 'a' }, { id: 'b' }, { id: 'c', parentId: 'a' }];

        Array.from({ length: 120 }).forEach((_, i) => {
          const parentId = [null, 'a', 'b', 'c', 'ghost'][Math.floor(random() ** 3 * 5)];

          specs.splice(Math.floor(random() * (specs.length + 1)), 0, { id: `n${i}`, parentId });
        });
        const { view } = stored(tree(specs));
        const known = (block: TreeBlock): string | null => block.parentId !== null && view.getById(block.parentId) !== undefined ? block.parentId : null;
        const walked = (index: number, parentId: string | null): string | null =>
          view.blocks.slice(0, index).filter(block => known(block) === parentId).pop()?.id ?? null;

        [null, 'a', 'b', 'c', 'ghost'].forEach(parentId => {
          expect(view.blocks.map(block => placementImpliedByFlat(view, block, parentId).afterId))
            .toEqual(view.blocks.map((_, index) => walked(index, parentId)));
        });
      }
    });
  });

  describe('seeded random trees', () => {
    const SEEDS = 200;

    it('dfsOrder reproduces a depth-first flat array', () => {
      for (let seed = 1; seed <= SEEDS; seed++) {
        const view = randomTree(rng(seed));

        expect(ids(dfsOrder(view)), `seed ${seed}`).toEqual(ids(view.blocks));
      }
    });

    it('subtreeEnd spans the block and all its descendants', () => {
      for (let seed = 1; seed <= SEEDS; seed++) {
        const view = randomTree(rng(seed));

        view.blocks.forEach((block, index) => {
          expect(subtreeEnd(view, index), `seed ${seed} block ${block.id}`).toBe(index + 1 + descendantCount(view, block));
        });
      }
    });

    it('placing a removed subtree at its implied placement restores the array', () => {
      for (let seed = 1; seed <= SEEDS; seed++) {
        const view = randomTree(rng(seed));

        view.blocks.forEach((block, index) => {
          const end = subtreeEnd(view, index);
          const moving = view.blocks.slice(index, end);
          const rest = { blocks: [...view.blocks.slice(0, index), ...view.blocks.slice(end)], getById: view.getById };
          const target = flatIndexForPlacement(rest, placementImpliedByFlat(view, block));
          const restored = [...rest.blocks.slice(0, target), ...moving, ...rest.blocks.slice(target)];

          expect(ids(restored), `seed ${seed} block ${block.id}`).toEqual(ids(view.blocks));
        });
      }
    });

    it('dfsOrder follows shuffled contentIds', () => {
      for (let seed = 1; seed <= SEEDS; seed++) {
        const random = rng(seed);
        const view = tree(randomTree(random).blocks.map(block => ({
          id: block.id,
          parentId: block.parentId,
          contentIds: [...block.contentIds].sort(() => random() - 0.5),
        })));

        const expected: string[] = [];
        const walk = (block: TreeBlock): void => {
          expected.push(block.id);
          block.contentIds.forEach(childId => walk(at(view, childId)));
        };

        view.blocks.filter(block => block.parentId === null).forEach(walk);

        expect(ids(dfsOrder(view)), `seed ${seed}`).toEqual(expected);
      }
    });
  });

  describe('a 10000-deep parent chain', () => {
    const DEPTH = 10_000;
    const chain = (): BlockTreeView => tree(Array.from({ length: DEPTH }, (_, index) => ({
      id: `d${index}`,
      parentId: index === 0 ? null : `d${index - 1}`,
      contentIds: index === DEPTH - 1 ? [] : [`d${index + 1}`],
    })));

    it('walks it without running out of stack', () => {
      const view = chain();

      expect(ids(dfsOrder(view))).toEqual(ids(view.blocks));
    });

    it('finds the subtree end of a block low in it', () => {
      const view = chain();

      expect(subtreeEnd(view, DEPTH - 2)).toBe(DEPTH);
    });
  });
});
