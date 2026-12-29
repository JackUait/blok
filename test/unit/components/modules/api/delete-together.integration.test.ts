import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Core } from '../../../../../src/components/core';
import { Header } from '../../../../../src/tools/header';
import { Paragraph } from '../../../../../src/tools/paragraph';
import type { OutputBlockData } from '../../../../../types';

const BLOCKS: OutputBlockData[] = [
  { id: 'keep', type: 'paragraph', data: { text: 'keep' } },
  { id: 'a', type: 'paragraph', data: { text: 'a' } },
  { id: 'parent', type: 'header', data: { text: 'parent', level: 2 }, content: ['child'] },
  { id: 'child', type: 'paragraph', data: { text: 'child' }, parent: 'parent' },
  { id: 'last', type: 'paragraph', data: { text: 'last' } },
];
const GONE = ['a', 'parent', 'child'];

const settle = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 600));
};

interface Heard { type: string; id: string; index: unknown }

/** Opens the document, runs `act` and returns what a host heard, the blocks left, and those after one undo. */
const play = async (act: (core: Core) => Promise<unknown>): Promise<{ heard: Heard[]; closes: number; left: string[]; undone: string[] }> => {
  const holder = document.createElement('div');
  const heard: Heard[] = [];

  document.body.appendChild(holder);

  const core = new Core({
    holder,
    tools: { paragraph: { class: Paragraph }, header: { class: Header } },
    data: { blocks: BLOCKS },
    onChange: (_api, events) => {
      (Array.isArray(events) ? events : [ events ]).forEach((event) => {
        const detail: { target: { id: string }; index?: unknown } = event.detail;

        heard.push({ type: event.type, id: detail.target.id, index: detail.index });
      });
    },
  });

  await core.isReady;
  await settle();

  const { BlockManager, Toolbar, YjsManager } = core.moduleInstances;
  const ids = (): string[] => BlockManager.blocks.map((block) => block.id);
  const close = vi.spyOn(Toolbar, 'close');

  heard.splice(0);
  await act(core);

  const closes = close.mock.calls.length;

  await settle();
  const left = ids();
  const heardAtDelete = [...heard];

  YjsManager.undo();
  await settle();
  const undone = ids();

  Object.values(core.moduleInstances).forEach((moduleInstance) => {
    (moduleInstance as { destroy?: () => void } | null | undefined)?.destroy?.();
  });
  holder.remove();

  return { heard: heardAtDelete, closes, left, undone };
};

describe('blocks deleted together through the API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('tells the host the same, in the same order, as deleting them one by one, and is one undo step', async () => {
    const oneByOne = await play(({ moduleInstances: { API, BlockManager } }) => {
      const { blocks } = API.methods;

      return Promise.all([...GONE].reverse().map((id) => {
        const block = BlockManager.getBlockById(id);

        return blocks.delete(block === undefined ? -1 : BlockManager.getBlockIndex(block), false);
      }));
    });
    const together = await play(({ moduleInstances: { API } }) => API.methods.blocks.delete(3, false, { together: GONE }));

    expect(oneByOne.heard.filter(({ type }) => type === 'block-removed').map(({ id }) => id)).toEqual(['child', 'parent', 'a']);
    expect(together.heard).toEqual(oneByOne.heard);
    expect(together.left).toEqual(oneByOne.left);
    expect(together.undone).toEqual(BLOCKS.map(({ id }) => id));
    expect(together.closes).toBe(1);
  });

  it('writes nothing once the editor closes', async () => {
    const removed = await play(async ({ moduleInstances: { API, BlockManager, YjsManager } }) => {
      const write = vi.spyOn(YjsManager, 'removeBlocks');

      vi.spyOn(BlockManager, 'isDestroyed', 'get').mockReturnValue(true);
      await API.methods.blocks.delete(3, false, { together: GONE });
      expect(write).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    });

    expect(removed.left).toEqual(BLOCKS.map(({ id }) => id));
  });
});
