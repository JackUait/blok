import { createRawSnippet } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Blok } from '@/types';
import { BlockEntry, createBlockPortalRegistry } from '../src/block-portal-registry.svelte.js';
import { setHolder } from '../src/holder-map.js';
import { setRegistry } from '../src/registry-map.js';
import { asBlock } from './fixtures/component.js';
import { BlokContent, InstanceProbe, UseBlokHost } from './fixtures/components.js';
import { cleanup, renderComponent, settle } from './fixtures/harness.svelte.js';
import { bloks, lastBlok } from './fixtures/mock-blok.js';
import { getRegistry } from '../src/registry-map.js';

vi.mock('@bloklabs/core', async () => import('./fixtures/mock-blok.js'));

const makeEditor = (): { editor: Blok; holder: HTMLDivElement; scrollToBlock: ReturnType<typeof vi.fn> } => {
  const holder = document.createElement('div');
  const scrollToBlock = vi.fn();
  const editor = { blocks: { scrollToBlock } } as unknown as Blok;

  setHolder(editor, holder);
  setRegistry(editor, createBlockPortalRegistry());

  return { editor, holder, scrollToBlock };
};

beforeEach(() => {
  vi.clearAllMocks();
  bloks.instances = [];
  bloks.records = [];
});

afterEach(async () => {
  await cleanup();
  window.location.hash = '';
  vi.restoreAllMocks();
});

describe('BlokContent', () => {
  it('is an empty div for a null editor, with its attributes', () => {
    const { target } = renderComponent(BlokContent, { editor: null, id: 'x', 'data-blok-testid': 'y' });

    expect(target.innerHTML).toBe('<div id="x" data-blok-testid="y"></div>');
  });

  it('takes the holder, swaps it, and lets it go', async () => {
    const [one, two] = [makeEditor(), makeEditor()];
    const view = renderComponent(BlokContent, { editor: one.editor });
    const container = view.target.firstElementChild;

    expect(Array.from(container?.children ?? [])).toEqual([one.holder]);
    view.set({ editor: two.editor });
    expect(Array.from(container?.children ?? [])).toEqual([two.holder]);
    view.set({ editor: null });
    expect(container?.children).toHaveLength(0);
    view.set({ editor: one.editor });
    await view.destroy();
    expect(one.holder.parentElement).toBeNull();
  });

  it('stays put when another prop changes', () => {
    const { editor, holder } = makeEditor();
    const view = renderComponent(BlokContent, { editor, class: 'a' });
    const remove = vi.spyOn(holder, 'remove');

    view.set({ class: 'b' });
    expect(remove).not.toHaveBeenCalled();
  });

  it('leaves a holder that another container took', async () => {
    const { editor, holder } = makeEditor();
    const first = renderComponent(BlokContent, { editor });
    const second = renderComponent(BlokContent, { editor });

    await first.destroy();
    expect(holder.parentElement).toBe(second.target.firstElementChild);
  });

  it('does not throw for an editor it knows nothing about', () => {
    expect(() => renderComponent(BlokContent, { editor: { blocks: {} } as unknown as Blok })).not.toThrow();
  });

  it('drops children', () => {
    const children = createRawSnippet(() => ({ render: () => '<b>nope</b>' }));
    const { target } = renderComponent(BlokContent, { editor: null, children } as never);

    expect(target.innerHTML).toBe('<div></div>');
  });

  it('scrolls to the URL hash once the holder is in the page, once per editor', () => {
    window.location.hash = '#block%201';
    const { editor, holder, scrollToBlock } = makeEditor();

    scrollToBlock.mockImplementation(() => expect(holder.isConnected).toBe(true));
    const view = renderComponent(BlokContent, { editor });

    expect(scrollToBlock.mock.calls).toEqual([['block 1']]);
    view.set({ editor: null });
    view.set({ editor });
    expect(scrollToBlock).toHaveBeenCalledTimes(1);
  });

  it('passes a broken hash on as it is, and does nothing without one', () => {
    const plain = makeEditor();

    renderComponent(BlokContent, { editor: plain.editor });
    expect(plain.scrollToBlock).not.toHaveBeenCalled();

    window.location.hash = '#%ZZ';
    const broken = makeEditor();

    renderComponent(BlokContent, { editor: broken.editor });
    expect(broken.scrollToBlock).toHaveBeenCalledWith('%ZZ');
  });
});

describe.each(['content', 'attach'] as const)('block components through %s', (mode) => {
  const boot = async (extra: Record<string, unknown> = {}) => {
    const view = renderComponent(UseBlokHost, { config: {}, mode, ...extra });
    const blok = lastBlok();
    const registry = getRegistry(blok);
    const hostEl = document.createElement('div');

    (blok.config.holder as HTMLElement).appendChild(hostEl);
    registry?.register('a', new BlockEntry({ hostEl, component: asBlock(InstanceProbe), props: {} }));
    blok.resolveReady();
    await settle();

    return { view, blok, hostEl };
  };

  it('see the host contexts, also one set late, and their own editor', async () => {
    const { blok, hostEl, view } = await boot();

    expect(view.target.contains(hostEl)).toBe(true);
    expect(hostEl.textContent).toBe('host late ready');
    expect((hostEl.firstElementChild as HTMLElement & { editor?: unknown }).editor).toBe(blok);
  });

  it('go when the editor is hidden and come back when it is shown', async () => {
    const { view, hostEl } = await boot();

    view.set({ shown: false });
    expect(hostEl.textContent).toBe('');
    expect(bloks.records[0].destroyed).toBe(0);
    view.set({ shown: true });
    expect(hostEl.textContent).toBe('host late ready');
  });

  it('go when the host unmounts', async () => {
    const { view, hostEl } = await boot();

    await view.destroy();
    expect(hostEl.textContent).toBe('');
  });
});

describe('useBlokInstance', () => {
  it('is null outside an editor', () => {
    const { target } = renderComponent(InstanceProbe, {});

    expect(target.textContent?.trim()).toContain('none');
  });
});
