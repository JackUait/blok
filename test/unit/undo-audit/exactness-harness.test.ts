import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bootExact, expectExactUndo, holderOf, P, type Booted } from './helpers/exactness';

/**
 * The exactness harness must go green on a correct undo and red on each kind of
 * leftover it exists to catch. A harness that cannot fail proves nothing.
 */
describe('undo exactness harness', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  const updateText = (b: Booted, id: string, text: string) => async (): Promise<void> => {
    await (b.editor.blocks as unknown as { update: (id: string, d: unknown) => Promise<unknown> }).update(id, { text });
  };

  it('passes when undo and redo of an API update are exact', async () => {
    booted = await bootExact([P('a', 'one'), P('b', 'two')]);
    await expectExactUndo(booted, updateText(booted, 'a', 'changed'));
  });

  it('fails when a data key is left behind in the model and the saved output', async () => {
    booted = await bootExact([P('a', 'one'), P('b', 'two')]);
    const b = booted;

    await expect(expectExactUndo(b, updateText(b, 'a', 'changed'), {
      afterUndo: async () => {
        await (b.editor.blocks as unknown as { update: (id: string, d: unknown) => Promise<unknown> })
          .update('b', { text: 'two', stray: 'left over' });
      },
    })).rejects.toThrow(/saved|model/);
  });

  it('fails when only the DOM is left wrong', async () => {
    booted = await bootExact([P('a', 'one'), P('b', 'two')]);
    const b = booted;

    await expect(expectExactUndo(b, updateText(b, 'a', 'changed'), {
      afterUndo: () => {
        holderOf(b.root, 'b').setAttribute('data-blok-depth', '3');
      },
    })).rejects.toThrow(/dom/);
  });

  it('fails when a block still shows the undone text', async () => {
    booted = await bootExact([P('a', 'one'), P('b', 'two')]);
    const b = booted;

    await expect(expectExactUndo(b, updateText(b, 'a', 'changed'), {
      afterUndo: () => {
        const content = holderOf(b.root, 'b').querySelector('[data-blok-element-content]');
        const stale = document.createElement('span');

        // Outside the editable, so save() and the model never see it.
        stale.setAttribute('data-blok-mutation-free', 'true');
        stale.textContent = 'stale';
        content?.appendChild(stale);
      },
    })).rejects.toThrow(/undo: dom/);
  });

  it('fails when only the Yjs model is left wrong', async () => {
    booted = await bootExact([P('a', 'one'), P('b', 'two')]);
    const b = booted;

    await expect(expectExactUndo(b, updateText(b, 'a', 'changed'), {
      afterUndo: () => {
        const yjs = b.editor.module.yjsManager;

        yjs.transactWithoutCapture(() => {
          yjs.getBlockById('b')?.set('type', 'header');
        });
      },
    })).rejects.toThrow(/model/);
  });

  it('fails when the action changed nothing', async () => {
    booted = await bootExact([P('a', 'one')]);
    await expect(expectExactUndo(booted, () => undefined)).rejects.toThrow(/changed nothing/);
  });
});
