import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { compileTemplate } from 'vue/compiler-sfc';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';

vi.mock('../../../src/blok', async () => await import('./mock-blok'));

import { blokRegistry, lastBlok } from './mock-blok';
import { BlokEditor } from '../../../packages/vue/src/BlokEditor';
import { provideBlok } from '../../../packages/vue/src/provide-blok';
import { useBlok } from '../../../packages/vue/src/useBlok';
import type { UseBlokConfig } from '../../../packages/vue/src/types';

const callConfig = (key: string, ...args: unknown[]): unknown =>
  Reflect.apply(lastBlok().config[key] as (...args: unknown[]) => unknown, undefined, args);

const ready = async (): Promise<void> => {
  lastBlok().resolveReady();
  await flushPromises();
};

enableAutoUnmount(afterEach);

describe('callbacks replaced after mount', () => {
  beforeEach(() => {
    blokRegistry.reset();
    vi.clearAllMocks();
  });
  afterEach(() => vi.restoreAllMocks());

  it.each(['onBeforePaste', 'onError', 'onImageFailure', 'resolveUser', 'notifier'])('calls the newest %s and returns its answer', async (key) => {
    const first = vi.fn(() => 'first');
    const second = vi.fn(() => 'second');
    const wrapper = mount(BlokEditor, { props: { [key]: first } });

    await ready();
    await wrapper.setProps({ [key]: second });

    const answer = callConfig(key, 'argument');

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith('argument');
    // onError and notifier return nothing.
    expect(answer).toBe(key === 'onError' || key === 'notifier' ? undefined : 'second');
  });

  it('pastes the HTML as it came once onBeforePaste is taken away', async () => {
    const wrapper = mount(BlokEditor, { props: { onBeforePaste: () => '' } });

    await ready();
    await wrapper.setProps({ onBeforePaste: undefined });

    expect(callConfig('onBeforePaste', '<p>a</p>')).toBe('<p>a</p>');
  });

  it.each(['onThemeChange', 'onContrastChange'])('calls the newest %s given to useBlok', async (key) => {
    const calls: string[] = [];
    const current = { name: 'first' };

    mount(defineComponent({
      setup() {
        useBlok(() => {
          const { name } = current;

          return { [key]: (): void => { calls.push(name); } };
        });

        return () => h('div');
      },
    }));
    await ready();
    current.name = 'second';
    callConfig(key, 'dark');

    expect(calls).toEqual(['second']);
  });

  it.each(['onThemeChange', 'onContrastChange', 'onBeforePaste', 'onError', 'onImageFailure'])('calls %s added after mount', async (key) => {
    const late = vi.fn();
    const wrapper = mount(BlokEditor);

    await ready();
    await wrapper.setProps({ [key]: late });
    callConfig(key, 'x');

    expect(late).toHaveBeenCalledWith('x');
  });

  it('keeps showing messages through the notifier from creation once the prop is taken away', async () => {
    const notifier = vi.fn();
    const wrapper = mount(BlokEditor, { props: { notifier } });

    await ready();
    await wrapper.setProps({ notifier: undefined });
    callConfig('notifier', { message: 'Saved' });

    expect(notifier).toHaveBeenCalledWith({ message: 'Saved' });
  });

  // Core changes behavior when these are set.
  it.each(['resolveUser', 'notifier'])('leaves %s out when the host passes none', (key) => {
    mount(BlokEditor);

    expect(lastBlok().config[key]).toBeUndefined();
  });

  it('joins migrations from provideBlok and the prop', () => {
    const shared = { a: vi.fn(), both: vi.fn() } as unknown as UseBlokConfig['migrations'];
    const own = { b: vi.fn(), both: vi.fn() } as unknown as UseBlokConfig['migrations'];

    mount(defineComponent({
      setup() {
        provideBlok({ migrations: shared });

        return () => h(BlokEditor, { migrations: own });
      },
    }));

    expect(lastBlok().config.migrations).toEqual({ ...shared, ...own });
  });
});

describe('the .once modifier on BlokEditor', () => {
  beforeEach(() => {
    blokRegistry.reset();
    vi.clearAllMocks();
  });
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['change', 'onChange', 'onChangeOnce'],
    ['save', 'onSave', 'onSaveOnce'],
    ['update:data', 'onSave', 'onUpdate:dataOnce'],
    ['after-render', 'onAfterRender', 'onAfterRenderOnce'],
    ['theme-change', 'onThemeChange', 'onThemeChangeOnce'],
    ['contrast-change', 'onContrastChange', 'onContrastChangeOnce'],
  ])('delivers @%s.once one time', async (event, configKey, prop) => {
    const template = compileTemplate({ source: `<x @${event}.once="listener" />`, filename: 'x.vue', id: 'x' });

    expect(template.code).toContain(prop);
    const listener = vi.fn();

    mount(BlokEditor, { props: { [prop]: listener } });
    await ready();
    callConfig(configKey, { blocks: [] }, {});
    callConfig(configKey, { blocks: [] }, {});

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('delivers the final save after unmount to @save.once, unless it fired already', async () => {
    const listener = vi.fn();
    const wrapper = mount(BlokEditor, { props: { onSaveOnce: listener } });

    await ready();
    wrapper.unmount();
    callConfig('onSave', { blocks: [] });
    callConfig('onSave', { blocks: [] });

    expect(listener).toHaveBeenCalledTimes(1);
  });
});
