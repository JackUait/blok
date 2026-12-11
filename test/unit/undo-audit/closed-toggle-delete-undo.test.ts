import { afterEach, beforeEach, describe, it, vi } from 'vitest';

import { bootExact, expectExactUndo, P, type Booted } from './helpers/exactness';

describe('undo of an API delete of a closed toggle', () => {
  let booted: Booted | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = null;
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('brings the toggle back closed, with its child still hidden', async () => {
    booted = await bootExact([
      { id: 'tg', type: 'toggle', data: { text: 'Title' }, content: ['k1'] },
      P('k1', 'kid', 'tg'),
      P('out', 'outside'),
    ]);
    const api = booted.editor.blocks as unknown as { delete: (i?: number) => void; getBlockIndex: (id: string) => number };

    await expectExactUndo(booted, () => {
      api.delete(api.getBlockIndex('tg'));
    });
  });
});
