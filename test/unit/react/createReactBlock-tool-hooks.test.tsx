/**
 * The core tool hooks a React block may implement in its spec. Core asks the
 * tool whether some of them exist, so a block without one must not have it.
 */
import { act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBlockPortalRegistry, BLOK_PORTAL_REGISTRY_CONFIG_KEY } from '../../../packages/react/src/block-portal-registry';
import { createReactBlock, type CreateReactBlockSpec } from '../../../packages/react/src/createReactBlock';
import { BlockToolAdapter } from '../../../src/components/tools/block';
import type { API, BlockAPI } from '@/types';
import type { BlockOrigin, BlockToolConstructorOptions, MoveEvent, PasteEvent } from '@/types/tools';

type Data = { text: string };
type Spec = CreateReactBlockSpec<Data, { max: number }>;

const block = { id: 'b1', dispatchChange: vi.fn() } as unknown as BlockAPI;
const api = { blocks: { isPointerDragActive: false } } as unknown as API;

const createTool = (hooks: Partial<Spec>, options: Partial<BlockToolConstructorOptions> = {}): InstanceType<ReturnType<typeof createReactBlock<Data, { max: number }>>> => {
  const Tool = createReactBlock<Data, { max: number }>({
    type: 'note',
    propSchema: { text: { default: '' } },
    component: ({ data }) => <p>{data.text}</p>,
    ...hooks,
  });

  return new Tool({ data: { text: 'one' }, block, api, readOnly: false, config: { max: 3 }, ...options });
};

const key = new KeyboardEvent('keydown', { key: 'Escape' });
const paste = new CustomEvent('tag', { detail: { data: document.createElement('hr') } }) as PasteEvent;
const hovered = document.createElement('div');

const HOOKS = [
  { name: 'onPaste', args: [paste], answer: undefined },
  { name: 'merge', args: [{ text: 'two' }], answer: undefined },
  { name: 'validate', args: [{ text: '' }], answer: false },
  { name: 'renderSettings', args: [], answer: { title: 'Item' } },
  { name: 'getContentOffset', args: [hovered], answer: { left: 4 } },
  { name: 'onNavigationEscape', args: [key], answer: true },
  { name: 'pageHeaderActions', args: [], answer: [] },
  { name: 'confirmDelete', args: [['b1']], answer: false },
  { name: 'contentBlockIds', args: [], answer: ['r1'] },
  { name: 'isLocked', args: [], answer: true },
] as const;

afterEach(() => {
  vi.clearAllMocks();
});

describe('block tool hooks in a createReactBlock spec', () => {
  it.each(HOOKS)('$name gets the tool context first, then what core passed, and its answer goes back', ({ name, args, answer }) => {
    const hook = vi.fn(() => answer);
    const tool = createTool({ [name]: hook });
    const method: unknown = Reflect.get(tool, name);

    if (typeof method !== 'function') {
      throw new Error(`${name} is not on the tool`);
    }

    expect(Reflect.apply(method, tool, [...args])).toEqual(answer);
    expect(hook).toHaveBeenCalledWith(
      expect.objectContaining({ block, api, data: { text: 'one' }, readOnly: false, config: { max: 3 } }),
      ...args
    );
  });

  it.each(HOOKS)('$name is absent when the spec leaves it out', ({ name }) => {
    expect(name in createTool({})).toBe(false);
  });

  it('merge commits through the context, and save returns the merged data', () => {
    const tool = createTool({
      merge: ({ data, commit }, incoming) => {
        commit({ text: `${data.text} ${incoming.text}` });
      },
    });

    tool.merge?.({ text: 'two' });

    expect(tool.save()).toEqual({ text: 'one two' });
  });

  it('sees data and read-only as they are now, not as constructed', async () => {
    const isLocked = vi.fn(() => false);
    const tool = createTool({ isLocked });

    await act(async () => {
      await tool.setData({ text: 'later' });
    });
    act(() => tool.setReadOnly(true));
    tool.isLocked?.();

    expect(isLocked).toHaveBeenCalledWith(expect.objectContaining({ data: { text: 'later' }, readOnly: true }));
  });

  it('sees the latest pushed config', () => {
    const registry = createBlockPortalRegistry();
    const isLocked = vi.fn(() => false);
    const tool = createTool({ isLocked }, { config: { max: 3, [BLOK_PORTAL_REGISTRY_CONFIG_KEY]: registry, __blokToolName: 'note' } });

    tool.render();
    registry.setToolConfig('note', { max: 9 });
    tool.isLocked?.();

    expect(isLocked).toHaveBeenCalledWith(expect.objectContaining({ config: { max: 9 } }));
  });

  it('lets core register the paste tags of a block with onPaste', () => {
    const adapterFor = (hooks: Partial<Spec>): BlockToolAdapter => new BlockToolAdapter({
      name: 'note',
      constructable: createReactBlock<Data, { max: number }>({ type: 'note', propSchema: {}, component: () => null, statics: { pasteConfig: { tags: ['HR'] } }, ...hooks }),
      config: {},
      api,
      isDefault: false,
      isInternal: false,
      defaultPlaceholder: false,
    });

    expect(adapterFor({ onPaste: () => undefined }).hasOnPasteHandler).toBe(true);
    expect(adapterFor({}).hasOnPasteHandler).toBe(false);
  });

  it('onMoved gets the move event', () => {
    const onMoved = vi.fn();
    const event: MoveEvent = { fromIndex: 0, toIndex: 2, isGroupMove: true };

    createTool({ onMoved }).moved(event);

    expect(onMoved).toHaveBeenCalledWith(block, event);
  });
});

describe('replaySource in the mounted context', () => {
  it.each<[BlockOrigin, 'history' | 'remote' | undefined]>([
    ['replay', 'history'],
    ['replay', 'remote'],
    ['user', undefined],
  ])('for origin %s is %s', async (origin, replaySource) => {
    const { render } = await import('@testing-library/react');
    const { BlockPortalHost } = await import('../../../packages/react/src/BlockPortalHost');
    const registry = createBlockPortalRegistry();
    const onMounted = vi.fn();
    const tool = createTool({ onMounted }, {
      origin,
      ...(replaySource === undefined ? {} : { replaySource }),
      config: { [BLOK_PORTAL_REGISTRY_CONFIG_KEY]: registry },
    });

    tool.render();
    render(<BlockPortalHost registry={registry} />);

    expect(onMounted).toHaveBeenCalledWith(block, { origin, api, replaySource });
  });
});
