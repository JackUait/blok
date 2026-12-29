/**
 * Notion r14 (block-drag-multi-mixed-depths): blocks from different parents
 * dropped at the top level all land as top-level siblings.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../../src/blok';
import type { Block } from '../../../../../src/components/block';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { ListItem } from '../../../../../src/tools/list';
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
      handleDrop: (source: Block, sources: Block[], target: Block, edge: 'top' | 'bottom') => void;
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

const P = (id: string): OutputBlockData => ({ id, type: 'paragraph', data: { text: id } });
const L = (id: string, depth: number, parent?: string, content?: string[]): OutputBlockData => ({
  id,
  type: 'list',
  data: { text: id, style: 'unordered', depth },
  ...(parent !== undefined ? { parent } : {}),
  ...(content !== undefined ? { content } : {}),
});

const DOC = (): OutputBlockData[] => [
  P('pa'),
  L('b1', 0, undefined, ['b1a']),
  L('b1a', 1, 'b1', ['b1aa']),
  L('b1aa', 2, 'b1a'),
  P('pz'),
];

let editor: TestEditor | undefined;
let holder: HTMLDivElement | undefined;

const boot = async (blocks: OutputBlockData[]): Promise<TestEditor> => {
  const instance = new Blok({ holder, tools: { paragraph: Paragraph, list: ListItem }, data: { blocks } }) as unknown as TestEditor;

  editor = instance;
  await instance.isReady;
  await settle();
  instance.module.yjsManager.stopCapturing();
  instance.module.dragManager.lazyInit();

  return instance;
};

const blockOf = (instance: TestEditor, id: string): Block => {
  const found = instance.module.blockManager.getBlockById(id);

  if (found === undefined) {
    throw new Error(`missing block ${id}`);
  }

  return found;
};

const drop = async (instance: TestEditor, ids: string[]): Promise<void> => {
  const sources = ids.map(id => blockOf(instance, id));

  instance.module.dragManager.handleDrop(sources[0], sources, blockOf(instance, 'pz'), 'bottom');
  await settle();
};

const drawnDepth = (instance: TestEditor, id: string): string | null | undefined =>
  blockOf(instance, id).holder.querySelector('[data-list-depth]')?.getAttribute('data-list-depth');

const shape = (data: OutputData): string[] =>
  data.blocks.map(({ id, type, parent, data: saved }) => [id, parent ?? '', type === 'list' ? Number(saved.depth ?? 0) : ''].join('|'));

describe('a selection from several parents dropped at the top level', () => {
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

  it('draws and saves a deep list row at the top level', async () => {
    const instance = await boot(DOC());

    await drop(instance, ['pa', 'b1aa']);

    expect(drawnDepth(instance, 'b1aa')).toBe('0');
    expect(shape(await instance.save())).toEqual(['b1||0', 'b1a|b1|1', 'pz||', 'pa||', 'b1aa||0']);

    instance.module.yjsManager.undo();
    await settle();

    expect(shape(await instance.save())).toEqual(shape({ blocks: DOC() }));
    expect(drawnDepth(instance, 'b1aa')).toBe('2');
  }, 30_000);

  it('does not nest a list row under the block selected before it', async () => {
    const instance = await boot(DOC());

    await drop(instance, ['pa', 'b1a', 'b1aa']);

    expect(shape(await instance.save())).toEqual(['b1||0', 'pz||', 'pa||', 'b1a||0', 'b1aa|b1a|1']);
    expect(drawnDepth(instance, 'b1a')).toBe('0');
    expect(drawnDepth(instance, 'b1aa')).toBe('1');
  }, 30_000);
});
