import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IconArrowDiagonalSmall16, IconPageEmpty20 } from '../../../../src/components/icons';
import { PageLink } from '../../../../src/tools';
import type { PageConfig, PageInfo } from '../../../../src/tools/page/types';
import type { API, BlockToolConstructorOptions } from '../../../../types';
import type { PageLinkData } from '../../../../types/tools/page-link';

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const options = (
  data: PageLinkData,
  config: PageConfig = {},
  origin: 'load' | 'user' = 'load'
): BlockToolConstructorOptions<PageLinkData, PageConfig> => ({
  api: { i18n: { t: (key: string) => key } } as unknown as API,
  block: { dispatchChange: vi.fn() } as never,
  data,
  config,
  origin,
  readOnly: false,
});

describe('PageLink', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('saves only the target ID and never creates an owning page', async () => {
    const create = vi.fn();
    const link = new PageLink(options(
      { pageId: 'p1' },
      { create, resolve: () => ({ title: 'Roadmap' }) },
      'user'
    ));

    link.render();
    link.rendered();
    await flush();

    expect(link.save()).toEqual({ pageId: 'p1' });
    expect(create).not.toHaveBeenCalled();
    expect(PageLink).not.toHaveProperty('copyAsLink');
    expect(PageLink.acceptsChildren).toBe(false);
  });

  it('rejects an empty target instead of minting a page', async () => {
    const create = vi.fn();
    const link = new PageLink(options({ pageId: '' }, { create }, 'user'));

    link.render();
    link.rendered();
    await flush();

    expect(link.validate(link.save())).toBe(false);
    expect(create).not.toHaveBeenCalled();
  });

  it('shows allowed metadata and opens the target without an href', async () => {
    const open = vi.fn();
    const link = new PageLink(options(
      { pageId: 'p1' },
      { resolve: () => ({ title: 'Roadmap' }), open }
    ));
    const root = link.render();

    link.rendered();
    await flush();

    expect(root.textContent).toContain('Roadmap');
    expect(root.querySelector('a')?.hasAttribute('href')).toBe(false);

    const event = new KeyboardEvent('keydown', { key: 'Enter' });

    expect(link.onNavigationActivate(event)).toBe(true);
    expect(open).toHaveBeenCalledWith('p1', { event });
  });

  // USER 2026-12-22: a block dropped on a Link to page moves into the linked page, as Notion.
  it('names its page for a drop into it while the page opens', async () => {
    const link = new PageLink(options({ pageId: 'p1' }, { resolve: () => ({ title: 'Roadmap' }), trail: () => [] }));
    const root = link.render();

    link.rendered();
    await flush();

    expect(root.getAttribute('data-blok-drop-page')).toBe('p1');
  });

  // Without the trail a link to the page shown here would write that page's stored document.
  it('names no page for a drop when the host has no trail to tell the page shown here', async () => {
    const link = new PageLink(options({ pageId: 'p1' }, { resolve: () => ({ title: 'Roadmap' }) }));
    const root = link.render();

    link.rendered();
    await flush();

    expect(root.hasAttribute('data-blok-drop-page')).toBe(false);
  });

  it.each([
    ['missing', null],
    ['closed to the reader', { title: 'Secret', access: 'none' as const }],
  ])('names no page for a drop when the page is %s', async (_state, info) => {
    const link = new PageLink(options({ pageId: 'p1' }, { resolve: () => info, trail: () => [] }));
    const root = link.render();

    link.rendered();
    await flush();

    expect(root.hasAttribute('data-blok-drop-page')).toBe(false);
  });

  it('keeps resolved metadata without a URL when the host href throws', async () => {
    const link = new PageLink(options(
      { pageId: 'p1' },
      {
        resolve: () => ({ title: 'Roadmap' }),
        href: () => { throw new Error('URL unavailable'); },
      }
    ));
    const root = link.render();

    link.rendered();
    await flush();

    expect(root.textContent).toContain('Roadmap');
    expect(root.querySelector('a')?.hasAttribute('href')).toBe(false);
  });

  it('removes a stale URL when the host href later throws', async () => {
    let failHref = false;
    const link = new PageLink(options(
      { pageId: 'p1' },
      {
        resolve: () => ({ title: 'Roadmap' }),
        href: () => {
          if (failHref) {
            throw new Error('URL unavailable');
          }

          return '/pages/p1';
        },
      }
    ));
    const root = link.render();

    link.rendered();
    await flush();
    expect(root.querySelector('a')?.getAttribute('href')).toBe('/pages/p1');

    failHref = true;
    expect(() => link.setData({ pageId: 'p1' })).not.toThrow();
    expect(root.querySelector('a')?.hasAttribute('href')).toBe(false);
  });

  it('hides denied metadata and never calls href or open', async () => {
    const href = vi.fn(() => '/pages/secret-title');
    const open = vi.fn();
    const link = new PageLink(options(
      { pageId: 'p1' },
      {
        resolve: () => ({ access: 'none', title: 'Secret', icon: { type: 'emoji', value: 'X' } }),
        href,
        open,
      }
    ));
    const root = link.render();

    link.rendered();
    await flush();

    expect(root.textContent).toContain('tools.page.noAccess');
    expect(root.textContent).not.toContain('Secret');
    expect(root.textContent).not.toContain('X');
    expect(root.querySelector('a')?.hasAttribute('href')).toBe(false);
    expect(href).not.toHaveBeenCalled();
    expect(link.onNavigationActivate(new KeyboardEvent('keydown', { key: 'Enter' }))).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it('keeps the newest access result and unsubscribes on removal', async () => {
    const pending: Array<(info: PageInfo) => void> = [];
    const unsubscribe = vi.fn();
    let notify: (() => void) | undefined;
    const link = new PageLink(options(
      { pageId: 'p1' },
      {
        resolve: () => new Promise<PageInfo>((done) => pending.push(done)),
        subscribe: (_pageId, onChange) => {
          notify = onChange;

          return unsubscribe;
        },
      }
    ));
    const root = link.render();

    link.rendered();
    await flush();
    notify?.();
    await flush();

    expect(pending).toHaveLength(2);
    pending[1]?.({ access: 'none', title: 'Secret' });
    await flush();
    pending[0]?.({ title: 'Old visible title' });
    await flush();

    expect(root.textContent).toContain('tools.page.noAccess');
    expect(root.textContent).not.toContain('Secret');
    expect(root.textContent).not.toContain('Old visible title');

    link.removed();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  // Notion lays its small diagonal arrow on the icon of every link to page, whatever the icon is.
  describe('link arrow', () => {
    const arrowOf = async (info: PageInfo): Promise<Element | null> => {
      const link = new PageLink(options({ pageId: 'p1' }, { resolve: () => info }));
      const root = link.render();

      link.rendered();
      await flush();

      return root.querySelector('[data-blok-testid="page-link-arrow"]');
    };
    const drawing = (markup: string): string | null => {
      const holder = document.createElement('div');

      holder.innerHTML = markup;

      return holder.querySelector('svg')?.outerHTML ?? null;
    };

    it('lays the small diagonal arrow on the page icon', async () => {
      const arrow = await arrowOf({ title: 'Roadmap' });

      expect(arrow).not.toBeNull();
      expect(drawing(arrow?.innerHTML ?? '')).toBe(drawing(IconArrowDiagonalSmall16));
      expect(drawing(IconArrowDiagonalSmall16)).not.toBeNull();
      expect(arrow?.getAttribute('aria-hidden')).toBe('true');
    });

    it('lays it on an emoji or an image icon too', async () => {
      expect(await arrowOf({ title: 'Roadmap', icon: { type: 'emoji', value: '🚀' } })).not.toBeNull();
      expect(await arrowOf({ title: 'Roadmap', icon: { type: 'image', url: 'https://example.com/i.png' } })).not.toBeNull();
    });

    it('loads an image icon only near the screen', async () => {
      const arrow = await arrowOf({ title: 'Roadmap', icon: { type: 'image', url: 'https://example.com/i.png' } });

      expect(arrow?.closest('a')?.querySelector('img')?.getAttribute('loading')).toBe('lazy');
    });

    it('lays it on the bare sheet of an empty page', async () => {
      const link = new PageLink(options({ pageId: 'p1' }, { resolve: () => ({ title: 'Roadmap', empty: true }) }));
      const root = link.render();

      link.rendered();
      await flush();

      const sheet = root.querySelector('a svg');
      const expected = document.createElement('div');

      expected.innerHTML = IconPageEmpty20;
      expect(sheet?.innerHTML.trim()).toBe(expected.querySelector('svg')?.innerHTML.trim());
      expect(sheet?.getAttribute('viewBox')).toBe('3.875 2.375 12.25 15.25');
      expect(root.querySelector('[data-blok-testid="page-link-arrow"]')).not.toBeNull();
    });

    it('leaves the lock of a page the reader cannot open bare', async () => {
      expect(await arrowOf({ access: 'none', title: 'Secret' })).toBeNull();
    });
  });

  describe('draft status', () => {
    const renderLink = async (config: PageConfig): Promise<HTMLElement> => {
      const link = new PageLink(options({ pageId: 'p1' }, config));
      const root = link.render();

      link.rendered();
      await flush();

      return root;
    };

    const anchorOf = (root: HTMLElement): HTMLAnchorElement | null => root.querySelector('a');
    const badgeOf = (root: HTMLElement): HTMLElement | null =>
      root.querySelector<HTMLElement>('[data-blok-testid="page-draft-badge"]');

    it.each([
      ['a titled draft', { title: 'Roadmap', status: 'draft' as const }],
      ['an untitled draft', { status: 'draft' as const }],
    ])('shows the page block\'s draft badge for %s', async (_name, info) => {
      const root = await renderLink({ resolve: () => info });

      expect(anchorOf(root)?.getAttribute('data-blok-page-status')).toBe('draft');
      expect(badgeOf(root)?.textContent).toBe('tools.page.draft');
      expect(anchorOf(root)?.lastElementChild).toBe(badgeOf(root));
    });

    it.each([
      ['a published page', () => ({ title: 'Roadmap', status: 'published' as const })],
      ['a page with no status', () => ({ title: 'Roadmap' })],
      ['a denied draft', () => ({ access: 'none' as const, title: 'Roadmap', status: 'draft' as const })],
      ['a missing page', () => null],
      ['an unresolved page', () => new Promise<PageInfo>(() => undefined)],
    ])('shows no draft badge for %s', async (_name, resolve) => {
      const root = await renderLink({ resolve });

      expect(anchorOf(root)?.hasAttribute('data-blok-page-status')).toBe(false);
      expect(badgeOf(root)).toBeNull();
    });

    it('drops the badge when the host publishes the page', async () => {
      const state = { status: 'draft' as 'draft' | 'published' };
      let notify: (() => void) | undefined;
      const root = await renderLink({
        resolve: () => ({ title: 'Roadmap', status: state.status }),
        subscribe: (_id, onChange) => { notify = onChange; },
      });

      expect(badgeOf(root)).not.toBeNull();
      state.status = 'published';
      notify?.();
      await flush();

      expect(badgeOf(root)).toBeNull();
      expect(anchorOf(root)?.hasAttribute('data-blok-page-status')).toBe(false);
    });
  });
});
