import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import type { MarkBlock } from '../../../src/shared/neighbor-marks';
import { FOLLOWS, levelsOf, neighborMarks, NEST_OUT, PLACE, placeMark, rowsOfList } from '../../../src/shared/neighbor-marks';
import { bootExact, P, settle } from './helpers/exactness';
import type { Booted } from './helpers/exactness';

type AnyFn = (...args: unknown[]) => unknown;

const GAP_MARKS = [FOLLOWS, NEST_OUT, PLACE];
const SLOTS: Record<string, MarkBlock['children']> = {
  toggle: 'body', callout: 'body', quote: 'slot', column_list: 'slot', column: 'slot', tabs: 'slot', tab: 'slot', 'database-row': 'slot', table: 'cells', database: 'cells',
};
const LAYOUTS = new Set(['column_list', 'column', 'tab']);

const L = (id: string, text: string, parent?: string): OutputBlockData =>
  ({ id, type: 'list', data: { text, style: 'unordered' }, ...(parent === undefined ? {} : { parent }) });

/** Containers that hold any block, each with two or three in it. */
const BOXES = ['tg', 'th', 'co', 'qu', 'col1', 'col2', 'tab1', 'row1'];

const page = (): OutputBlockData[] => [
  P('p1', 'one'), L('l1', 'item'), L('l2', 'item'),
  { id: 'tg', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['tg1', 'tg2', 'tg3'] },
  P('tg1', 'a', 'tg'), L('tg2', 'b', 'tg'), L('tg3', 'c', 'tg'),
  L('l3', 'after a toggle'),
  { id: 'th', type: 'header', data: { text: 'Heading', level: 2, isToggleable: true, isOpen: true }, content: ['th1', 'th2'] },
  P('th1', 'a', 'th'), P('th2', 'b', 'th'),
  { id: 'co', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['co1', 'co2'] },
  P('co1', 'a', 'co'), P('co2', 'b', 'co'),
  { id: 'qu', type: 'quote', data: { text: 'Quote', size: 'default' }, content: ['qu1', 'qu2'] },
  P('qu1', 'a', 'qu'), P('qu2', 'b', 'qu'),
  { id: 'cols', type: 'column_list', data: {}, content: ['col1', 'col2'] },
  { id: 'col1', type: 'column', data: {}, parent: 'cols', content: ['ca', 'cb'] },
  P('ca', 'a', 'col1'), P('cb', 'b', 'col1'),
  { id: 'col2', type: 'column', data: {}, parent: 'cols', content: ['cc', 'cd'] },
  P('cc', 'c', 'col2'), P('cd', 'd', 'col2'),
  { id: 'tabs', type: 'tabs', data: {}, content: ['tab1'] },
  { id: 'tab1', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: ['ta', 'tb'] },
  P('ta', 'a', 'tab1'), P('tb', 'b', 'tab1'),
  {
    id: 'tbl',
    type: 'table',
    data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['c00'], id: 'k0', rowId: 'r0' }, { blocks: ['c01', 'c02'], id: 'k1', rowId: 'r0' }]] },
    content: ['c00', 'c01', 'c02'],
  },
  P('c00', 'a', 'tbl'), P('c01', 'b', 'tbl'), P('c02', 'c', 'tbl'),
  {
    id: 'db',
    type: 'database',
    content: ['row1', 'row2'],
    data: {
      title: 'Projects',
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', filters: [], sorts: [], visibleProperties: [] }],
      activeViewId: 'v1',
    },
  },
  { id: 'row1', type: 'database-row', parent: 'db', content: ['ra', 'rb'], data: { properties: { t: 'First' }, position: 'a0' } },
  P('ra', 'a', 'row1'), P('rb', 'b', 'row1'),
  { id: 'row2', type: 'database-row', parent: 'db', data: { properties: { t: 'Second' }, position: 'a1' } },
  P('out', 'last'),
];

/** The gap marks of every block, from saved data alone. A block with none of them is listed with nulls. */
const marksFromData = (saved: OutputBlockData[]): Record<string, Array<string | null>> => {
  const blocks = saved.map((block): MarkBlock => ({
    id: block.id ?? '',
    tool: block.type,
    parent: block.parent ?? null,
    children: block.data.isToggleable === true ? 'body' : SLOTS[block.type] ?? 'none',
    isLayout: LAYOUTS.has(block.type),
  }));
  const marks: Record<string, Array<string | null>> = Object.fromEntries(blocks.map(({ id }) => [id, [null, null, null]]));

  [null, ...blocks.filter(({ children }) => children === 'body' || children === 'slot').map(({ id }) => id)].forEach((owner) => {
    const rows = rowsOfList(blocks, owner);
    const tool = blocks.find(({ id }) => id === owner)?.tool ?? null;

    neighborMarks(rows, levelsOf(rows).levels, tool, [0, rows.length]).forEach((row, index) => {
      // The bar between two columns is an element of their list too, so no column is the second one.
      const place = owner === null ? null : placeMark(index === 0, index === 1 && tool !== 'column_list', index === rows.length - 1);

      marks[rows[index].id] = [row[FOLLOWS], row[NEST_OUT], place];
    });
  });

  return marks;
};

const marksOnPage = ({ editor }: Booted): Record<string, Array<string | null>> =>
  Object.fromEntries(editor.module.blockManager.blocks.map(({ id, holder }) => [id, GAP_MARKS.map((name) => holder.getAttribute(name))]));

const expectFreshMarks = async (booted: Booted, when: string): Promise<void> => {
  await settle();

  expect(marksOnPage(booted), when).toEqual(marksFromData((await booted.editor.save()).blocks));
};

describe('the gap marks after an edit, its undo and its redo', () => {
  const booted: Booted[] = [];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await Promise.all(booted.splice(0).map(({ destroy }) => destroy()));
    vi.restoreAllMocks();
  });

  const open = async (): Promise<{ booted: Booted; api: Record<string, AnyFn>; indexOf: (id: string) => number }> => {
    const each = await bootExact(page());
    const api = each.editor.blocks as unknown as Record<string, AnyFn>;

    booted.push(each);

    return { booted: each, api, indexOf: (id) => api.getBlockIndex(id) as number };
  };

  /** Does one step, then undoes and redoes it, and checks the marks each time. */
  const check = async (each: Booted, name: string, act: () => unknown): Promise<void> => {
    each.editor.module.yjsManager.stopCapturing();
    await act();
    await expectFreshMarks(each, name);
    each.editor.module.yjsManager.stopCapturing();
    each.editor.history.undo();
    await expectFreshMarks(each, `${name}: undo`);
    each.editor.history.redo();
    await expectFreshMarks(each, `${name}: redo`);
  };

  it('are the ones the saved blocks give on a loaded page', async () => {
    const { booted: each } = await open();

    await expectFreshMarks(each, 'load');
  });

  it.each(BOXES)('stay right in %s when a block comes, turns into another, moves in, leaves and goes', { timeout: 60_000 }, async (box) => {
    const { booted: each, api, indexOf } = await open();
    const childrenOf = (): string[] => (api.getChildren(box) as Array<{ id: string }>).map(({ id }) => id);

    await check(each, 'insert', () => (api.getById(box) as { insertChild: AnyFn }).insertChild({ text: 'new' }, 'end', 'paragraph', { id: 'new' }));
    await check(each, 'convert', () => api.convert('new', 'header'));
    await check(each, 'move in', () => api.setBlockParent('p1', box));
    await check(each, 'reorder', () => api.move(indexOf(childrenOf()[0]), indexOf(childrenOf()[1])));
    await check(each, 'move out', () => api.setBlockParent(childrenOf()[0], null));
    await check(each, 'delete', () => api.delete(indexOf(childrenOf()[0])));
  });

  it('go when a table cell takes its block back from a container', async () => {
    const { booted: each, api } = await open();

    await check(each, 'cell block into a column', () => api.setBlockParent('c00', 'col2'));
    each.editor.history.undo();
    await expectFreshMarks(each, 'back in the cell');
    expect(marksOnPage(each).c00).toEqual([null, null, null]);
  });

  it.each([1, 2, 3, 4])('stay right through random edits (seed %i)', { timeout: 60_000 }, async (seed) => {
    const state = { value: seed * 7919 };
    const random = (below: number): number => {
      state.value = (state.value * 16807) % 2147483647;

      return state.value % below;
    };
    const { booted: each, api, indexOf } = await open();
    const textBlock = (): string => {
      const all = each.editor.module.blockManager.blocks.filter(({ name }) => name === 'paragraph' || name === 'list');

      return all[random(all.length)].id;
    };

    for (let step = 0; step < 15; step++) {
      const kind = ['parent', 'parent', 'delete', 'insert'][random(4)];
      const id = textBlock();
      const box = [null, ...BOXES][random(BOXES.length + 1)];

      await check(each, `step ${step}: ${kind} ${id} ${String(box)}`, () => {
        if (kind === 'parent') {
          return api.setBlockParent(id, box);
        }

        if (kind === 'delete') {
          return api.delete(indexOf(id));
        }
        // An index alone names no parent in a row's page.
        const parent = each.editor.module.blockManager.getBlockById(id)?.parentId === 'row1' ? 'row1' : undefined;

        return api.insert('list', { text: 'new', style: 'unordered' }, undefined, indexOf(id), undefined, undefined, undefined, undefined, undefined, parent);
      });
    }
  });
});
