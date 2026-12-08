import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, settle, viewTable, type Booted } from './roundtrip-harness';
import { remapSelectionRange } from '../../../../../src/tools/table/table-cell-selection';

const TBL = 'tbl';
const IDS = ['r0', 's0', 'r1', 's1', 'r2', 's2'];

let booted: Booted | null = null;

const current = (): Booted => {
  if (booted === null) {
    throw new Error('not booted');
  }

  return booted;
};

const cellAt = (row: number, col: number): HTMLTableCellElement => {
  const cell = current().holder.querySelector<HTMLTableCellElement>(
    `[data-blok-id="${TBL}"] [data-blok-table-cell][data-blok-table-cell-row="${row}"][data-blok-table-cell-col="${col}"]`
  );

  if (cell === null) {
    throw new Error(`no cell ${row},${col}`);
  }

  return cell;
};

const drag = (from: [number, number], to: [number, number]): void => {
  const start = cellAt(...from);
  const end = cellAt(...to);

  start.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => end });
  document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 1, clientY: 1 }));
  Reflect.deleteProperty(document, 'elementFromPoint');
  document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
};

const selectedTexts = (): string[] => Array.from(current().holder.querySelectorAll<HTMLElement>('[data-blok-table-cell-selected]'))
  .map(td => (td.textContent ?? '').trim());

const tableDoc = (): OutputData => ({
  blocks: [
    {
      id: TBL,
      type: 'table',
      data: {
        withHeadings: false,
        content: [
          [{ blocks: ['r0'] }, { blocks: ['s0'] }],
          [{ blocks: ['r1'] }, { blocks: ['s1'] }],
          [{ blocks: ['r2'] }, { blocks: ['s2'] }],
        ],
      },
      content: IDS,
    },
    ...IDS.map(id => ({ id, type: 'paragraph', data: { text: id.toUpperCase() }, parent: TBL })),
  ] as OutputBlockData[],
});

const savedTableData = async (): Promise<{ content: unknown[][] }> => {
  const saved = await current().editor.save();
  const table = saved?.blocks.find(block => block.id === TBL);

  if (table === undefined) {
    throw new Error('no table in save');
  }

  return table.data as { content: unknown[][] };
};

const pressDeleteAndReadGrid = async (): Promise<string[][]> => {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
  await settle();
  const view = viewTable(await current().editor.save());

  if (view === null) {
    throw new Error('no table view');
  }

  return view.grid.map(row => row.map(cell => cell.texts.join('|')));
};

describe('a cell box stays on the cells the user boxed when the table data is replaced', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    booted?.editor.destroy();
    booted?.holder.remove();
    booted = null;
    vi.restoreAllMocks();
  });

  it('a row added above the box: the box follows its cells and Delete clears only them', async () => {
    booted = await boot(tableDoc(), { dataModel: 'hierarchical' });
    drag([1, 0], [2, 1]);
    expect(selectedTexts()).toEqual(['R1', 'S1', 'R2', 'S2']);

    const tableData = await savedTableData();

    await current().editor.blocks.update(TBL, { ...tableData, content: [[{ blocks: [] }, { blocks: [] }], ...tableData.content] });
    await settle();
    const boxed = selectedTexts();
    const grid = await pressDeleteAndReadGrid();

    expect({ boxed, grid }).toEqual({
      boxed: ['R1', 'S1', 'R2', 'S2'],
      grid: [['paragraph:', 'paragraph:'], ['paragraph:R0', 'paragraph:S0'], ['paragraph:', 'paragraph:'], ['paragraph:', 'paragraph:']],
    });
  }, 60_000);

  it('a boxed row removed: the box is dropped and Delete clears nothing', async () => {
    booted = await boot(tableDoc(), { dataModel: 'hierarchical' });
    drag([1, 0], [2, 1]);
    expect(selectedTexts()).toEqual(['R1', 'S1', 'R2', 'S2']);

    const tableData = await savedTableData();

    await current().editor.blocks.update(TBL, { ...tableData, content: [tableData.content[0], tableData.content[2]] });
    await settle();
    const boxed = selectedTexts();
    const grid = await pressDeleteAndReadGrid();

    expect({ boxed, grid }).toEqual({
      boxed: [],
      grid: [['paragraph:R0', 'paragraph:S0'], ['paragraph:R2', 'paragraph:S2']],
    });
  }, 60_000);

  it('the same shape: the box stays where it was', async () => {
    booted = await boot(tableDoc(), { dataModel: 'hierarchical' });
    drag([1, 0], [2, 1]);

    await current().editor.blocks.update(TBL, await savedTableData());
    await settle();

    expect(selectedTexts()).toEqual(['R1', 'S1', 'R2', 'S2']);
  }, 60_000);
});

describe('remapSelectionRange: the box follows its cells by their row and column ids', () => {
  const cell = (rowId: string, id: string, ...blocks: string[]): { blocks: string[]; id: string; rowId: string } => ({ blocks, id, rowId });
  const box = { minRow: 0, maxRow: 0, minCol: 0, maxCol: 1 };

  it('keeps the box when undo or redo gives its cells other blocks', () => {
    const before = [[cell('ra', 'ca', 'e1'), cell('ra', 'cb', 'e2')], [cell('rb', 'ca', 'x'), cell('rb', 'cb', 'y')]];
    const after = [[cell('ra', 'ca', 'a1'), cell('ra', 'cb', 'b1')], [cell('rb', 'ca', 'x'), cell('rb', 'cb', 'y')]];

    expect(remapSelectionRange(box, before, after)).toEqual(box);
  });

  it('moves the box down when a row is added above it', () => {
    const before = [[cell('ra', 'ca', 'a'), cell('ra', 'cb', 'b')]];
    const after = [[cell('new', 'ca', 'n1'), cell('new', 'cb', 'n2')], [cell('ra', 'ca', 'a'), cell('ra', 'cb', 'b')]];

    expect(remapSelectionRange(box, before, after)).toEqual({ minRow: 1, maxRow: 1, minCol: 0, maxCol: 1 });
  });

  it('drops the box when one of its rows is gone', () => {
    const before = [[cell('ra', 'ca', 'a'), cell('ra', 'cb', 'b')]];
    const after = [[cell('rb', 'ca', 'a'), cell('rb', 'cb', 'b')]];

    expect(remapSelectionRange(box, before, after)).toBeNull();
  });
});
