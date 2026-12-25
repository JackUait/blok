import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref, type Ref } from 'vue';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { BlokContent, BlokEditor, useBlocks, useBlok } from '../../../packages/vue/src';
import { Paragraph } from '../../../src/tools/paragraph';
import type { Blok, OutputData } from '@/types';

const TIMEOUT = 60_000;
const tools = { paragraph: { class: Paragraph } };
const doc = (name: string, count: number): OutputData => ({
  blocks: Array.from({ length: count }, (_, index) => ({ id: `${name}${index}`, type: 'paragraph', data: { text: name } })),
});
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 15_000 });

/** Collects what reaches the app's error handler. */
const collectErrors = (): { errors: string[]; global: { config: { errorHandler: (error: unknown) => void } } } => {
  const errors: string[] = [];

  return { errors, global: { config: { errorHandler: (error) => errors.push(String(error)) } } };
};

describe('editor teardown with the real core', () => {
  enableAutoUnmount(afterEach);

  it('moves useBlocks to the new editor when recreateKey changes', async () => {
    const key = ref('a');
    const { errors, global } = collectErrors();
    const seen: { editor?: Ref<Blok | null>; blocks?: ReturnType<typeof useBlocks> } = {};

    mount(defineComponent({
      setup() {
        const editor = useBlok(() => ({ tools, data: doc(key.value, key.value === 'a' ? 1 : 3) }), key);

        seen.editor = editor;
        seen.blocks = useBlocks(editor);

        return () => h(BlokContent, { editor: editor.value });
      },
    }), { attachTo: document.body, global });

    await until(() => expect(seen.blocks?.getBlocksCount()).toBe(1));
    const first = seen.editor?.value;

    key.value = 'b';
    await until(() => {
      expect(seen.editor?.value).toBeTruthy();
      expect(seen.editor?.value).not.toBe(first);
    });

    expect(seen.blocks?.getBlocksCount()).toBe(3);
    expect(errors).toEqual([]);
  }, TIMEOUT);

  it('lets the next page appear when a page with useBlok and useBlocks goes away', async () => {
    const page = ref('editor');
    const { errors, global } = collectErrors();
    const seen: { editor?: Ref<Blok | null> } = {};
    const EditorPage = defineComponent({
      setup() {
        const editor = useBlok(() => ({ tools }));
        const blocks = useBlocks(editor);

        seen.editor = editor;

        return () => h('section', [String(blocks.getBlocksCount()), h(BlokContent, { editor: editor.value })]);
      },
    });
    const wrapper = mount(defineComponent({
      setup: () => () => h('main', [page.value === 'editor' ? h(EditorPage) : h('p', 'next page')]),
    }), { attachTo: document.body, global });

    await until(() => expect(seen.editor?.value).toBeTruthy());
    page.value = 'next';
    await wrapper.vm.$nextTick();

    expect(wrapper.element.innerHTML).toBe('<p>next page</p>');
    expect(errors).toEqual([]);
  }, TIMEOUT);

  it.each(['onBlocksRendered', 'onBlockRendered'])('raises no error with %s on recreate and unmount', async (listener) => {
    const { errors, global } = collectErrors();
    const onReady = vi.fn();
    const wrapper = mount(BlokEditor, {
      attachTo: document.body,
      props: { tools, recreateKey: 1, onReady, [listener]: vi.fn() },
      global,
    });

    await until(() => expect(onReady).toHaveBeenCalledTimes(1));
    await wrapper.setProps({ recreateKey: 2 });
    await until(() => expect(onReady).toHaveBeenCalledTimes(2));
    wrapper.unmount();

    expect(errors).toEqual([]);
  }, TIMEOUT);

  it('keeps only the live holder in the container after recreates', async () => {
    const onReady = vi.fn();
    const wrapper = mount(BlokEditor, { attachTo: document.body, props: { tools, recreateKey: 0, onReady } });

    for (const round of [1, 2, 3]) {
      await until(() => expect(onReady).toHaveBeenCalledTimes(round));
      await wrapper.setProps({ recreateKey: round });
    }
    await until(() => expect(onReady).toHaveBeenCalledTimes(4));
    await wrapper.vm.$nextTick();

    expect(wrapper.element.children).toHaveLength(1);
  }, TIMEOUT);
});
