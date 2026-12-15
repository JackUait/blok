import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PageMenu, type PageMenuOptions } from '../../../../src/components/breadcrumbs/page-menu';
import type { PageSearchResult } from '../../../../src/tools/page/types';

const page = (id: string, extra: Partial<PageSearchResult> = {}): PageSearchResult => ({ pageId: id, title: `Page ${id}`, ...extra });

const anchor = document.createElement('button');

const options = (overrides: Partial<PageMenuOptions> = {}): PageMenuOptions => ({
  anchor,
  side: 'bottom',
  offset: 4,
  rows: [{ page: page('a') }, { page: page('b') }],
  untitled: 'New page',
  more: (count) => `${count} more`,
  loading: 'Loading…',
  ...overrides,
});

const menus = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('[data-blok-page-menu]'));
const rows = (menu: HTMLElement): HTMLElement[] => Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));
const rowTexts = (menu: HTMLElement): string[] => rows(menu).map((row) => row.textContent?.trim() ?? '');

describe('PageMenu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.append(anchor);
  });

  afterEach(() => {
    menus().forEach((menu) => menu.remove());
    anchor.remove();
    vi.restoreAllMocks();
  });

  it('lists its pages as menu items, placed off its anchor', () => {
    const menu = new PageMenu(options());

    menu.show();
    const [card] = menus();

    expect(card.getAttribute('role')).toBe('menu');
    expect(rowTexts(card)).toEqual(['Page a', 'Page b']);
    expect(card.getAttribute('data-side')).toBe('bottom');
    expect(card.style.position).toBe('fixed');
    menu.close();
    expect(menus()).toEqual([]);
  });

  it('shows 5 pages, then a "N more" row that lists the rest in place', () => {
    const menu = new PageMenu(options({ rows: ['1', '2', '3', '4', '5', '6', '7'].map((id) => ({ page: page(id) })), limit: 5 }));

    menu.show();
    const [card] = menus();
    const more = card.querySelector<HTMLElement>('[data-blok-page-menu-more]');

    expect(rowTexts(card)).toEqual(['Page 1', 'Page 2', 'Page 3', 'Page 4', 'Page 5', '2 more']);
    more?.click();
    expect(rowTexts(card)).toEqual(['Page 1', 'Page 2', 'Page 3', 'Page 4', 'Page 5', 'Page 6', 'Page 7']);
    menu.close();
  });

  it('marks the current page without a fill colour of its own', () => {
    const menu = new PageMenu(options({ rows: [{ page: page('a'), current: true }, { page: page('b') }] }));

    menu.show();
    const [current, other] = rows(menus()[0]);

    expect(current.getAttribute('aria-current')).toBe('page');
    expect(other.hasAttribute('aria-current')).toBe(false);
    menu.close();
  });

  it('puts the ↳ arrow only on rows that ask for it', () => {
    const menu = new PageMenu(options({ rows: [{ page: page('a') }, { page: page('b'), arrow: true }] }));

    menu.show();
    const [first, second] = rows(menus()[0]);

    expect(first.querySelector('[data-blok-page-menu-arrow]')).toBeNull();
    expect(second.querySelector('[data-blok-page-menu-arrow]')).not.toBeNull();
    menu.close();
  });

  it('gives a page with children a "›" in a card that opens submenus', () => {
    const menu = new PageMenu(options({ rows: [{ page: page('a', { hasChildren: true }) }, { page: page('b') }], onRowActive: vi.fn() }));

    menu.show();
    const [parent, leaf] = rows(menus()[0]);

    expect(parent.querySelector('[data-blok-page-menu-chevron]')).not.toBeNull();
    expect(leaf.querySelector('[data-blok-page-menu-chevron]')).toBeNull();
    menu.close();
  });

  it('opens a page on a plain click and closes', () => {
    const open = vi.fn();
    const onClose = vi.fn();
    const menu = new PageMenu(options({ open, href: (id) => `/p/${id}`, onClose }));

    menu.show();
    const [first] = rows(menus()[0]);
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });

    first.dispatchEvent(click);

    expect(first.getAttribute('href')).toBe('/p/a');
    expect(click.defaultPrevented).toBe(true);
    expect(open).toHaveBeenCalledWith('a', { event: click });
    expect(menus()).toEqual([]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows a section label over the pages', () => {
    const menu = new PageMenu(options({ label: 'Private' }));

    menu.show();
    expect(menus()[0].querySelector('[data-blok-page-menu-label]')?.textContent).toBe('Private');
    menu.close();
  });

  it('shows a busy label until its pages arrive', async () => {
    let resolve: (value: Array<{ page: PageSearchResult }>) => void = () => undefined;
    const menu = new PageMenu(options({ label: 'Private', rows: new Promise((done) => { resolve = done; }) }));

    menu.show();
    const [card] = menus();

    expect(card.getAttribute('aria-busy')).toBe('true');
    expect(card.querySelector('[data-blok-page-menu-spinner]')).not.toBeNull();
    resolve([{ page: page('x') }]);
    await Promise.resolve();
    await Promise.resolve();

    expect(card.hasAttribute('aria-busy')).toBe(false);
    expect(card.querySelector('[data-blok-page-menu-spinner]')).toBeNull();
    expect(rowTexts(card)).toEqual(['Page x']);
    menu.close();
  });

  it('moves through its rows with the arrow keys and closes on Escape, back to its anchor', () => {
    const onClose = vi.fn();
    const menu = new PageMenu(options({ onClose, rows: [{ page: page('a') }, { page: page('b') }, { page: page('c') }] }));

    menu.show({ focus: true });
    const card = menus()[0];
    const [a, b] = rows(card);

    expect(a).toHaveFocus();
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(b).toHaveFocus();
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(menus()).toEqual([]);
    expect(anchor).toHaveFocus();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
