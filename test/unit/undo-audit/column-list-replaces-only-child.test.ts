import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, P, type Booted } from './helpers/exactness';

const CONTAINERS: Record<string, OutputBlockData[]> = {
  toggle: [{ id: 'box', type: 'toggle', data: { text: 'Outer', isOpen: true }, content: ['e'] }],
  callout: [{ id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['e'] }],
  tab: [
    { id: 'tset', type: 'tabs', data: {}, content: ['box'] },
    { id: 'box', type: 'tab', data: { title: 'Outer A' }, parent: 'tset', content: ['e'] },
  ],
};

type Api = Record<string, (...args: unknown[]) => unknown>;

/**
 * The slash menu replaces an empty paragraph with a new column list, inside a
 * transact. Undo must bring the paragraph back in its container in one step.
 */
describe('undo of a column list that replaced the only child of a container', () => {
  let booted: Booted | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = null;
    vi.restoreAllMocks();
  });

  for (const [ctx, container] of Object.entries(CONTAINERS)) {
    it(`keeps the ${ctx} and puts the paragraph back`, async () => {
      booted = await bootExact([...container, P('e', '', 'box'), P('out', 'outside')]);
      const api = booted.editor.blocks as unknown as Api;
      const { after } = await expectExactUndo(booted, () => {
        api.transact(() => {
          api.insert('column_list', undefined, undefined, api.getBlockIndex('e'), undefined, true, undefined, undefined, 'user');
        });
      });

      expect((after.saved as Array<{ type: string }>).filter(bl => bl.type === 'column')).toHaveLength(2);
    });
  }
});
