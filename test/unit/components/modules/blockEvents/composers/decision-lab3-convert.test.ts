// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../../../../src/components/block';
import { releasesChildrenOnConvert } from '../../../../../../src/shared/turn-into';
import type { AgentBatch, OutputBlockData, OutputData } from '../../../../../../types';
import { openJsonSession, openStoreSession } from '../../../../agent/harness';
import {
  bootExact,
  holderOf,
  P,
  settle,
  snapshot,
  type Booted,
} from '../../../../undo-audit/helpers/exactness';

/**
 * Neighbour lab 3, card 2 (user decision, 2026-12-12): a toggle heading turned
 * into a toggle list keeps its children inside, and the new toggle is open.
 * Turned into a plain heading or text, it still releases them.
 */

type Saved = OutputBlockData & { parent?: string; content?: string[] };

interface Modules {
  blockManager: {
    getBlockById: (id: string) => Block | undefined;
    convert: (block: Block, tool: string, data?: Record<string, unknown>) => Promise<Block>;
  };
  yjsManager: { stopCapturing: () => void };
}

const mods = (b: Booted): Modules => b.editor.module as unknown as Modules;

const live = (b: Booted, id: string): Block => {
  const block = mods(b).blockManager.getBlockById(id);

  if (block === undefined) {
    throw new Error(`no block ${id}`);
  }

  return block;
};

const openState = (root: HTMLElement, id: string): string | null =>
  holderOf(root, id).querySelector('[data-blok-toggle-open]')?.getAttribute('data-blok-toggle-open') ?? null;

const isHidden = (root: HTMLElement, id: string): boolean =>
  holderOf(root, id).closest('.hidden, [hidden]') !== null;

const find = (saved: unknown[], id: string): Saved | undefined => (saved as Saved[]).find(block => block.id === id);

const H = (id: string, content: string[]): OutputBlockData =>
  ({ id, type: 'header', data: { text: id, level: 2, isToggleable: true }, content });

const collapseByHand = async (b: Booted, id: string): Promise<void> => {
  live(b, id).call('expand');
  await settle();
  live(b, id).call('collapse');
  await settle();
  mods(b).yjsManager.stopCapturing();
};

describe('decision, neighbour lab 3 card 2: a toggle heading turned into a toggle list keeps its children', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('the shared rule keeps the children of a toggle heading that becomes a toggle list', () => {
    expect(releasesChildrenOnConvert({ type: 'header', isToggleHeading: true }, 'toggle')).toBe(false);
  });

  it('the shared rule still releases them when a toggle heading becomes text or a plain heading', () => {
    expect(releasesChildrenOnConvert({ type: 'header', isToggleHeading: true }, 'paragraph')).toBe(true);
    expect(releasesChildrenOnConvert({ type: 'header', isToggleHeading: true }, 'header', { isToggleable: false })).toBe(true);
  });

  it('a collapsed toggle heading turned into a toggle list keeps its children inside, opens, and undoes in one step', async () => {
    booted = await bootExact([H('h', ['k1', 'k2']), P('k1', 'one', 'h'), P('k2', 'two', 'h'), P('x', 'after')]);
    const b = booted;

    await collapseByHand(b, 'h');
    const before = await snapshot(b.editor, b.root);

    await mods(b).blockManager.convert(live(b, 'h'), 'toggle');
    await settle();
    mods(b).yjsManager.stopCapturing();
    const after = await snapshot(b.editor, b.root);

    expect(find(after.saved, 'h')?.content).toEqual(['k1', 'k2']);
    expect(find(after.saved, 'k1')?.parent).toBe('h');
    expect(find(after.saved, 'k2')?.parent).toBe('h');
    expect(find(after.saved, 'x')?.parent).toBeUndefined();
    expect(find(after.saved, 'h')?.type).toBe('toggle');
    expect(openState(b.root, 'h')).toBe('true');
    expect(isHidden(b.root, 'k1')).toBe(false);
    expect(isHidden(b.root, 'k2')).toBe(false);

    b.editor.history.undo();
    await settle();
    const undone = await snapshot(b.editor, b.root);

    expect(undone.saved, 'undo: saved').toEqual(before.saved);
    expect(undone.model, 'undo: model').toEqual(before.model);
  });

  it('a toggle heading turned into text still releases its children to its own level', async () => {
    booted = await bootExact([H('h', ['k']), P('k', 'kid', 'h'), P('x', 'after')]);
    const b = booted;

    await mods(b).blockManager.convert(live(b, 'h'), 'paragraph');
    await settle();
    const after = await snapshot(b.editor, b.root);

    expect(find(after.saved, 'k')?.parent).toBeUndefined();
    expect(find(after.saved, 'h')?.content ?? []).toEqual([]);
  });

  it('a toggle heading turned into a plain heading still releases its children to its own level', async () => {
    booted = await bootExact([H('h', ['k']), P('k', 'kid', 'h'), P('x', 'after')]);
    const b = booted;

    await mods(b).blockManager.convert(live(b, 'h'), 'header', { level: 2, isToggleable: false });
    await settle();
    const after = await snapshot(b.editor, b.root);

    expect(find(after.saved, 'k')?.parent).toBeUndefined();
    expect(find(after.saved, 'h')?.content ?? []).toEqual([]);
  });
});

describe('decision, neighbour lab 3 card 2: agent block.convert follows the same rule', () => {
  const seed: OutputData = {
    blocks: [
      { id: 'h', type: 'header', data: { text: 'H', level: 2, isToggleable: true }, content: ['k'] },
      { id: 'k', type: 'paragraph', data: { text: 'hi' }, parent: 'h' },
      { id: 'z', type: 'paragraph', data: { text: 'after' } },
    ],
  };
  const batch: AgentBatch = { commands: [{ name: 'block.convert', args: { id: 'h', type: 'toggle' } }] };

  it.each([
    ['json', openJsonSession],
    ['store', openStoreSession],
  ])('a toggle heading becoming a toggle list keeps its child in the %s engine', async (_name, open) => {
    const session = open(seed);

    try {
      const result = await session.execute(batch);

      expect(result.ok).toBe(true);
      const blocks = session.output().blocks as Saved[];

      expect(blocks.find(block => block.id === 'k')?.parent).toBe('h');
      expect(blocks.find(block => block.id === 'h')?.content).toEqual(['k']);
      expect(blocks.find(block => block.id === 'h')?.type).toBe('toggle');
    } finally {
      await session.close();
    }
  });
});
