import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Breadcrumbs } from '../../../../src/components/breadcrumbs';
import type { PageSearchResult } from '../../../../src/tools/page/types';

const page = (id: string, extra: Partial<PageSearchResult> = {}): PageSearchResult => ({ pageId: id, title: id, ...extra });

const TREE: Record<string, PageSearchResult[]> = {
  root: [page('Home', { hasChildren: true }), page('Notes'), page('Archive', { hasChildren: true }), page('Tasks', { views: [{ viewId: 'v1', name: 'Table', type: 'table' }, { viewId: 'v2', name: 'Board', type: 'board' }] })],
  Home: [page('Plans', { hasChildren: true }), page('Ideas')],
  Plans: [page('Q1'), page('Q2')],
  Archive: [page('Old')],
};

const children = vi.fn(async (id: string | null): Promise<readonly PageSearchResult[]> => TREE[id ?? 'root'] ?? []);

const settle = async (ms: number): Promise<void> => {
  await vi.advanceTimersByTimeAsync(ms);
};

const menus = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('[data-blok-page-menu]'));
const rowTexts = (menu: HTMLElement): string[] =>
  Array.from(menu.querySelectorAll('[data-blok-page-menu-row]')).map((row) => row.textContent ?? '');
const crumb = (holder: HTMLElement, title: string): HTMLElement => {
  const found = Array.from(holder.querySelectorAll<HTMLElement>('[data-blok-crumb]')).find((el) => el.textContent === title);

  if (found === undefined) {
    throw new Error(`no crumb ${title}`);
  }

  return found;
};

describe('Breadcrumbs', () => {
  const holder = document.createElement('div');

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    document.body.append(holder);
  });

  afterEach(() => {
    // Escape closes a card for real: a bare remove would leave its page lock on.
    menus().forEach((menu) => menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    holder.replaceChildren();
    holder.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('draws the trail as a bar of crumbs in the holder', () => {
    const crumbs = new Breadcrumbs({ holder, trail: [page('Home'), page('Plans'), page('Q1')], pages: { href: (id) => `/p/${id}` } });
    const nav = holder.querySelector('nav');

    expect(nav?.getAttribute('aria-label')).toBe('Breadcrumb');
    expect(nav?.querySelector('[data-blok-breadcrumb]')?.getAttribute('data-blok-breadcrumb')).toBe('bar');
    expect(crumb(holder, 'Home').getAttribute('href')).toBe('/p/Home');
    expect(crumb(holder, 'Q1').getAttribute('aria-current')).toBe('page');
    crumbs.destroy();
    expect(holder.querySelector('nav')).toBeNull();
  });

  it('opens a menu of the hovered crumb\'s siblings after 115ms, with the section label over the top level', async () => {
    const crumbs = new Breadcrumbs({ holder, trail: [page('Home'), page('Plans')], pages: { children }, label: 'Private' });

    crumb(holder, 'Home').dispatchEvent(new PointerEvent('pointerenter'));
    await settle(100);
    expect(menus()).toEqual([]);
    await settle(20);

    const [menu] = menus();

    expect(children).toHaveBeenCalledWith(null);
    expect(menu.querySelector('[data-blok-page-menu-label]')?.textContent).toBe('Private');
    expect(rowTexts(menu)).toEqual(['Home', 'Notes', 'Archive', 'Tasks']);
    expect(menu.querySelector('[aria-current="page"]')?.textContent).toBe('Home');
    crumbs.destroy();
  });

  it('lists a deeper crumb\'s siblings under its parent, with no label', async () => {
    const crumbs = new Breadcrumbs({ holder, trail: [page('Home'), page('Plans')], pages: { children }, label: 'Private' });

    crumb(holder, 'Plans').dispatchEvent(new PointerEvent('pointerenter'));
    await settle(120);

    const [menu] = menus();

    expect(children).toHaveBeenCalledWith('Home');
    expect(menu.querySelector('[data-blok-page-menu-label]')).toBeNull();
    expect(rowTexts(menu)).toEqual(['Plans', 'Ideas']);
    crumbs.destroy();
  });

  it('opens a row\'s children beside its card on hover, and closes them when another row is hovered', async () => {
    const crumbs = new Breadcrumbs({ holder, trail: [page('Home'), page('Plans')], pages: { children } });

    crumb(holder, 'Home').dispatchEvent(new PointerEvent('pointerenter'));
    await settle(120);
    const home = menus()[0].querySelector<HTMLElement>('[data-blok-page-menu-page="Home"]');

    home?.dispatchEvent(new PointerEvent('pointerenter'));
    await settle(120);
    expect(menus().map(rowTexts)).toEqual([['Home', 'Notes', 'Archive', 'Tasks'], ['Plans', 'Ideas']]);
    expect(home?.hasAttribute('data-open')).toBe(true);

    menus()[0].querySelector<HTMLElement>('[data-blok-page-menu-page="Notes"]')?.dispatchEvent(new PointerEvent('pointerenter'));
    await settle(120);
    expect(menus().map(rowTexts)).toEqual([['Home', 'Notes', 'Archive', 'Tasks']]);
    crumbs.destroy();
  });

  it('lists a database page\'s views under "Views", and opens the page at the picked view', async () => {
    const open = vi.fn();
    const crumbs = new Breadcrumbs({ holder, trail: [page('Home'), page('Plans')], pages: { children, open } });

    crumb(holder, 'Home').dispatchEvent(new PointerEvent('pointerenter'));
    await settle(120);
    const tasks = menus()[0].querySelector<HTMLElement>('[data-blok-page-menu-page="Tasks"]');

    expect(tasks?.querySelector('[data-blok-page-menu-chevron]')).not.toBeNull();
    tasks?.dispatchEvent(new PointerEvent('pointerenter'));
    await settle(120);
    const views = menus()[1];

    expect(views.querySelector('[data-blok-page-menu-label]')?.textContent).toBe('Views');
    expect(rowTexts(views)).toEqual(['Table', 'Board']);
    expect(views.querySelectorAll('[data-blok-page-menu-icon] svg')).toHaveLength(2);
    expect(children).not.toHaveBeenCalledWith('Tasks');

    views.querySelectorAll<HTMLElement>('[data-blok-page-menu-row]')[1].click();

    expect(open).toHaveBeenCalledWith('Tasks', expect.objectContaining({ viewId: 'v2' }));
    expect(menus()).toEqual([]);
    crumbs.destroy();
  });

  it('holds the page still while a card is open; a tall card scrolls its own body', async () => {
    const crumbs = new Breadcrumbs({ holder, trail: [page('Home'), page('Plans')], pages: { children } });
    const wheel = (target: EventTarget, deltaY: number): boolean =>
      target.dispatchEvent(new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true }));

    crumb(holder, 'Home').dispatchEvent(new PointerEvent('pointerenter'));
    await settle(120);
    expect(wheel(document.body, 100)).toBe(false);
    expect(wheel(menus()[0], 100)).toBe(false);

    // Notion caps the card at 70vh; past that its body scrolls, and only it.
    const body = menus()[0].querySelector<HTMLElement>('[data-blok-page-menu-body]');

    if (body === null) {
      throw new Error('no body');
    }

    expect(body.hasAttribute('data-blok-thumb-scroller')).toBe(true);
    Object.defineProperty(body, 'scrollHeight', { value: 900, configurable: true });
    Object.defineProperty(body, 'clientHeight', { value: 630, configurable: true });

    expect(wheel(body.querySelector('[data-blok-page-menu-row]') ?? body, 100)).toBe(true);
    expect(wheel(body, -100)).toBe(false);

    document.dispatchEvent(new Event('scroll'));

    expect(menus()).toHaveLength(1);

    crumbs.destroy();

    expect(wheel(document.body, 100)).toBe(true);
  });

  it('holds the page still under the scroll keys while a card is open', async () => {
    const crumbs = new Breadcrumbs({ holder, trail: [page('Home'), page('Plans')], pages: { children } });
    const press = (key: string): boolean =>
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

    crumb(holder, 'Home').dispatchEvent(new PointerEvent('pointerenter'));
    await settle(120);

    expect(press('PageDown')).toBe(false);
    expect(press(' ')).toBe(false);
    expect(press('a')).toBe(true);

    crumbs.destroy();

    expect(press('PageDown')).toBe(true);
  });

  it('closes every card 200ms after the pointer leaves, and keeps them while it comes back', async () => {
    const crumbs = new Breadcrumbs({ holder, trail: [page('Home'), page('Plans')], pages: { children } });
    const home = crumb(holder, 'Home');

    home.dispatchEvent(new PointerEvent('pointerenter'));
    await settle(120);
    home.dispatchEvent(new PointerEvent('pointerleave'));
    await settle(100);
    menus()[0].dispatchEvent(new PointerEvent('pointerenter'));
    await settle(300);
    expect(menus()).toHaveLength(1);

    menus()[0].dispatchEvent(new PointerEvent('pointerleave'));
    await settle(190);
    expect(menus()).toHaveLength(1);
    await settle(20);
    expect(menus()).toEqual([]);
    crumbs.destroy();
  });

  it('opens no menus without a `children` hook, or with `navigator: false`', async () => {
    const bare = new Breadcrumbs({ holder, trail: [page('Home'), page('Plans')] });

    crumb(holder, 'Home').dispatchEvent(new PointerEvent('pointerenter'));
    await settle(300);
    expect(menus()).toEqual([]);
    bare.destroy();

    const off = new Breadcrumbs({ holder, trail: [page('Home'), page('Plans')], pages: { children }, navigator: false });

    crumb(holder, 'Home').dispatchEvent(new PointerEvent('pointerenter'));
    await settle(300);
    expect(menus()).toEqual([]);
    expect(children).not.toHaveBeenCalled();
    off.destroy();
  });

  it('unfolds the hidden crumbs in place when "…" is pressed', () => {
    const crumbs = new Breadcrumbs({ holder, trail: ['a', 'b', 'c', 'd', 'e'].map((id) => page(id)) });
    const titles = (): string[] => Array.from(holder.querySelectorAll('[data-blok-crumb]')).map((el) => el.textContent ?? '');

    expect(titles()).toEqual(['a', 'd', 'e']);
    holder.querySelector<HTMLElement>('[data-blok-crumb-more]')?.click();
    expect(titles()).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(holder.querySelector('[data-blok-crumb-more]')).toBeNull();
    crumbs.destroy();
  });

  it('takes a new trail, and reads one from a function', async () => {
    const crumbs = new Breadcrumbs({ holder, trail: async () => [page('Home')] });

    await settle(0);
    expect(holder.textContent).toBe('Home');
    crumbs.setTrail([page('Home'), page('Plans')]);
    expect(Array.from(holder.querySelectorAll('[data-blok-crumb]')).map((el) => el.textContent)).toEqual(['Home', 'Plans']);
    crumbs.destroy();
  });

  it('scrolls the page to its top on a click on the current page', () => {
    const crumbs = new Breadcrumbs({ holder, trail: [page('Home'), page('Plans')] });
    const windowScroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);

    crumb(holder, 'Plans').click();

    expect(windowScroll).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
    crumbs.destroy();
  });

  it('opens a page through `open` from a row and closes its cards', async () => {
    const open = vi.fn();
    const crumbs = new Breadcrumbs({ holder, trail: [page('Home'), page('Plans')], pages: { children, open } });

    crumb(holder, 'Home').dispatchEvent(new PointerEvent('pointerenter'));
    await settle(120);
    menus()[0].querySelector<HTMLElement>('[data-blok-page-menu-page="Notes"]')?.click();

    expect(open).toHaveBeenCalledWith('Notes', expect.anything());
    expect(menus()).toEqual([]);
    crumbs.destroy();
  });
});
