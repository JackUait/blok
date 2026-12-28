import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BlockManager } from '../../../src/components/modules/blockManager/blockManager';
import { deletesChildren } from '../../../src/components/utils/child-tools';
import { SELF_PLACING_PARENTS } from '../../../src/tools/nested-blocks';
import { bootExact, expectExactUndo, P, type Booted, type Snapshot } from './helpers/exactness';

import type { Block } from '../../../src/components/block';
import type { OutputBlockData } from '../../../types';

/**
 * A selection delete and a table's delete take the children of each block along,
 * so `removeTogether` never has to write a new parent for them.
 */

interface Modules {
  blockManager: { getBlockById: (id: string) => Block | undefined; deleteSelectedBlocksAndInsertReplacement: () => unknown };
  blockSelection: { selectBlock: (block: Block) => void; clearSelection: () => void };
}

const N = (id: string, parent?: string, content: string[] = []): OutputBlockData =>
  ({ ...P(id, id, parent), ...(content.length > 0 ? { content } : {}) });

const TREE = [N('top'), N('a', undefined, ['a1', 'a2']), N('a1', 'a', ['a11']), N('a11', 'a1'), N('a2', 'a'), N('end')];

const idsOf = (snap: Snapshot): string[] => (snap.saved as Array<{ id: string }>).map(({ id }) => id);

/** Blocks of the document whose parent is not in it. */
const orphans = (snap: Snapshot): string[] => {
  const blocks = snap.model.blocks as Array<{ id: string; parent?: string | null }>;
  const known = new Set(blocks.map(({ id }) => id));

  return blocks.filter(({ parent }) => parent !== undefined && parent !== null && !known.has(parent)).map(({ id }) => id);
};

describe('blocks removed together take their children along', { timeout: 30_000 }, () => {
  let booted: Booted | undefined;
  let together = 0;
  let stayed: string[] = [];

  beforeEach(() => {
    vi.clearAllMocks();
    together = 0;
    stayed = [];
    const removeTogether = BlockManager.prototype.removeTogether;
    const removeBlock = BlockManager.prototype.removeBlock;

    vi.spyOn(BlockManager.prototype, 'removeTogether').mockImplementation(function (this: BlockManager, ...args) {
      together += 1;

      return removeTogether.apply(this, args);
    });
    vi.spyOn(BlockManager.prototype, 'removeBlock').mockImplementation(function (this: BlockManager, ...args) {
      const [block] = args;
      const parent = block.parentId === null ? undefined : this.getBlockById(block.parentId);

      if (!deletesChildren(block, parent) && !SELF_PLACING_PARENTS.has(block.name)) {
        stayed.push(...block.contentIds);
      }

      return removeBlock.apply(this, args);
    });
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  const run = async (blocks: OutputBlockData[], act: (modules: Modules, editor: Booted) => unknown): Promise<Snapshot> => {
    const current = await bootExact(structuredClone(blocks));

    booted = current;
    const { after } = await expectExactUndo(current, () => act(current.editor.module as unknown as Modules, current));

    expect(together).toBeGreaterThan(0);
    expect(stayed).toEqual([]);
    expect(orphans(after)).toEqual([]);

    return after;
  };

  const deleteSelected = (...ids: string[]) => ({ blockManager, blockSelection }: Modules): void => {
    blockSelection.clearSelection();
    for (const id of ids) {
      const block = blockManager.getBlockById(id);

      if (block === undefined) {
        throw new Error(`no block ${id}`);
      }
      blockSelection.selectBlock(block);
    }
    blockManager.deleteSelectedBlocksAndInsertReplacement();
  };

  it('a selected parent whose children are not selected', async () => {
    expect(idsOf(await run(TREE, deleteSelected('a')))).toEqual(['top', 'end']);
  });

  it('a selected parent and one block deep inside it', async () => {
    expect(idsOf(await run(TREE, deleteSelected('a', 'a11')))).toEqual(['top', 'end']);
  });

  it('a selected parent inside a toggle and inside a column', async () => {
    const inBox = [N('a', 'box', ['a1']), N('a1', 'a', ['a11']), N('a11', 'a1'), N('b', 'box')];

    expect(idsOf(await run([
      { id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['a', 'b'] }, ...inBox, N('end'),
    ], deleteSelected('a')))).toEqual(['box', 'b', 'end']);
    await booted?.destroy();
    expect(idsOf(await run([
      { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
      { id: 'box', type: 'column', data: {}, parent: 'row', content: ['a', 'b'] }, ...inBox,
      { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] }, N('x', 'col2'), N('end'),
    ], deleteSelected('a')))).toEqual(['row', 'box', 'b', 'col2', 'x', 'end']);
  });

  it.each([
    ['row', 'deleteRowWithCleanup'],
    ['column', 'deleteColumnWithCleanup'],
  ])('a table %s whose cells hold blocks with children', async (_name, method) => {
    const after = await run([
      { id: 'tbl', type: 'table', data: { withHeadings: false, content: [
        [{ blocks: ['c00'] }, { blocks: ['c01'] }],
        [{ blocks: ['c10'] }, { blocks: ['c11'] }],
      ] }, content: ['c00', 'c01', 'c10', 'c11'] },
      N('c00', 'tbl'), N('c01', 'tbl', ['k01']), N('k01', 'c01'),
      N('c10', 'tbl', ['k10']), N('k10', 'c10'), N('c11', 'tbl', ['k11']), N('k11', 'c11'),
      N('end'),
    ], (_modules, { editor }) => {
      (editor.blocks.getById('tbl') as { call: (name: string, index: number) => void }).call(method, 1);
    });

    expect(idsOf(after)).toEqual(method === 'deleteRowWithCleanup'
      ? ['tbl', 'c00', 'c01', 'k01', 'end']
      : ['tbl', 'c00', 'c10', 'k10', 'end']);
  });
});
