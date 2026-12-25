import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../../src/blok';
import type { Block } from '../../../../../src/components/block';
import { Column, ColumnList, Toggle } from '../../../../../src/tools';
import { ConvertInlineTool } from '../../../../../src/components/inline-tools/inline-tool-convert';
import { Header } from '../../../../../src/tools/header';
import { Paragraph } from '../../../../../src/tools/paragraph';
import type { API, OutputBlockData, OutputData } from '../../../../../types';

interface Row { name?: string; title?: string; onActivate?: () => unknown; children?: { items: Row[] } }

interface Runtime {
  isReady: Promise<unknown>;
  destroy: () => void;
  save: () => Promise<OutputData>;
  history: { undo: () => void; redo: () => void };
  module: {
    blockManager: { blocks: Block[]; currentBlock?: Block };
    blockSelection: { selectBlock: (block: Block) => void };
    api: { methods: API };
    blockSettings: { getTunesItems: (block: Block, common: Row[], tool?: Row[]) => Promise<Row[]> };
    yjsManager: { stopCapturing: () => void };
  };
}

let editor: Runtime | undefined;
let holder: HTMLDivElement | undefined;

const settle = (ms = 0): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, ms);
});

const BLOCKS: OutputBlockData[] = [
  { id: 'a', type: 'paragraph', data: { text: 'before' } },
  { id: 't', type: 'toggle', data: { text: 'box' }, content: ['c1'] },
  { id: 'c1', type: 'paragraph', parent: 't', data: { text: 'inside' } },
  { id: 'z', type: 'paragraph', data: { text: 'after' } },
];

const boot = async (tools: Record<string, unknown> = { column_list: ColumnList, column: Column }): Promise<Runtime> => {
  const instance = new Blok({
    holder,
    dataModel: 'hierarchical',
    tools: {
      paragraph: Paragraph,
      header: Header,
      toggle: Toggle,
      ...tools,
    },
    data: { blocks: structuredClone(BLOCKS) },
  } as never) as unknown as Runtime;

  editor = instance;
  await instance.isReady;
  await settle(50);
  instance.module.yjsManager.stopCapturing();

  return instance;
};

const blockOf = (instance: Runtime, id: string): Block => {
  const block = instance.module.blockManager.blocks.find((candidate) => candidate.id === id);

  if (block === undefined) {
    throw new Error(`no block ${id}`);
  }

  return block;
};

const turnRows = async (instance: Runtime, id: string): Promise<Row[]> => {
  const { blockManager, blockSettings } = instance.module;
  const block = blockOf(instance, id);

  blockManager.currentBlock = block;
  const items = await blockSettings.getTunesItems(block, []);

  return items.find((item) => item.name === 'convert-to')?.children?.items ?? [];
};

/** id, parent, type and data of every saved block. */
const saved = async (instance: Runtime): Promise<string> =>
  JSON.stringify((await instance.save()).blocks.map((block) => [block.id, block.parent ?? null, block.type, block.data]));

const COLUMNS = ['column_list-2', 'column_list-3', 'column_list-4', 'column_list-5'];

const columnRows = (rows: Row[]): (string | undefined)[] => rows.map((row) => row.name).filter((name) => name?.startsWith('column_list') === true);

/** type and parent's type of every saved block, with the ids that were there before. */
const shape = async (instance: Runtime): Promise<string[]> => {
  const { blocks } = await instance.save();
  const typeOf = (id: string | undefined): string => blocks.find((block) => block.id === id)?.type ?? '-';

  return blocks.map((block) => `${block.type}${BLOCKS.some(({ id }) => id === block.id) ? `:${block.id}` : ''}^${typeOf(block.parent)}`);
};

describe('Columns in Turn into, for one block', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NODE_ENV', 'test');
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(async () => {
    editor?.destroy();
    await settle();
    holder?.remove();
    editor = undefined;
    holder = undefined;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('offers two to five columns, last in the menu', async () => {
    const names = (await turnRows(await boot(), 'a')).map((row) => row.name);

    expect(names.slice(-4)).toEqual(COLUMNS);
  }, 30_000);

  it('has no such rows without the columns tool', async () => {
    expect(columnRows(await turnRows(await boot({}), 'a'))).toEqual([]);
  }, 30_000);

  it('puts the block with what is inside it in the first column, the others are empty, and undoes as one step', async () => {
    const instance = await boot();
    const before = await saved(instance);
    const row = (await turnRows(instance, 't')).find((item) => item.name === 'column_list-3');

    await row?.onActivate?.();
    await settle(50);
    instance.module.yjsManager.stopCapturing();

    expect(await shape(instance)).toEqual([
      'paragraph:a^-',
      'column_list^-',
      'column^column_list', 'toggle:t^column', 'paragraph:c1^toggle',
      'column^column_list', 'paragraph^column',
      'column^column_list', 'paragraph^column',
      'paragraph:z^-',
    ]);
    expect(blockOf(instance, 't').selected).toBe(true);

    instance.history.undo();
    await settle(50);
    expect(await saved(instance)).toBe(before);
  }, 30_000);

  it('still has one row for several blocks', async () => {
    const instance = await boot();

    instance.module.blockSelection.selectBlock(blockOf(instance, 'a'));
    instance.module.blockSelection.selectBlock(blockOf(instance, 'z'));
    const rows = await turnRows(instance, 'a');

    expect(columnRows(rows)).toEqual([]);
    expect(rows.map((row) => row.name)).toContain('turn-into-columns');
  }, 30_000);

  it('is in the text toolbar too', async () => {
    const instance = await boot();
    const text = blockOf(instance, 'a').holder.querySelector('[data-blok-tool="paragraph"]');

    if (text === null) {
      throw new Error('no text');
    }
    document.getSelection()?.selectAllChildren(text);
    const menu = await new ConvertInlineTool({ api: instance.module.api.methods }).render() as Row;

    expect(columnRows(menu.children?.items ?? [])).toEqual(COLUMNS);
    await menu.children?.items.find((item) => item.name === 'column_list-2')?.onActivate?.();
    await settle(50);

    expect((await shape(instance)).slice(0, 5)).toEqual(['column_list^-', 'column^column_list', 'paragraph:a^column', 'column^column_list', 'paragraph^column']);
  }, 30_000);
});
