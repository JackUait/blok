import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { createSSRApp, h, nextTick, reactive } from 'vue';
import { renderToString } from 'vue/server-renderer';

import { Breadcrumbs } from '../../../packages/vue/src/Breadcrumbs';
import type { BreadcrumbsProps } from '../../../packages/vue/src/types';
import type { PageSearchResult } from '@/types/tools/page';

const page = (id: string): PageSearchResult => ({ pageId: id, title: id });

const mounted: VueWrapper[] = [];

const mountCrumbs = (props: BreadcrumbsProps): VueWrapper => {
  const wrapper = mount(Breadcrumbs, { props, attrs: { 'data-testid': 'crumbs' }, attachTo: document.body });

  mounted.push(wrapper);

  return wrapper;
};

const host = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>('[data-testid="crumbs"]');

  if (found === null) {
    throw new Error('no crumbs host');
  }

  return found;
};

const crumbTexts = (): string[] =>
  Array.from(host().querySelectorAll('[data-blok-crumb]')).map((crumb) => crumb.textContent ?? '');

const menus = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('[data-blok-page-menu]'));

describe('Vue Breadcrumbs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    menus().forEach((menu) => menu.remove());
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('draws the trail into its own div, passing attributes through', () => {
    mountCrumbs({ trail: [page('Home'), page('Plans')] });

    expect(host().tagName).toBe('DIV');
    expect(host().querySelector('nav[data-blok-interface="breadcrumbs"]')).not.toBeNull();
    expect(crumbTexts()).toEqual(['Home', 'Plans']);
  });

  it('draws a new trail array without recreating the nav', async () => {
    const wrapper = mountCrumbs({ trail: [page('Home')] });
    const nav = host().querySelector('nav');

    await wrapper.setProps({ trail: [page('Home'), page('Ideas')] });

    expect(crumbTexts()).toEqual(['Home', 'Ideas']);
    expect(host().querySelector('nav')).toBe(nav);
  });

  it('draws a trail edited in place, without recreating the nav', async () => {
    const trail = reactive([page('Home')]);

    mountCrumbs({ trail });
    const nav = host().querySelector('nav');

    trail.push(page('Ideas'));
    await nextTick();
    expect(crumbTexts()).toEqual(['Home', 'Ideas']);

    trail[1].title = 'Plans';
    await nextTick();
    expect(crumbTexts()).toEqual(['Home', 'Plans']);
    expect(host().querySelector('nav')).toBe(nav);
  });

  it('reads a function trail once on mount', async () => {
    const trail = vi.fn(() => [page('Home')]);

    mountCrumbs({ trail });

    await vi.waitFor(() => expect(crumbTexts()).toEqual(['Home']));
    expect(trail).toHaveBeenCalledTimes(1);
  });

  it('reads the new function when the trail function changes', async () => {
    const wrapper = mountCrumbs({ trail: () => [page('Home')] });

    await vi.waitFor(() => expect(crumbTexts()).toEqual(['Home']));
    await wrapper.setProps({ trail: async () => [page('Home'), page('Plans')] });

    await vi.waitFor(() => expect(crumbTexts()).toEqual(['Home', 'Plans']));
  });

  it('switches between an array and a function trail', async () => {
    const wrapper = mountCrumbs({ trail: [page('Home')] });

    await wrapper.setProps({ trail: () => [page('Notes')] });
    await vi.waitFor(() => expect(crumbTexts()).toEqual(['Notes']));
    await wrapper.setProps({ trail: [page('Archive')] });

    expect(crumbTexts()).toEqual(['Archive']);
    expect(host().querySelectorAll('nav')).toHaveLength(1);
  });

  it('recreates the bar when the look changes, keeping the current trail', async () => {
    const wrapper = mountCrumbs({ trail: [page('Home')] });

    expect(host().querySelector('[data-blok-breadcrumb]')?.getAttribute('data-blok-breadcrumb')).toBe('bar');
    await wrapper.setProps({ trail: [page('Home'), page('Plans')], look: 'block' });

    expect(host().querySelector('[data-blok-breadcrumb]')?.getAttribute('data-blok-breadcrumb')).toBe('block');
    expect(crumbTexts()).toEqual(['Home', 'Plans']);
    expect(host().querySelectorAll('nav')).toHaveLength(1);
  });

  it('recreates the bar when the label changes', async () => {
    const wrapper = mountCrumbs({ trail: [page('Home')], label: 'Private' });
    const nav = host().querySelector('nav');

    await wrapper.setProps({ label: 'Team' });

    expect(host().querySelector('nav')).not.toBe(nav);
    expect(host().querySelectorAll('nav')).toHaveLength(1);
  });

  it('uses the latest page hooks without recreating the bar', async () => {
    const wrapper = mountCrumbs({ trail: [page('Home')], pages: { href: (id: string) => `/a/${id}` } });
    const nav = host().querySelector('nav');

    await wrapper.setProps({ trail: [page('Home'), page('Plans')], pages: { href: (id: string) => `/b/${id}` } });

    expect(host().querySelector('nav')).toBe(nav);
    expect(host().querySelector('[data-blok-crumb-page="Home"]')?.getAttribute('href')).toBe('/b/Home');
  });

  it('opens the sibling menu on hover when pages.children is set and navigator is not given', async () => {
    const children = vi.fn(async () => [page('Home'), page('Notes')]);

    mountCrumbs({ trail: [page('Home'), page('Plans')], pages: { children } });
    host().querySelector('[data-blok-crumb-page="Home"]')?.dispatchEvent(new PointerEvent('pointerenter'));

    await vi.waitFor(() => expect(menus()).toHaveLength(1));
    expect(children).toHaveBeenCalledWith(null);
  });

  it('removes the bar on unmount', async () => {
    const wrapper = mountCrumbs({ trail: [page('Home')] });
    const nav = document.querySelector('nav');

    mounted.splice(0);
    wrapper.unmount();
    await nextTick();

    expect(nav?.isConnected).toBe(false);
    expect(document.querySelector('nav')).toBeNull();
  });

  it('renders an empty div on the server and never reads the trail', async () => {
    const trail = vi.fn(() => [page('Home')]);
    const html = await renderToString(createSSRApp({ render: () => h(Breadcrumbs, { trail, id: 'crumbs' }) }));

    expect(html).toBe('<div id="crumbs"></div>');
    expect(trail).not.toHaveBeenCalled();
  });
});
