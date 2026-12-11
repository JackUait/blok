import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bootExact, expectExactUndo, holderOf, P, settle, type Booted } from './helpers/exactness';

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

  it('leaves no caret in the hidden child', async () => {
    booted = await bootExact([
      { id: 'tg', type: 'toggle', data: { text: 'Title' }, content: ['k1'] },
      P('k1', 'kid', 'tg'),
      P('out', 'outside'),
    ]);
    const api = booted.editor.blocks as unknown as { delete: (i?: number) => void; getBlockIndex: (id: string) => number };

    api.delete(api.getBlockIndex('tg'));
    await settle();
    booted.editor.module.yjsManager.stopCapturing();
    booted.editor.history.undo();
    await settle();

    const anchor = document.getSelection()?.anchorNode ?? null;

    expect(holderOf(booted.root, 'k1').contains(anchor)).toBe(false);
  });
});
