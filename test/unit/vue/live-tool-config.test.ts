import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, ref, shallowRef, type ShallowRef } from 'vue';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';

vi.mock('../../../src/blok', async () => await import('./mock-blok'));

import { lastBlok, blokRegistry } from './mock-blok';
import { BlokContent, createVueBlock, createVueInlineTool, useBlok, type UseBlokConfig } from '../../../packages/vue/src';
import type { InlineTool, InlineToolConstructorOptions } from '@/types/tools';

type Tools = Record<string, unknown>;
type CoreTool = { class: unknown; config: Record<string, unknown>; toolbox?: unknown } & Record<string, unknown>;

class Vanilla {
  public render(): HTMLElement {
    return document.createElement('div');
  }

  public save(): Record<string, unknown> {
    return {};
  }
}

const coreTool = (name: string): CoreTool => (lastBlok().config.tools as Record<string, CoreTool>)[name];

const callAt = (value: unknown, ...args: unknown[]): unknown => {
  if (typeof value !== 'function') {
    throw new Error('not a function');
  }

  return Reflect.apply(value, undefined, args);
};

const mountTools = async (initial: Tools): Promise<ShallowRef<Tools>> => {
  const tools = shallowRef(initial);

  mount(defineComponent({
    setup() {
      const editor = useBlok(() => ({ tools: tools.value as UseBlokConfig['tools'] }));

      return () => h(BlokContent, { editor: editor.value });
    },
  }), { attachTo: document.body });
  lastBlok().resolveReady();
  await flushPromises();

  return tools;
};

enableAutoUnmount(afterEach);

describe('live tool config in Vue', () => {
  beforeEach(() => {
    blokRegistry.reset();
    vi.clearAllMocks();
    document.body.innerHTML = '';
  });

  afterEach(() => vi.restoreAllMocks());

  it('calls the function the host passes now, at any depth and beside class', async () => {
    const entry = (tag: string): Tools => ({
      a: {
        class: Vanilla,
        config: { upload: () => `config ${tag}`, menu: [{ onClick: () => `nested ${tag}` }] },
        pick: () => `flat ${tag}`,
      },
    });
    const tools = await mountTools(entry('old'));
    const { config, pick } = coreTool('a');
    const [item] = config.menu as { onClick: unknown }[];

    tools.value = entry('new');
    await nextTick();

    expect([callAt(config.upload), callAt(item.onClick), callAt(pick)]).toEqual(['config new', 'nested new', 'flat new']);
  });

  it('keeps the last function when the host stops passing one', async () => {
    const tools = await mountTools({ a: { class: Vanilla, config: { upload: () => 'old' } } });
    const { upload } = coreTool('a').config;

    tools.value = { a: { class: Vanilla, config: {} } };
    await nextTick();

    expect(callAt(upload)).toBe('old');
  });

  it('leaves refs, vnodes, components, classes and instances as the same objects', async () => {
    const config = {
      ref: ref(1),
      vnode: h('i'),
      component: { setup: () => () => null },
      model: class Model {},
      when: new Date(0),
    };

    await mountTools({ a: { class: Vanilla, config } });
    const given = coreTool('a').config;

    for (const key of Object.keys(config) as (keyof typeof config)[]) {
      expect(Object.is(given[key], config[key]), key).toBe(true);
    }
  });

  it('binds an object used in two places, and stops at a cycle', async () => {
    const make = (tag: string): Record<string, unknown> => {
      const shared = { run: () => tag };
      const config: Record<string, unknown> = { one: shared, two: shared };

      config.self = config;

      return config;
    };
    const tools = await mountTools({ a: { class: Vanilla, config: make('old') } });
    const { one, two } = coreTool('a').config as Record<string, { run: unknown }>;

    tools.value = { a: { class: Vanilla, config: make('new') } };
    await nextTick();

    expect([callAt(one.run), callAt(two.run)]).toEqual(['new', 'new']);
  });

  it('lets a method of a nested option object read and write what the host holds', async () => {
    const uploader = {
      token: 'old',
      uses: 0,
      upload(): string {
        this.uses += 1;

        return this.token;
      },
    };

    await mountTools({ a: { class: Vanilla, config: { uploader } } });
    const given = coreTool('a').config.uploader as typeof uploader;

    uploader.token = 'new';

    expect([given.token, given.upload(), uploader.uses]).toEqual(['new', 'new', 1]);
  });

  it('shows a changed option in a mounted block, and ignores an equal one', async () => {
    const renders: unknown[] = [];
    const Card = createVueBlock<{ text: string }, { size: number; onPick: () => string }>({
      type: 'card',
      propSchema: { text: { default: '' } },
      setup: ({ config }) => () => {
        renders.push(config.value.size);

        return h('b', { 'data-testid': 'card' }, `${config.value.size} ${config.value.onPick?.() ?? ''}`);
      },
    });
    const entry = (size: number, tag: string): Tools => ({ card: { class: Card, config: { size, onPick: () => tag } } });
    const tools = await mountTools(entry(1, 'a'));
    const tool = new Card({ data: {}, block: { id: 'c1' }, config: coreTool('card').config, readOnly: false } as unknown as ConstructorParameters<typeof Card>[0]);
    const host = tool.render();

    document.body.appendChild(host);
    await nextTick();
    expect(host.textContent).toBe('1 a');

    tools.value = entry(1, 'b');
    await nextTick();
    expect(renders).toEqual([1]);

    tools.value = entry(2, 'c');
    await nextTick();
    expect(host.textContent).toBe('2 c');
  });

  it('shows a changed option in a mounted inline tool', async () => {
    const Mark = createVueInlineTool<{ color: string }>({
      type: 'mark',
      setup: ({ config }) => () => h('i', config.value.color),
    });
    const tools = await mountTools({ mark: { class: Mark, config: { color: 'red' } } });
    const tool: InlineTool = new Mark({ config: coreTool('mark').config } as unknown as InlineToolConstructorOptions);
    const { icon } = tool.render() as { icon: HTMLElement };

    document.body.appendChild(icon);
    await nextTick();
    expect(icon.textContent).toBe('red');

    tools.value = { mark: { class: Mark, config: { color: 'blue' } } };
    await nextTick();
    expect(icon.textContent).toBe('blue');
  });
});

describe('live toolbox setting in Vue', () => {
  beforeEach(() => {
    blokRegistry.reset();
    vi.clearAllMocks();
    document.body.innerHTML = '';
  });

  afterEach(() => vi.restoreAllMocks());

  it('updates the running editor only when the setting changes', async () => {
    const tools = await mountTools({ a: { class: Vanilla, toolbox: { title: 'One' } } });

    tools.value = { a: { class: Vanilla, toolbox: { title: 'One' } } };
    await nextTick();
    expect(lastBlok().tools.update).not.toHaveBeenCalled();

    tools.value = { a: { class: Vanilla, toolbox: false } };
    await nextTick();
    tools.value = { a: { class: Vanilla } };
    await nextTick();

    expect(lastBlok().tools.update.mock.calls).toEqual([
      ['a', { toolbox: false }],
      ['a', { toolbox: undefined }],
    ]);
    expect(blokRegistry.instances).toHaveLength(1);
  });

  it('draws a Vue icon as markup and keeps a Vue title live', async () => {
    const title = ref('Card');
    const Card = createVueBlock({
      type: 'card',
      propSchema: {},
      toolbox: { icon: h('svg', { width: 20 }), title: { render: () => title.value }, titleKey: 'card' },
      setup: () => () => null,
    });

    await mountTools({ card: { class: Card } });
    const { icon, titleEl, titleKey } = coreTool('card').toolbox as { icon: string; titleEl: HTMLElement; titleKey: string };

    expect([icon, titleKey, titleEl.textContent]).toEqual(['<svg width="20"></svg>', 'card', 'Card']);
    expect(Card.toolbox).toEqual({ icon: '<svg width="20"></svg>', titleKey: 'card' });

    title.value = 'Karte';
    await nextTick();
    expect(titleEl.textContent).toBe('Karte');
  });

  it('brings the Vue title back when an editor that started with toolbox: false allows the tool', async () => {
    const Card = createVueBlock({
      type: 'card',
      propSchema: {},
      toolbox: { icon: '<svg></svg>', title: h('b', 'Card') },
      setup: () => () => null,
    });
    const tools = await mountTools({ card: { class: Card, toolbox: false } });

    expect(coreTool('card').toolbox).toBe(false);

    tools.value = { card: { class: Card } };
    await nextTick();
    const [, update] = lastBlok().tools.update.mock.calls[0] as [string, { toolbox: { titleEl: HTMLElement } }];

    expect(update.toolbox.titleEl.textContent).toBe('Card');
  });

  it('keeps the Vue title when the host sets only another icon, not when it sets a title', async () => {
    const Card = createVueBlock({
      type: 'card',
      propSchema: {},
      toolbox: { icon: '<svg></svg>', title: h('b', 'Card') },
      setup: () => () => null,
    });
    const tools = await mountTools({ card: { class: Card, toolbox: { icon: '<i></i>' } } });
    const { icon, titleEl } = coreTool('card').toolbox as { icon: string; titleEl?: HTMLElement };

    expect([icon, titleEl?.textContent]).toEqual(['<i></i>', 'Card']);

    tools.value = { card: { class: Card, toolbox: { title: 'Own' } } };
    await nextTick();
    expect(lastBlok().tools.update).toHaveBeenLastCalledWith('card', { toolbox: { title: 'Own' } });
  });
});
