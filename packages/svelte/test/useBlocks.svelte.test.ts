import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_API } from '@bloklabs/core/adapters';
import type { Blok } from '@/types';
import { BlocksProbe } from './fixtures/components.js';
import { cleanup, renderComponent } from './fixtures/harness.svelte.js';

interface Row {
  id: string;
  name: string;
  parentId: string | null;
}

const makeEditor = () => {
  const rows: Row[] = [
    { id: 'card', name: 'card', parentId: null },
    { id: 'step', name: 'paragraph', parentId: 'card' },
    { id: 'other', name: 'paragraph', parentId: null },
    { id: 'other-child', name: 'paragraph', parentId: 'other' },
  ];
  const handlers = new Set<(payload?: unknown) => void>();
  const setBlockParent = vi.fn();
  const fake = {
    blocks: {
      getBlocksCount: () => rows.length,
      getBlockByIndex: (index: number) => rows[index],
      getBlockIndex: (id: string) => {
        const index = rows.findIndex((row) => row.id === id);

        return index === -1 ? undefined : index;
      },
      getById: (id: string) => rows.find((row) => row.id === id) ?? null,
      transact: vi.fn((fn: () => void) => fn()),
      setBlockParent,
    },
    on: vi.fn((_event: string, handler: (payload?: unknown) => void) => void handlers.add(handler)),
    off: vi.fn((_event: string, handler: (payload?: unknown) => void) => void handlers.delete(handler)),
  };

  return {
    rows,
    handlers,
    fake,
    editor: fake as unknown as Blok,
    emit: (id: string): void => {
      handlers.forEach((handler) => handler({ event: { detail: { target: { id } } } }));
      flushSync();
    },
  };
};

beforeEach(() => vi.clearAllMocks());
afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
});

describe('useBlocks', () => {
  it('is the empty API before the editor is ready, and still runs a transaction', () => {
    const { app } = renderComponent(BlocksProbe, { editor: null });
    const fn = vi.fn();

    expect(app.blocks().getById('step')).toBeNull();
    expect(app.blocks().getChildren(null)).toEqual([]);
    app.blocks().transact(fn);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('exposes every method of the shared API', () => {
    const { app } = renderComponent(BlocksProbe, { editor: null });

    expect(Object.keys(app.blocks()).sort()).toEqual(Object.keys(EMPTY_API).sort());
  });

  it('draws again on a change', () => {
    const { rows, editor, emit } = makeEditor();
    const { target } = renderComponent(BlocksProbe, { editor });

    expect(target.textContent).toBe('step');
    rows.push({ id: 'step2', name: 'paragraph', parentId: 'card' });
    emit('step2');
    expect(target.textContent).toBe('step,step2');
  });

  it('moves its subscription to a new editor', () => {
    const [one, two] = [makeEditor(), makeEditor()];
    const view = renderComponent(BlocksProbe, { editor: one.editor });

    two.rows.splice(1, 1);
    view.set({ editor: two.editor });
    expect(view.target.textContent).toBe('');
    expect([one.handlers.size, two.handlers.size]).toEqual([0, 1]);
    view.set({ editor: null });
    expect(two.handlers.size).toBe(0);
  });

  it('skips changes outside `within`, and reads it on each change', () => {
    const onEvaluate = vi.fn();
    const { editor, emit, fake } = makeEditor();
    const view = renderComponent(BlocksProbe, { editor, within: 'card', onEvaluate });

    onEvaluate.mockClear();
    emit('other-child');
    expect(onEvaluate).not.toHaveBeenCalled();
    emit('step');
    expect(onEvaluate).toHaveBeenCalledTimes(1);
    view.set({ within: 'other' });
    onEvaluate.mockClear();
    emit('other-child');
    expect(onEvaluate).toHaveBeenCalledTimes(1);
    expect(fake.on).toHaveBeenCalledTimes(1);
  });

  it('leaves nothing for a $effect that writes blocks to follow', () => {
    const { editor, handlers } = makeEditor();
    const view = renderComponent(BlocksProbe, { editor, within: 'card' });
    const write = vi.fn(() => handlers.forEach((handler) => handler({ event: { detail: { target: { id: 'step' } } } })));
    const stop = $effect.root(() => {
      $effect(write);
    });

    flushSync();
    view.set({ within: 'other' });
    expect(write).toHaveBeenCalledTimes(1);
    stop();
  });

  it('unmounts after the editor was destroyed', async () => {
    const { editor, fake } = makeEditor();
    const view = renderComponent(BlocksProbe, { editor });

    Reflect.deleteProperty(fake, 'off');
    await expect(view.destroy()).resolves.toBeUndefined();
  });
});
