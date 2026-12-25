import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref, type Ref, type VNode } from 'vue';
import { enableAutoUnmount, mount, type VueWrapper } from '@vue/test-utils';
import { BlokContent, BlokEditor, useBlok, type SavedWithKey } from '../../../packages/vue/src';
import { Paragraph } from '../../../src/tools/paragraph';
import type { OutputData } from '@/types';

const TIMEOUT = 60_000;
const SAVE_MS = 60;
const saveStarted = vi.fn();

/** Reads the text at once and answers late, like a block that uploads on save. */
class SlowParagraph extends Paragraph {
  public save(element: HTMLDivElement): ReturnType<Paragraph['save']> {
    saveStarted(element.textContent);
    const data = super.save(element);
    const late: unknown = new Promise((resolve) => {
      setTimeout(() => resolve(data), SAVE_MS);
    });

    // Core awaits save(); only the Paragraph signature is synchronous.
    return late as ReturnType<Paragraph['save']>;
  }
}

const tools = { paragraph: { class: SlowParagraph } };
const block = (id: string, text: string): OutputData['blocks'][number] => ({ id, type: 'paragraph', data: { text } });
const doc = (text: string): OutputData => ({ blocks: [block('p', text)] });
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 15_000 });
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const isEdited = (data: OutputData): boolean => JSON.stringify(data).includes('docA edited');

const type = (wrapper: VueWrapper, text: string): void => {
  const line = (wrapper.element as Element).querySelector('[data-blok-id="p"] [data-blok-tool="paragraph"]');

  if (line === null) {
    throw new Error('no paragraph to type into');
  }
  line.textContent = text;
  line.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'x' }));
};

interface Landed {
  /** The document the page is on when the save arrives. */
  page: string;
  key: unknown;
}

const editorFor = (id: string, props: Record<string, unknown>): VNode =>
  h('main', [h(BlokEditor, { tools, data: doc(id), ...props })]);

describe('save-with-key with the real core', () => {
  enableAutoUnmount(afterEach);
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.restoreAllMocks());

  const Hook = (id: Ref<string>, onReady: () => void, onSaveWithKey: (saved: SavedWithKey) => void) => defineComponent({
    setup() {
      const editor = useBlok(() => ({ tools, data: doc(id.value), onReady, onSaveWithKey }), id);

      return () => h('main', [h(BlokContent, { editor: editor.value })]);
    },
  });

  it.each(['recreateKey', 'key and recreateKey', 'useBlok'])('names the old document in a slow last save (%s)', async (how) => {
    const id = ref('docA');
    const landed: Landed[] = [];
    const onReady = vi.fn();
    const onSaveWithKey = ({ data, recreateKey }: SavedWithKey): void => {
      if (isEdited(data)) {
        landed.push({ page: id.value, key: recreateKey });
      }
    };
    const page = how === 'useBlok'
      ? Hook(id, onReady, onSaveWithKey)
      : defineComponent({
        setup: () => () => editorFor(id.value, {
          ...(how === 'recreateKey' ? {} : { key: id.value }),
          recreateKey: id.value,
          onReady,
          onSaveWithKey,
        }),
      });
    const wrapper = mount(page, { attachTo: document.body });

    await until(() => expect(onReady).toHaveBeenCalledTimes(1));
    await wait(600);
    type(wrapper, 'docA edited');
    await wait(20);
    id.value = 'docB';
    await until(() => expect(onReady).toHaveBeenCalledTimes(2));
    await until(() => expect(landed).not.toHaveLength(0));
    await wait(600);

    expect(landed).toEqual([{ page: 'docB', key: 'docA' }]);
  }, TIMEOUT);

  it.each(['BlokEditor', 'useBlok'])('arrives after unmount (%s)', async (how) => {
    const id = ref('docA');
    const landed: unknown[] = [];
    const onReady = vi.fn();
    const onSaveWithKey = ({ data, recreateKey }: SavedWithKey): void => {
      if (isEdited(data)) {
        landed.push(recreateKey);
      }
    };
    const wrapper = mount(how === 'useBlok'
      ? Hook(id, onReady, onSaveWithKey)
      : defineComponent({ setup: () => () => editorFor('docA', { recreateKey: 'docA', onReady, onSaveWithKey }) }),
    { attachTo: document.body });

    await until(() => expect(onReady).toHaveBeenCalledTimes(1));
    await wait(600);
    type(wrapper, 'docA edited');
    await wait(20);
    wrapper.unmount();
    expect(landed).toEqual([]);
    await until(() => expect(landed).not.toHaveLength(0));
    await wait(200);

    expect(landed).toEqual(['docA']);
  }, TIMEOUT);

  it('serializes the document only while there is a handler', async () => {
    // An edit alone reads the edited block. Only a whole document save reads the other one.
    const data: OutputData = { blocks: [block('p', 'docA'), block('q', 'other')] };
    const listening = ref(false);
    const onReady = vi.fn();
    const onSaveWithKey = vi.fn();
    const wrapper = mount(defineComponent({
      setup: () => () => editorFor('docA', { data, onReady, ...(listening.value ? { onSaveWithKey } : {}) }),
    }), { attachTo: document.body });
    const edit = async (text: string): Promise<void> => {
      saveStarted.mockClear();
      type(wrapper, text);
      await wait(900);
    };

    await until(() => expect(onReady).toHaveBeenCalledTimes(1));
    await wait(600);
    await edit('docA edited 1');
    expect(saveStarted).not.toHaveBeenCalledWith('other');

    listening.value = true;
    await wait(20);
    await edit('docA edited 2');
    await until(() => expect(onSaveWithKey).toHaveBeenCalledTimes(1));
    expect(saveStarted).toHaveBeenCalledWith('other');

    listening.value = false;
    await wait(20);
    await edit('docA edited 3');
    expect(saveStarted).not.toHaveBeenCalledWith('other');
    expect(onSaveWithKey).toHaveBeenCalledTimes(1);
    expect(onReady).toHaveBeenCalledTimes(1);
  }, TIMEOUT);

  it('gives onSave exactly two arguments', async () => {
    const onReady = vi.fn();
    const counts: number[] = [];
    const wrapper = mount(defineComponent({
      setup() {
        const editor = useBlok(() => ({
          tools,
          data: doc('docA'),
          onReady,
          onSave: (...args) => { counts.push(args.length); },
        }), 'docA');

        return () => h('main', [h(BlokContent, { editor: editor.value })]);
      },
    }), { attachTo: document.body });

    await until(() => expect(onReady).toHaveBeenCalledTimes(1));
    await wait(600);
    type(wrapper, 'docA edited');
    await until(() => expect(counts).toEqual([2]));
  }, TIMEOUT);
});
