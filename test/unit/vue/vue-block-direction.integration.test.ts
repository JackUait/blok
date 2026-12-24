/** A block's text direction with the real editor, where Vue draws the block after core stamped it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { BlokContent, BlokEditor, createVueBlock, useBlok } from '../../../packages/vue/src';
import { Paragraph } from '../../../src/tools/paragraph';
import type { Blok } from '@/types';

vi.setConfig({ testTimeout: 60_000 });

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 50));

const Note = createVueBlock<{ text: string }>({
  type: 'note',
  propSchema: { text: { default: '' } },
  setup: ({ data, commit, readOnly }) => () => [
    h('div', { contenteditable: String(!readOnly.value) }, data.value.text),
    h('button', { 'data-testid': 'swap', onClick: () => commit({ text: data.value.text === 'Hello' ? 'مرحبا' : 'Hello' }) }),
  ],
});

const mountNote = async (text: string, readOnly = false): Promise<{
  dir: () => string | undefined;
  update: (next: string) => Promise<void>;
  swap: () => Promise<void>;
  setReadOnly: (state: boolean) => Promise<void>;
}> => {
  const editors: Blok[] = [];
  const wrapper = mount(BlokEditor, {
    attachTo: document.body,
    props: {
      tools: { paragraph: { class: Paragraph }, note: Note },
      data: { blocks: [{ id: 'n', type: 'note', data: { text } }] },
      readOnly,
      onReady: (editor: unknown) => { editors.push(editor as Blok); },
    },
  });

  await vi.waitFor(() => expect(editors).toHaveLength(1), { timeout: 15_000 });
  await settle();

  return {
    dir: () => wrapper.find('[data-blok-id="n"] [data-blok-element-content]').attributes('dir'),
    update: async (next) => {
      await editors[0].blocks.update('n', { text: next });
      await settle();
    },
    swap: async () => {
      await wrapper.find('[data-testid="swap"]').trigger('click');
      await settle();
    },
    setReadOnly: async (state) => {
      await wrapper.setProps({ readOnly: state });
      await settle();
    },
  };
};

describe('text direction of a Vue block in the real editor', () => {
  enableAutoUnmount(afterEach);
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it('is set on the first draw', async () => {
    const { dir } = await mountNote('مرحبا');

    expect(dir()).toBe('rtl');
  });

  it('is set on the first draw in read-only', async () => {
    const { dir } = await mountNote('مرحبا', true);

    expect(dir()).toBe('rtl');
  });

  it('is set when the content is shown after the editor is ready', async () => {
    const Host = defineComponent({
      props: { shown: { type: Boolean, default: false } },
      setup(props) {
        const editor = useBlok({
          tools: { paragraph: { class: Paragraph }, note: Note },
          data: { blocks: [{ id: 'n', type: 'note', data: { text: 'مرحبا' } }] },
        });

        return () => h('div', { 'data-ready': String(editor.value !== null) }, props.shown ? [h(BlokContent, { editor: editor.value })] : []);
      },
    });
    const wrapper = mount(Host, { attachTo: document.body });

    await vi.waitFor(() => expect(wrapper.attributes('data-ready')).toBe('true'), { timeout: 15_000 });
    await settle();
    await wrapper.setProps({ shown: true });
    await settle();

    expect(wrapper.find('[data-blok-id="n"] [data-blok-element-content]').attributes('dir')).toBe('rtl');
  });

  it('follows a data update both ways', async () => {
    const { dir, update } = await mountNote('مرحبا');

    await update('Hello');
    expect(dir()).toBe('ltr');
    await update('مرحبا');
    expect(dir()).toBe('rtl');
  });

  it('follows a commit from the block both ways', async () => {
    const { dir, swap } = await mountNote('مرحبا');

    await swap();
    expect(dir()).toBe('ltr');
    await swap();
    expect(dir()).toBe('rtl');
  });

  it('stays through a read-only switch and back', async () => {
    const { dir, setReadOnly } = await mountNote('مرحبا');

    await setReadOnly(true);
    expect(dir()).toBe('rtl');
    await setReadOnly(false);
    expect(dir()).toBe('rtl');
  });
});
