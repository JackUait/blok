import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_API, type UseBlocksApi } from '@bloklabs/core/adapters';
import type { Blok } from '@/types';
import { solid } from '../src/solid-runtime';
import { useBlocks } from '../src/useBlocks';
import { el } from './fixtures/element';
import { cleanup, hostEffect, renderComponent, renderView, settle } from './fixtures/harness';

interface Row {
  id: string;
  name: string;
  parentId: string | null;
}

interface ProbeProps {
  editor: Blok | null;
  within: string | null;
  onEvaluate: () => void;
  onApi: (blocks: UseBlocksApi) => void;
}

const BlocksProbe = (props: ProbeProps): unknown => {
  const blocks = useBlocks(() => props.editor, { within: () => props.within });

  solid.untrack(() => props.onApi(blocks));

  return el('p', {}, () => () => {
    solid.untrack(() => props.onEvaluate());

    return blocks.getChildren('card').map((block) => block.id).join();
  });
};

const show = (props: Partial<ProbeProps>) => {
  const seen: { blocks: UseBlocksApi } = { blocks: EMPTY_API };
  const view = renderComponent(BlocksProbe, {
    editor: null,
    within: null,
    onEvaluate: () => undefined,
    onApi: (blocks) => {
      seen.blocks = blocks;
    },
    ...props,
  });

  return { ...view, blocks: seen.blocks };
};

const makeEditor = () => {
  const rows: Row[] = [
    { id: 'card', name: 'card', parentId: null },
    { id: 'step', name: 'paragraph', parentId: 'card' },
    { id: 'other', name: 'paragraph', parentId: null },
    { id: 'other-child', name: 'paragraph', parentId: 'other' },
  ];
  const handlers = new Set<(payload?: unknown) => void>();
  const tell = (id: string): void => handlers.forEach((handler) => handler({ event: { detail: { target: { id } } } }));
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
      setBlockParent: vi.fn(),
    },
    on: vi.fn((_event: string, handler: (payload?: unknown) => void) => void handlers.add(handler)),
    off: vi.fn((_event: string, handler: (payload?: unknown) => void) => void handlers.delete(handler)),
  };

  return {
    rows,
    handlers,
    fake,
    editor: fake as unknown as Blok,
    tell,
    emit: (id: string): void => {
      tell(id);
      solid.settle();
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
    const { blocks } = show({});
    const fn = vi.fn();

    expect(blocks.getById('step')).toBeNull();
    expect(blocks.getChildren(null)).toEqual([]);
    blocks.transact(fn);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('exposes every method of the shared API', () => {
    expect(Object.keys(show({}).blocks).sort()).toEqual(Object.keys(EMPTY_API).sort());
  });

  it('draws again on a change', () => {
    const { rows, editor, emit } = makeEditor();
    const { target } = show({ editor });

    expect(target.textContent).toBe('step');
    rows.push({ id: 'step2', name: 'paragraph', parentId: 'card' });
    emit('step2');
    expect(target.textContent).toBe('step,step2');
  });

  it('moves its subscription to a new editor', () => {
    const [one, two] = [makeEditor(), makeEditor()];
    const view = show({ editor: one.editor });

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
    const view = show({ editor, within: 'card', onEvaluate });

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

  it('leaves nothing for an effect that writes blocks to follow', async () => {
    const { editor, tell } = makeEditor();
    const view = show({ editor, within: 'card' });
    const write = vi.fn(() => tell('step'));

    renderView(() => {
      hostEffect(() => 1, write);

      return null;
    });
    await settle();
    view.set({ within: 'other' });
    await settle();
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('sees a block that a child adds in its first effect', async () => {
    const { rows, editor, tell } = makeEditor();
    const { target } = renderView(() => {
      const blocks = useBlocks(() => editor);

      return [
        el('p', {}, () => () => blocks.getChildren('card').map((block) => block.id).join()),
        solid.component(() => {
          hostEffect(() => 1, () => {
            rows.push({ id: 'seed', name: 'paragraph', parentId: 'card' });
            tell('seed');
          });

          return null;
        }, {}),
      ];
    });

    await settle();
    expect(target.textContent).toBe('step,seed');
  });

  it('may be called from an effect of the host without a warning', async () => {
    const { editor } = makeEditor();
    const { blocks } = show({ editor });
    const counts: number[] = [];

    renderView(() => {
      hostEffect(() => 1, () => blocks.transact(() => counts.push(blocks.getBlocksCount())));

      return null;
    });
    await settle();
    expect(counts).toEqual([4]);
  });

  it('unmounts after the editor was destroyed', async () => {
    const { editor, fake } = makeEditor();
    const view = show({ editor });

    Reflect.deleteProperty(fake, 'off');
    expect(() => view.destroy()).not.toThrow();
    await settle();
  });
});
