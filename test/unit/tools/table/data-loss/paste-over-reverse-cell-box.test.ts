/**
 * A cell box made with Shift+Arrow up and left keeps focus on the cell it
 * started from. A paste over the box must still start at its top-left cell.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Table } from '../../../../../src/tools/table/index';
import type { TableConfig, TableData } from '../../../../../src/tools/table/types';
import type { BlockToolConstructorOptions, OutputBlockData } from '../../../../../types';
import { loadPasteEngine } from '../../../helpers/paste-engine';
import { boot, reflectContentEditable, settle, viewTable, type Booted } from './roundtrip-harness';

const tables = new Map<string, Table>();

class TrackedTable extends Table {
  constructor(options: BlockToolConstructorOptions<TableData, TableConfig>) {
    super(options);
    tables.set(options.block?.id ?? '', this);
  }
}

type Range = { minRow: number; maxRow: number; minCol: number; maxCol: number };

interface SelectionSubsystem {
  selectRange: (range: Range) => void;
  clearSelection: () => void;
}

const copyCells = (tableId: string, range: Range): Record<string, string> => {
  const selection = (tables.get(tableId) as unknown as { subsystems: { cellSelectionSubsystem: SelectionSubsystem } })
    .subsystems.cellSelectionSubsystem;

  selection.selectRange(range);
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
  selection.clearSelection();

  return store;
};

const cell = (tableId: string, id: string, text: string): OutputBlockData =>
  ({ id, type: 'paragraph', data: { text }, parent: tableId });

/** A table whose cells hold one paragraph each, its id and text being the given name. */
const table = (id: string, names: string[][]): OutputBlockData[] => [
  { id, type: 'table', data: { withHeadings: false, content: names.map(row => row.map(name => ({ blocks: [name] }))) } },
  ...names.flat().map(name => cell(id, name, name)),
];

const source = table('src', [['A', 'B'], ['C', 'D']]);

/** Caret at one end of the cell, as a click there leaves it, then Shift+Arrows. */
const selectFrom = (booted: Booted, blockId: string, edge: 'start' | 'end', keys: readonly string[]): void => {
  const editable = booted.holder.querySelector<HTMLElement>(`[data-blok-id="${blockId}"] [contenteditable="true"]`);

  if (editable === null || editable.firstChild === null) {
    throw new Error(`no editable ${blockId}`);
  }

  editable.focus();
  (booted.editor as unknown as { caret: { setToBlock: (id: string, pos: string) => void } }).caret.setToBlock(blockId, edge);
  window.getSelection()?.collapse(editable.firstChild, edge === 'start' ? 0 : (editable.firstChild.textContent ?? '').length);

  for (const key of keys) {
    (document.activeElement ?? editable).dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey: true, bubbles: true, cancelable: true }));
  }
};

const selectUpLeftFrom = (booted: Booted, blockId: string): void => selectFrom(booted, blockId, 'start', ['ArrowUp', 'ArrowLeft']);

const selectedCount = (booted: Booted): number =>
  booted.holder.querySelectorAll('[data-blok-id="dst"] [data-blok-table-cell-selected]').length;

const paste = async (clip: Record<string, string>): Promise<void> => {
  await loadPasteEngine();
  const event = new Event('paste', { bubbles: true, cancelable: true });

  Object.defineProperty(event, 'clipboardData', { value: { getData: (type: string) => clip[type] ?? '', types: Object.keys(clip) } });
  (document.activeElement ?? document.body).dispatchEvent(event);
  await new Promise(resolve => setTimeout(resolve, 50));
};

const gridTexts = async (booted: Booted): Promise<string[][] | undefined> =>
  viewTable(await booted.editor.save(), 1)?.grid.map(row => row.map(c => c.texts.join('|')));

describe('paste over a cell box selected up and left', () => {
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

  it('fills a 2x2 box selected from (1,1) and does not grow the table', async () => {
    booted = await boot({ blocks: [...source, ...table('dst', [['x', 'y'], ['z', 'w']])] }, { tools: { table: TrackedTable } });
    const clip = copyCells('src', { minRow: 0, maxRow: 1, minCol: 0, maxCol: 1 });

    selectUpLeftFrom(booted, 'w');
    expect(booted.holder.querySelectorAll('[data-blok-id="dst"] [data-blok-table-cell-selected]')).toHaveLength(4);

    await paste(clip);

    expect(await gridTexts(booted)).toStrictEqual([['paragraph:A', 'paragraph:B'], ['paragraph:C', 'paragraph:D']]);
  });

  it('keeps the pasted box through read-only and re-render, with nothing at the root', async () => {
    booted = await boot({ blocks: [...source, ...table('dst', [['x', 'y'], ['z', 'w']])] }, { tools: { table: TrackedTable } });
    const clip = copyCells('src', { minRow: 0, maxRow: 1, minCol: 0, maxCol: 1 });
    const pastedGrid = [['paragraph:A', 'paragraph:B'], ['paragraph:C', 'paragraph:D']];

    selectUpLeftFrom(booted, 'w');
    await paste(clip);

    const saved = await booted.editor.save();

    expect(viewTable(saved, 1)?.grid.map(row => row.map(c => c.texts.join('|')))).toStrictEqual(pastedGrid);
    expect(saved?.blocks.filter(block => block.parent === undefined).map(block => block.type)).toStrictEqual(['table', 'table']);
    expect(saved?.blocks.map(block => block.id)).not.toContain('x');

    await booted.editor.readOnly.toggle(true);
    await settle();
    await booted.editor.readOnly.toggle(false);
    await settle();
    expect(await gridTexts(booted)).toStrictEqual(pastedGrid);

    await booted.editor.blocks.render(await booted.editor.save() ?? { blocks: [] });
    await settle();
    expect(await gridTexts(booted)).toStrictEqual(pastedGrid);
  });

  it('one undo brings the box back as it was', async () => {
    booted = await boot({ blocks: [...source, ...table('dst', [['x', 'y'], ['z', 'w']])] }, { tools: { table: TrackedTable } });
    const editor = booted.editor as Booted['editor'] & { history: { undo: () => void } };
    const clip = copyCells('src', { minRow: 0, maxRow: 1, minCol: 0, maxCol: 1 });

    await new Promise(resolve => setTimeout(resolve, 700));
    selectUpLeftFrom(booted, 'w');
    await paste(clip);
    await new Promise(resolve => setTimeout(resolve, 700));
    editor.history.undo();
    await new Promise(resolve => setTimeout(resolve, 300));

    expect(await gridTexts(booted)).toStrictEqual([['paragraph:x', 'paragraph:y'], ['paragraph:z', 'paragraph:w']]);
  });

  it('leaves the same box state after the paste as a box made down and right', async () => {
    const counts: number[] = [];
    const runs = [
      { start: 'w', edge: 'start', keys: ['ArrowUp', 'ArrowLeft'] },
      { start: 'x', edge: 'end', keys: ['ArrowDown', 'ArrowRight'] },
    ] as const;

    for (const { start, edge, keys } of runs) {
      booted = await boot({ blocks: [...source, ...table('dst', [['x', 'y'], ['z', 'w']])] }, { tools: { table: TrackedTable } });
      const clip = copyCells('src', { minRow: 0, maxRow: 1, minCol: 0, maxCol: 1 });

      selectFrom(booted, start, edge, keys);
      await paste(clip);
      counts.push(selectedCount(booted));
      expect(await gridTexts(booted)).toStrictEqual([['paragraph:A', 'paragraph:B'], ['paragraph:C', 'paragraph:D']]);
      booted.editor.destroy();
      booted.holder.remove();
      booted = null;
    }

    expect(counts[0]).toBe(counts[1]);
  });

  it('fills a 2x2 box in the middle of a 3x3 table, leaving the other cells alone', async () => {
    booted = await boot({
      blocks: [...source, ...table('dst', [['p', 'q', 'r'], ['s', 't', 'u'], ['v', 'w', 'y']])],
    }, { tools: { table: TrackedTable } });
    const clip = copyCells('src', { minRow: 0, maxRow: 1, minCol: 0, maxCol: 1 });

    selectUpLeftFrom(booted, 'y');
    expect(booted.holder.querySelectorAll('[data-blok-id="dst"] [data-blok-table-cell-selected]')).toHaveLength(4);

    await paste(clip);

    expect(await gridTexts(booted)).toStrictEqual([
      ['paragraph:p', 'paragraph:q', 'paragraph:r'],
      ['paragraph:s', 'paragraph:A', 'paragraph:B'],
      ['paragraph:v', 'paragraph:C', 'paragraph:D'],
    ]);
  });
});
