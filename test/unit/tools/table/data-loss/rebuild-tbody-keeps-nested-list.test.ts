/**
 * A table body rebuild (merge, unmerge, or any row/column op on a merged
 * grid) must keep a cell's nested list items on screen, in tree order.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../../src/blok';
import type { Block } from '../../../../../src/components/block';
import { Table } from '../../../../../src/tools/table/index';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { ListItem } from '../../../../../src/tools/list';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { reflectContentEditable } from './roundtrip-harness';

interface TestEditor {
  isReady: Promise<unknown>;
  save: () => Promise<OutputData>;
  destroy: () => void;
  module: { blockManager: { blocks: Block[] }; yjsManager: { stopCapturing: () => void } };
}
interface Range { minRow: number; maxRow: number; minCol: number; maxCol: number }
type Cell = { blocks: string[]; colspan?: number; rowspan?: number; mergedInto?: [number, number] };

const flush = async (): Promise<void> => {
  await new Promise(resolve => setTimeout(resolve, 0));
  await new Promise(resolve => requestAnimationFrame(resolve));
  await new Promise(resolve => requestAnimationFrame(resolve));
  await new Promise(resolve => setTimeout(resolve, 20));
};

let editor: TestEditor | undefined;
let holder: HTMLDivElement | undefined;

const boot = async (blocks: OutputBlockData[]): Promise<TestEditor> => {
  const instance = new Blok({ holder, tools: { paragraph: Paragraph, table: Table, list: ListItem }, data: { blocks } }) as unknown as TestEditor;

  editor = instance;
  await instance.isReady;
  await flush();
  instance.module.yjsManager.stopCapturing();

  return instance;
};

const P = (id: string, text: string): OutputBlockData => ({ id, type: 'paragraph', data: { text }, parent: 'tbl' });

/** 2x3; cell (0,1) holds l1 > l2 > l3. With `merged`, (1,0) spans two columns. */
const doc = (merged: boolean): OutputBlockData[] => {
  const content: Cell[][] = [
    [{ blocks: ['a'] }, { blocks: ['l1'] }, { blocks: ['c'] }],
    merged
      ? [{ blocks: ['d'], colspan: 2 }, { blocks: [], mergedInto: [1, 0] }, { blocks: ['f'] }]
      : [{ blocks: ['d'] }, { blocks: ['e'] }, { blocks: ['f'] }],
  ];

  return [
    { id: 'tbl', type: 'table', data: { withHeadings: false, content }, content: merged ? ['a', 'l1', 'c', 'd', 'f'] : ['a', 'l1', 'c', 'd', 'e', 'f'] },
    P('a', 'A'),
    { id: 'l1', type: 'list', data: { text: 'one', style: 'unordered' }, parent: 'tbl', content: ['l2'] },
    { id: 'l2', type: 'list', data: { text: 'two', style: 'unordered' }, parent: 'l1', content: ['l3'] },
    { id: 'l3', type: 'list', data: { text: 'three', style: 'unordered' }, parent: 'l2' },
    P('c', 'C'), P('d', 'D'), ...(merged ? [] : [P('e', 'E')]), P('f', 'F'),
  ];
};

const toolOf = (instance: TestEditor): Record<string, unknown> =>
  (instance.module.blockManager.blocks.find(b => b.id === 'tbl') as unknown as { toolInstance: Record<string, unknown> }).toolInstance;

const clickItem = (title: string): void => {
  const item = Array.from(document.querySelectorAll<HTMLElement>('[data-blok-popover-item]'))
    .find(el => el.querySelector('[data-blok-popover-item-title]')?.textContent === title);

  expect(item, `menu item "${title}"`).toBeDefined();
  item?.click();
};

const pill = async (instance: TestEditor, range: Range, title: string): Promise<void> => {
  (toolOf(instance).subsystems as { cellSelectionSubsystem: { selectRange: (r: Range) => void } }).cellSelectionSubsystem.selectRange(range);
  document.querySelector('[data-blok-table-selection-pill]')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
  await flush();
  clickItem(title);
  await flush();
};

const grip = async (kind: 'row' | 'col', index: number, title: string): Promise<void> => {
  holder?.querySelector(`[data-blok-table-grip-${kind}="${index}"]`)
    ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  clickItem(title);
  await flush();
};

/** Ids of the list holders shown in the table, in DOM order. */
const listOnScreen = (): string[] =>
  Array.from(holder?.querySelectorAll('table [data-blok-id]') ?? [])
    .map(el => el.getAttribute('data-blok-id') ?? '')
    // Exact ids: a new cell's random id can start with "l" too.
    .filter(id => /^l\d$/.test(id));

describe('table body rebuild keeps nested list items on screen', () => {
  reflectContentEditable();

  beforeEach(() => {
    vi.clearAllMocks();
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(() => {
    editor?.destroy();
    editor = undefined;
    holder?.remove();
    holder = undefined;
    vi.restoreAllMocks();
  });

  it('shows the nested items before any op', async () => {
    await boot(doc(false));

    expect(listOnScreen()).toEqual(['l1', 'l2', 'l3']);
  }, 30_000);

  it('merging the nested cell with its right neighbour', async () => {
    const instance = await boot(doc(false));

    await pill(instance, { minRow: 0, maxRow: 0, minCol: 1, maxCol: 2 }, 'Merge cells');

    expect(listOnScreen()).toEqual(['l1', 'l2', 'l3']);

    const saved = await instance.save();

    expect(saved.blocks.find(b => b.id === 'l2')?.parent).toBe('l1');
  }, 30_000);

  it('merging two other cells of the same table', async () => {
    const instance = await boot(doc(false));

    await pill(instance, { minRow: 1, maxRow: 1, minCol: 0, maxCol: 1 }, 'Merge cells');

    expect(listOnScreen()).toEqual(['l1', 'l2', 'l3']);
  }, 30_000);

  it('inserting a row on a table that has a merge', async () => {
    await boot(doc(true));
    await grip('row', 1, 'Insert below');

    expect(listOnScreen()).toEqual(['l1', 'l2', 'l3']);
    expect(holder?.querySelectorAll('table tr').length).toBe(3);
  }, 30_000);

  it('deleting a row on a table that has a merge', async () => {
    await boot(doc(true));
    await grip('row', 1, 'Delete');

    expect(listOnScreen()).toEqual(['l1', 'l2', 'l3']);
    expect(holder?.querySelectorAll('table tr').length).toBe(1);
  }, 30_000);

  it('unmerging a merge', async () => {
    const instance = await boot(doc(true));

    await pill(instance, { minRow: 1, maxRow: 1, minCol: 0, maxCol: 0 }, 'Unmerge cells');

    expect(listOnScreen()).toEqual(['l1', 'l2', 'l3']);
  }, 30_000);
});
