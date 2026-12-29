import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import type { Block } from '../../../../src/components/block';
import type { Saver } from '../../../../src/components/modules/saver';
import { blocksForPage } from '../../../../src/components/modules/drag/utils/pageDrop';
import { Column } from '../../../../src/tools/column';
import { ColumnList } from '../../../../src/tools/column-list';
import { ListItem } from '../../../../src/tools/list';
import { PageLink } from '../../../../src/tools/page-link';
import { Paragraph } from '../../../../src/tools/paragraph';
import { Table } from '../../../../src/tools/table';
import type { OutputBlockData, OutputData } from '../../../../types';

interface TestEditor {
  isReady: Promise<unknown>;
  save: () => Promise<OutputData>;
  destroy: () => void;
  module: {
    blockManager: { blocks: Block[]; getBlockById: (id: string) => Block | undefined };
    saver: Saver;
    dragManager: { real: {
      lazyInit: () => void;
      getHierarchyDescendants: (block: Block) => Block[];
      moveIntoPage: (owner: Block, pageId: string, sources: Block[]) => Promise<void>;
    } };
  };
}

const saveDocument = vi.fn((_pageId: string, _data: OutputData) => Promise.resolve());

const P = (id: string, parent?: string): OutputBlockData => ({
  id, type: 'paragraph', data: { text: `<b>${id}</b> text` }, ...(parent !== undefined ? { parent } : {}),
});

const PAGE: OutputBlockData[] = [
  P('first'),
  { id: 'l1', type: 'list', data: { text: 'l1', style: 'unordered' }, content: ['l2'] },
  { id: 'l2', type: 'list', data: { text: 'l2', style: 'unordered', depth: 1 }, content: ['l3'], parent: 'l1' },
  { id: 'l3', type: 'list', data: { text: 'l3', style: 'unordered', depth: 2 }, parent: 'l2' },
  { id: 'cl', type: 'column_list', data: {}, content: ['c0', 'c1'] },
  { id: 'c0', type: 'column', data: {}, content: ['ca', 'cx'], parent: 'cl' },
  P('ca', 'c0'),
  P('cx', 'c0'),
  { id: 'c1', type: 'column', data: {}, content: ['cb'], parent: 'cl' },
  P('cb', 'c1'),
  { id: 'tb', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['x', 'y'] }, { blocks: ['q'] }]] }, content: ['x', 'y', 'q'] },
  P('x', 'tb'),
  P('y', 'tb'),
  P('q', 'tb'),
  { id: 'odd', type: 'not-registered', data: { kept: 1 } },
  { id: 'pl', type: 'page-link', data: { pageId: 'other' } },
  P('last'),
];

const editors: TestEditor[] = [];

const boot = async (blocks: OutputBlockData[], dataModel?: 'legacy'): Promise<TestEditor> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  const instance = new Blok({
    holder,
    ...(dataModel !== undefined ? { dataModel } : {}),
    tools: {
      paragraph: Paragraph,
      column_list: ColumnList,
      column: Column,
      list: ListItem,
      table: Table,
      'page-link': {
        class: PageLink,
        config: { resolve: () => ({ title: 'Other' }), loadDocument: () => ({ blocks: [] }), saveDocument, trail: () => [{ pageId: 'here' }] },
      },
    },
    data: { blocks: structuredClone(blocks) },
  }) as unknown as TestEditor;

  editors.push(instance);
  await instance.isReady;

  return instance;
};

const readsOf = (instance: TestEditor): string[] => {
  const read: string[] = [];

  instance.module.blockManager.blocks.forEach((block) => {
    const save = block.save.bind(block);

    vi.spyOn(block, 'save').mockImplementation((...args) => {
      read.push(block.id);

      return save(...args);
    });
  });

  return read;
};

describe('a save of a part of the page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    editors.splice(0).forEach((editor) => editor.destroy());
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it.each([
    [['first']], [['l1']], [['l2']], [['l3']], [['cl']], [['c0']], [['cx']], [['tb']], [['x']], [['odd']],
    [['last', 'l2', 'first']], [['cb', 'ca']], [['tb', 'q']], [['gone']],
  ])('gives %j as the whole save gives them', async (ids) => {
    const instance = await boot(PAGE);
    const whole = blocksForPage((await instance.save()).blocks, new Set(ids));

    expect(await instance.module.saver.savePart(new Set(ids))).toEqual(whole);
  }, 30_000);

  it('gives nothing for the only block of an empty page', async () => {
    const instance = await boot([{ id: 'only', type: 'paragraph', data: { text: '' } }]);

    expect(await instance.module.saver.savePart(new Set(['only']))).toEqual([]);
  }, 30_000);

  it('gives the whole page in the legacy format, where a child is in the data of its root', async () => {
    const instance = await boot(PAGE.slice(0, 4), 'legacy');

    expect(await instance.module.saver.savePart(new Set(['l2']))).toEqual((await instance.save()).blocks);
  }, 30_000);

  it('leaves a later whole save complete', async () => {
    const instance = await boot(PAGE);
    const before = (await instance.save()).blocks;

    await instance.module.saver.savePart(new Set(['l1']));

    expect((await instance.save()).blocks).toEqual(before);
  }, 30_000);

  it('asks no other block when blocks drop into another page', async () => {
    const instance = await boot(PAGE);
    const { blockManager } = instance.module;
    const dragManager = instance.module.dragManager.real;
    const source = blockManager.getBlockById('l1');
    const link = blockManager.getBlockById('pl');

    if (source === undefined || link === undefined) {
      throw new Error('missing block');
    }
    const read = readsOf(instance);

    dragManager.lazyInit();
    await dragManager.moveIntoPage(link, 'other', [source, ...dragManager.getHierarchyDescendants(source)]);

    expect([...new Set(read)]).toEqual(['l1', 'l2', 'l3']);
    expect(saveDocument.mock.lastCall?.[1].blocks.map(({ id, parent }) => [id, parent])).toEqual([['l1', undefined], ['l2', 'l1'], ['l3', 'l2']]);
    expect(blockManager.getBlockById('l1')).toBeUndefined();
  }, 30_000);
});
