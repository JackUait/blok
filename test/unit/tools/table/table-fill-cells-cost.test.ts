import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Doc as YDoc } from 'yjs';
import type { Transaction } from 'yjs';

import Blok from '../../../../src/blok';
import { Header } from '../../../../src/tools/header';
import { Paragraph } from '../../../../src/tools/paragraph';
import { Table } from '../../../../src/tools/table/index';
import type { TableConfig, TableData } from '../../../../src/tools/table/types';
import type { API, BlockToolConstructorOptions, OutputBlockData, OutputData } from '../../../../types';

interface TestEditor {
  isReady: Promise<unknown>;
  save: () => Promise<OutputData>;
  destroy: () => void;
  blocks: API['blocks'];
  history: { undo: () => void; redo: () => void };
}

const live: { looks: number; editors: TestEditor[]; holders: HTMLElement[] } = { looks: 0, editors: [], holders: [] };

/** Counts the blocks its table looks at. */
class CountingTable extends Table {
  constructor(options: BlockToolConstructorOptions<TableData, TableConfig>) {
    const { api } = options;
    const look = api.blocks.getBlockByIndex;

    super({
      ...options,
      api: {
        ...api,
        blocks: {
          ...api.blocks,
          getBlockByIndex: (index) => {
            live.looks++;

            return look(index);
          },
        },
      },
    });
  }
}

const gridOf = (ids: string[]): { blocks: string[] }[][] =>
  Array.from({ length: ids.length / 2 }, (_, row) => [{ blocks: [ids[row * 2]] }, { blocks: [ids[row * 2 + 1]] }]);

/** A page with a table of `rows` rows; every third cell holds a heading. */
const boot = async (rows: number): Promise<TestEditor> => {
  const root = document.createElement('div');
  const ids = Array.from({ length: rows * 2 }, (_, at) => `c${at}`);
  const blocks: OutputBlockData[] = [
    { id: 'first', type: 'paragraph', data: { text: 'first' } },
    { id: 'source', type: 'table', data: { withHeadings: false, content: gridOf(ids) }, content: ids },
    ...ids.map((id, at) => (at % 3 === 0
      ? { id, type: 'header', data: { text: id, level: 2 }, parent: 'source' }
      : { id, type: 'paragraph', data: { text: id }, parent: 'source' })),
    { id: 'last', type: 'paragraph', data: { text: 'last' } },
  ];

  document.body.appendChild(root);
  live.holders.push(root);

  const instance = new Blok({
    holder: root,
    tools: { paragraph: Paragraph, header: Header, table: CountingTable },
    data: { blocks },
  }) as unknown as TestEditor;

  live.editors.push(instance);
  await instance.isReady;
  await vi.waitFor(() => expect(instance.blocks.isSyncingFromYjs).toBe(false));

  return instance;
};

/** Adds a table that names the cell blocks of the first one, as a duplicated table does. */
const duplicateTable = async (instance: TestEditor, rows: number): Promise<void> => {
  const ids = Array.from({ length: rows * 2 }, (_, at) => `c${at}`);

  instance.blocks.insert('table', { withHeadings: false, content: gridOf(ids) }, {}, 2 + rows * 2);
  await vi.waitFor(() => expect(instance.blocks.getBlocksCount()).toBe(4 + rows * 4));
};

/** The plain text of saved rich text. */
const plain = (text: unknown): unknown => (Array.isArray(text) ? text.map((part: { text?: string }) => part.text ?? '').join('') : text);

const textsOf = async (instance: TestEditor): Promise<unknown[]> =>
  (await instance.save()).blocks.map(({ type, data }) => (type === 'table' ? 'table' : plain(data.text)));

describe('filling the cells of a new table', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    live.looks = 0;
  });

  afterEach(() => {
    live.editors.splice(0).forEach(editor => editor.destroy());
    live.holders.splice(0).forEach(holder => holder.remove());
    vi.restoreAllMocks();
  });

  it('looks at the blocks already in the table a set number of times per cell', async () => {
    const looksFor = async (rows: number): Promise<number> => {
      const instance = await boot(rows);

      live.looks = 0;
      await duplicateTable(instance, rows);

      return live.looks / (rows * 2);
    };

    expect(await looksFor(24)).toBeLessThanOrEqual(await looksFor(6) + 1);
  });

  it('writes the document as often for 48 cells as for 12', async () => {
    const writesFor = async (rows: number): Promise<number> => {
      const instance = await boot(rows);
      const emit = vi.spyOn(YDoc.prototype, 'emit');

      await duplicateTable(instance, rows);
      const writes = (emit.mock.calls as unknown as [string, [Transaction]][])
        .filter(([name, [transaction]]) => name === 'afterTransaction' && transaction.changed.size > 0).length;

      emit.mockRestore();

      return writes;
    };

    expect(await writesFor(24)).toBeLessThanOrEqual(await writesFor(6));
  });

  it('keeps the copies in grid order and is one step to undo and redo', async () => {
    const instance = await boot(3);
    const cells = Array.from({ length: 6 }, (_, at) => `c${at}`);
    const before = ['first', 'table', ...cells, 'last'];
    const after = ['first', 'table', ...cells, 'table', ...cells, 'last'];

    await duplicateTable(instance, 3);
    await vi.waitFor(async () => expect(await textsOf(instance)).toEqual(after));

    instance.history.undo();
    await vi.waitFor(async () => expect(await textsOf(instance)).toEqual(before));

    instance.history.redo();
    await vi.waitFor(async () => expect(await textsOf(instance)).toEqual(after));
  });
});
