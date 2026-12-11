import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { bootExact, P, settle, snapshot, type Booted } from './helpers/exactness';

type Saved = Array<{ id: string; parent?: string; content?: string[] }>;

/** A container that holds a child it may not have heals itself on load. That repair is not the user's edit. */
describe('a load-time eviction of a stray child leaves nothing to undo', () => {
  let booted: Booted | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = null;
    vi.restoreAllMocks();
  });

  const expectHealedWithoutStep = async (blocks: OutputBlockData[], containerId: string, kept: string[]): Promise<void> => {
    booted = await bootExact(blocks);
    await settle();
    await settle();
    const saved = (await snapshot(booted.editor, booted.root)).saved as Saved;

    expect(saved.find(bl => bl.id === 'rogue')?.parent).toBeUndefined();
    expect(saved.find(bl => bl.id === containerId)?.content).toEqual(kept);
    expect(booted.editor.history.canUndo(), 'the load-time eviction left an undo step').toBe(false);
  };

  it('a paragraph inside a tabs block', async () => {
    await expectHealedWithoutStep([
      { id: 'tb', type: 'tabs', data: {}, content: ['t1', 'rogue'] },
      { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tb', content: ['a1'] },
      P('a1', 'alpha body', 't1'),
      P('rogue', 'stray', 'tb'),
      P('out', 'outside'),
    ], 'tb', ['t1']);
  });

  it('a paragraph inside a column list', async () => {
    await expectHealedWithoutStep([
      { id: 'cl', type: 'column_list', data: {}, content: ['k1', 'k2', 'rogue'] },
      { id: 'k1', type: 'column', data: {}, parent: 'cl', content: ['l1'] },
      P('l1', 'left', 'k1'),
      { id: 'k2', type: 'column', data: {}, parent: 'cl', content: ['r1'] },
      P('r1', 'right', 'k2'),
      P('rogue', 'stray', 'cl'),
      P('out', 'outside'),
    ], 'cl', ['k1', 'k2']);
  });
});
