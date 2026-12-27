import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Doc as YDoc } from 'yjs';
import type { Transaction } from 'yjs';

import Blok from '../../../../src/blok';
import { Paragraph } from '../../../../src/tools/paragraph';
import { Table } from '../../../../src/tools/table/index';
import { TableCellBlocks } from '../../../../src/tools/table/table-cell-blocks';
import type { TableConfig, TableData } from '../../../../src/tools/table/types';
import type { API, BlockMutationEvent, BlockToolConstructorOptions, OutputBlockData, OutputData } from '../../../../types';

interface TestEditor {
  isReady: Promise<unknown>;
  save: () => Promise<OutputData>;
  destroy: () => void;
  blocks: API['blocks'];
  history: { undo: () => void; redo: () => void };
}

interface CellSelection {
  onClearContent: ((cells: HTMLElement[], options?: { keepRange: true }) => void) | undefined;
}

const live: { table: Table | null; editors: TestEditor[]; holders: HTMLElement[] } = { table: null, editors: [], holders: [] };

class TrackedTable extends Table {
  constructor(options: BlockToolConstructorOptions<TableData, TableConfig>) {
    super(options);
    live.table = this;
  }
}

const idsOf = (count: number): string[] => Array.from({ length: count }, (_, i) => `c${i}`);

type Heard = { type: string; index: unknown; parentId: unknown; previousSiblingId: unknown; id: string };

const boot = async (count: number, heard: Heard[] = []): Promise<{ instance: TestEditor; root: HTMLElement }> => {
  const root = document.createElement('div');
  const ids = idsOf(count);
  const blocks: OutputBlockData[] = [
    {
      id: 'tbl',
      type: 'table',
      data: { withHeadings: false, content: Array.from({ length: count / 2 }, (_, r) => [{ blocks: [ids[r * 2]] }, { blocks: [ids[r * 2 + 1]] }]) },
      content: ids,
    },
    ...ids.map(id => ({ id, type: 'paragraph', data: { text: id }, parent: 'tbl' })),
  ];

  document.body.appendChild(root);
  live.holders.push(root);

  const instance = new Blok({
    holder: root,
    tools: { paragraph: Paragraph, table: TrackedTable },
    data: { blocks },
    onChange: (_api: API, change: BlockMutationEvent | BlockMutationEvent[]) => {
      heard.push(...[change].flat().map(({ type, detail }) => ({
        type,
        index: Reflect.get(detail, 'index'),
        parentId: Reflect.get(detail, 'parentId'),
        previousSiblingId: Reflect.get(detail, 'previousSiblingId'),
        id: detail.target.id,
      })));
    },
  }) as unknown as TestEditor;

  live.editors.push(instance);
  await instance.isReady;
  await vi.waitFor(() => expect(instance.blocks.isSyncingFromYjs).toBe(false));

  return { instance, root };
};

const cellTexts = (root: HTMLElement): string[] =>
  Array.from(root.querySelectorAll('[data-blok-table-cell]'), cell => cell.textContent ?? '');

/** What Backspace over the selected cells runs. */
const clearEveryCell = (root: HTMLElement): void => {
  const selection = (live.table as unknown as { subsystems: { cellSelectionSubsystem: CellSelection | null } })
    .subsystems.cellSelectionSubsystem;

  selection?.onClearContent?.(Array.from(root.querySelectorAll<HTMLElement>('[data-blok-table-cell]')), { keepRange: true });
};

describe('clearing many table cells', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    live.editors.splice(0).forEach(editor => editor.destroy());
    live.holders.splice(0).forEach(holder => holder.remove());
    vi.restoreAllMocks();
  });

  it('saves the table as often for 40 cells as for 4, and never asks for a block that is gone', async () => {
    const savesFor = async (count: number): Promise<number> => {
      const { root } = await boot(count);
      const save = vi.spyOn(live.table as Table, 'save');
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      clearEveryCell(root);
      await vi.waitFor(() => expect(root.querySelectorAll('[data-blok-table-cell] [contenteditable]')).toHaveLength(count));

      expect(warn.mock.calls.filter(call => call.some(part => String(part).includes('There is no block')))).toEqual([]);
      warn.mockRestore();

      return save.mock.calls.length;
    };

    const few = await savesFor(4);

    expect(await savesFor(40)).toBe(few);
  });

  it('tells the host of each new line from the last cell to the first, all at the first slot', async () => {
    const heard: Heard[] = [];
    const { instance, root } = await boot(6, heard);

    heard.length = 0;
    clearEveryCell(root);
    await vi.waitFor(() => expect(heard.filter(({ type }) => type === 'block-added')).toHaveLength(6));
    const table = (await instance.save()).blocks[0].data as { content: { blocks: string[] }[][] };

    expect(heard.filter(({ type }) => type === 'block-added')).toEqual(
      table.content.flat().flatMap(cell => cell.blocks).reverse().map(id => ({ type: 'block-added', index: 1, parentId: 'tbl', previousSiblingId: null, id }))
    );
    expect(instance.blocks.getCurrentBlockIndex()).toBe(1);
  });

  it('writes the new lines of 40 cells to the document as often as those of 4', async () => {
    const writesFor = async (count: number): Promise<number> => {
      const { root } = await boot(count);
      const emit = vi.spyOn(YDoc.prototype, 'emit');

      clearEveryCell(root);
      await vi.waitFor(() => expect(root.querySelectorAll('[data-blok-table-cell] [contenteditable]')).toHaveLength(count));
      const writes = (emit.mock.calls as unknown as [string, [Transaction]][])
        .filter(([name, [transaction]]) => name === 'afterTransaction' && transaction.changed.size > 0).length;

      emit.mockRestore();

      return writes;
    };

    const few = await writesFor(4);

    expect(few).toBeGreaterThan(0);
    expect(await writesFor(40)).toBe(few);
  });

  it('undo of a clear never asks for the lines it took away', async () => {
    const { instance, root } = await boot(6);

    clearEveryCell(root);
    await vi.waitFor(() => expect(cellTexts(root)).toEqual(Array.from({ length: 6 }, () => '')));
    await instance.save();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const settled = vi.spyOn(TableCellBlocks.prototype, 'yieldRepairsToPeers');

    instance.history.undo();
    await vi.waitFor(() => expect(settled).toHaveBeenCalled());

    expect(cellTexts(root)).toEqual(idsOf(6));
    expect(warn.mock.calls.filter(call => call.some(part => String(part).includes('There is no block')))).toEqual([]);
  });

  it('leaves one empty line in every cell, and one undo and one redo are exact', async () => {
    const { instance, root } = await boot(6);
    const before = (await instance.save()).blocks;

    clearEveryCell(root);
    await vi.waitFor(() => expect(cellTexts(root)).toEqual(Array.from({ length: 6 }, () => '')));

    const cleared = (await instance.save()).blocks;

    expect(cleared.map(({ type, data }) => type === 'table' ? type : data.text)).toEqual(['table', '', '', '', '', '', '']);
    expect(cleared[0].content).toEqual((cleared[0].data as { content: { blocks: string[] }[][] }).content.flat().flatMap(cell => cell.blocks));

    instance.history.undo();
    await vi.waitFor(() => expect(cellTexts(root)).toEqual(idsOf(6)));
    await vi.waitFor(() => expect(instance.blocks.isSyncingFromYjs).toBe(false));
    expect((await instance.save()).blocks).toEqual(before);

    instance.history.redo();
    await vi.waitFor(() => expect(cellTexts(root)).toEqual(Array.from({ length: 6 }, () => '')));
    await vi.waitFor(() => expect(instance.blocks.isSyncingFromYjs).toBe(false));
    expect((await instance.save()).blocks).toEqual(cleared);
  });
});
