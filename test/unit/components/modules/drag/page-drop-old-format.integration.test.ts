/**
 * A document loaded in the old nested format saves in it too: a toggle's
 * children sit inside data.body.blocks. A drop into a page must still take
 * every dragged block, wherever it is nested.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../../src/blok';
import type { Block } from '../../../../../src/components/block';
import { ListItem } from '../../../../../src/tools/list';
import { PageTool } from '../../../../../src/tools/page';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { ToggleItem } from '../../../../../src/tools/toggle';
import type { OutputBlockData, OutputData } from '../../../../../types';

interface TestEditor {
  isReady: Promise<unknown>;
  save: () => Promise<OutputData>;
  destroy: () => void;
  module: {
    blockManager: { getBlockById: (id: string) => Block | undefined };
    yjsManager: { stopCapturing: () => void; undo: () => void; redo: () => void };
    dragManager: {
      lazyInit: () => void;
      getHierarchyDescendants: (block: Block) => Block[];
      moveIntoPage: (owner: Block, pageId: string, sources: Block[]) => Promise<void>;
      duplicateIntoPage: (owner: Block, pageId: string, sources: Block[]) => Promise<void>;
    };
  };
}

const settle = async (): Promise<void> => {
  await new Promise(resolve => setTimeout(resolve, 0));
  for (let i = 0; i < 3; i++) {
    await new Promise(resolve => requestAnimationFrame(() => resolve(undefined)));
  }
  await new Promise(resolve => setTimeout(resolve, 0));
};

const oldFormat = (): OutputBlockData[] => [
  { id: 'pg', type: 'page', data: { pageId: 'sub' } },
  {
    id: 'tg',
    type: 'toggleList',
    data: {
      title: 'Tog',
      body: { blocks: [
        { id: 'k1', type: 'paragraph', data: { text: 'kid <b>one</b>' } },
        { id: 'kp', type: 'page', data: { pageId: 'top' } },
      ] },
    },
  },
  { id: 'z', type: 'paragraph', data: { text: 'z' } },
];

const KID_ONE = [{ text: 'kid ' }, { text: 'one', marks: { bold: true } }];

let editor: TestEditor | undefined;
let holder: HTMLDivElement | undefined;
let sub: OutputData;

const boot = async (blocks: OutputBlockData[], dataModel?: 'legacy'): Promise<TestEditor> => {
  sub = { blocks: [{ id: 'old', type: 'paragraph', data: { text: 'Already there' } }] };
  const instance = new Blok({
    holder,
    ...(dataModel === undefined ? {} : { dataModel }),
    tools: {
      paragraph: Paragraph,
      list: ListItem,
      toggle: ToggleItem,
      page: { class: PageTool, config: {
        resolve: () => ({ title: 'Page', url: 'https://example.com/top' }),
        href: (pageId: string) => `https://example.com/${pageId}`,
        loadDocument: () => structuredClone(sub),
        saveDocument: (_pageId: string, saved: OutputData) => {
          sub = structuredClone(saved);
        },
      } },
    },
    data: { blocks },
  }) as unknown as TestEditor;

  editor = instance;
  await instance.isReady;
  await settle();
  instance.module.yjsManager.stopCapturing();

  return instance;
};

const drop = async (instance: TestEditor, sourceId: string, how: 'moveIntoPage' | 'duplicateIntoPage'): Promise<void> => {
  const { blockManager, dragManager } = instance.module;
  const source = blockManager.getBlockById(sourceId);
  const page = blockManager.getBlockById('pg');

  if (source === undefined || page === undefined) {
    throw new Error(`missing block ${sourceId} or pg`);
  }
  dragManager.lazyInit();
  await dragManager[how](page, 'sub', [source, ...dragManager.getHierarchyDescendants(source)]);
  await settle();
};

const added = (): OutputBlockData[] => sub.blocks.slice(1);

describe('a drop into a page from a document in the old nested format', () => {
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

  it('with Alt, gives nested blocks new ids and turns a nested page into a link', async () => {
    const instance = await boot(oldFormat());
    const before = (await instance.save()).blocks;

    await drop(instance, 'tg', 'duplicateIntoPage');

    const [toggle, kid, link, ...rest] = added();
    const copied = added().map(block => block.id);

    expect(rest).toEqual([]);
    expect(copied.some(id => ['tg', 'k1', 'kp'].includes(id ?? ''))).toBe(false);
    expect(toggle).toMatchObject({ type: 'toggle', data: { text: [{ text: 'Tog' }] }, content: [kid.id, link.id] });
    expect(kid).toMatchObject({ type: 'paragraph', data: { text: KID_ONE }, parent: toggle.id });
    expect(link.type).not.toBe('page');
    expect(link.parent).toBe(toggle.id);
    expect((await instance.save()).blocks).toEqual(before);

    instance.module.yjsManager.undo();
    await settle();
    expect(added()).toEqual([]);

    instance.module.yjsManager.redo();
    await settle();
    expect(added().map(block => block.id)).toEqual(copied);
  }, 30_000);

  it('with Alt, copies a block that sits inside a toggle', async () => {
    const instance = await boot(oldFormat());

    await drop(instance, 'k1', 'duplicateIntoPage');

    expect(added()).toMatchObject([{ type: 'paragraph', data: { text: KID_ONE } }]);
    expect(added()[0].id).not.toBe('k1');
    expect(added()[0]).not.toHaveProperty('parent');
  }, 30_000);

  it('moves a block that sits inside a toggle, and undo puts it back', async () => {
    const instance = await boot(oldFormat());
    const before = (await instance.save()).blocks;

    await drop(instance, 'k1', 'moveIntoPage');

    expect(added()).toMatchObject([{ id: 'k1', type: 'paragraph', data: { text: KID_ONE } }]);
    expect(JSON.stringify((await instance.save()).blocks)).not.toContain('"k1"');

    instance.module.yjsManager.undo();
    await settle();
    expect(added()).toEqual([]);
    expect((await instance.save()).blocks).toEqual(before);
  }, 30_000);

  it('moves a toggle with its children, and leaves none of them here', async () => {
    const instance = await boot(oldFormat());

    await drop(instance, 'tg', 'moveIntoPage');

    expect(added().map(block => [block.id, block.type, block.parent])).toEqual([
      ['tg', 'toggle', undefined], ['k1', 'paragraph', 'tg'], ['kp', 'page', 'tg'],
    ]);
    expect((await instance.save()).blocks.map(block => block.id)).toEqual(['pg', 'z']);
  }, 30_000);

  it('copies a current-format toggle the same way when an old list sits elsewhere', async () => {
    const instance = await boot([
      { id: 'pg', type: 'page', data: { pageId: 'sub' } },
      { id: 'tg', type: 'toggle', data: { text: 'Tog' }, content: ['k1'] },
      { id: 'k1', type: 'paragraph', data: { text: 'kid' }, parent: 'tg' },
      { id: 'ls', type: 'list', data: { style: 'unordered', items: [{ content: 'one', items: [] }] } },
    ]);

    await drop(instance, 'tg', 'duplicateIntoPage');

    const [toggle, kid] = added();

    expect(added()).toHaveLength(2);
    expect(kid.id).not.toBe('k1');
    expect(kid.parent).toBe(toggle.id);
  }, 30_000);

  it('writes the old format, with new ids inside too, for a host that asks for it', async () => {
    const instance = await boot(oldFormat(), 'legacy');

    await drop(instance, 'tg', 'duplicateIntoPage');

    const [toggle, ...rest] = added();
    const body = (toggle.data.body as { blocks: OutputBlockData[] }).blocks;

    expect(rest).toEqual([]);
    expect(toggle).toMatchObject({ type: 'toggleList', data: { title: [{ text: 'Tog' }] } });
    expect(body).toMatchObject([{ data: { text: KID_ONE } }, {}]);
    expect(body.some(block => ['k1', 'kp'].includes(block.id ?? '') || block.type === 'page')).toBe(false);
  }, 30_000);

  it('moves a toggle whole in the old format for a host that asks for it', async () => {
    const instance = await boot(oldFormat(), 'legacy');

    await drop(instance, 'tg', 'moveIntoPage');

    expect(added()).toMatchObject([{ id: 'tg', type: 'toggleList', data: { body: { blocks: [{ id: 'k1' }, { id: 'kp' }] } } }]);
    expect((await instance.save()).blocks.map(block => block.id)).toEqual(['pg', 'z']);
  }, 30_000);
});
