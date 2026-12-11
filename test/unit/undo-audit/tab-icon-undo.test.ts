import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, P, type Booted } from './helpers/exactness';

const TABS = (icon?: string): OutputBlockData[] => [
  { id: 'tb', type: 'tabs', data: {}, content: ['t1', 't2'] },
  { id: 't1', type: 'tab', data: { title: 'Alpha', ...(icon === undefined ? {} : { icon }) }, parent: 'tb', content: ['a1'] },
  P('a1', 'alpha body', 't1'),
  { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tb', content: ['b1'] },
  P('b1', 'beta body', 't2'),
  P('out', 'outside'),
];

type Saved = Array<{ id: string; data: Record<string, unknown> }>;
const iconOf = (snap: { saved: unknown[] }): unknown => (snap.saved as Saved).find(bl => bl.id === 't1')?.data.icon;

describe('undo of a tab icon written by blocks.update', () => {
  let booted: Booted | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = null;
    vi.restoreAllMocks();
  });

  it('undo takes a new icon off the tab', async () => {
    booted = await bootExact(TABS());
    const editor = booted.editor;
    const { after } = await expectExactUndo(booted, async () => {
      await (editor.blocks as unknown as { update: (id: string, data: Record<string, unknown>) => Promise<unknown> }).update('t1', { icon: '🔥' });
    });

    expect(iconOf(after)).toBe('🔥');
  });

  it('redo takes a cleared icon off the tab again', async () => {
    booted = await bootExact(TABS('🔥'));
    const editor = booted.editor;
    const { after } = await expectExactUndo(booted, async () => {
      await (editor.blocks as unknown as { update: (id: string, data: Record<string, unknown>) => Promise<unknown> }).update('t1', { icon: '' });
    });

    expect(iconOf(after)).toBeUndefined();
  });
});
