import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSSRApp, defineComponent, effectScope, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { mount } from '@vue/test-utils';
import { Blok } from '../../../src/blok';
import { useBlokReady } from '../../../packages/vue/src';

const Page = defineComponent({
  setup() {
    const ready = useBlokReady();

    return () => h('p', String(ready.value));
  },
});

describe('useBlokReady subscriptions', () => {
  const live = { count: 0 };

  beforeEach(() => {
    vi.clearAllMocks();
    live.count = 0;
    const real = Blok.subscribeReady.bind(Blok);

    vi.spyOn(Blok, 'subscribeReady').mockImplementation((listener) => {
      const off = real(listener);

      live.count += 1;

      return () => {
        live.count -= 1;
        off();
      };
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it('leaves none behind after a page is rendered on the server', async () => {
    await renderToString(createSSRApp(Page));

    expect(live.count).toBe(0);
  });

  it('holds one while mounted and drops it on unmount', () => {
    const wrapper = mount(Page);

    expect(live.count).toBe(1);
    wrapper.unmount();
    expect(live.count).toBe(0);
  });

  it('subscribes in an effect scope outside any component, and drops it with the scope', () => {
    const scope = effectScope();

    scope.run(() => useBlokReady());

    expect(live.count).toBe(1);
    scope.stop();
    expect(live.count).toBe(0);
  });
});
