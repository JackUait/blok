/**
 * The bar over the phone keyboard asks after every caret move whether the
 * block can move up or down, and whether it can be indented. The answer must
 * not walk the document.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../../src/blok';
import { Block } from '../../../../../src/components/block';
import { getIndentTarget, getVisiblePrecedingSibling } from '../../../../../src/components/modules/blockEvents/composers/structural-siblings';
import type { BlokModules } from '../../../../../src/types-internal/blok-modules';
import { Column, ColumnList, Database, DatabaseRow, List, Table, Toggle } from '../../../../../src/tools';
import { Paragraph } from '../../../../../src/tools/paragraph';
import type { OutputBlockData } from '../../../../../types';
import { storeToggleOpenState } from '../../../../helpers/view-state';

type Manager = BlokModules['BlockManager'];
type Placed = OutputBlockData & { parent?: string };

const line = (id: string, parent?: string): Placed => ({ id, type: 'paragraph', data: { text: id }, ...(parent === undefined ? {} : { parent }) });
const box = (id: string, type: string, content: string[], data = {}, parent?: string): Placed =>
  ({ id, type, data, content, ...(parent === undefined ? {} : { parent }) });

/** One of each container. */
const tail = (): Placed[] => [
  line('above'),
  box('open', 'toggle', ['o1', 'o2'], { text: 'open', isOpen: true }), line('o1', 'open'), line('o2', 'open'),
  box('closed', 'toggle', ['c1', 'c2'], { text: 'closed', isOpen: false }), line('c1', 'closed'), line('c2', 'closed'),
  box('columns', 'column_list', ['left', 'right']),
  box('left', 'column', ['l1', 'l2'], {}, 'columns'), line('l1', 'left'), line('l2', 'left'),
  box('right', 'column', ['r1'], {}, 'columns'), line('r1', 'right'),
  box('table', 'table', ['t1', 't2', 't3', 't4', 't5'], { withHeadings: false, content: [[{ blocks: ['t1'] }, { blocks: ['t2', 't3'] }], [{ blocks: ['t4'] }, { blocks: ['t5'] }]] }),
  ...['t1', 't2', 't3', 't4', 't5'].map((id) => line(id, 'table')),
  box('database', 'database', ['w1', 'w2'], {
    title: 'Garden', activeViewId: 'v', schema: [{ id: 'name', name: 'Name', type: 'title', position: 'a0' }],
    views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', filters: [], sorts: [], visibleProperties: [] }],
  }),
  box('w1', 'database-row', ['page'], { properties: { name: 'Plum' }, position: 'a0' }, 'database'), line('page', 'w1'),
  box('w2', 'database-row', [], { properties: { name: 'Bean' }, position: 'a1' }, 'database'),
  ...[0, 1, 2, 1, 0].map((depth, at): Placed => ({ id: `item${at}`, type: 'list', data: { text: `item${at}`, style: 'unordered', depth } })),
  line('last'),
];

describe('whether a block can move', () => {
  const editors: Blok[] = [];

  const open = async (blocks: OutputBlockData[]): Promise<Manager> => {
    const holder = document.createElement('div');

    document.body.append(holder);
    storeToggleOpenState('doc', blocks);
    const editor = new Blok({
      holder,
      tabSync: false,
      tools: { paragraph: Paragraph, toggle: Toggle, column_list: ColumnList, column: Column, table: Table, database: Database, 'database-row': DatabaseRow, list: List },
      data: { id: 'doc', blocks },
    });

    editors.push(editor);
    await editor.isReady;

    return (editor as unknown as { module: { blockManager: Manager } }).module.blockManager;
  };

  /** How many times the parent of a block is read: a walk reads it for each block. */
  const readsOf = (manager: Manager, ask: () => void): number => {
    const parent = Object.getOwnPropertyDescriptor(Block.prototype, 'parentId')?.get;

    if (parent === undefined) {
      throw new Error('a block has no parentId getter');
    }
    const reads = { count: 0 };
    const spy = vi.spyOn(Block.prototype, 'parentId', 'get').mockImplementation(function (this: Block) {
      reads.count++;

      return parent.call(this) as string | null;
    });

    // The first question may make a list of children.
    ask();
    reads.count = 0;
    ask();
    spy.mockRestore();

    return reads.count;
  };

  const at = (manager: Manager, id: string): Block => {
    const block = manager.getBlockById(id);

    if (block === undefined) {
      throw new Error(`no block ${id}`);
    }

    return block;
  };

  const askAll = (manager: Manager, id: string): void => {
    const block = at(manager, id);

    manager.currentBlockIndex = manager.getBlockIndex(block);
    manager.canMoveCurrentBlock('up');
    manager.canMoveCurrentBlock('down');
    getIndentTarget(manager, block);
    getVisiblePrecedingSibling(manager, block);
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    editors.splice(0).forEach((editor) => editor.destroy());
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('is answered with as many reads after 4,000 blocks as after 400', async () => {
    const measure = async (size: number): Promise<Record<string, number>> => {
      const manager = await open([...Array.from({ length: size }, (_, index) => line(`p${index}`)), ...tail()]);

      return Object.fromEntries(tail().map(({ id = '' }) => [id, readsOf(manager, () => askAll(manager, id))]));
    };

    const short = await measure(400);

    expect(await measure(4000)).toEqual(short);
    expect(Math.max(...Object.values(short))).toBeLessThan(400);
  }, 120_000);

  it('is answered with as many reads for a toggle with 4,000 lines, and for a line after it', async () => {
    const measure = async (size: number): Promise<Record<string, number>> => {
      const ids = Array.from({ length: size }, (_, index) => `n${index}`);
      const manager = await open([line('above'), box('big', 'toggle', ids, { text: 'big', isOpen: true }), ...ids.map((id) => line(id, 'big')), line('after')]);

      return Object.fromEntries(['big', 'n0', `n${size - 1}`, 'after'].map((id, index) => [index, readsOf(manager, () => askAll(manager, id))]));
    };

    expect(await measure(4000)).toEqual(await measure(400));
  }, 120_000);

  it('is answered with as many reads in the last cell of a table with 1,000 cells as with 100', async () => {
    const measure = async (size: number): Promise<number> => {
      const ids = Array.from({ length: size }, (_, index) => `n${index}`);
      const rows = Array.from({ length: size / 10 }, (_, row) => ids.slice(row * 10, row * 10 + 10).map((id) => ({ blocks: [id] })));
      const manager = await open([box('table', 'table', ids, { withHeadings: false, content: rows }), ...ids.map((id) => line(id, 'table'))]);

      return readsOf(manager, () => askAll(manager, `n${size - 1}`));
    };

    expect(await measure(1000)).toBe(await measure(100));
  }, 120_000);

  /** Block, then u when it can move up and d when it can move down. */
  it('is the same for each kind of container', async () => {
    const manager = await open(tail());

    expect(tail().map(({ id = '' }) => {
      manager.currentBlockIndex = manager.getBlockIndex(at(manager, id));

      return `${id} ${manager.canMoveCurrentBlock('up') ? 'u' : '-'}${manager.canMoveCurrentBlock('down') ? 'd' : '-'}`;
    })).toEqual([
      'above -d',
      'open ud', 'o1 -d', 'o2 u-',
      'closed ud', 'c1 -d', 'c2 u-',
      'columns ud', 'left -d', 'l1 -d', 'l2 u-', 'right u-', 'r1 --',
      'table ud', 't1 --', 't2 -d', 't3 u-', 't4 --', 't5 --',
      'database ud', 'w1 -d', 'page --', 'w2 u-',
      'item0 ud', 'item1 ud', 'item2 ud', 'item3 ud', 'item4 ud',
      'last u-',
    ]);
  });
});
