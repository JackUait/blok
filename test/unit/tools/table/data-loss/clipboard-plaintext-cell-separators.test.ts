import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Table } from '../../../../../src/tools/table/index';
import type { TableConfig, TableData } from '../../../../../src/tools/table/types';
import type { BlockToolConstructorOptions, OutputData } from '../../../../../types';
import { parsePlainTextGrid } from '../../../../../src/tools/table/table-cell-clipboard';
import { boot, reflectContentEditable, type Booted } from './roundtrip-harness';

const tables = new Map<string, Table>();

class TrackedTable extends Table {
  constructor(options: BlockToolConstructorOptions<TableData, TableConfig>) {
    super(options);
    tables.set(options.block?.id ?? '', this);
  }
}

type Range = { minRow: number; maxRow: number; minCol: number; maxCol: number };

interface SelectionHandle {
  subsystems: { cellSelectionSubsystem: { selectRange: (r: Range) => void } };
}

const isSelectionHandle = (value: unknown): value is SelectionHandle =>
  typeof value === 'object' && value !== null && 'subsystems' in value;

const copyCells = (tableId: string, range: Range): Record<string, string> => {
  const table: unknown = tables.get(tableId);

  if (!isSelectionHandle(table)) {
    throw new Error(`no table ${tableId}`);
  }

  table.subsystems.cellSelectionSubsystem.selectRange(range);

  const store: Record<string, string> = {};
  const event = new Event('copy', { bubbles: true, cancelable: true });

  Object.defineProperty(event, 'clipboardData', {
    value: {
      setData: (type: string, value: string) => {
        store[type] = value;
      },
    },
  });
  document.dispatchEvent(event);

  return store;
};

const oneRow = (first: string): OutputData => ({
  blocks: [
    { id: 'src', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }]] } },
    { id: 'a', type: 'paragraph', data: { text: first }, parent: 'src' },
    { id: 'b', type: 'paragraph', data: { text: 'B' }, parent: 'src' },
  ],
});

const ROW: Range = { minRow: 0, maxRow: 0, minCol: 0, maxCol: 1 };

describe('text/plain of copied cells keeps one field per cell', () => {
  reflectContentEditable();
  let booted: Booted | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    tables.clear();
  });

  afterEach(() => {
    booted?.editor.destroy();
    booted?.holder.remove();
    booted = null;
    vi.restoreAllMocks();
  });

  it('a tab inside cell text does not add a column', async () => {
    booted = await boot(oneRow('a\tb'), { tools: { table: TrackedTable } });

    const grid = parsePlainTextGrid(copyCells('src', ROW)['text/plain']);

    expect(grid?.rows).toBe(1);
    expect(grid?.cols).toBe(2);
    expect(grid?.cells[0][0].blocks.map(block => block.data.text)).toEqual(['a\tb']);
  });

  it('a line break inside cell text does not add a row', async () => {
    booted = await boot(oneRow('a\nb'), { tools: { table: TrackedTable } });

    const grid = parsePlainTextGrid(copyCells('src', ROW)['text/plain']);

    expect(grid?.rows).toBe(1);
    expect(grid?.cols).toBe(2);
    expect(grid?.cells[0][0].blocks.map(block => block.data.text)).toEqual(['a', 'b']);
    expect(grid?.cells[0][1].blocks.map(block => block.data.text)).toEqual(['B']);
  });
});

describe('parsePlainTextGrid reads quoted fields', () => {
  const texts = (text: string): string[][] | undefined =>
    parsePlainTextGrid(text)?.cells.map(row => row.map(cell => cell.blocks.map(block => String(block.data.text)).join('|')));

  it('a doubled quote inside a quoted field is one quote', () => {
    expect(texts('"a""b"\tc')).toEqual([['a"b', 'c']]);
  });

  it('a quoted line break stays inside its row', () => {
    expect(parsePlainTextGrid('"x\ny"\tB\n1\t2')?.rows).toBe(2);
  });

  it('an unclosed quote falls back to a plain split', () => {
    expect(texts('"oops\tb')).toEqual([['"oops', 'b']]);
  });

  it('a quote inside an unquoted field is plain text', () => {
    expect(texts('5" screen\tb')).toEqual([['5" screen', 'b']]);
  });
});
