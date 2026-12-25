import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Breadcrumbs } from './fixtures/components.js';
import { cleanup, renderComponent, settle } from './fixtures/harness.svelte.js';
import type { PageSearchResult } from '@/types/tools/page';
import type { BreadcrumbsProps } from '../src/types.js';

const trail = (...titles: string[]): PageSearchResult[] => titles.map((title) => ({ pageId: title, title }));

const nav = (target: HTMLElement): HTMLElement | null => target.querySelector('nav');

beforeEach(() => vi.clearAllMocks());
afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
});

describe('Breadcrumbs', () => {
  it('draws the trail in its own div', async () => {
    const { target } = renderComponent(Breadcrumbs, { trail: trail('Home', 'Page'), class: 'crumbs' });

    await settle();
    expect(target.querySelector('.crumbs > nav')?.textContent).toContain('Home');
    expect(target.textContent).toContain('Page');
  });

  it('draws a new trail in the same bar', async () => {
    const view = renderComponent(Breadcrumbs, { trail: trail('Home') });

    await settle();
    const before = nav(view.target);

    view.set({ trail: trail('Other') });
    await settle();
    expect(nav(view.target)).toBe(before);
    expect(view.target.textContent).toContain('Other');
  });

  it('follows a $state trail edited in place', async () => {
    const live = $state(trail('Home'));
    const view = renderComponent(Breadcrumbs, { trail: live });

    await settle();
    live.push(...trail('Deeper'));
    await settle();
    expect(view.target.textContent).toContain('Deeper');
  });

  it('reads a function trail once, a new function again, and switches kinds', async () => {
    const [first, second] = [vi.fn(() => trail('One')), vi.fn(() => trail('Two'))];
    const view = renderComponent(Breadcrumbs, { trail: first });

    await settle();
    expect(first).toHaveBeenCalledTimes(1);
    view.set({ trail: second });
    await settle();
    expect(second).toHaveBeenCalledTimes(1);
    expect(view.target.textContent).toContain('Two');
    view.set({ trail: trail('Array') });
    await settle();
    expect(view.target.textContent).toContain('Array');
  });

  it.each([
    ['label', { label: 'Workspace' }],
    ['look', { look: 'block' }],
    ['nonce', { nonce: 'abc' }],
    ['navigator', { navigator: false }],
  ] as const)('rebuilds the bar when %s changes, and keeps one nav', async (_key, patch) => {
    const view = renderComponent(Breadcrumbs, { trail: trail('Home') });

    await settle();
    const before = nav(view.target);

    view.set(patch);
    await settle();
    expect(nav(view.target)).not.toBe(before);
    expect(view.target.querySelectorAll('nav')).toHaveLength(1);
    expect(view.target.textContent).toContain('Home');
  });

  it('uses the current page hooks in the same bar', async () => {
    const pages = (prefix: string): BreadcrumbsProps['pages'] => ({ href: (id) => `/${prefix}/${id}` });
    const view = renderComponent(Breadcrumbs, { trail: trail('Home', 'Page'), pages: pages('a') });

    await settle();
    const before = nav(view.target);

    view.set({ pages: pages('b') });
    await settle();
    expect(nav(view.target)).toBe(before);
    view.set({ trail: trail('Home', 'Next') });
    await settle();
    expect(view.target.querySelector('[data-blok-crumb-page="Home"]')?.getAttribute('href')).toBe('/b/Home');
  });

  it('removes the bar on unmount', async () => {
    const view = renderComponent(Breadcrumbs, { trail: trail('Home') });

    await settle();
    const container = view.target.firstElementChild;

    await view.destroy();
    expect(container?.querySelector('nav')).toBeNull();
  });
});
