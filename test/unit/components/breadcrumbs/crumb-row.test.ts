import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildCrumbRow, type CrumbRowOptions } from '../../../../src/components/breadcrumbs/crumb-row';
import type { PageSearchResult } from '../../../../src/tools/page/types';
import { watchImageSources } from '../../helpers/watch-sources';

const trail = (count: number): PageSearchResult[] =>
  Array.from({ length: count }, (_, index) => ({ pageId: `p${index + 1}`, title: `Page ${index + 1}` }));

const options = (overrides: Partial<CrumbRowOptions> = {}): CrumbRowOptions => ({
  look: 'block',
  untitled: 'New page',
  moreLabel: 'Show hidden pages',
  onMore: vi.fn(),
  ...overrides,
});

const crumbs = (row: HTMLElement): HTMLElement[] => Array.from(row.querySelectorAll<HTMLElement>('[data-blok-crumb]'));
const texts = (row: HTMLElement): string[] => crumbs(row).map((crumb) => crumb.textContent ?? '');

describe('buildCrumbRow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // USER 2026-12-21: a block dropped on a crumb moves into that page; the current page takes no drop.
  it('names the page of every crumb above the current one for a drop', () => {
    const row = buildCrumbRow(trail(3), options());
    const [root, middle, current] = crumbs(row);

    expect(root.getAttribute('data-blok-drop-page')).toBe('p1');
    expect(middle.getAttribute('data-blok-drop-page')).toBe('p2');
    expect(current.hasAttribute('data-blok-drop-page')).toBe(false);
  });

  it('links every page above the current one and marks the current one', () => {
    const row = buildCrumbRow(trail(3), options({ href: (id) => `/p/${id}` }));
    const [root, middle, current] = crumbs(row);

    expect(texts(row)).toEqual(['Page 1', 'Page 2', 'Page 3']);
    expect(root.tagName).toBe('A');
    expect(root.getAttribute('href')).toBe('/p/p1');
    expect(middle.getAttribute('href')).toBe('/p/p2');
    expect(current.tagName).not.toBe('A');
    expect(current.getAttribute('aria-current')).toBe('page');
  });

  it('puts an aria-hidden "/" between crumbs', () => {
    const row = buildCrumbRow(trail(3), options());
    const separators = Array.from(row.querySelectorAll('[data-blok-crumb-separator]'));

    expect(separators.map((sep) => sep.textContent)).toEqual(['/', '/']);
    expect(separators.every((sep) => sep.getAttribute('aria-hidden') === 'true')).toBe(true);
  });

  it('names an untitled page "New page", in normal ink', () => {
    const row = buildCrumbRow([{ pageId: 'a' }, { pageId: 'b', title: '' }], options());

    expect(texts(row)).toEqual(['New page', 'New page']);
  });

  it('draws an emoji icon before the title and marks the crumb', () => {
    const row = buildCrumbRow([{ pageId: 'a', title: 'Mid', icon: { type: 'emoji', value: '🦽' } }, { pageId: 'b', title: 'Leaf' }], options());
    const [withIcon, without] = crumbs(row);

    expect(withIcon.querySelector('[data-blok-crumb-icon]')?.textContent).toBe('🦽');
    expect(withIcon.hasAttribute('data-icon')).toBe(true);
    expect(without.querySelector('[data-blok-crumb-icon]')).toBeNull();
    expect(without.hasAttribute('data-icon')).toBe(false);
  });

  it('opens a page through `open` on a plain click, and leaves modified clicks to the browser', () => {
    const open = vi.fn();
    const row = buildCrumbRow(trail(2), options({ href: (id) => `/p/${id}`, open }));
    const [root] = crumbs(row);
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    const withMeta = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, metaKey: true });

    root.dispatchEvent(plain);
    root.dispatchEvent(withMeta);

    expect(plain.defaultPrevented).toBe(true);
    expect(withMeta.defaultPrevented).toBe(false);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('p1', { event: plain });
  });

  it('hands a click, Enter or Space on the current page to onCurrent, and never to open', () => {
    const open = vi.fn();
    const onCurrent = vi.fn();
    const row = buildCrumbRow(trail(2), options({ open, onCurrent }));
    const current = crumbs(row)[1];

    expect(current.getAttribute('role')).toBe('button');
    expect(current.tabIndex).toBe(0);
    current.click();
    current.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    current.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    current.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));

    expect(onCurrent).toHaveBeenCalledTimes(3);
    expect(open).not.toHaveBeenCalled();
  });

  it('folds past 4 pages into "…", which hands over the hidden pages', () => {
    const onMore = vi.fn();
    const row = buildCrumbRow(trail(7), options({ onMore }));
    const more = row.querySelector<HTMLElement>('[data-blok-crumb-more]');

    expect(texts(row)).toEqual(['Page 1', 'Page 5', 'Page 6', 'Page 7']);
    expect(more?.textContent).toBe('...');
    expect(more?.getAttribute('aria-haspopup')).toBe('menu');
    expect(more?.getAttribute('aria-label')).toBe('Show hidden pages');

    more?.click();

    expect(onMore).toHaveBeenCalledWith(more, [
      expect.objectContaining({ pageId: 'p2' }),
      expect.objectContaining({ pageId: 'p3' }),
      expect.objectContaining({ pageId: 'p4' }),
    ]);
  });

  it('keeps a "/" after "…"', () => {
    const row = buildCrumbRow(trail(5), options());
    const kind = (child: Element): string => {
      if (child.hasAttribute('data-blok-crumb-more')) {
        return '...';
      }

      return child.hasAttribute('data-blok-crumb-separator') ? '/' : 'crumb';
    };
    const parts = Array.from(row.children).map(kind);

    expect(parts).toEqual(['crumb', '/', '...', '/', 'crumb', '/', 'crumb', '/', 'crumb']);
  });

  it('folds a bar past 3 pages', () => {
    const row = buildCrumbRow(trail(4), options({ look: 'bar' }));

    expect(row.getAttribute('data-blok-breadcrumb')).toBe('bar');
    expect(texts(row)).toEqual(['Page 1', 'Page 3', 'Page 4']);
  });

  it('loads the pages\' picture icons only near the screen', () => {
    const sources = watchImageSources();

    buildCrumbRow([{ pageId: 'p1', title: 'Home', icon: { type: 'image', url: 'https://example.com/i.png' } }], options());

    expect(sources).toEqual([{ src: 'https://example.com/i.png', loading: 'lazy' }]);
  });
});
