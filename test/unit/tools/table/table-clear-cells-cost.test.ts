import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Doc as YDoc } from 'yjs';
import type { Transaction } from 'yjs';

import Blok from '../../../../src/blok';
import { CAPTURE_TIMEOUT_MS } from '../../../../src/components/modules/yjs/serializer';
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
  events: API['events'];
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

/** The plain text of saved rich text. */
const plain = (text: unknown): unknown => (Array.isArray(text) ? text.map((part: { text?: string }) => part.text ?? '').join('') : text);

/** Saved blocks without who edited them and when: undo never takes that back. */
const savedBlocks = async (instance: TestEditor): Promise<OutputBlockData[]> =>
  (await instance.save()).blocks.map(({ lastEditedAt: _at, lastEditedBy: _by, lastEditedWith: _with, ...block }) => block);

const cellTexts = (root: HTMLElement): string[] =>
  Array.from(root.querySelectorAll('[data-blok-table-cell]'), cell => cell.textContent ?? '');

/** What Backspace over the selected cells runs. */
const clearEveryCell = (root: HTMLElement): void => {
  const selection = (live.table as unknown as { subsystems: { cellSelectionSubsystem: CellSelection | null } })
    .subsystems.cellSelectionSubsystem;

  selection?.onClearContent?.(Array.from(root.querySelectorAll<HTMLElement>('[data-blok-table-cell]')), { keepRange: true });
};

/** Every cell shows one empty line again. */
const expectRefilled = (root: HTMLElement, count: number): void => {
  expect(cellTexts(root)).toEqual(Array.from({ length: count }, () => ''));
  expect(root.querySelectorAll('[data-blok-table-cell] [data-blok-id]')).toHaveLength(count);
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
      await vi.waitFor(() => expectRefilled(root, count));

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
      await vi.waitFor(() => expectRefilled(root, count));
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
    const before = await savedBlocks(instance);

    clearEveryCell(root);
    await vi.waitFor(() => expect(cellTexts(root)).toEqual(Array.from({ length: 6 }, () => '')));

    const cleared = await savedBlocks(instance);

    expect(cleared.map(({ type, data }) => type === 'table' ? type : plain(data.text))).toEqual(['table', '', '', '', '', '', '']);
    expect(cleared[0].content).toEqual((cleared[0].data as { content: { blocks: string[] }[][] }).content.flat().flatMap(cell => cell.blocks));

    instance.history.undo();
    await vi.waitFor(() => expect(cellTexts(root)).toEqual(idsOf(6)));
    await vi.waitFor(() => expect(instance.blocks.isSyncingFromYjs).toBe(false));
    expect(await savedBlocks(instance)).toEqual(before);

    instance.history.redo();
    await vi.waitFor(() => expect(cellTexts(root)).toEqual(Array.from({ length: 6 }, () => '')));
    await vi.waitFor(() => expect(instance.blocks.isSyncingFromYjs).toBe(false));
    expect(await savedBlocks(instance)).toEqual(cleared);
  });

  it('typing after a clear is a step of its own: one undo takes the text, the next brings every cell back', async () => {
    const { instance, root } = await boot(6);
    const before = await savedBlocks(instance);

    clearEveryCell(root);
    await vi.waitFor(() => expect(cellTexts(root)).toEqual(Array.from({ length: 6 }, () => '')));
    await instance.save();
    // Text typed sooner joins the open undo step.
    await new Promise(resolve => {
      setTimeout(resolve, CAPTURE_TIMEOUT_MS + 50);
    });

    const field = root.querySelector<HTMLElement>('[data-blok-table-cell] [data-blok-tool="paragraph"]');

    field?.focus();
    field?.append('typed');
    field?.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'typed' }));
    await vi.waitFor(async () => expect((await instance.save()).blocks.map(({ data }) => plain(data.text))).toContain('typed'));

    instance.history.undo();
    await vi.waitFor(() => expect(cellTexts(root)).toEqual(Array.from({ length: 6 }, () => '')));
    await vi.waitFor(() => expect(instance.blocks.isSyncingFromYjs).toBe(false));

    instance.history.undo();
    await vi.waitFor(() => expect(cellTexts(root)).toEqual(idsOf(6)));
    await vi.waitFor(() => expect(instance.blocks.isSyncingFromYjs).toBe(false));
    expect(await savedBlocks(instance)).toEqual(before);
  });

  it('after a host listener throws during the refill, the next edit still saves and undoes', async () => {
    const thrown: unknown[] = [];
    const { instance } = await boot(6);
    const added = { count: 0 };
    const throwOnThird = (data: unknown): void => {
      const { event } = data as { event: { type: string } };

      added.count += event.type === 'block-added' ? 1 : 0;
      if (event.type === 'block-added' && added.count === 3) {
        throw new Error('host listener');
      }
    };

    // The refill runs in a microtask, where the error would end the test run.
    vi.spyOn(globalThis, 'queueMicrotask').mockImplementation(task => {
      void Promise.resolve().then(task).catch((error: unknown) => thrown.push(error));
    });
    instance.events.on('block changed', throwOnThird);
    clearEveryCell(live.holders[0]);
    await vi.waitFor(() => expect(thrown).toEqual([new Error('host listener')]));
    instance.events.off('block changed', throwOnThird);

    const texts = async (): Promise<unknown[]> => (await instance.save()).blocks.map(({ data }) => plain(data.text));
    const cleared = await texts();

    instance.blocks.insert('paragraph', { text: 'next edit' }, undefined, instance.blocks.getBlocksCount(), false);
    await vi.waitFor(async () => expect(await texts()).toEqual([...cleared, 'next edit']));

    instance.history.undo();
    await vi.waitFor(async () => expect(await texts()).not.toContain('next edit'));
    // The undo redraws the table, which fills the cells the error left empty.
    expect((await texts()).slice(1).every(text => text === '')).toBe(true);
  });
});
