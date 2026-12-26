import { describe, expect, it } from 'vitest';

import { BlockManager } from '../../../../src/components/modules/blockManager/blockManager';
import { toDepthFirstOrder } from '../../../../src/components/modules/renderer';
import { validateHierarchy } from '../../../../src/components/utils/hierarchy-invariant';
import type { OutputBlockData } from '../../../../types';

/** A parent that lists `count` children, plus a counter of how often an id of the list or of a child is read. */
const family = (count: number): { blocks: OutputBlockData[]; reads: () => number } => {
  const counter = { reads: 0 };
  const content = new Proxy(Array.from({ length: count }, (_, i) => `c${i}`), {
    get: (list, key, receiver): unknown => {
      counter.reads += Number(typeof key === 'string' && /^\d+$/.test(key));

      return Reflect.get(list, key, receiver);
    },
  });
  const children = Array.from({ length: count }, (_, i): OutputBlockData => ({
    get id() {
      counter.reads += 1;

      return `c${i}`;
    },
    type: 'database-row',
    parent: 'db',
    data: {},
  }));

  return { blocks: [{ id: 'db', type: 'database', data: {}, content }, ...children], reads: () => counter.reads };
};

const readsOf = (count: number, run: (blocks: OutputBlockData[]) => unknown): number => {
  const { blocks, reads } = family(count);

  run(blocks);

  return reads();
};

/** The insert step that fills each parent's `contentIds`, on bare blocks. */
const linkChildren = (blocks: OutputBlockData[]): void => {
  const bare = blocks.map((block) => ({ id: block.id, parentId: block.parent ?? null, contentIds: block.content ?? [] }));
  const { reconcileChildrenToParents } = BlockManager.prototype as unknown as {
    reconcileChildrenToParents: (blocks: unknown[], blockById: Map<unknown, unknown>) => void;
  };

  reconcileChildrenToParents(bare, new Map(bare.map((block) => [block.id, block])));
};

describe('loading a parent with many children', () => {
  it.each([
    ['ordering the blocks', toDepthFirstOrder],
    ['checking the hierarchy', validateHierarchy],
    ['linking children to parents', linkChildren],
  ])('%s reads each child a fixed number of times', (_name, run) => {
    expect(readsOf(200, run)).toBeLessThanOrEqual(readsOf(10, run) * 20);
  });
});

describe('toDepthFirstOrder', () => {
  const block = (id: string, parent?: string, content?: string[]): OutputBlockData => ({
    id, type: 'paragraph', data: {}, ...(parent === undefined ? {} : { parent }), ...(content === undefined ? {} : { content }),
  });

  it('puts listed children first, in list order, then the rest in input order', () => {
    const ordered = toDepthFirstOrder([
      block('x', 'p'), block('a', 'p'), block('p', undefined, ['b', 'gone', 'other', 'a']), block('b', 'p'), block('other'), block('y', 'p'),
    ]);

    expect(ordered.map(({ id }) => id)).toEqual(['p', 'b', 'a', 'x', 'y', 'other']);
    expect(ordered[0].content).toEqual(['b', 'gone', 'other', 'a', 'x', 'y']);
  });
});
