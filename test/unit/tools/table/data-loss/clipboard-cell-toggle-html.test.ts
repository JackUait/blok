/**
 * A toggle in a table cell, through the text/html flavor alone: what another
 * app, or a Blok in another browser, receives. No application/x-blok data and
 * no data-blok-table-cells payload.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Table } from '../../../../../src/tools/table/index';
import type { TableConfig, TableData } from '../../../../../src/tools/table/types';
import type { BlockToolConstructorOptions, OutputBlockData, OutputData } from '../../../../../types';
import { loadPasteEngine } from '../../../helpers/paste-engine';
import { blockTextAsHtml } from '../../../helpers/saved-as-html';
import { boot, reflectContentEditable, type Booted } from './roundtrip-harness';

const tables = new Map<string, Table>();

class TrackedTable extends Table {
  constructor(options: BlockToolConstructorOptions<TableData, TableConfig>) {
    super(options);
    tables.set(options.block?.id ?? '', this);
  }
}

type Range = { minRow: number; maxRow: number; minCol: number; maxCol: number };

interface CellSelection {
  subsystems: { cellSelectionSubsystem: { selectRange: (r: Range) => void } };
}

const isCellSelection = (value: unknown): value is CellSelection =>
  typeof value === 'object' && value !== null && 'subsystems' in value;

const copyCells = (tableId: string, range: Range): Record<string, string> => {
  const table: unknown = tables.get(tableId);

  if (!isCellSelection(table)) {
    throw new Error(`no table ${tableId}`);
  }

  table.subsystems.cellSelectionSubsystem.selectRange(range);
  const store: Record<string, string> = {};
  const event = new Event('copy', { bubbles: true, cancelable: true });

  Object.defineProperty(event, 'clipboardData', { value: { setData: (type: string, value: string) => {
    store[type] = value;
  } } });
  document.dispatchEvent(event);

  return store;
};

interface CaretHost {
  caret: { setToBlock: (id: string, position: string) => void };
}

const isCaretHost = (value: unknown): value is CaretHost =>
  typeof value === 'object' && value !== null && 'caret' in value;

const pasteInto = async (booted: Booted, blockId: string, data: Record<string, string>): Promise<void> => {
  await loadPasteEngine();
  const target = booted.holder.querySelector<HTMLElement>(`[data-blok-id="${blockId}"] [contenteditable="true"]`);
  const editor: unknown = booted.editor;

  if (target === null || !isCaretHost(editor)) {
    throw new Error(`no editable ${blockId}`);
  }
  target.focus();
  editor.caret.setToBlock(blockId, 'end');
  const range = document.createRange();

  range.selectNodeContents(target);
  range.collapse(false);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  const event = new Event('paste', { bubbles: true, cancelable: true });

  Object.defineProperty(event, 'clipboardData', { value: { getData: (type: string) => data[type] ?? '', types: Object.keys(data) } });
  target.dispatchEvent(event);
  await new Promise(resolve => setTimeout(resolve, 50));
};

const firstCellOf = (saved: OutputData | undefined, isTarget: (table: OutputBlockData) => boolean): OutputBlockData[] => {
  const pasted = (saved?.blocks ?? []).find(block => block.type === 'table' && isTarget(block));
  const content = (pasted?.data as TableData | undefined)?.content ?? [];
  const cell = content[0]?.[0];
  const ids = typeof cell === 'object' && cell !== null && 'blocks' in cell ? cell.blocks : [];

  return ids.map(id => (saved?.blocks ?? []).find(block => block.id === id)).filter((block): block is OutputBlockData => block !== undefined);
};

const childrenOf = (saved: OutputData | undefined, parent: OutputBlockData): OutputBlockData[] =>
  (parent.content ?? []).map(id => (saved?.blocks ?? []).find(block => block.id === id)).filter((block): block is OutputBlockData => block !== undefined);

const shapeOf = (block: OutputBlockData): [string, unknown] => [block.type, blockTextAsHtml(block)];

/** The first cell's toggle and its child, read from the save and checked against the DOM. */
const expectToggleCell = (booted: Booted, saved: OutputData | undefined, isTarget: (table: OutputBlockData) => boolean): void => {
  const cell = firstCellOf(saved, isTarget);

  expect(cell.map(shapeOf)).toStrictEqual([['toggle', 'Title']]);
  const children = childrenOf(saved, cell[0]);

  expect(children.map(shapeOf)).toStrictEqual([['paragraph', 'child']]);
  const table = (saved?.blocks ?? []).find(block => block.type === 'table' && isTarget(block));
  const cellElement = booted.holder.querySelector(
    `[data-blok-id="${table?.id}"] [data-blok-table-cell-row="0"][data-blok-table-cell-col="0"]`
  );

  expect(cellElement).toBeInstanceOf(HTMLElement);
  expect(cellElement?.querySelector(`[data-blok-id="${children[0].id}"]`)).toBeInstanceOf(HTMLElement);
};

const FREE: OutputBlockData = { id: 'free', type: 'paragraph', data: { text: '' } };

describe('a toggle in a table cell, through the html flavor only', () => {
  reflectContentEditable();
  const state: { booted: Booted | null } = { booted: null };

  beforeEach(() => {
    vi.clearAllMocks();
    tables.clear();
  });

  afterEach(() => {
    state.booted?.editor.destroy();
    state.booted?.holder.remove();
    state.booted = null;
    vi.restoreAllMocks();
  });

  it('comes back as a toggle with its child after a copy of the cells', async () => {
    const booted = await boot({ blocks: [
      { id: 'src', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['tg'] }, { blocks: ['b'] }]] } },
      { id: 'tg', type: 'toggle', data: { text: 'Title', isOpen: true }, parent: 'src', content: ['k'] },
      { id: 'k', type: 'paragraph', data: { text: 'child' }, parent: 'tg' },
      { id: 'b', type: 'paragraph', data: { text: 'B' }, parent: 'src' },
      FREE,
    ] }, { tools: { table: TrackedTable } });

    state.booted = booted;
    const clip = copyCells('src', { minRow: 0, maxRow: 0, minCol: 0, maxCol: 1 });
    const html = clip['text/html'].replace(/ data-blok-table-cells='[^']*'/, '');

    expect(html).not.toContain('data-blok-table-cells');
    await pasteInto(booted, 'free', { 'text/html': html, 'text/plain': clip['text/plain'] });
    const saved = await booted.editor.save();
    const isPasted = (table: OutputBlockData): boolean => table.id !== 'src';

    expectToggleCell(booted, saved, isPasted);
    await booted.editor.readOnly.toggle(true);
    await booted.editor.readOnly.toggle(false);
    const again = await booted.editor.save();

    expectToggleCell(booted, again, isPasted);

    for (const detached of [false, true]) {
      const fresh = await boot(again ?? { blocks: [] }, { tools: { table: TrackedTable }, detached });

      try {
        expectToggleCell(fresh, await fresh.editor.save(), isPasted);
      } finally {
        fresh.editor.destroy();
        fresh.holder.remove();
      }
    }
  });

  it('keeps a toggle when copied cells are pasted over the cells of another table', async () => {
    const booted = await boot({ blocks: [
      { id: 'src', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['tg'] }, { blocks: ['b'] }]] } },
      { id: 'tg', type: 'toggle', data: { text: 'Title', isOpen: true }, parent: 'src', content: ['k'] },
      { id: 'k', type: 'paragraph', data: { text: 'child' }, parent: 'tg' },
      { id: 'b', type: 'paragraph', data: { text: 'B' }, parent: 'src' },
      { id: 'dst', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['d1'] }, { blocks: ['d2'] }]] } },
      { id: 'd1', type: 'paragraph', data: { text: '' }, parent: 'dst' },
      { id: 'd2', type: 'paragraph', data: { text: '' }, parent: 'dst' },
    ] }, { tools: { table: TrackedTable } });

    state.booted = booted;
    const clip = copyCells('src', { minRow: 0, maxRow: 0, minCol: 0, maxCol: 1 });
    const html = clip['text/html'].replace(/ data-blok-table-cells='[^']*'/, '');

    await pasteInto(booted, 'd1', { 'text/html': html, 'text/plain': clip['text/plain'] });
    const saved = await booted.editor.save();
    const cell = firstCellOf(saved, table => table.id === 'dst');

    expect(cell.map(shapeOf)).toStrictEqual([['toggle', 'Title']]);
    expect(childrenOf(saved, cell[0]).map(shapeOf)).toStrictEqual([['paragraph', 'child']]);
  });

  it('reads a details element in a pasted cell as one toggle with its children', async () => {
    const booted = await boot({ blocks: [FREE] }, { tools: { table: TrackedTable } });

    state.booted = booted;
    const html = '<table><tr><td><details open><summary>Title</summary><p>child</p></details></td><td>B</td></tr></table>';

    await pasteInto(booted, 'free', { 'text/html': html, 'text/plain': 'Title child\tB' });
    const saved = await booted.editor.save();
    const cell = firstCellOf(saved, () => true);

    expect(cell.map(shapeOf)).toStrictEqual([['toggle', 'Title']]);
    expect(childrenOf(saved, cell[0]).map(shapeOf)).toStrictEqual([['paragraph', 'child']]);
  });
});
