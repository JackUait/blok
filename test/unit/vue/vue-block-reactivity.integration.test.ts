import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, ref } from 'vue';
import { enableAutoUnmount, mount, type VueWrapper } from '@vue/test-utils';
import { BlokEditor, createVueBlock } from '../../../packages/vue/src';
import type { ChildAttributesFn } from '../../../packages/vue/src';
import { Paragraph } from '../../../src/tools/paragraph';
import type { Blok, OutputData } from '@/types';

const TIMEOUT = 60_000;
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 15_000 });

const attributeOf = (wrapper: VueWrapper, id: string, name: string): string | null | undefined =>
  (wrapper.element as Element).querySelector(`[data-blok-id="${id}"]`)?.getAttribute(name);

const press = (wrapper: VueWrapper, name: string): void => {
  const button = wrapper.element.querySelector(`[data-testid="${name}"]`);

  if (!(button instanceof HTMLElement)) {
    throw new Error(`no ${name} button`);
  }
  button.click();
};

const mountDoc = async (
  tools: Record<string, unknown>,
  blocks: OutputData['blocks'],
  options: { onSave?: (data: OutputData) => void; errorHandler?: (error: unknown) => void } = {}
): Promise<{ wrapper: VueWrapper; editor: Blok }> => {
  const editors: Blok[] = [];
  const wrapper = mount(BlokEditor, {
    attachTo: document.body,
    props: {
      tools: { paragraph: { class: Paragraph }, ...tools },
      data: { blocks },
      onReady: (editor: unknown) => { editors.push(editor as Blok); },
      ...(options.onSave === undefined ? {} : { onSave: options.onSave }),
    },
    global: { config: options.errorHandler === undefined ? {} : { errorHandler: options.errorHandler } },
  });

  await until(() => expect(editors).toHaveLength(1));

  return { wrapper, editor: editors[0] };
};

describe('Vue blocks with the real core', () => {
  enableAutoUnmount(afterEach);
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('saves every edit of a block that commits its own ref array', async () => {
    const Todo = createVueBlock<{ items: string[] }>({
      type: 'todo',
      propSchema: { items: { default: [] } },
      setup({ data, commit }) {
        const items = ref([...data.value.items]);

        return () => h('button', {
          'data-testid': 'add',
          onClick: () => {
            items.value.push(`item ${items.value.length + 1}`);
            commit({ items: items.value });
          },
        }, items.value.join());
      },
    });
    const saves: number[] = [];
    const { wrapper } = await mountDoc({ todo: Todo }, [{ id: 't', type: 'todo', data: { items: [] } }], {
      onSave: (data) => { saves.push((data.blocks[0].data as { items: string[] }).items.length); },
    });

    press(wrapper, 'add');
    await until(() => expect(saves).toEqual([1]));
    press(wrapper, 'add');
    await until(() => expect(saves).toEqual([1, 2]));
  }, TIMEOUT);

  it('takes a saved document the host edits in place and sends back', async () => {
    const Tags = createVueBlock<{ tags: string[] }>({
      type: 'tags',
      propSchema: { tags: { default: [] } },
      setup: ({ data }) => () => h('i', { 'data-testid': 'tags' }, data.value.tags.join()),
    });
    const { wrapper, editor } = await mountDoc({ tags: Tags }, [{ id: 't', type: 'tags', data: { tags: ['a'] } }]);
    const saved = await editor.save();
    const data = saved?.blocks[0].data as { tags: string[] };

    data.tags.push('b');
    await editor.blocks.update('t', data);

    await until(() => expect(wrapper.element.querySelector('[data-testid="tags"]')?.textContent).toBe('a,b'));
  }, TIMEOUT);

  it('updates childAttributes defined once in setup when a ref they read changes', async () => {
    const Tabs = createVueBlock<Record<string, never>>({
      type: 'mytabs',
      propSchema: {},
      setup({ BlockChildren }) {
        const active = ref(0);
        const childAttributes: ChildAttributesFn = (_child, index) => ({ 'data-active': index === active.value });

        return () => h('div', [
          h('button', { 'data-testid': 'next', onClick: () => { active.value = 1; } }),
          h(BlockChildren, { childAttributes }),
        ]);
      },
    });
    const { wrapper, editor } = await mountDoc({ mytabs: Tabs }, [
      { id: 't', type: 'mytabs', data: {}, content: ['a', 'b'] },
      { id: 'a', type: 'paragraph', parent: 't', data: { text: 'A' } },
      { id: 'b', type: 'paragraph', parent: 't', data: { text: 'B' } },
    ]);
    const settled = vi.fn();
    const active = (): Array<string | null | undefined> => ['a', 'b'].map((id) => attributeOf(wrapper, id, 'data-active'));

    await until(() => expect(active()).toEqual(['true', 'false']));
    editor.on('block:childrenMounted', settled);
    press(wrapper, 'next');
    await until(() => expect(active()).toEqual(['false', 'true']));

    expect(settled).toHaveBeenCalledTimes(1);
  }, TIMEOUT);

  it('updates childAttributes that read plain values when the block draws again', async () => {
    const Steps = createVueBlock<{ mark: string }>({
      type: 'steps',
      propSchema: { mark: { default: 'x' } },
      setup({ data, BlockChildren }) {
        const shown = { mark: data.value.mark };
        const childAttributes: ChildAttributesFn = () => ({ 'data-mark': shown.mark });

        return () => {
          shown.mark = data.value.mark;

          return h('div', [data.value.mark, h(BlockChildren, { childAttributes })]);
        };
      },
    });
    const { wrapper, editor } = await mountDoc({ steps: Steps }, [
      { id: 's', type: 'steps', data: { mark: 'x' }, content: ['a'] },
      { id: 'a', type: 'paragraph', parent: 's', data: { text: 'A' } },
    ]);
    const mark = (): string | null | undefined => attributeOf(wrapper, 'a', 'data-mark');
    const settled = vi.fn();

    await until(() => expect(mark()).toBe('x'));
    editor.on('block:childrenMounted', settled);
    await editor.blocks.update('s', { mark: 'y' });
    await until(() => expect(mark()).toBe('y'));

    expect(settled).toHaveBeenCalledTimes(1);
  }, TIMEOUT);

  it('reports an error thrown inside a block to app.config.errorHandler', async () => {
    const errorHandler = vi.fn();
    const Broken = createVueBlock<Record<string, never>>({
      type: 'broken',
      propSchema: {},
      setup: () => () => h('button', { 'data-testid': 'boom', onClick: () => { throw new Error('boom'); } }),
    });
    const { wrapper } = await mountDoc({ broken: Broken }, [{ id: 'x', type: 'broken', data: {} }], { errorHandler });

    await until(() => expect(wrapper.element.querySelector('[data-testid="boom"]')).not.toBeNull());
    press(wrapper, 'boom');

    expect(errorHandler.mock.calls.map(([error]) => String(error))).toEqual(['Error: boom']);
  }, TIMEOUT);

  it('prints the error when the app has no error handler', async () => {
    const print = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Broken = createVueBlock<Record<string, never>>({
      type: 'broken',
      propSchema: {},
      setup: () => () => h('button', { 'data-testid': 'boom', onClick: () => { throw new Error('boom'); } }),
    });
    const { wrapper } = await mountDoc({ broken: Broken }, [{ id: 'x', type: 'broken', data: {} }]);

    await until(() => expect(wrapper.element.querySelector('[data-testid="boom"]')).not.toBeNull());
    press(wrapper, 'boom');

    expect(print.mock.calls.flat().map(String).some((line) => line.includes('boom'))).toBe(true);
  }, TIMEOUT);

  it.each(['render', 'setup'])('draws a block again once the data that broke its %s is fixed', async (stage) => {
    const check = (count: number): void => {
      if (count === 1) {
        throw new Error('bad data');
      }
    };
    const Counter = createVueBlock<{ count: number }>({
      type: 'counter',
      propSchema: { count: { default: 0 } },
      setup({ data }) {
        if (stage === 'setup') {
          check(data.value.count);
        }

        return () => {
          if (stage === 'render') {
            check(data.value.count);
          }

          return h('b', { 'data-testid': 'count' }, String(data.value.count));
        };
      },
    });
    const { wrapper, editor } = await mountDoc(
      { counter: Counter },
      [{ id: 'c', type: 'counter', data: { count: stage === 'setup' ? 1 : 0 } }],
      { errorHandler: vi.fn() }
    );

    await editor.blocks.update('c', { count: 1 });
    await editor.blocks.update('c', { count: 2 });

    await until(() => expect(wrapper.element.querySelector('[data-testid="count"]')?.textContent).toBe('2'));
  }, TIMEOUT);
});
