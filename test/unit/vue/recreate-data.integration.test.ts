import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref, shallowRef, type Ref } from 'vue';
import { enableAutoUnmount, mount, type VueWrapper } from '@vue/test-utils';
import { BlokContent, BlokEditor, useBlok } from '../../../packages/vue/src';
import { Paragraph } from '../../../src/tools/paragraph';
import type { OutputData } from '@/types';

const TIMEOUT = 60_000;
const tools = { paragraph: { class: Paragraph } };
const doc = (text: string): OutputData => ({ blocks: [{ id: 'p', type: 'paragraph', data: { text } }] });
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 15_000 });
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 600));
const find = (wrapper: VueWrapper, selector: string): Element | null => (wrapper.element as Element).querySelector(selector);
const shown = (wrapper: VueWrapper): string => find(wrapper, '[data-blok-id="p"]')?.textContent?.trim() ?? '';

const type = (wrapper: VueWrapper, text: string): void => {
  const line = find(wrapper, '[data-blok-id="p"] [data-blok-tool="paragraph"]');

  if (line === null) {
    throw new Error('no paragraph to type into');
  }
  line.textContent = text;
  line.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'x' }));
};

/** A page with `v-model:data`, `@save` and a recreate key. */
const mountPage = (first: OutputData): {
  wrapper: VueWrapper;
  model: Ref<OutputData>;
  key: Ref<string>;
  saves: Array<{ to: string; data: OutputData }>;
  onReady: ReturnType<typeof vi.fn>;
} => {
  const model = shallowRef(first);
  const key = ref('a');
  const saves: Array<{ to: string; data: OutputData }> = [];
  const onReady = vi.fn();
  const wrapper = mount(defineComponent({
    setup: () => () => {
      const id = key.value;

      return h(BlokEditor, {
        tools,
        data: model.value,
        recreateKey: id,
        'onUpdate:data': (data: OutputData) => { model.value = data; },
        onSave: (data: OutputData) => { saves.push({ to: id, data }); },
        onReady,
      });
    },
  }), { attachTo: document.body });

  return { wrapper, model, key, saves, onReady };
};

describe('recreating the editor with the real core', () => {
  enableAutoUnmount(afterEach);

  it('keeps text typed right before recreateKey changes', async () => {
    const { wrapper, model, key, onReady } = mountPage(doc('old'));

    await until(() => expect(onReady).toHaveBeenCalledTimes(1));
    await settle();
    type(wrapper, 'old new');
    await new Promise((resolve) => setTimeout(resolve, 20));
    key.value = 'b';
    await until(() => expect(onReady).toHaveBeenCalledTimes(2));
    await settle();

    expect(JSON.stringify(model.value)).toContain('old new');
    expect(shown(wrapper)).toBe('old new');
  }, TIMEOUT);

  it('saves the last edit to the old document when the document switches, and leaves the new one alone', async () => {
    const { wrapper, model, key, saves, onReady } = mountPage(doc('docA'));

    await until(() => expect(onReady).toHaveBeenCalledTimes(1));
    await settle();
    type(wrapper, 'docA edited');
    await new Promise((resolve) => setTimeout(resolve, 20));
    model.value = doc('docB');
    key.value = 'b';
    await until(() => expect(onReady).toHaveBeenCalledTimes(2));
    await settle();

    const edited = saves.filter(({ data }) => JSON.stringify(data).includes('docA edited'));

    expect(edited.map(({ to }) => to)).toEqual(['a']);
    expect(JSON.stringify(model.value)).not.toContain('docA');
    expect(shown(wrapper)).toBe('docB');
  }, TIMEOUT);

  it('shows the same document again after a reload empties the data', async () => {
    const onReady = vi.fn();
    const wrapper = mount(BlokEditor, {
      attachTo: document.body,
      props: { tools, data: doc('Hello'), recreateKey: 1, onReady },
    });

    await until(() => expect(onReady).toHaveBeenCalledTimes(1));
    expect(shown(wrapper)).toBe('Hello');
    await wrapper.setProps({ recreateKey: 2, data: undefined });
    await until(() => expect(onReady).toHaveBeenCalledTimes(2));
    await wrapper.setProps({ data: doc('Hello') });

    await until(() => expect(shown(wrapper)).toBe('Hello'));
  }, TIMEOUT);

  it('delivers the last edit when the next document has no save listener', async () => {
    const id = ref('docA');
    const onReady = vi.fn();
    const onSave = vi.fn();
    const wrapper = mount(defineComponent({
      setup() {
        const editor = useBlok(() => ({
          tools,
          data: doc(id.value),
          onReady,
          ...(id.value === 'docA' ? { onSave } : {}),
        }), id);

        return () => h(BlokContent, { editor: editor.value });
      },
    }), { attachTo: document.body });

    await until(() => expect(onReady).toHaveBeenCalledTimes(1));
    await settle();
    type(wrapper, 'docA edited');
    await new Promise((resolve) => setTimeout(resolve, 20));
    id.value = 'docB';
    await until(() => expect(onReady).toHaveBeenCalledTimes(2));
    await settle();

    expect(JSON.stringify(onSave.mock.calls)).toContain('docA edited');
  }, TIMEOUT);

  it('gives a @save listener only the data, also in the last save of the old document', async () => {
    const id = ref('docA');
    const onReady = vi.fn();
    const saves: unknown[][] = [];
    const wrapper = mount(defineComponent({
      setup: () => () => h(BlokEditor, {
        tools,
        data: doc(id.value),
        recreateKey: id.value,
        onReady,
        onSave: (...args: unknown[]) => { saves.push(args); },
      }),
    }), { attachTo: document.body });

    await until(() => expect(onReady).toHaveBeenCalledTimes(1));
    await settle();
    type(wrapper, 'docA edited');
    await new Promise((resolve) => setTimeout(resolve, 20));
    id.value = 'docB';
    await until(() => expect(onReady).toHaveBeenCalledTimes(2));
    await settle();

    const last = saves.filter(([data]) => JSON.stringify(data).includes('docA edited'));

    expect(last.map((args) => args.length)).toEqual([1]);
  }, TIMEOUT);

  it('saves under the old document from a keyed editor with a handler made for one id', async () => {
    const id = ref('docA');
    const onReady = vi.fn();
    const inline: string[] = [];
    const bound: string[] = [];
    const saveTo = (target: string) => (data: OutputData): void => {
      if (JSON.stringify(data).includes('docA edited')) {
        bound.push(target);
        inline.push(id.value);
      }
    };
    const wrapper = mount(defineComponent({
      setup: () => () => h('div', [
        h(BlokEditor, { key: id.value, tools, data: doc(id.value), onReady, onSave: saveTo(id.value) }),
      ]),
    }), { attachTo: document.body });

    await until(() => expect(onReady).toHaveBeenCalledTimes(1));
    await settle();
    type(wrapper, 'docA edited');
    await new Promise((resolve) => setTimeout(resolve, 20));
    id.value = 'docB';
    await until(() => expect(onReady).toHaveBeenCalledTimes(2));
    await settle();

    expect(bound).toEqual(['docA']);
    // Reading the ref late is the mistake the README warns about.
    expect(inline).toEqual(['docB']);
  }, TIMEOUT);
});
