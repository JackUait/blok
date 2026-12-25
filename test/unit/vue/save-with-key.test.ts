import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileTemplate } from 'vue/compiler-sfc';
import { defineComponent, h, nextTick, ref, shallowReactive, toHandlers, type Ref } from 'vue';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';

vi.mock('../../../src/blok', async () => await import('./mock-blok'));

import { blokRegistry, lastBlok, type MockBlokInstance } from './mock-blok';
import { BlokEditor, provideBlok, useBlok } from '../../../packages/vue/src';
import type { UseBlokConfig } from '../../../packages/vue/src';
import type { OutputData } from '@/types';

const saved: OutputData = { blocks: [{ id: 'p', type: 'paragraph', data: { text: 'edited' } }] };
const api = { name: 'api' };

const ready = async (): Promise<void> => {
  lastBlok().resolveReady();
  await flushPromises();
};

/** What core does when it has serialized the document. */
const coreSaves = (editor: MockBlokInstance = lastBlok()): void => {
  const { onSave } = editor.config;

  if (typeof onSave !== 'function') {
    throw new Error('core has no onSave');
  }
  Reflect.apply(onSave, undefined, [saved, api]);
};

beforeEach(() => {
  blokRegistry.reset();
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useBlok onSaveWithKey', () => {
  const mountHook = async (config: UseBlokConfig, key: Ref<string> = ref('docA')): Promise<VueWrapper> => {
    const wrapper = mount(defineComponent({
      setup() {
        useBlok(() => config, key);

        return () => h('div');
      },
    }));

    await ready();

    return wrapper;
  };

  it('gets one payload, after an onSave with exactly (data, api)', async () => {
    const calls: Array<[string, unknown[]]> = [];

    await mountHook({
      onSaveWithKey: (...args) => { calls.push(['onSaveWithKey', args]); },
      onSave: (...args) => { calls.push(['onSave', args]); },
    });
    coreSaves();

    expect(calls).toEqual([
      ['onSave', [saved, api]],
      ['onSaveWithKey', [{ data: saved, recreateKey: 'docA' }]],
    ]);
  });

  it('switches saving on alone and stays out of the core config', async () => {
    const onSaveWithKey = vi.fn();

    await mountHook({ onSaveWithKey });

    expect(lastBlok().config).not.toHaveProperty('onSaveWithKey');
    coreSaves();
    expect(onSaveWithKey.mock.calls).toEqual([[{ data: saved, recreateKey: 'docA' }]]);
  });

  it('works from provideBlok, and stays out of the core config', async () => {
    const onSaveWithKey = vi.fn();

    mount(defineComponent({
      setup() {
        provideBlok({ onSaveWithKey });

        return () => h(BlokEditor, { recreateKey: 'docA' });
      },
    }));
    await ready();

    expect(lastBlok().config).not.toHaveProperty('onSaveWithKey');
    coreSaves();
    expect(onSaveWithKey.mock.calls).toEqual([[{ data: saved, recreateKey: 'docA' }]]);
  });

  it('leaves core without onSave when there is no handler', async () => {
    await mountHook({});

    expect(lastBlok().config.onSave).toBeUndefined();
  });

  it('switches saving on and off when it is added and removed later', async () => {
    const config = shallowReactive<UseBlokConfig>({});

    await mountHook(config);
    const { set } = lastBlok().handlers;

    config.onSaveWithKey = vi.fn();
    await nextTick();
    expect(set.mock.calls).toEqual([[{ onSave: expect.any(Function) }]]);

    config.onSave = vi.fn();
    await nextTick();
    delete config.onSaveWithKey;
    await nextTick();
    expect(set).toHaveBeenCalledTimes(1);

    delete config.onSave;
    await nextTick();
    expect(set).toHaveBeenLastCalledWith({ onSave: undefined });
    expect(blokRegistry.instances).toHaveLength(1);
  });

  it('is called when onSave throws', async () => {
    const onSaveWithKey = vi.fn();

    await mountHook({
      onSave: () => { throw new Error('host failed'); },
      onSaveWithKey,
    });

    expect(() => coreSaves()).toThrow('host failed');
    expect(onSaveWithKey).toHaveBeenCalledTimes(1);
  });

  it('names the key of the editor that saved, after a switch and after unmount', async () => {
    const key = ref('docA');
    const keys: unknown[] = [];
    const wrapper = await mountHook({ onSaveWithKey: ({ recreateKey }) => { keys.push(recreateKey); } }, key);
    const first = lastBlok();

    key.value = 'docB';
    await nextTick();
    const second = lastBlok();

    expect(second).not.toBe(first);
    coreSaves(first);
    coreSaves(second);
    wrapper.unmount();
    coreSaves(second);

    expect(keys).toEqual(['docA', 'docB', 'docB']);
  });
});

describe('BlokEditor save-with-key', () => {
  it.each([
    ['@save-with-key="listener"', 'onSaveWithKey'],
    [':onSaveWithKey="listener"', 'onSaveWithKey'],
    ['@save-with-key.once="listener"', 'onSaveWithKeyOnce'],
    ['v-on="{ \'save-with-key\': listener }"', 'onSave-with-key'],
  ])('listens through %s', async (attribute, prop) => {
    const { code } = compileTemplate({ source: `<x ${attribute} />`, filename: 'x.vue', id: 'x' });

    // Vue builds the key of the object form when it runs.
    if (attribute.startsWith('v-on=')) {
      expect(Object.keys(toHandlers({ 'save-with-key': vi.fn() }))).toEqual([prop]);
    } else {
      expect(code).toMatch(new RegExp(`\\b${prop}:`));
    }
    const listener = vi.fn();
    const wrapper = mount(BlokEditor, { props: { recreateKey: 'docA', [prop]: listener } });

    await ready();
    expect(lastBlok().config).not.toHaveProperty('onSaveWithKey');
    // A listener that reached the container would run on a native event.
    wrapper.element.dispatchEvent(new Event('save-with-key'));
    expect(listener).not.toHaveBeenCalled();
    coreSaves();
    coreSaves();

    expect(listener.mock.calls[0]).toEqual([{ data: saved, recreateKey: 'docA' }]);
    expect(listener).toHaveBeenCalledTimes(prop.endsWith('Once') ? 1 : 2);
  });

  it('comes after v-model and @save, which get only the data', async () => {
    const calls: Array<[string, unknown[]]> = [];
    const note = (name: string) => (...args: unknown[]): void => { calls.push([name, args]); };

    mount(BlokEditor, {
      props: {
        recreateKey: 'docA',
        onSaveWithKey: note('save-with-key'),
        onSave: note('save'),
        'onUpdate:data': note('update:data'),
      },
    });
    await ready();
    coreSaves();

    expect(calls).toEqual([
      ['update:data', [saved]],
      ['save', [saved]],
      ['save-with-key', [{ data: saved, recreateKey: 'docA' }]],
    ]);
  });

  it('switches saving on when the listener is added later', async () => {
    const listening = ref(false);

    mount(defineComponent({
      setup: () => () => h(BlokEditor, listening.value ? { onSaveWithKey: vi.fn() } : {}),
    }));
    await ready();
    expect(lastBlok().config.onSave).toBeUndefined();

    listening.value = true;
    await flushPromises();

    expect(lastBlok().handlers.set.mock.calls).toEqual([[{ onSave: expect.any(Function) }]]);
  });

  it.each(['onSaveWithKey', 'onSaveWithKeyOnce', 'onSave-with-key'])(
    'saves only while %s holds a function', async (prop) => {
      const listener = ref<(() => void) | undefined>();

      mount(defineComponent({
        setup: () => () => h(BlokEditor, { [prop]: listener.value }),
      }));
      await ready();
      const { config, handlers } = lastBlok();

      expect(config.onSave).toBeUndefined();

      listener.value = vi.fn();
      await flushPromises();
      expect(handlers.set.mock.calls).toEqual([[{ onSave: expect.any(Function) }]]);

      listener.value = undefined;
      await flushPromises();
      expect(handlers.set).toHaveBeenLastCalledWith({ onSave: undefined });
      expect(blokRegistry.instances).toHaveLength(1);
    }
  );

  it('delivers the save after unmount to a hyphenated listener key', async () => {
    const listener = vi.fn();
    const wrapper = mount(BlokEditor, { props: { recreateKey: 'docA', 'onSave-with-key': listener } });

    await ready();
    wrapper.unmount();
    coreSaves();

    expect(listener.mock.calls).toEqual([[{ data: saved, recreateKey: 'docA' }]]);
  });

  it('calls the newest listener, without a new handler in core', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const wrapper = mount(BlokEditor, { props: { onSaveWithKey: first } });

    await ready();
    await wrapper.setProps({ onSaveWithKey: second });
    coreSaves();
    expect(lastBlok().handlers.set).not.toHaveBeenCalled();
    wrapper.unmount();
    coreSaves();

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(2);
  });

  it.each(['live', 'after unmount'])('is called when a @save listener throws (%s)', async (when) => {
    const listener = vi.fn();
    const errors: string[] = [];
    const wrapper = mount(BlokEditor, {
      props: {
        onSave: () => { throw new Error('host failed'); },
        onSaveWithKey: listener,
      },
      global: { config: { errorHandler: (error: unknown) => { errors.push(String(error)); } } },
    });

    await ready();
    if (when !== 'live') {
      wrapper.unmount();
    }
    coreSaves();

    expect(errors).toEqual(['Error: host failed']);
    expect(listener.mock.calls).toEqual([[{ data: saved, recreateKey: undefined }]]);
  });

  it('delivers the save after unmount to .once, unless it fired already', async () => {
    const listener = vi.fn();
    const wrapper = mount(BlokEditor, { props: { recreateKey: 'docA', onSaveWithKeyOnce: listener } });

    await ready();
    wrapper.unmount();
    coreSaves();
    coreSaves();

    expect(listener.mock.calls).toEqual([[{ data: saved, recreateKey: 'docA' }]]);
  });
});
