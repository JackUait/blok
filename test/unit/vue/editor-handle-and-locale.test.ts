import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';

vi.mock('../../../src/blok', async () => await import('./mock-blok'));

import { blokRegistry, lastBlok } from './mock-blok';
import { BlokEditor, provideBlok } from '../../../packages/vue/src';

interface Handle {
  clear: () => Promise<void>;
  setReadOnly: (state?: boolean) => Promise<boolean>;
}

enableAutoUnmount(afterEach);

describe('BlokEditor clear() and setReadOnly()', () => {
  beforeEach(() => {
    blokRegistry.reset();
    vi.clearAllMocks();
  });
  afterEach(() => vi.restoreAllMocks());

  it('do nothing before the editor is ready', async () => {
    const handle = mount(BlokEditor).vm as unknown as Handle;

    await handle.clear();

    expect(await handle.setReadOnly(true)).toBe(false);
    expect(lastBlok().clear).not.toHaveBeenCalled();
    expect(lastBlok().readOnly.set).not.toHaveBeenCalled();
  });

  it('sets the given mode, or the opposite of the current one', async () => {
    const handle = mount(BlokEditor).vm as unknown as Handle;
    const editor = lastBlok();

    editor.resolveReady();
    await flushPromises();
    editor.readOnly.set.mockClear();
    editor.readOnly.set.mockImplementation((state: boolean) => Promise.resolve(state));

    expect(await handle.setReadOnly(false)).toBe(false);
    expect(await handle.setReadOnly()).toBe(true);
    editor.readOnly.isEnabled = true;
    expect(await handle.setReadOnly()).toBe(false);
  });

  it('shows a controlled document again when the host sends it after clear()', async () => {
    const blocks = [{ id: 'a', type: 'paragraph', data: { text: 'x' } }];
    const wrapper = mount(BlokEditor, { props: { data: { blocks } } });
    const editor = lastBlok();

    editor.resolveReady();
    await flushPromises();
    editor.render.mockClear();
    await (wrapper.vm as unknown as Handle).clear();
    expect(editor.clear).toHaveBeenCalledTimes(1);

    await wrapper.setProps({ data: { blocks: [...blocks] } });
    await flushPromises();
    expect(editor.render).toHaveBeenCalledTimes(1);
  });
});

describe('BlokEditor locale prop', () => {
  beforeEach(() => {
    blokRegistry.reset();
    vi.clearAllMocks();
  });
  afterEach(() => vi.restoreAllMocks());

  it('wins over i18n.locale and keeps the rest of i18n', () => {
    mount(BlokEditor, { props: { locale: 'ru', i18n: { locale: 'en', direction: 'ltr' } } });

    expect(lastBlok().config.i18n).toEqual({ locale: 'ru', direction: 'ltr' });
  });

  it('keeps the messages from provideBlok', () => {
    const messages = { 'blockSettings.delete': 'Weg' };

    mount(defineComponent({
      setup() {
        provideBlok({ i18n: { messages } });

        return () => h(BlokEditor, { locale: 'de' });
      },
    }));

    expect(lastBlok().config.i18n).toEqual({ locale: 'de', messages });
  });

  it('changes the language of the running editor', async () => {
    const wrapper = mount(BlokEditor, { props: { locale: 'en' } });

    lastBlok().resolveReady();
    await flushPromises();
    await wrapper.setProps({ locale: 'fr' });
    await flushPromises();

    expect(lastBlok().i18n.update).toHaveBeenLastCalledWith(expect.objectContaining({ locale: 'fr' }));
    expect(blokRegistry.instances).toHaveLength(1);
  });
});
