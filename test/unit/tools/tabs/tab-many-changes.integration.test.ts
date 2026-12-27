/**
 * An empty tab shows a hint, and a tab hears of every change on the page. Many
 * changes in one go must not make each tab read its children once per change.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../../types';
import { BlocksAPI } from '../../../../src/components/modules/api/blocks';
import { bootExact, P, settle, type Booted } from '../../undo-audit/helpers/exactness';

const tabs: OutputBlockData[] = [
  { id: 'tabs', type: 'tabs', data: {}, content: ['full', 'empty'] },
  { id: 'full', type: 'tab', data: { title: 'Full' }, parent: 'tabs', content: ['t'] },
  P('t', 't', 'full'),
  { id: 'empty', type: 'tab', data: { title: 'Empty' }, parent: 'tabs', content: [] },
];

const state: { booted: Booted | null } = { booted: null };

const hintShown = ({ root }: Booted, id: string): boolean =>
  root.querySelector(`[data-blok-id="${id}"] [data-blok-tab-empty]`)?.classList.contains('hidden') === false;

const boot = async (blocks: OutputBlockData[]): Promise<Booted> => {
  await state.booted?.destroy();
  state.booted = await bootExact(blocks);

  return state.booted;
};

describe('a tab while many blocks change', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await state.booted?.destroy();
    state.booted = null;
  });

  const readsOfTabs = async (count: number): Promise<number> => {
    const { editor } = await boot([
      ...tabs,
      { id: 'h', type: 'header', data: { text: 'h', level: 1 } },
      ...Array.from({ length: count }, (_, at) => P(`p${at}`, 'text')),
    ]);
    const read = vi.spyOn(BlocksAPI.prototype, 'getChildren');

    await (editor.blocks as unknown as { convert: (id: string, type: string, data: Record<string, unknown>) => Promise<unknown> })
      .convert('h', 'header', { level: 1, isToggleable: true });
    await settle();
    expect(editor.module.blockManager.getBlockById('h')?.contentIds).toHaveLength(count);
    const reads = read.mock.calls.filter(([id]) => id === 'full' || id === 'empty').length;

    read.mockRestore();

    return reads;
  };

  it('reads its children as often for 80 moved blocks as for 20', async () => {
    const few = await readsOfTabs(20);

    expect(few).toBeGreaterThan(0);
    expect(await readsOfTabs(80)).toBe(few);
  });

  it('shows and hides the hint at once, and right after many changes in one go', async () => {
    const booted = await boot([...tabs, P('a', 'a'), P('b', 'b')]);
    const api = booted.editor.blocks as unknown as { setBlockParent: (id: string, parent: string | null) => void };

    expect([hintShown(booted, 'full'), hintShown(booted, 'empty')]).toEqual([false, true]);

    api.setBlockParent('a', 'empty');
    expect(hintShown(booted, 'empty')).toBe(false);
    api.setBlockParent('b', 'empty');
    api.setBlockParent('a', null);
    api.setBlockParent('b', null);
    api.setBlockParent('t', null);
    await Promise.resolve();

    expect([hintShown(booted, 'full'), hintShown(booted, 'empty')]).toEqual([true, true]);
  });
});
