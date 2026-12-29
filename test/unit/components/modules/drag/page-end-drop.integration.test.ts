/**
 * Notion r14 (block-drop-onto-link-to-current-page): a drop on a Link to page
 * that names the shown page moves the block to this page's end. The move must
 * clean up what it leaves, as any drop does: an emptied column goes, and a
 * list item that leaves its parent saves its new depth.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../../src/blok';
import type { Block } from '../../../../../src/components/block';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { ColumnList } from '../../../../../src/tools/column-list';
import { Column } from '../../../../../src/tools/column';
import { ListItem } from '../../../../../src/tools/list';
import { PageLink } from '../../../../../src/tools/page-link';
import { Table } from '../../../../../src/tools/table';
import type { OutputBlockData, OutputData } from '../../../../../types';

interface TestEditor {
  isReady: Promise<unknown>;
  save: () => Promise<OutputData>;
  destroy: () => void;
  module: {
    blockManager: { blocks: Block[]; getBlockById: (id: string) => Block | undefined };
    yjsManager: { stopCapturing: () => void; undo: () => void };
    dragManager: {
      lazyInit: () => void;
      getHierarchyDescendants: (block: Block) => Block[];
      moveIntoPage: (owner: Block, pageId: string, sources: Block[]) => Promise<void>;
      duplicateIntoPage: (owner: Block, pageId: string, sources: Block[]) => Promise<void>;
    };
  };
}

const P = (id: string, parent?: string): OutputBlockData => ({
  id, type: 'paragraph', data: { text: id }, ...(parent !== undefined ? { parent } : {}),
});

const settle = async (): Promise<void> => {
  await new Promise(resolve => setTimeout(resolve, 0));
  for (let i = 0; i < 3; i++) {
    await new Promise(resolve => requestAnimationFrame(() => resolve(undefined)));
  }
  await new Promise(resolve => setTimeout(resolve, 0));
};

let editor: TestEditor | undefined;
let holder: HTMLDivElement | undefined;

const boot = async (blocks: OutputBlockData[]): Promise<TestEditor> => {
  const pageHooks = {
    resolve: () => ({ title: 'Here' }),
    loadDocument: vi.fn(() => ({ blocks: [] })),
    saveDocument: vi.fn(() => Promise.resolve()),
    trail: () => [{ pageId: 'root' }, { pageId: 'here' }],
  };
  const instance = new Blok({
    holder,
    tools: {
      paragraph: Paragraph,
      column_list: ColumnList,
      column: Column,
      list: ListItem,
      table: Table,
      'page-link': { class: PageLink, config: pageHooks },
    },
    data: { blocks },
  }) as unknown as TestEditor;

  editor = instance;
  await instance.isReady;
  await settle();
  instance.module.yjsManager.stopCapturing();

  return instance;
};

const blockOf = (instance: TestEditor, id: string): Block => {
  const found = instance.module.blockManager.getBlockById(id);

  if (found === undefined) {
    throw new Error(`missing block ${id}`);
  }

  return found;
};

const dropOnLink = async (instance: TestEditor, sourceId: string): Promise<void> => {
  const { dragManager } = instance.module;
  const source = blockOf(instance, sourceId);

  dragManager.lazyInit();
  await dragManager.moveIntoPage(blockOf(instance, 'pl'), 'here', [source, ...dragManager.getHierarchyDescendants(source)]);
  await settle();
};

const shape = (data: OutputData): string[] =>
  data.blocks.map(block => [block.id, block.type, block.parent ?? ''].join('|'));

const tail = [P('before'), { id: 'pl', type: 'page-link', data: { pageId: 'here' } }, P('after')];

describe('a drop on a link to the shown page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(() => {
    editor?.destroy();
    editor = undefined;
    holder?.remove();
    holder = undefined;
    vi.restoreAllMocks();
  });

  it('removes the column it empties and unwraps the list, in one undo step', async () => {
    const instance = await boot([
      { id: 'cl', type: 'column_list', data: {}, content: ['c0', 'c1'] },
      { id: 'c0', type: 'column', data: {}, content: ['ca'], parent: 'cl' },
      P('ca', 'c0'),
      { id: 'c1', type: 'column', data: {}, content: ['cb'], parent: 'cl' },
      P('cb', 'c1'),
      ...tail,
    ]);

    await dropOnLink(instance, 'ca');

    expect(shape(await instance.save())).toEqual([
      'cb|paragraph|', 'before|paragraph|', 'pl|page-link|', 'after|paragraph|', 'ca|paragraph|',
    ]);

    instance.module.yjsManager.undo();
    await settle();

    expect(shape(await instance.save())).toEqual([
      'cl|column_list|', 'c0|column|cl', 'ca|paragraph|c0', 'c1|column|cl', 'cb|paragraph|c1',
      'before|paragraph|', 'pl|page-link|', 'after|paragraph|',
    ]);
  }, 30_000);

  it('saves a nested list item at depth 0 when it lands at the top level', async () => {
    const instance = await boot([
      { id: 'b1', type: 'list', data: { text: 'b1', style: 'unordered' }, content: ['b1c'] },
      { id: 'b1c', type: 'list', data: { text: 'b1c', style: 'unordered', depth: 1 }, parent: 'b1' },
      ...tail,
    ]);

    await dropOnLink(instance, 'b1c');

    const saved = await instance.save();
    const moved = saved.blocks.find(block => block.id === 'b1c');

    expect(shape(saved).at(-1)).toBe('b1c|list|');
    expect(moved?.data.depth ?? 0).toBe(0);

    instance.module.yjsManager.undo();
    await settle();

    const undone = await instance.save();

    expect(shape(undone).slice(0, 2)).toEqual(['b1|list|', 'b1c|list|b1']);
    expect(undone.blocks[1].data.depth).toBe(1);
  }, 30_000);

  it('takes the block out of its table cell and gives it back on one undo', async () => {
    const instance = await boot([
      {
        id: 'tb',
        type: 'table',
        data: { withHeadings: false, content: [[{ blocks: ['x', 'y'] }, { blocks: ['q'] }]] },
        content: ['x', 'y', 'q'],
      },
      P('x', 'tb'),
      P('y', 'tb'),
      P('q', 'tb'),
      ...tail,
    ]);
    const before = await instance.save();

    await dropOnLink(instance, 'y');

    const saved = await instance.save();
    const table = saved.blocks.find(block => block.id === 'tb');

    expect(shape(saved).at(-1)).toBe('y|paragraph|');
    expect(table?.data.content).toMatchObject([[{ blocks: ['x'] }, { blocks: ['q'] }]]);

    instance.module.yjsManager.undo();
    await settle();

    const undone = await instance.save();

    expect(shape(undone)).toEqual(shape(before));
    expect(undone.blocks[0].data).toEqual(before.blocks[0].data);
  }, 30_000);

  it('with Alt, copies the block to the end of this page as one undo step', async () => {
    const instance = await boot([
      P('a'),
      { id: 'pl', type: 'page-link', data: { pageId: 'here' } },
      { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
      { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['x'] },
      { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['y'] },
      P('x', 'c1'),
      P('y', 'c2'),
    ]);
    const { dragManager, yjsManager } = instance.module;
    const text = '[{"text":"a"}]';
    const topLevel = async (): Promise<unknown[]> => (await instance.save()).blocks
      .filter(block => block.parent === undefined)
      .map(block => (block.type === 'paragraph' ? JSON.stringify(block.data.text) : block.id));

    dragManager.lazyInit();
    await dragManager.duplicateIntoPage(blockOf(instance, 'pl'), 'here', [blockOf(instance, 'a')]);
    await settle();
    expect(await topLevel()).toEqual([text, 'pl', 'cl', text]);

    yjsManager.undo();
    await settle();
    expect(await topLevel()).toEqual([text, 'pl', 'cl']);
  });
});
