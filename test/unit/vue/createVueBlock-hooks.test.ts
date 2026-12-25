import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, nextTick } from 'vue';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { BlockPortalHost } from '../../../packages/vue/src/BlockPortalHost';
import { createVueBlock, type CreateVueBlockSpec } from '../../../packages/vue/src/createVueBlock';
import {
  BLOK_PORTAL_REGISTRY_CONFIG_KEY,
  createBlockPortalRegistry,
} from '../../../packages/vue/src/block-portal-registry';
import type { API, BlockAPI } from '@/types';
import type { BlockToolConstructorOptions, MoveEvent } from '@/types/tools';

interface NoteData {
  text: string;
}

const HOOKS = [
  'onPaste',
  'merge',
  'validate',
  'renderSettings',
  'getContentOffset',
  'onNavigationEscape',
  'pageHeaderActions',
  'confirmDelete',
  'contentBlockIds',
  'isLocked',
] as const;

const block = { id: 'b1', dispatchChange: vi.fn() } as unknown as BlockAPI;
const api = {} as API;

const defineNote = (extra: Partial<CreateVueBlockSpec<NoteData>> = {}): ReturnType<typeof createVueBlock<NoteData>> =>
  createVueBlock<NoteData>({
    type: 'note',
    propSchema: { text: { default: '' } },
    setup: ({ data }) => () => h('p', { 'data-testid': 'edit' }, data.value.text),
    ...extra,
  });

const build = (
  Tool: ReturnType<typeof defineNote>,
  options: Partial<BlockToolConstructorOptions<NoteData>> = {}
): { tool: InstanceType<ReturnType<typeof defineNote>>; host: HTMLElement } => {
  const registry = createBlockPortalRegistry();

  mount(BlockPortalHost, { props: { registry } });

  const tool = new Tool({
    data: { text: 'one' },
    block,
    api,
    readOnly: false,
    ...options,
    config: { ...options.config, [BLOK_PORTAL_REGISTRY_CONFIG_KEY]: registry },
  } as BlockToolConstructorOptions<NoteData>);
  const host = tool.render();

  document.body.appendChild(host);

  return { tool, host };
};

const call = (tool: InstanceType<ReturnType<typeof defineNote>>, name: string, ...args: unknown[]): unknown => {
  const method: unknown = Reflect.get(tool, name);

  if (typeof method !== 'function') {
    throw new Error(`no ${name} on the tool`);
  }

  return Reflect.apply(method, tool, args);
};

enableAutoUnmount(afterEach);

describe('block tool hooks of createVueBlock', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it.each(HOOKS)('calls %s with the block context and what core passes', async (name) => {
    const hook = vi.fn().mockReturnValue('answer');
    const { tool } = build(defineNote({ [name]: hook }), { config: { size: 3 } });
    const args = [{ first: true }, 'second'];
    const result = await call(tool, name, ...args);

    expect(hook).toHaveBeenCalledTimes(1);
    const [context, ...rest] = hook.mock.calls[0] as [Record<string, unknown>, ...unknown[]];

    expect(rest).toEqual(args);
    expect(context).toMatchObject({ data: { text: 'one' }, readOnly: false, config: { size: 3 } });
    expect(context.block).toBe(block);
    expect(context.api).toBe(api);
    expect(typeof context.commit).toBe('function');
    // `merge` answers nothing: it only tells core when Vue has drawn.
    expect(result).toBe(name === 'merge' ? undefined : 'answer');
  });

  it.each(HOOKS)('has no %s when the spec has none', (name) => {
    expect(name in defineNote().prototype).toBe(false);
  });

  it('shows the joined text by the time merge resolves', async () => {
    const { tool, host } = build(defineNote({
      merge: ({ data, commit }, joined) => commit({ text: `${data.text}${joined.text ?? ''}` }),
    }));

    await nextTick();
    await call(tool, 'merge', { text: ' two' });

    expect(host.textContent).toBe('one two');
  });

  it('opens the block editor on Cmd+Enter through onNavigationEnter, but never in read-only', () => {
    const onNavigationEnter = vi.fn(() => true);
    const { tool } = build(defineNote({ onNavigationEnter }));
    const event = new KeyboardEvent('keydown', { key: 'Enter', metaKey: true });

    expect(call(tool, 'onNavigationActivate', event)).toBe(true);
    call(tool, 'setReadOnly', true);
    expect(call(tool, 'onNavigationActivate', event)).toBe(false);
    expect(onNavigationEnter).toHaveBeenCalledTimes(1);
  });

  it('keeps an own onNavigationActivate working in read-only', () => {
    const { tool } = build(defineNote({ onNavigationActivate: () => true }), { readOnly: true });

    expect(call(tool, 'onNavigationActivate', new KeyboardEvent('keydown'))).toBe(true);
  });

  // Core never destroys a probe, so a component in it would live forever.
  it('mounts no component for a probe, and still answers with its data', async () => {
    const setup = vi.fn(() => () => h('p'));
    const onMounted = vi.fn();
    const { tool, host } = build(defineNote({ setup, onMounted }), { origin: 'probe' });

    await nextTick();

    expect(setup).not.toHaveBeenCalled();
    expect(onMounted).not.toHaveBeenCalled();
    expect(host).toBeInstanceOf(HTMLElement);
    expect(tool.save()).toEqual({ text: 'one' });
  });

  it('gives onMoved the move event', () => {
    const onMoved = vi.fn();
    const { tool } = build(defineNote({ onMoved }));
    const event = { fromIndex: 0, toIndex: 2, isGroupMove: true } as unknown as MoveEvent;

    call(tool, 'moved', event);

    expect(onMoved).toHaveBeenCalledWith(block, event);
  });

  it('tells onMounted whether a replay is an undo or a peer change', async () => {
    const onMounted = vi.fn();
    const Note = defineNote({ onMounted });

    call(build(Note, { origin: 'replay', replaySource: 'remote' }).tool, 'rendered');
    call(build(Note, { origin: 'user' }).tool, 'rendered');
    await vi.waitFor(() => expect(onMounted).toHaveBeenCalledTimes(2));

    const contexts = onMounted.mock.calls.map(([, context]) => context as Record<string, unknown>);

    expect(contexts[0]).toMatchObject({ origin: 'replay', replaySource: 'remote' });
    expect('replaySource' in contexts[1]).toBe(false);
  });

  it('gives render the tool config without the adapter keys', async () => {
    const seen: unknown[] = [];
    const Note = defineNote({
      setup: ({ config }) => () => {
        seen.push(config.value);

        return null;
      },
    });

    build(Note, { config: { size: 3 } });
    await nextTick();

    expect(seen).toEqual([{ size: 3 }]);
  });
});

describe('viewSetup of createVueBlock', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('draws the block while read-only, and setup draws it again after', async () => {
    const viewSetup = vi.fn(({ data }: { data: { value: NoteData } }) => () =>
      h('p', { 'data-testid': 'view' }, `view ${data.value.text}`));
    const { tool, host } = build(defineNote({ viewSetup }), { readOnly: true });

    await nextTick();
    expect(host.querySelector('[data-testid="view"]')?.textContent).toBe('view one');
    expect(host.querySelector('[data-testid="edit"]')).toBeNull();
    expect(Object.keys(viewSetup.mock.calls[0][0])).not.toEqual(expect.arrayContaining(['commit']));
    expect(Object.keys(viewSetup.mock.calls[0][0])).not.toEqual(expect.arrayContaining(['readOnly']));

    call(tool, 'setReadOnly', false);
    await nextTick();
    expect(host.querySelector('[data-testid="view"]')).toBeNull();
    expect(host.querySelector('[data-testid="edit"]')?.textContent).toBe('one');
  });

  it.each([true, false])('draws again once the data that broke the setup is fixed (read-only: %s)', async (readOnly) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const draw = ({ data }: { data: { value: Readonly<NoteData> } }): (() => ReturnType<typeof h>) => {
      if (data.value.text === 'bad') {
        throw new Error('bad data');
      }

      return () => h('p', data.value.text);
    };
    const { tool, host } = build(defineNote({ setup: draw, viewSetup: draw }), { data: { text: 'bad' }, readOnly });

    await nextTick();
    await call(tool, 'setData', { text: 'good' });

    expect(host.textContent).toBe('good');
  });
});
