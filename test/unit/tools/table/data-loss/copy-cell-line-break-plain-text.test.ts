import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Table } from '../../../../../src/tools/table/index';
import type { TableConfig, TableData } from '../../../../../src/tools/table/types';
import type { BlockToolConstructorOptions, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, type Booted } from './roundtrip-harness';

const tables = new Map<string, Table>();

class TrackedTable extends Table {
  constructor(options: BlockToolConstructorOptions<TableData, TableConfig>) {
    super(options);
    tables.set(options.block?.id ?? '', this);
  }
}

type Range = { minRow: number; maxRow: number; minCol: number; maxCol: number };

const copyCells = (tableId: string, range: Range): Record<string, string> => {
  const selection = (tables.get(tableId) as unknown as { subsystems: { cellSelectionSubsystem: { selectRange: (r: Range) => void } } })
    .subsystems.cellSelectionSubsystem;

  selection.selectRange(range);
  const store: Record<string, string> = {};
  const event = new Event('copy', { bubbles: true, cancelable: true });

  Object.defineProperty(event, 'clipboardData', { value: { setData: (t: string, v: string) => {
    store[t] = v;
  } } });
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

describe('text/plain of copied cells', () => {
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

  it('a line break inside a cell does not glue the words together', async () => {
    booted = await boot(oneRow('one<br>two'), { tools: { table: TrackedTable } });

    expect(copyCells('src', { minRow: 0, maxRow: 0, minCol: 0, maxCol: 1 })['text/plain']).toBe('one two\tB');
  });

  it('a line break inside a cell does not start a new row in the plain text', async () => {
    booted = await boot(oneRow('one<br>two'), { tools: { table: TrackedTable } });

    expect(copyCells('src', { minRow: 0, maxRow: 0, minCol: 0, maxCol: 1 })['text/plain']).not.toContain('\n');
  });
});
