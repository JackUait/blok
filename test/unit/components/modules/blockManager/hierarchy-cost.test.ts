/**
 * Giving one block a parent must cost the same in a short and in a long
 * document: a table claims every cell this way, and Tab every selected block.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../../../src/components/block';
import { Blocks } from '../../../../../src/components/blocks';
import { BlockHierarchy } from '../../../../../src/components/modules/blockManager/hierarchy';
import { BlockRepository } from '../../../../../src/components/modules/blockManager/repository';
import type { BlocksStore } from '../../../../../src/components/modules/blockManager/types';
import { noteParentChange, registerBlockHolder } from '../../../../../src/components/utils/block-structure';

interface Harness {
  store: Blocks;
  hierarchy: BlockHierarchy;
  reads: { count: number };
  add: (id: string, parentId: string | null, name?: string) => Block;
  cell: (table: Block) => HTMLElement;
}

const harness = (): Harness => {
  const reads = { count: 0 };
  const workingArea = document.createElement('div');
  const store = new Blocks(workingArea);
  const repository = new BlockRepository();

  repository.initialize(store as unknown as BlocksStore);

  const hierarchy = new BlockHierarchy(repository, undefined, undefined, store);

  const add = (id: string, parentId: string | null, name = 'paragraph'): Block => {
    const holder = document.createElement('div');
    const state = { parentId };

    holder.setAttribute('data-blok-element', '');
    holder.setAttribute('data-blok-id', id);

    const block = {
      id,
      name,
      contentIds: [] as string[],
      tool: { isLayout: false },
      call: vi.fn(),
      get holder(): HTMLElement {
        reads.count++;

        return holder;
      },
      get parentId(): string | null {
        reads.count++;

        return state.parentId;
      },
      set parentId(next: string | null) {
        const previous = state.parentId;

        state.parentId = next;
        noteParentChange(block as unknown as Block, previous);
      },
    } as unknown as Block;

    registerBlockHolder(holder, block);
    store.addToArray(store.length, block);

    return block;
  };

  const cell = (table: Block): HTMLElement => {
    const slot = table.holder.appendChild(document.createElement('div'));

    slot.setAttribute('data-blok-nested-blocks', '');
    slot.setAttribute('data-blok-table-cell-blocks', '');

    return slot;
  };

  return { store, hierarchy, reads, add, cell };
};

/** Reads the last of `cells` claims makes, with `after` more blocks below the table. */
const readsForLastCell = (cells: number, after: number): number => {
  const { store, hierarchy, reads, add, cell } = harness();
  const table = add('table', null, 'table');

  store.workingArea.appendChild(table.holder);

  const claimed = Array.from({ length: cells }, (_, index) => add(`c${index}`, 'table'));

  table.contentIds = claimed.map(block => block.id);
  Array.from({ length: after }, (_, index) => add(`after${index}`, null))
    .forEach(block => store.workingArea.appendChild(block.holder));

  claimed.forEach(block => {
    cell(table).appendChild(block.holder);
    reads.count = 0;
    hierarchy.setBlockParent(block, 'table');
  });

  return reads.count;
};

describe('the cost of giving a block a parent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('a table claims its last cell as cheaply in a big table as in a small one', () => {
    expect(readsForLastCell(400, 0)).toBeLessThanOrEqual(readsForLastCell(20, 0) + 20);
  });

  it('a table claims a cell as cheaply in a long document', () => {
    expect(readsForLastCell(20, 800)).toBeLessThanOrEqual(readsForLastCell(20, 10) + 20);
  });

  it('does not rewrite the block order when the block is already in its place', () => {
    const { store, hierarchy, add } = harness();
    const blocks = Array.from({ length: 30 }, (_, index) => add(`p${index}`, null));

    blocks.forEach(block => store.workingArea.appendChild(block.holder));

    const reorder = vi.spyOn(store, 'reorder');

    blocks.slice(1).forEach(block => hierarchy.setBlockParent(block, 'p0'));

    expect(reorder).not.toHaveBeenCalled();
    expect(blocks[0].contentIds).toEqual(blocks.slice(1).map(block => block.id));
    expect(store.array).toEqual(blocks);
  });
});
