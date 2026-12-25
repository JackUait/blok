// What `experimental.async` in a host's Svelte config turns on, for the whole page.
import 'svelte/internal/flags/async';
import { flushSync, tick } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OutputData } from '@/types';
import { Paragraph } from '../../../src/tools/paragraph';
import { BlockEntry, createBlockPortalRegistry } from '../src/block-portal-registry.svelte.js';
import { createSvelteBlock } from '../src/createSvelteBlock.js';
import { asBlock } from './fixtures/component.js';
import { BlokEditor, CounterBlock, type CounterData } from './fixtures/components.js';
import Fragile from './fixtures/Fragile.svelte';
import { cleanup, renderComponent, settle } from './fixtures/harness.svelte.js';

const Counter = createSvelteBlock<CounterData>({
  type: 'counter',
  propSchema: { count: { default: 0 }, label: { default: 'n' } },
  component: CounterBlock,
});
const doc = (count: number): OutputData => ({ blocks: [{ id: 'n', type: 'counter', data: { count } }] });

afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
});

describe('in the async mode of Svelte', () => {
  it('shows a broken block again once its props are fixed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const registry = createBlockPortalRegistry();
    const host = document.createElement('div');

    registry.attach(new Map());
    registry.register('a', new BlockEntry({ hostEl: host, component: asBlock(Fragile), props: { bad: true } }));
    await tick();
    registry.setProps('a', { bad: false });
    flushSync();
    await Promise.resolve();

    expect(host.querySelector('.fragile')?.textContent).toBe('fine');
  });

  it('draws, updates and saves a block, and undoes the change', async () => {
    const view = renderComponent(BlokEditor, { tools: { paragraph: Paragraph, counter: Counter }, data: doc(1) });

    await vi.waitFor(() => expect(view.app.instance()).not.toBeNull(), { timeout: 10_000 });
    await settle();
    const count = (): string | null | undefined => view.target.querySelector('.view')?.textContent;

    expect(count()).toBe('n:1');
    view.target.querySelector<HTMLElement>('.add')?.click();
    await settle();
    expect(count()).toBe('n:2');
    expect((await view.app.save())?.blocks[0].data).toEqual({ count: 2, label: 'n' });

    view.app.instance()?.history.undo();
    await vi.waitFor(() => expect(count()).toBe('n:1'));
  }, 20_000);
});
