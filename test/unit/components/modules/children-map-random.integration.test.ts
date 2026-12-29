import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Core } from '../../../../src/components/core';
import { DocumentStore } from '../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../src/components/modules/yjs/serializer';
import { childListIn, childrenIn } from '../../../../src/components/utils/block-structure';
import { Paragraph } from '../../../../src/tools/paragraph';
import { ToggleItem } from '../../../../src/tools/toggle';

const SLOW = 120_000;

const settle = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
  }
};

const cores: Core[] = [];

const boot = async (): Promise<Core> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);

  const core = new Core({
    holder,
    tools: { paragraph: { class: Paragraph }, toggle: { class: ToggleItem } },
    data: {
      blocks: Array.from({ length: 60 }, (_, at) => (at % 6 === 0
        ? { id: `t${at}`, type: 'toggle', data: { text: `Toggle ${at}`, isOpen: true }, content: [ `p${at + 1}`, `p${at + 2}` ] }
        : { id: `p${at}`, type: 'paragraph', data: { text: `Line ${at}` }, ...(at % 6 < 3 ? { parent: `t${at - (at % 6)}` } : {}) })),
    },
  });

  await core.isReady;
  cores.push(core);

  return core;
};

/** Every parent with a wrong list. */
const wrongLists = (core: Core): string[] => {
  const { blocks } = core.moduleInstances.BlockManager;

  return [ null, ...blocks.map(({ id }) => id) ].filter((parentId) => {
    const real = blocks.filter((block) => block.parentId === parentId);
    const known = childrenIn(blocks, parentId);

    return known.length !== real.length || real.some((block, at) => known[at] !== block);
  }).map(String);
};

describe('the children of every block', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cores.splice(0).forEach((core) => {
      Object.values(core.moduleInstances).forEach((instance) => (instance as { markDestroyed?: () => void } | undefined)?.markDestroyed?.());
      Object.values(core.moduleInstances).forEach((instance) => (instance as { destroy?: () => void } | undefined)?.destroy?.());
    });
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it.each([ 1, 2, 3, 4 ])('are the ones a walk finds after edits, moves, undo, redo and a peer (seed %i)', { timeout: SLOW }, async (seed) => {
    const state = { value: seed * 7919 };
    const random = (below: number): number => {
      state.value = (state.value * 16807) % 2147483647;

      return state.value % below;
    };
    const core = await boot();
    const { BlockManager, YjsManager, API } = core.moduleInstances;
    const api = API.methods.blocks;
    const done: string[] = [];
    const pick = (): string => BlockManager.blocks[random(BlockManager.blocks.length)].id;
    const parentFor = (id: string): string | null => {
      const toggles = BlockManager.blocks.filter((block) => block.name === 'toggle' && block.id !== id && BlockManager.getBlockById(block.id)?.parentId !== id);

      return random(2) === 0 || toggles.length === 0 ? null : toggles[random(toggles.length)].id;
    };
    const peerChange = (): void => {
      const peer = new DocumentStore(new YBlockSerializer());

      peer.applyRemoteUpdate(YjsManager.encodeStateAsUpdate());
      const before = peer.getStateVector();

      if (random(2) === 0) {
        peer.addBlockAt({ id: `peer${done.length}`, type: 'paragraph', data: { text: 'from a peer' } }, { parentId: null, afterId: pick() });
      } else {
        peer.removeBlock(pick());
      }
      YjsManager.applyRemoteUpdate(peer.encodeStateAsUpdate(before));
    };
    const actions: Array<[string, () => unknown]> = [
      [ 'insert', () => api.insert('paragraph', { text: 'new' }, undefined, random(BlockManager.blocks.length + 1)) ],
      [ 'delete', () => api.delete(random(BlockManager.blocks.length)) ],
      [ 'move', () => api.move(random(BlockManager.blocks.length), random(BlockManager.blocks.length)) ],
      [ 'parent', () => {
        const id = pick();

        return api.setBlockParent(id, parentFor(id));
      } ],
      [ 'undo', () => YjsManager.undo() ],
      [ 'undo', () => YjsManager.undo() ],
      [ 'redo', () => YjsManager.redo() ],
      [ 'peer', peerChange ],
    ];

    expect(wrongLists(core)).toEqual([]);

    for (let round = 0; round < 80; round++) {
      const [ name, act ] = actions[random(actions.length)];

      YjsManager.stopCapturing();
      await act();
      done.push(name);
      expect({ done: done.slice(-6), wrong: wrongLists(core) }).toEqual({ done: done.slice(-6), wrong: [] });
      await settle();
      expect({ done: done.slice(-6), wrong: wrongLists(core) }).toEqual({ done: done.slice(-6), wrong: [] });
    }

    // Kept lists answered, not the walk that a store without reports falls back to.
    expect(childListIn(BlockManager.blocks, null)).not.toBeNull();
    expect(new Set(done).size).toBe(7);
  });

  it.each([
    [ 'the page', null ],
    [ 'a toggle', 't0' ],
  ])('hands out a copy: a caller that moves blocks on its way sees every child of %s once', async (_, parentId) => {
    const core = await boot();
    const { BlockManager, API } = core.moduleInstances;
    const api = API.methods.blocks;
    const ask = (): string[] => (parentId === null ? BlockManager.topLevelBlocks : api.getChildren(parentId)).map(({ id }) => id);
    const before = ask();
    const seen: string[] = [];
    const children = parentId === null ? BlockManager.topLevelBlocks : api.getChildren(parentId);

    for (const child of children) {
      seen.push(child.id);
      if (child.id !== 't0') {
        api.setBlockParent(child.id, parentId === null ? 't0' : null);
      }
      api.move(BlockManager.blocks.length - 1, api.getBlockIndex(child.id) ?? 0);
      // Asking again puts the changes in place in the kept list.
      ask();
    }

    expect(seen).toEqual(before);
    expect(ask()).not.toEqual(before);
  });
});
