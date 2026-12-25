import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, reactive, ref, Suspense, type Ref } from 'vue';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';

vi.mock('../../../src/blok', async () => await import('./mock-blok'));

import { blokRegistry, lastBlok } from './mock-blok';
import { BlokEditor } from '../../../packages/vue/src/BlokEditor';
import { useBlok } from '../../../packages/vue/src/useBlok';
import type { UseBlokConfig } from '../../../packages/vue/src/types';
import type { OutputData } from '@/types';

const doc = (...texts: string[]): OutputData => ({
  blocks: texts.map((text, index) => ({ id: `b${index}`, type: 'paragraph', data: { text } })),
});

const emitSave = (data: OutputData): void => {
  (lastBlok().config.onSave as (data: OutputData) => void)(data);
};

const ready = async (): Promise<void> => {
  lastBlok().resolveReady();
  await flushPromises();
};

const mountUseBlok = (initial: UseBlokConfig): { config: UseBlokConfig; key: Ref<number> } => {
  const config = reactive({ ...initial });
  const key = ref(1);

  mount(defineComponent({
    setup() {
      useBlok(() => config, key);

      return () => h('div');
    },
  }));

  return { config, key };
};

enableAutoUnmount(afterEach);

describe('controlled data', () => {
  beforeEach(() => {
    blokRegistry.reset();
    vi.clearAllMocks();
  });
  afterEach(() => vi.restoreAllMocks());

  it('renders a block pushed into the document in place, then re-assigned', async () => {
    const data = ref(doc('a'));

    mount(defineComponent({ setup: () => () => h(BlokEditor, { data: data.value }) }));
    await ready();
    data.value.blocks.push({ id: 'new', type: 'paragraph', data: { text: 'b' } });
    data.value = { ...data.value };
    await flushPromises();

    expect(lastBlok().render).toHaveBeenCalledTimes(1);
  });

  it('renders an edit made in place to a saved document', async () => {
    const data = ref(doc('a'));

    mount(defineComponent({
      setup: () => () => h(BlokEditor, { data: data.value, 'onUpdate:data': (next: OutputData) => { data.value = next; } }),
    }));
    await ready();
    emitSave(doc('typed'));
    await flushPromises();
    expect(lastBlok().render).not.toHaveBeenCalled();

    data.value.blocks[0].data = { text: 'changed by the host' };
    data.value = { ...data.value };
    await flushPromises();

    expect(lastBlok().render).toHaveBeenCalledTimes(1);
  });

  it('renders an edit made in place before the editor is ready', async () => {
    const data = ref(doc('a'));

    mount(defineComponent({ setup: () => () => h(BlokEditor, { data: data.value }) }));
    data.value.blocks.push({ id: 'new', type: 'paragraph', data: { text: 'b' } });
    await ready();

    expect(lastBlok().render).toHaveBeenCalledTimes(1);
  });

  it('goes back to the first document when it is set again while the second is still rendering', async () => {
    const { config } = mountUseBlok({ data: doc('A') });

    await ready();
    const finish: Array<() => void> = [];

    lastBlok().render.mockImplementationOnce(() => new Promise<void>((resolve) => { finish.push(resolve); }));
    config.data = doc('B');
    await flushPromises();
    config.data = doc('A');
    await flushPromises();
    finish.forEach((resolve) => resolve());
    await flushPromises();

    expect(lastBlok().render.mock.calls.map(([data]) => (data as OutputData).blocks[0].data)).toEqual([{ text: 'B' }, { text: 'A' }]);
  });

  it('ignores a late copy of an earlier save when it is the first data to arrive', async () => {
    const { config } = mountUseBlok({ onSave: () => undefined });

    await ready();
    emitSave(doc('first'));
    emitSave(doc('first second'));
    config.data = doc('first');
    await flushPromises();

    expect(lastBlok().render).not.toHaveBeenCalled();
  });

  it('does not let a late save of the old editor become the content of the new one', async () => {
    const { config, key } = mountUseBlok({ data: doc('A'), onSave: () => undefined });

    await ready();
    const lateSave = lastBlok().config.onSave as (data: OutputData) => void;

    key.value = 2;
    await nextTick();
    await ready();
    lateSave(doc('A edited'));
    config.data = doc('A edited');
    await flushPromises();

    expect(lastBlok().render).toHaveBeenCalledTimes(1);
  });

  it('builds one editor when recreateKey changes inside a pending Suspense', async () => {
    const gate: { open: () => void } = { open: () => undefined };
    const Slow = defineComponent({
      async setup() {
        await new Promise<void>((resolve) => { gate.open = resolve; });

        return () => h('i');
      },
    });
    const Page = defineComponent({
      props: { version: { type: Number, required: true } },
      setup: (props) => () => h('div', [h(BlokEditor, { recreateKey: props.version }), h(Slow)]),
    });
    const version = ref(1);

    mount(defineComponent({ setup: () => () => h(Suspense, null, { default: () => h(Page, { version: version.value }) }) }));
    await flushPromises();
    version.value = 2;
    await flushPromises();
    gate.open();
    await flushPromises();

    expect(blokRegistry.instances).toHaveLength(1);
  });
});

describe('a recreated editor', () => {
  beforeEach(() => {
    blokRegistry.reset();
    vi.clearAllMocks();
  });
  afterEach(() => vi.restoreAllMocks());

  it('gets tokens and i18n that change back while it is still starting', async () => {
    const light = { '--blok-popover-bg': '#fff' };
    const dark = { '--blok-popover-bg': '#000' };
    const { config, key } = mountUseBlok({ style: { tokens: light }, i18n: { locale: 'en' } });

    await ready();
    config.style = { tokens: dark };
    config.i18n = { locale: 'ru' };
    await nextTick();
    key.value = 2;
    config.style = { tokens: light };
    config.i18n = { locale: 'en' };
    await nextTick();
    config.style = { tokens: dark };
    config.i18n = { locale: 'ru' };
    await nextTick();
    await ready();

    expect(lastBlok().tokens.set).toHaveBeenLastCalledWith(dark);
    expect(lastBlok().i18n.update).toHaveBeenLastCalledWith({ locale: 'ru' });
  });

  it('takes a reactive prop that changes together with recreateKey', async () => {
    const errorHandler = vi.fn();
    const wrapper = mount(BlokEditor, { props: { recreateKey: 1 }, global: { config: { errorHandler } } });

    await ready();
    await wrapper.setProps({
      readOnly: true,
      theme: 'dark',
      placeholder: 'Write',
      i18n: { locale: 'ru' },
      style: { tokens: { '--blok-popover-bg': '#000' } },
      recreateKey: 2,
    });
    await ready();

    expect(errorHandler).not.toHaveBeenCalled();
    expect(lastBlok().readOnly.set).toHaveBeenLastCalledWith(true);
  });

  it('gives nothing of the next document to the editor it replaces', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const collaboration = { doc: 'a' } as unknown as UseBlokConfig['collaboration'];
    const { config, key } = mountUseBlok({ data: doc('A'), collaboration, onSave: () => undefined });

    await ready();
    const old = lastBlok();

    old.readOnly.set.mockClear();
    Object.assign(config, { data: doc('B'), readOnly: true, theme: 'dark', onSave: undefined });
    key.value = 2;
    await nextTick();

    expect([old.readOnly.set, old.theme.set, old.handlers.set, old.render, warn].map((spy) => spy.mock.calls)).toEqual([[], [], [], [], []]);
  });

  it('sends the last callbacks of the old editor to the config it had', async () => {
    const calls: string[] = [];
    const id = ref('a');

    mount(defineComponent({
      setup() {
        useBlok(() => {
          const current = id.value;

          return {
            onSave: () => { calls.push(`save ${current}`); },
            onChange: () => { calls.push(`change ${current}`); },
            pageTitle: { onChange: () => { calls.push(`title ${current}`); } },
          };
        }, id);

        return () => h('div');
      },
    }));
    await ready();
    const old = lastBlok();
    const config = old.config as Required<Pick<UseBlokConfig, 'onSave' | 'onChange'>> & { pageTitle: { onChange: (title: string) => void } };
    const run = (): void => {
      Reflect.apply(config.onChange, undefined, []);
      Reflect.apply(config.onSave, undefined, [doc('last')]);
      config.pageTitle.onChange('T');
    };

    run();
    old.destroy.mockImplementation(run);
    id.value = 'b';
    await nextTick();

    expect(calls).toEqual(['change a', 'save a', 'title a', 'change a', 'save a', 'title a']);
  });
});
