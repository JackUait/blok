import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PageSearchResult } from '@/types/tools/page';
import { Breadcrumbs } from '../src/Breadcrumbs';
import { solid } from '../src/solid-runtime';
import type { BreadcrumbsProps } from '../src/types';
import { cleanup, renderComponent, renderView, settle } from './fixtures/harness';
import { batched } from './fixtures/hosts';
import { makeStore } from './fixtures/make-store';

const page = (title: string): PageSearchResult => ({ pageId: title, title });
const trail = (...titles: string[]): PageSearchResult[] => titles.map(page);

const start = async (props: BreadcrumbsProps) => {
  const view = renderComponent<BreadcrumbsProps>(Breadcrumbs, props);

  await settle();

  return {
    ...view,
    async change(patch: Partial<BreadcrumbsProps>): Promise<void> {
      batched(() => view.set(patch));
      await settle();
    },
    nav: () => view.target.querySelector('nav'),
    crumbs: () => [...view.target.querySelectorAll('[data-blok-crumb]')].map((crumb) => crumb.textContent),
    href: (id: string) => view.target.querySelector(`[data-blok-crumb-page="${id}"]`)?.getAttribute('href'),
  };
};

beforeEach(() => vi.clearAllMocks());

afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
});

describe('Breadcrumbs', () => {
  it('draws the trail in its own div, and gives the div to ref', async () => {
    const seen = vi.fn();
    const { target, crumbs } = await start({
      trail: trail('Home', 'Page'),
      class: 'crumbs',
      ref: seen,
      ...({ children: 'not this' } as Record<string, unknown>),
    });

    expect(target.children).toHaveLength(1);
    expect(target.querySelector('.crumbs > nav[data-blok-interface="breadcrumbs"]')).not.toBeNull();
    expect(crumbs()).toEqual(['Home', 'Page']);
    expect(target.textContent).not.toContain('not this');
    expect(seen).toHaveBeenCalledExactlyOnceWith(target.firstElementChild);
  });

  it('draws a new trail in the same bar', async () => {
    const view = await start({ trail: trail('Home') });
    const before = view.nav();

    await view.change({ trail: trail('Other') });
    expect(view.crumbs()).toEqual(['Other']);
    expect(view.nav()).toBe(before);
  });

  it('follows a store trail edited in place, in the same bar', async () => {
    const live = makeStore({ trail: trail('Home') });
    const view = await start({ trail: live.store.trail });
    const before = view.nav();

    live.edit((draft) => {
      draft.trail.push(page('Deeper'));
    });
    await settle();
    expect(view.crumbs()).toEqual(['Home', 'Deeper']);
    live.edit((draft) => {
      Object.assign(draft.trail[1], { title: 'Renamed' });
    });
    await settle();
    expect(view.crumbs()).toEqual(['Home', 'Renamed']);
    expect(view.nav()).toBe(before);
  });

  it('draws a new array of the same pages, renamed in place', async () => {
    class Page implements PageSearchResult {
      public pageId = 'home';
      public name = 'Home';
      public get title(): string {
        return this.name;
      }
    }
    const model = new Page();
    const view = await start({ trail: [model] });

    expect(view.crumbs()).toEqual(['Home']);
    model.name = 'Start';
    await view.change({ trail: [model] });
    expect(view.crumbs()).toEqual(['Start']);
  });

  it('draws pages that point at each other', async () => {
    const home = { ...page('Home'), children: [] as PageSearchResult[] };
    const plans = { ...page('Plans'), parent: home };

    home.children.push(plans);
    const view = await start({ trail: [home, plans] });

    expect(view.crumbs()).toEqual(['Home', 'Plans']);
    await view.change({ trail: [home] });
    expect(view.crumbs()).toEqual(['Home']);

    const live = makeStore({ trail: [home, plans] });

    await view.change({ trail: live.store.trail });
    expect(view.crumbs()).toEqual(['Home', 'Plans']);
  });

  it('reads a function trail once, a new function again, and switches kinds', async () => {
    const [first, second] = [vi.fn(() => trail('One')), vi.fn(async () => trail('Two'))];
    const view = await start({ trail: first });

    expect(first).toHaveBeenCalledTimes(1);
    await view.change({ trail: second });
    expect(second).toHaveBeenCalledTimes(1);
    expect(view.crumbs()).toEqual(['Two']);
    await view.change({ trail: trail('Array') });
    expect(view.crumbs()).toEqual(['Array']);
    await view.change({ trail: first });
    expect(view.crumbs()).toEqual(['One']);
    expect(view.target.querySelectorAll('nav')).toHaveLength(1);
  });

  it('reads the newest function trail when a page on it changes', async () => {
    const listeners = new Map<string, () => void>();
    const view = await start({
      trail: () => trail('Old'),
      pages: {
        subscribe: (id, onChange) => {
          listeners.set(id, onChange);

          return () => listeners.delete(id);
        },
      },
    });

    await view.change({ trail: () => trail('New') });
    expect([...listeners.keys()]).toEqual(['New']);
    listeners.get('New')?.();
    await settle();
    expect(view.crumbs()).toEqual(['New']);
  });

  it.each([
    ['label', { label: 'Workspace' }],
    ['look', { look: 'block' }],
    ['nonce', { nonce: 'abc' }],
    ['navigator', { navigator: false }],
    ['messages', { messages: { 'toolNames.breadcrumb': 'Pfad' } }],
    ['the set of page hooks', { pages: { href: (id: string) => id } }],
  ] as const)('rebuilds the bar when %s changes, and keeps one nav', async (_key, patch) => {
    const view = await start({
      trail: trail('Home'),
      label: undefined,
      look: undefined,
      nonce: undefined,
      navigator: undefined,
      messages: undefined,
      pages: undefined,
    });
    const before = view.nav();

    await view.change({ ...patch, trail: trail('Home', 'Next') });
    expect(view.nav()).not.toBe(before);
    expect(view.target.querySelectorAll('nav')).toHaveLength(1);
    expect(view.crumbs()).toEqual(['Home', 'Next']);
  });

  it('keeps the bar when messages or pages are new objects that say the same', async () => {
    const messages = (): BreadcrumbsProps['messages'] => ({ 'toolNames.breadcrumb': 'Pfad' });
    const pages = (): BreadcrumbsProps['pages'] => ({ href: (id) => `/${id}` });
    const view = await start({ trail: trail('Home'), messages: messages(), pages: pages() });
    const [bar, crumb] = [view.nav(), view.target.querySelector('[data-blok-crumb]')];

    expect(bar?.getAttribute('aria-label')).toBe('Pfad');
    await view.change({ messages: messages(), pages: pages() });
    expect(view.nav()).toBe(bar);
    // Not drawn again either: a menu may be open on it.
    expect(view.target.querySelector('[data-blok-crumb]')).toBe(crumb);
  });

  it('keeps the bar when a parent that spreads its props changes another one', async () => {
    const all = solid.cell({ trail: trail('Home'), messages: { 'toolNames.breadcrumb': 'Pfad' }, other: 1 });
    const { target } = renderView(() =>
      solid.component(Breadcrumbs, {
        get trail() {
          return all.get().trail;
        },
        get messages() {
          return all.get().messages;
        },
      })
    );

    await settle();
    const crumb = target.querySelector('[data-blok-crumb]');

    all.set({ ...solid.untrack(() => all.get()), other: 2 });
    await settle();
    expect(target.querySelector('[data-blok-crumb]')).toBe(crumb);
    expect(crumb).not.toBeNull();
  });

  it('takes changed links with a new array of equal pages', async () => {
    const pages = (prefix: string): BreadcrumbsProps['pages'] => ({ href: (id) => `/${prefix}/${id}` });
    const view = await start({ trail: trail('Home', 'Page'), pages: pages('a') });
    const before = view.nav();

    expect(view.href('Home')).toBe('/a/Home');
    await view.change({ pages: pages('b'), trail: trail('Home', 'Page') });
    expect(view.nav()).toBe(before);
    expect(view.href('Home')).toBe('/b/Home');
  });

  it('calls the current page hooks', async () => {
    const [first, second] = [vi.fn(), vi.fn()];
    const children = vi.fn(async () => trail('Home', 'Notes'));
    const view = await start({ trail: trail('Home', 'Page'), pages: { open: first, children: async () => [] } });

    await view.change({ pages: { open: second, children } });
    const crumb = view.target.querySelector<HTMLElement>('[data-blok-crumb-page="Home"]');

    crumb?.click();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledExactlyOnceWith('Home', expect.anything());
    crumb?.dispatchEvent(new PointerEvent('pointerenter'));
    await vi.waitFor(() => expect(children).toHaveBeenCalledWith(null));
  });

  it('that throws in a hook of the host leaves the rest of the page alive', async () => {
    const reported = vi.fn();

    vi.stubGlobal('reportError', reported);
    const label = solid.cell('one');
    const { target } = renderView(() => [
      solid.component(Breadcrumbs, {
        trail: trail('Home', 'Page'),
        pages: {
          href: () => {
            throw new Error('no link');
          },
        },
      }),
      solid.element('p', { get children() { return () => label.get(); } }),
    ]);

    await settle();
    label.set('two');
    await settle();
    expect(target.querySelector('p')?.textContent).toBe('two');
    expect(reported).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: 'no link' }));
    vi.unstubAllGlobals();
  });

  it('removes the bar and its listeners on unmount', async () => {
    const stop = vi.fn();
    const view = await start({ trail: () => trail('Home'), pages: { subscribe: () => stop } });
    const container = view.target.firstElementChild;

    expect(view.crumbs()).toEqual(['Home']);
    view.destroy();
    await settle();
    expect(container?.querySelector('nav')).toBeNull();
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
