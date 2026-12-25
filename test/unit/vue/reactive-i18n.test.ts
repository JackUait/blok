/**
 * Reactive `i18n` in the Vue adapter — parity with React/Angular.
 *
 * `config.i18n` was consumed once at boot, so a host with a language switcher
 * had to recreate the editor (losing caret, focus and undo stack) to relabel
 * the UI. The locale, host message overrides and direction now flow through
 * the runtime `editor.i18n.update` API.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { defineComponent, h, nextTick, reactive } from 'vue';
import { mount, flushPromises } from '@vue/test-utils';

vi.mock('../../../src/blok', async () => await import('./mock-blok'));

import { blokRegistry } from './mock-blok';
import { useBlok } from '../../../packages/vue/src/useBlok';
import type { UseBlokConfig } from '../../../packages/vue/src/types';

async function mountReady(initial: UseBlokConfig): Promise<{ config: UseBlokConfig }> {
  const config = reactive({ ...initial });

  const Harness = defineComponent({
    setup() {
      useBlok(() => config);

      return () => h('div');
    },
  });

  mount(Harness);

  blokRegistry.last!.resolveReady();
  await flushPromises();

  return { config };
}

describe('useBlok reactive i18n', () => {
  beforeEach(() => {
    blokRegistry.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('pushes a locale change through editor.i18n.update', async () => {
    const { config } = await mountReady({ i18n: { locale: 'en' } });
    const instance = blokRegistry.last!;

    expect(instance.i18n.update).not.toHaveBeenCalled();

    config.i18n = { locale: 'ru' };
    await nextTick();

    expect(instance.i18n.update).toHaveBeenLastCalledWith({ locale: 'ru' });
  });

  it('pushes a config edited in place, at the top level and in messages', async () => {
    const { config } = await mountReady({ i18n: { locale: 'en', messages: { 'a11y.insertBlock': 'Add' } } });
    const instance = blokRegistry.last;

    if (config.i18n?.messages === undefined) {
      throw new Error('the harness lost i18n');
    }

    config.i18n.locale = 'fr';
    await nextTick();
    expect(instance?.i18n.update).toHaveBeenLastCalledWith({ locale: 'fr', messages: { 'a11y.insertBlock': 'Add' } });

    config.i18n.messages['a11y.insertBlock'] = 'Ajouter';
    await nextTick();
    expect(instance?.i18n.update).toHaveBeenLastCalledWith({ locale: 'fr', messages: { 'a11y.insertBlock': 'Ajouter' } });
  });

  it('pushes changed host messages', async () => {
    const { config } = await mountReady({ i18n: { locale: 'en' } });
    const instance = blokRegistry.last!;

    config.i18n = { locale: 'en', messages: { 'a11y.insertBlock': 'Add' } };
    await nextTick();

    expect(instance.i18n.update).toHaveBeenLastCalledWith({
      locale: 'en',
      messages: { 'a11y.insertBlock': 'Add' },
    });
  });

  it('does not re-push an identical config', async () => {
    const { config } = await mountReady({ i18n: { locale: 'ru' } });
    const instance = blokRegistry.last!;

    config.i18n = { locale: 'ru' };
    await nextTick();

    expect(instance.i18n.update).not.toHaveBeenCalled();
  });

  it('leaves i18n alone when the key is absent', async () => {
    await mountReady({ placeholder: 'write…' });

    expect(blokRegistry.last!.i18n.update).not.toHaveBeenCalled();
  });

  it('clears the direction when the host drops it', async () => {
    const { config } = await mountReady({ i18n: { locale: 'en', direction: 'rtl' } });
    const instance = blokRegistry.last!;

    config.i18n = { locale: 'en' };
    await nextTick();

    expect(instance.i18n.update).toHaveBeenLastCalledWith({ locale: 'en', direction: null });
  });

  it('clears the direction when the host drops the whole i18n key', async () => {
    const { config } = await mountReady({ i18n: { direction: 'rtl' } });
    const instance = blokRegistry.last!;

    config.i18n = undefined;
    await nextTick();

    expect(instance.i18n.update).toHaveBeenLastCalledWith({ direction: null });
  });
});
