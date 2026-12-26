import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Blok from '../../../../src/blok';
import { Paragraph } from '../../../../src/tools/paragraph';
import { Table } from '../../../../src/tools/table';
import { TableModel } from '../../../../src/tools/table/table-model';
import { blocksAsHtml } from '../../helpers/saved-as-html';
import { blockFacts, pasteHtml } from './data-loss/undo-harness';
import type { API, BlokConfig, OutputBlockData, OutputData } from '../../../../types';

interface TestEditor {
  isReady: Promise<unknown>;
  save: () => Promise<OutputData>;
  destroy: () => void;
  blocks: API['blocks'];
  history: { undo: () => void; redo: () => void };
  module: { blockManager: Record<'insert' | 'insertMany', (...args: unknown[]) => unknown> };
}

type Cell = Record<string, unknown>;

const settle = async (): Promise<void> => {
  await new Promise<void>(resolve => setTimeout(resolve, 0));
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
};

const lineId = (row: number, col: number): string => `r${row}c${col}`;

const gridOf = (rows: number, cols: number): Cell[][] =>
  Array.from({ length: rows }, (_, row) => Array.from({ length: cols }, (__, col) => ({ blocks: [lineId(row, col)] })));

const documentOf = (content: Cell[][], extra: Record<string, unknown> = {}): OutputBlockData[] => {
  const ids = content.flat().flatMap(({ blocks }) => (Array.isArray(blocks) ? blocks.map(String) : []));

  return [
    { id: 'table', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content, ...extra }, content: ids },
    ...ids.map(id => ({ id, type: 'paragraph', data: { text: id }, parent: 'table' })),
  ];
};


describe('table setData changes only the cells that differ', () => {
  let holder: HTMLDivElement;
  let editor: TestEditor | null;

  const boot = async (content: Cell[][], extra?: Record<string, unknown>, onChange?: BlokConfig['onChange']): Promise<TestEditor> => {
    const instance = new Blok({
      holder,
      ...(onChange === undefined ? {} : { onChange }),
      tools: { paragraph: Paragraph, table: Table },
      data: { blocks: documentOf(content, extra) },
    }) as unknown as TestEditor;

    editor = instance;
    await instance.isReady;
    await settle();

    return instance;
  };

  const cellOf = (id: string): HTMLElement => {
    const cell = holder.querySelector(`[data-blok-id="${id}"]`)?.closest('[data-blok-table-cell]');

    if (!(cell instanceof HTMLElement)) {
      throw new Error(`${id} is in no cell`);
    }

    return cell;
  };

  /** The lines that no longer sit in the cell they had. */
  const redrawn = (ids: string[], cells: HTMLElement[]): string[] => ids.filter((id, i) => cellOf(id) !== cells[i]);

  /** The grid as read from the page: each cell's own line ids, row by row. */
  const shownGrid = (): string[][] =>
    Array.from(holder.querySelectorAll('[data-blok-table-row]'), row =>
      Array.from(row.querySelectorAll('[data-blok-table-cell]'), cell =>
        Array.from(cell.querySelectorAll('[data-blok-id]'), line => line.getAttribute('data-blok-id')).join('+')));

  const contentOf = async (instance: TestEditor): Promise<Cell[][]> => {
    const table = (await instance.save()).blocks.find(({ id }) => id === 'table');

    return structuredClone(table?.data.content) as Cell[][];
  };

  beforeEach(() => {
    vi.clearAllMocks();
    holder = document.createElement('div');
    document.body.appendChild(holder);
    editor = null;
  });

  afterEach(() => {
    editor?.destroy();
    holder.remove();
    vi.restoreAllMocks();
  });

  it('keeps every cell and moves no line when only a placement changes', async () => {
    const instance = await boot(gridOf(3, 3));
    const cells = gridOf(3, 3).flat().map(({ blocks }) => cellOf(String((blocks as string[])[0])));
    const content = await contentOf(instance);
    const moved: MutationRecord[] = [];
    const observer = new MutationObserver(records => moved.push(...records));

    cells.forEach(cell => observer.observe(cell, { childList: true, subtree: true }));
    content[1][1].placement = 'middle-center';
    await instance.blocks.update('table', { content });
    await settle();

    expect(cellOf(lineId(1, 1)).querySelector('[data-blok-cell-placement="middle-center"]')).not.toBeNull();

    instance.history.undo();
    await settle();

    moved.push(...observer.takeRecords());
    observer.disconnect();

    expect(cellOf(lineId(1, 1)).querySelector('[data-blok-cell-placement]')).toBeNull();
    expect(redrawn(gridOf(3, 3).flat().map(({ blocks }) => String((blocks as string[])[0])), cells)).toEqual([]);
    expect(cells.every(cell => cell.isConnected)).toBe(true);
    expect(moved).toHaveLength(0);
  });

  it('makes a new cell only for a cell with other lines', async () => {
    const instance = await boot([[{ blocks: ['a'] }, { blocks: ['b'] }], [{ blocks: ['c', 'd'] }, { blocks: ['e'] }]]);
    const before = { a: cellOf('a'), c: cellOf('c'), e: cellOf('e') };
    const content = await contentOf(instance);

    content[0][1].blocks = ['b', 'd'];
    content[1][0].blocks = ['c'];
    await instance.blocks.update('table', { content });
    await settle();

    expect(shownGrid()).toEqual([['a', 'b+d'], ['c', 'e']]);
    expect(cellOf('a')).toBe(before.a);
    expect(cellOf('e')).toBe(before.e);
  });

  it('keeps the other cells when a row and a column come and go', async () => {
    const instance = await boot(gridOf(3, 3));
    const kept = [lineId(0, 0), lineId(0, 2), lineId(2, 0), lineId(2, 2)];
    const cells = kept.map(cellOf);
    const content = await contentOf(instance);

    await instance.blocks.update('table', { content: content.filter((_, row) => row !== 1).map(row => row.filter((_, col) => col !== 1)) });
    await settle();

    expect(shownGrid()).toEqual([[lineId(0, 0), lineId(0, 2)], [lineId(2, 0), lineId(2, 2)]]);
    expect(holder.querySelectorAll('col')).toHaveLength(2);
    expect(redrawn(kept, cells)).toEqual([]);
    expect(cellOf(lineId(2, 2)).getAttribute('data-blok-table-cell-row')).toBe('1');
    expect(cellOf(lineId(2, 2)).getAttribute('data-blok-table-cell-col')).toBe('1');
    expect(cellOf(lineId(2, 2)).getAttribute('data-blok-table-corner')).toBe('bottom-end');

    instance.history.undo();
    await settle();

    expect(shownGrid()).toEqual(gridOf(3, 3).map(row => row.map(({ blocks }) => String((blocks as string[])[0]))));
    expect(holder.querySelectorAll('col')).toHaveLength(3);
    // A returning line waits in the cell before it, so only those cells are drawn anew.
    expect(cellOf(lineId(2, 2))).toBe(cells[3]);
  });

  it('reorders rows and columns without new cells', async () => {
    const instance = await boot(gridOf(3, 3));
    const cells = gridOf(3, 3).map((row, r) => row.map((_, c) => cellOf(lineId(r, c))));
    const content = await contentOf(instance);

    await instance.blocks.update('table', { content: [content[2], content[0], content[1]].map(row => [row[1], row[2], row[0]]) });
    await settle();

    expect(shownGrid()).toEqual([2, 0, 1].map(r => [1, 2, 0].map(c => lineId(r, c))));
    expect(cells.flatMap((row, r) => redrawn(row.map((_, c) => lineId(r, c)), row))).toEqual([]);
  });

  it('draws the headings, text size, widths and colors of the new data', async () => {
    const instance = await boot(gridOf(2, 2), { withHeadings: true, withHeadingColumn: true, textSize: 'comfortable', colWidths: [100, 200] });
    const first = cellOf(lineId(0, 0));
    const content = await contentOf(instance);

    content[1][1].color = 'red';
    await instance.blocks.update('table', { content, withHeadings: false, withHeadingColumn: false, textSize: 'compact', colWidths: [150, 250] });
    await settle();

    expect(cellOf(lineId(0, 0))).toBe(first);
    expect(first.hasAttribute('role')).toBe(false);
    expect(holder.querySelector('[data-blok-table-heading], [data-blok-table-heading-col], [data-blok-table-text-size]')).toBeNull();
    expect(Array.from(holder.querySelectorAll('col'), ({ style }) => style.width)).toEqual(['150px', '250px']);
    expect(cellOf(lineId(1, 1)).style.backgroundColor).toBe('red');

    instance.history.undo();
    await settle();

    expect(cellOf(lineId(0, 0))).toBe(first);
    expect(first.getAttribute('role')).toBe('columnheader');
    expect(cellOf(lineId(1, 0)).getAttribute('role')).toBe('rowheader');
    expect(holder.querySelector('[data-blok-table-text-size="comfortable"]')).not.toBeNull();
    expect(Array.from(holder.querySelectorAll('col'), ({ style }) => style.width)).toEqual(['100px', '200px']);
    expect(cellOf(lineId(1, 1)).style.backgroundColor).toBe('');
  });

  it('draws a merge and its undo around the cells that stay', async () => {
    const instance = await boot(gridOf(3, 3));
    const outside = cellOf(lineId(2, 2));
    const content = await contentOf(instance);

    content[0][0] = { ...content[0][0], blocks: [lineId(0, 0), lineId(0, 1), lineId(1, 0), lineId(1, 1)], colspan: 2, rowspan: 2 };
    content[0][1] = { ...content[0][1], blocks: [], mergedInto: [0, 0] };
    content[1][0] = { ...content[1][0], blocks: [], mergedInto: [0, 0] };
    content[1][1] = { ...content[1][1], blocks: [], mergedInto: [0, 0] };
    await instance.blocks.update('table', { content });
    await settle();

    expect(shownGrid()).toEqual([['r0c0+r0c1+r1c0+r1c1', 'r0c2'], ['r1c2'], ['r2c0', 'r2c1', 'r2c2']]);
    expect(cellOf(lineId(0, 0)).getAttribute('colspan')).toBe('2');
    expect(cellOf(lineId(2, 2))).toBe(outside);

    instance.history.undo();
    await settle();

    expect(shownGrid()).toEqual(gridOf(3, 3).map(row => row.map(({ blocks }) => String((blocks as string[])[0]))));
    expect(cellOf(lineId(2, 2))).toBe(outside);
  });

  it('inserts the lines of new text cells together, in grid order, and tells the host of each', async () => {
    const added: string[] = [];
    const instance = await boot(gridOf(2, 2), {}, (_api, events) => {
      added.push(...[events].flat().filter(({ type }) => type === 'block-added').map(({ detail }) => detail.target.id));
    });
    const insert = vi.spyOn(instance.module.blockManager, 'insert');
    const insertMany = vi.spyOn(instance.module.blockManager, 'insertMany');
    const texts = [['one', 'two<br>three'], ['four', ''], ['five', 'six']];

    await instance.blocks.update('table', { content: texts });
    await settle();

    expect(insert).not.toHaveBeenCalled();
    expect(insertMany).toHaveBeenCalledTimes(1);

    const { blocks } = await instance.save();
    const lines = blocks.filter(({ parent }) => parent === 'table');

    expect(blocksAsHtml(lines).map(({ data }) => data.text)).toEqual(['one', 'two', 'three', 'four', '', 'five', 'six']);
    expect(blocks.find(({ id }) => id === 'table')?.content).toEqual(lines.map(({ id }) => id));
    expect(shownGrid().flat().join('+')).toBe(lines.map(({ id }) => id).join('+'));

    await new Promise(resolve => setTimeout(resolve, 500));
    expect(added.filter(id => lines.some(line => line.id === id))).toEqual(lines.map(({ id }) => id));

    instance.history.undo();
    await settle();

    expect(shownGrid()).toEqual([['r0c0', 'r0c1'], ['r1c0', 'r1c1']]);
  });

  it('does not file the lines of a pasted table in a cell before each has its own', async () => {
    const instance = await boot(gridOf(1, 1));

    instance.blocks.insert('paragraph', { text: '' }, {}, 0, false, false, 'start');
    await settle();

    const filed = vi.spyOn(TableModel.prototype, 'addBlockToCell');
    const target = holder.querySelector('[data-blok-id="start"] [data-blok-element-content] > *');

    if (!(target instanceof HTMLElement)) {
      throw new Error('no line to paste into');
    }
    pasteHtml(target, '<table><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></table>');
    await vi.waitFor(() => expect(holder.querySelectorAll('[data-blok-table-cell]')).toHaveLength(5));
    await settle();

    const { blocks } = await instance.save();
    const pasted = blocks.find(({ id, type }) => type === 'table' && id !== 'table');
    const lines = blocks.filter(({ parent }) => parent === pasted?.id);

    expect(blocksAsHtml(lines).map(({ data }) => data.text)).toEqual(['a', 'b', 'c', 'd']);
    expect((pasted?.data.content as Cell[][]).flat().map(cell => cell.blocks)).toEqual(lines.map(({ id }) => [id]));
    // The new table fills its first empty cells before the paste: one line each.
    const cells = filed.mock.calls.map(([row, col]) => `${row}:${col}`);

    expect(new Set(cells).size).toBe(cells.length);
  });

  describe('gestures over many cells', () => {
    const textGrid = (): string[][] =>
      Array.from(holder.querySelectorAll('[data-blok-table-row]'), row =>
        Array.from(row.querySelectorAll('[data-blok-table-cell]'), cell => cell.textContent ?? ''));

    /** Presses one cell and drags through the others. */
    const dragThrough = (ids: string[]): void => {
      const under = vi.fn((): Element | null => null);
      const prior = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');

      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: under });
      cellOf(ids[0]).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
      ids.slice(1).forEach(id => {
        under.mockReturnValue(cellOf(id));
        document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
      });
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      if (prior === undefined) {
        Reflect.deleteProperty(document, 'elementFromPoint');
      } else {
        Object.defineProperty(document, 'elementFromPoint', prior);
      }
    };

    it('fills down with one insert, undone in one step', async () => {
      const instance = await boot(gridOf(3, 3));
      const before = await instance.save();

      dragThrough([lineId(0, 0), lineId(2, 2)]);

      const insert = vi.spyOn(instance.module.blockManager, 'insert');
      const insertMany = vi.spyOn(instance.module.blockManager, 'insertMany');

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', metaKey: true, bubbles: true, cancelable: true }));
      await settle();

      expect(textGrid()).toEqual(Array.from({ length: 3 }, () => ['r0c0', 'r0c1', 'r0c2']));
      expect(insert).not.toHaveBeenCalled();
      expect(insertMany).toHaveBeenCalledTimes(1);

      instance.history.undo();
      await settle();

      expect(blockFacts(await instance.save())).toEqual(blockFacts(before));

      instance.history.redo();
      await settle();

      expect(textGrid()).toEqual(Array.from({ length: 3 }, () => ['r0c0', 'r0c1', 'r0c2']));
    });

    it('pastes a grid larger than the table with one insert for its lines', async () => {
      const instance = await boot(gridOf(2, 2));
      const before = await instance.save();
      const line = holder.querySelector<HTMLElement>(`[data-blok-id="${lineId(0, 0)}"] [data-blok-element-content] > *`);

      if (line === null) {
        throw new Error('the first cell has no line');
      }
      const rows = [['a', 'b', 'c'], ['d', '', 'f'], ['g', 'h', 'i']];
      const html = `<table>${rows.map(row => `<tr>${row.map(text => `<td>${text}</td>`).join('')}</tr>`).join('')}</table>`;

      const insert = vi.spyOn(instance.module.blockManager, 'insert');

      pasteHtml(line, html);
      await settle();

      expect(textGrid()).toEqual(rows);
      expect(insert).not.toHaveBeenCalled();

      const { blocks } = await instance.save();
      const ids = blocks.filter(({ parent }) => parent === 'table').map(({ id }) => id);

      expect(ids).toHaveLength(9);
      expect([...(blocks.find(({ id }) => id === 'table')?.content ?? [])].sort()).toEqual([...ids].sort());

      instance.history.undo();
      await settle();

      expect(blockFacts(await instance.save())).toEqual(blockFacts(before));

      const sorts = vi.spyOn(Table.prototype, 'childOrder');

      instance.history.redo();
      await settle();

      expect(textGrid()).toEqual(rows);
      // Each answer reads every cell, so it must not be asked once per line.
      expect(sorts.mock.calls.length).toBeLessThan(9);
    });

    it('asks no cell for its merge while a table without merges is dragged over', async () => {
      await boot(gridOf(3, 3));

      const getMergeOrigin = vi.spyOn(TableModel.prototype, 'getMergeOrigin');

      dragThrough([lineId(0, 0), lineId(1, 1), lineId(2, 2)]);

      expect(holder.querySelectorAll('[data-blok-table-cell-selected]')).toHaveLength(9);
      // The press and the release look at one cell; the moves at none.
      expect(getMergeOrigin.mock.calls.length).toBeLessThan(9);
    });
  });
});
