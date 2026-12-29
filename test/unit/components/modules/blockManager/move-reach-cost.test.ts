/**
 * The bar over the phone keyboard asks after every caret move whether the
 * block can move up or down, and whether it can be indented. The answer must
 * not walk the document.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../../src/blok';
import { Block } from '../../../../../src/components/block';
import { canOutdent, getIndentTarget, getVisiblePrecedingSibling } from '../../../../../src/components/modules/blockEvents/composers/structural-siblings';
import { isChildToolAllowed } from '../../../../../src/components/utils/child-tools';
import { carriesReadOnly } from '../../../../../src/components/utils/read-only-blocks';
import type { BlokModules } from '../../../../../src/types-internal/blok-modules';
import { Column, ColumnList, Database, DatabaseRow, List, Table, Toggle } from '../../../../../src/tools';
import { Paragraph } from '../../../../../src/tools/paragraph';
import type { OutputBlockData } from '../../../../../types';
import { storeToggleOpenState } from '../../../../helpers/view-state';

type Manager = BlokModules['BlockManager'];
type Placed = OutputBlockData & { parent?: string };

/** Says that it is read-only. */
class Frozen extends Paragraph {
  public isReadOnly(): boolean {
    return true;
  }
}

/** Could be read-only, and is not. */
class Open extends Paragraph {
  public isReadOnly(): boolean {
    return false;
  }
}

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
      tools: { paragraph: Paragraph, toggle: Toggle, column_list: ColumnList, column: Column, table: Table, database: Database, 'database-row': DatabaseRow, list: List, frozen: Frozen, open: Open },
      data: { id: 'doc', blocks },
    });

    editors.push(editor);
    await editor.isReady;

    return (editor as unknown as { module: { blockManager: Manager } }).module.blockManager;
  };

  /** How many times a block's parent is read, a block is found by its id, or one is asked whether it is read-only: a walk does it for each block. */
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

    const own = manager.getBlockById.bind(manager);
    const lookup = vi.spyOn(manager, 'getBlockById').mockImplementation((id) => {
      reads.count++;

      return own(id);
    });
    const asked = Object.getOwnPropertyDescriptor(Block.prototype, 'toolReadOnly')?.get;
    const answer = vi.spyOn(Block.prototype, 'toolReadOnly', 'get').mockImplementation(function (this: Block) {
      reads.count++;

      return asked?.call(this) === true;
    });

    // The first question may make a list of children.
    ask();
    reads.count = 0;
    ask();
    [spy, lookup, answer].forEach((mock) => mock.mockRestore());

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

    Reflect.set(manager, 'currentBlockIndex', manager.getBlockIndex(block));
    manager.canMoveCurrentBlock('up');
    manager.canMoveCurrentBlock('down');
    getIndentTarget(manager, block);
    getVisiblePrecedingSibling(manager, block);
    canOutdent(manager, block);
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

  it.each(['open', 'frozen'])('is answered with as many reads for a toggle with 4,000 lines, the last one %s, and for a line after it', async (last) => {
    const measure = async (size: number): Promise<Record<string, number>> => {
      const ids = Array.from({ length: size }, (_, index) => `n${index}`);
      // Blocks that may be read-only stand before it, in it and after it.
      const manager = await open([
        { ...line('above'), type: 'frozen' }, box('big', 'toggle', [...ids, 'may'], { text: 'big', isOpen: true }),
        ...ids.map((id) => line(id, 'big')), { ...line('may', 'big'), type: last }, { ...line('after'), type: 'frozen' },
      ]);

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

  // With 'open' every line can be read-only, so the list of those is longer than most toggles.
  it.each(['paragraph', 'open'])('refuses to carry or lift a read-only block among lines of type %s as a search through all blocks does', async (type) => {
    const frozen = (id: string, parent?: string): Placed => ({ ...line(id, parent), type: 'frozen' });
    const toggle = (id: string, content: string[], parent?: string): Placed => box(id, 'toggle', content, { text: id, isOpen: true }, parent);
    const manager = await open([
      toggle('a', ['a1', 'a2', 'a3', 'a4']), line('a1', 'a'), toggle('a2', ['b1', 'b2', 'b3'], 'a'),
      line('b1', 'a2'), toggle('b2', ['c1', 'c2', 'c3'], 'a2'), line('c1', 'b2'), frozen('c2', 'b2'), line('c3', 'b2'), line('b3', 'a2'),
      line('a3', 'a'), { ...line('a4', 'a'), type: 'open' },
      box('d', 'toggle', ['d1', 'd2', 'd3'], { text: 'd', isOpen: true }), line('d1', 'd'), line('d2', 'd'), line('d3', 'd'),
      box('e', 'column_list', ['f', 'g']), box('f', 'column', ['f1'], {}, 'e'), line('f1', 'f'),
      box('g', 'column', ['g1'], {}, 'e'), toggle('g1', ['g2', 'g3'], 'g'), line('g2', 'g1'), frozen('g3', 'g1'),
      line('last'),
    ].map((block) => (block.type === 'paragraph' ? { ...block, type } : block)));
    const getById = (id: string): Block | undefined => manager.getBlockById(id);
    const isReadOnly = (block: Block): boolean => (block.tool.name === 'frozen');
    const above = (block: Block): Block[] => {
      const parent = block.parentId === null ? undefined : getById(block.parentId);

      return parent === undefined ? [] : [parent, ...above(parent)];
    };
    const carries = (block: Block): boolean =>
      [block, ...above(block)].some(isReadOnly) || manager.blocks.some((other) => isReadOnly(other) && above(other).includes(block));
    const lifts = (block: Block): boolean => {
      const [parent, grandparent] = above(block);

      if (parent === undefined || parent.tool.isLayout || !isChildToolAllowed(grandparent ?? null, block.name)) {
        return false;
      }
      const index = manager.getBlockIndex(block);
      const later = manager.blocks.filter((other, place) => other.parentId === parent.id && place > index);
      const adopted = later.every((other) => isChildToolAllowed(block, other.name)) ? later : [];

      return ![block, ...adopted].some(carries);
    };
    const compare = (moment: string): void => {
      expect([moment, ...manager.blocks.map((block) => [block.id, carriesReadOnly(block, getById), canOutdent(manager, block)])])
        .toEqual([moment, ...manager.blocks.map((block) => [block.id, carries(block), lifts(block)])]);
    };

    compare('opened');
    expect(manager.blocks.filter((block) => carriesReadOnly(block, getById)).map(({ id }) => id)).toEqual(['a', 'a2', 'b2', 'c2', 'e', 'g', 'g1', 'g3']);
    manager.setBlockParent(at(manager, 'd3'), 'd2');
    compare('a line put under another');
    manager.moveTo(at(manager, 'c2'), { parentId: 'd', afterId: 'd1' });
    compare('the read-only block in another toggle');
    void manager.removeBlock(at(manager, 'c2'), false);
    compare('the read-only block removed');
    manager.insert({ tool: 'frozen', data: { text: 'new' }, index: 1, needToFocus: false });
    compare('a new one');
  });
});
