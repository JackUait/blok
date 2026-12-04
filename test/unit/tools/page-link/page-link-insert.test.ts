import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IconPageLink20 } from '../../../../src/components/icons';
import { PageLink } from '../../../../src/tools';
import type { PageConfig, PageSearchResult } from '../../../../src/tools/page/types';
import type { API, ToolboxConfigEntry } from '../../../../types';
import { menuWidthPx } from '../../../../src/components/utils/popover/menu-width';

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const api = { i18n: { t: (key: string) => key } } as unknown as API;

const entries = (): ToolboxConfigEntry[] => {
  const toolbox = PageLink.toolbox;

  return Array.isArray(toolbox) ? toolbox : [toolbox];
};

const searchInput = (): HTMLInputElement | null =>
  document.querySelector<HTMLInputElement>('[data-blok-testid="page-picker-search-input"]');

const options = (): HTMLElement[] =>
  [...document.querySelectorAll<HTMLElement>('[data-blok-testid="page-picker-option"]')];

const type = (value: string): void => {
  const input = searchInput();

  if (input === null) {
    throw new Error('no search field');
  }
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

const press = (key: string): void => {
  searchInput()?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
};

describe('PageLink toolbox entry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is "Link to page" in Basic blocks, with the page-link icon and a drawing', () => {
    const [entry] = entries();

    expect(entries()).toHaveLength(1);
    expect(entry.titleKey).toBe('pageLink');
    expect(entry.section).toBe('basic');
    expect(entry.icon).toBe(IconPageLink20);
    expect(entry.searchTerms).toEqual(expect.arrayContaining(['link to page', 'link', 'page']));
    expect(entry.preview?.descriptionKey).toBe('toolbox.preview.pageLink');
  });

  it('shows only when page-link has a search hook', () => {
    const search = (): Promise<PageSearchResult[]> => Promise.resolve([]);

    expect(PageLink.filterToolbox(entries(), {})).toEqual([]);
    expect(PageLink.filterToolbox(entries(), { resolve: () => null })).toEqual([]);
    expect(PageLink.filterToolbox(entries(), { search })).toEqual(entries());
  });

  it('has no prepareInsert, so API and agent inserts take their pageId as is', () => {
    expect(PageLink).not.toHaveProperty('prepareInsert');
  });
});

describe('PageLink.pickInsert', () => {
  let anchor: HTMLElement;

  beforeEach(() => {
    vi.clearAllMocks();
    anchor = document.createElement('div');
    anchor.contentEditable = 'true';
    document.body.append(anchor);
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  const pick = (config: PageConfig, signal = new AbortController().signal): Promise<{ pageId: string }> =>
    PageLink.pickInsert(config, { api, anchor, signal });

  it('opens a picker with its own search field and lists every visible page', async () => {
    const search = vi.fn((_query: string) => Promise.resolve<PageSearchResult[]>([
      { pageId: 'p1', title: 'Roadmap', path: ['Work'], status: 'draft' },
      { pageId: 'p2', title: 'Secret', access: 'none' },
    ]));

    void pick({ search }).catch(() => undefined);
    await flush();

    expect(searchInput()).toHaveFocus();
    expect(searchInput()?.placeholder).toBe('tools.page.search');
    expect(search).toHaveBeenCalledWith('');
    expect(options().map((option) => option.textContent)).toEqual(['Roadmaptools.page.draftWork']);
  });

  // Same page picker as with the block's search: the same fixed width, not sized by page titles.
  it('opens at the Link to page width of the table, capped by the window, with its own search field too', async () => {
    void pick({ search: vi.fn(() => Promise.resolve<PageSearchResult[]>([{ pageId: 'p1', title: 'Roadmap' }])) }).catch(() => undefined);
    await flush();

    const popover = options()[0]?.closest<HTMLElement>('[data-blok-popover]');

    expect(popover?.style.getPropertyValue('--width')).toBe(`min(${menuWidthPx('link-to-page', 'en')}, calc(100vw - 32px))`);
  });

  it('filters by resolve, as "@" does', async () => {
    const config: PageConfig = {
      search: () => Promise.resolve([{ pageId: 'p1', title: 'Old' }, { pageId: 'p2', title: 'Gone' }]),
      resolve: (pageId) => (pageId === 'p1' ? { title: 'Roadmap' } : null),
    };

    void pick(config).catch(() => undefined);
    await flush();

    expect(options().map((option) => option.textContent)).toEqual(['Roadmap']);
  });

  it('searches as the user types and ignores a slower, older answer', async () => {
    const answers = new Map<string, (results: PageSearchResult[]) => void>();
    const search = (query: string): Promise<PageSearchResult[]> =>
      new Promise((resolve) => answers.set(query, resolve));

    void pick({ search }).catch(() => undefined);
    type('road');
    answers.get('road')?.([{ pageId: 'p1', title: 'Roadmap' }]);
    await flush();
    answers.get('')?.([{ pageId: 'p9', title: 'Everything' }]);
    await flush();

    expect(options().map((option) => option.textContent)).toEqual(['Roadmap']);
  });

  it('shows Nothing found when no page matches', async () => {
    void pick({ search: () => Promise.resolve([]) }).catch(() => undefined);
    await flush();

    const empty = document.querySelector('[data-blok-testid="popover-nothing-found"]');

    expect(empty?.classList.contains('hidden')).toBe(false);
    expect(empty?.textContent).toContain('popover.nothingFound');
  });

  it('answers the picked page and closes', async () => {
    const picked = pick({ search: () => Promise.resolve([{ pageId: 'p1', title: 'Roadmap' }]) });

    await flush();
    press('Enter');

    await expect(picked).resolves.toEqual({ pageId: 'p1' });
    expect(searchInput()).toBeNull();
  });

  it.each(['Escape', 'Tab'])('rejects on %s, so nothing is inserted', async (key) => {
    const picked = pick({ search: () => Promise.resolve([{ pageId: 'p1', title: 'Roadmap' }]) });

    await flush();
    press(key);

    await expect(picked).rejects.toThrow();
    expect(searchInput()).toBeNull();
  });

  it('rejects on a press outside the picker', async () => {
    const picked = pick({ search: () => Promise.resolve([]) });

    await flush();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    await expect(picked).rejects.toThrow();
  });

  it('rejects and closes when the editor goes away', async () => {
    const abort = new AbortController();
    const picked = pick({ search: () => Promise.resolve([]) }, abort.signal);

    await flush();
    abort.abort();

    await expect(picked).rejects.toThrow();
    expect(searchInput()).toBeNull();
  });

  it('rejects without opening when already aborted or without search', async () => {
    const abort = new AbortController();

    abort.abort();

    await expect(pick({ search: () => Promise.resolve([]) }, abort.signal)).rejects.toThrow();
    await expect(pick({})).rejects.toThrow();
    expect(searchInput()).toBeNull();
  });

  it('shows skeleton rows until the first answer', async () => {
    const answers: Array<(results: PageSearchResult[]) => void> = [];

    void pick({ search: () => new Promise((resolve) => answers.push(resolve)) }).catch(() => undefined);

    expect(document.querySelectorAll('[data-blok-testid="page-picker-skeleton"]')).toHaveLength(2);
    answers[0]?.([{ pageId: 'p1', title: 'Roadmap' }]);
    await flush();

    expect(document.querySelectorAll('[data-blok-testid="page-picker-skeleton"]')).toHaveLength(0);
  });

  it('draws the "@" rows with their icons, lists every page with no more-results row, and has no New page section', async () => {
    const results = Array.from({ length: 8 }, (_, index) => ({
      pageId: `p${index}`, title: `Page ${index}`, icon: { type: 'emoji' as const, value: '🗺️' },
    }));

    void pick({ search: () => Promise.resolve(results), createFromMention: true, create: vi.fn() }).catch(() => undefined);
    await flush();

    expect(options()).toHaveLength(8);
    expect(document.querySelector('[data-blok-testid="page-picker-more"]')).toBeNull();
    expect(options()[0]?.querySelector('[data-blok-testid="page-picker-option-icon"]')?.textContent).toBe('🗺️');
    expect(document.querySelector('[data-blok-testid="page-picker-new-sub-page"]')).toBeNull();
  });

  it('shows Nothing found when the search fails', async () => {
    void pick({ search: () => Promise.reject(new Error('down')) }).catch(() => undefined);
    await flush();

    expect(document.querySelector('[data-blok-testid="popover-nothing-found"]')?.classList.contains('hidden')).toBe(false);
  });
});

describe('PageLink.pickInsert with the search typed in the block', () => {
  let anchor: HTMLElement;
  let typeQuery: (query: string) => void;
  const search = vi.fn((_placeholder: string, onQuery: (query: string) => void) => {
    typeQuery = onQuery;
  });

  beforeEach(() => {
    vi.clearAllMocks();
    anchor = document.createElement('div');
    anchor.contentEditable = 'true';
    document.body.append(anchor);
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  const pick = (config: PageConfig, signal = new AbortController().signal): Promise<{ pageId: string }> =>
    PageLink.pickInsert(config, { api, anchor, signal, search });

  /** A key pressed in the block, with a parent listener standing in for the editor. */
  const pressInBlock = (key: string): { event: KeyboardEvent; reachedEditor: boolean } => {
    const seen = { reachedEditor: false };
    const onKey = (): void => {
      seen.reachedEditor = true;
    };
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });

    document.body.addEventListener('keydown', onKey);
    anchor.dispatchEvent(event);
    document.body.removeEventListener('keydown', onKey);

    return { event, reachedEditor: seen.reachedEditor };
  };

  const pages = (): Promise<PageSearchResult[]> => Promise.resolve([
    { pageId: 'p1', title: 'Roadmap' },
    { pageId: 'p2', title: 'Notes' },
  ]);

  it('has no search field of its own and asks the block to take the search', async () => {
    void pick({ search: pages }).catch(() => undefined);
    await flush();

    expect(searchInput()).toBeNull();
    expect(search).toHaveBeenCalledWith('tools.database.relationSearchPlaceholder', expect.any(Function));
    expect(document.querySelector('[data-blok-page-picker-section="link"]')?.textContent).toBe('tools.database.filterSelectPage');
    expect(options().map((option) => option.textContent)).toEqual(['Roadmap', 'Notes']);
    expect(document.getElementById(anchor.getAttribute('aria-controls') ?? '')?.getAttribute('role')).toBe('listbox');
  });

  it('opens at the Link to page width of the table, capped by the window', async () => {
    void pick({ search: pages }).catch(() => undefined);
    await flush();

    const popover = options()[0]?.closest<HTMLElement>('[data-blok-popover]');

    expect(popover?.style.getPropertyValue('--width')).toBe(`min(${menuWidthPx('link-to-page', 'en')}, calc(100vw - 32px))`);
  });

    it('lists every page right away, with no more-results row', async () => {
    const many = Array.from({ length: 30 }, (_, index) => ({ pageId: `p${index}`, title: `Page ${index}` }));

    void pick({ search: () => Promise.resolve(many) }).catch(() => undefined);
    await flush();

    expect(options()).toHaveLength(30);
    expect(document.querySelector('[data-blok-testid="page-picker-more"]')).toBeNull();
  });

  it('searches for what is typed in the block', async () => {
    const find = vi.fn((query: string) => Promise.resolve<PageSearchResult[]>(
      query === 'no' ? [{ pageId: 'p2', title: 'Notes' }] : [{ pageId: 'p1', title: 'Roadmap' }]
    ));

    void pick({ search: find }).catch(() => undefined);
    await flush();
    typeQuery('no');
    await flush();

    expect(find).toHaveBeenLastCalledWith('no');
    expect(options().map((option) => option.textContent)).toEqual(['Notes']);
  });

  it('moves through the pages with the arrows and picks with Enter, keeping the keys from the editor', async () => {
    const picked = pick({ search: pages });

    await flush();

    const down = pressInBlock('ArrowDown');

    expect(down.reachedEditor).toBe(false);
    expect(down.event.defaultPrevented).toBe(true);
    expect(options()[1]?.getAttribute('aria-selected')).toBe('true');

    const enter = pressInBlock('Enter');

    expect(enter.reachedEditor).toBe(false);
    await expect(picked).resolves.toEqual({ pageId: 'p2' });
    expect(options()).toHaveLength(0);
  });

  it('leaves typing keys to the block', async () => {
    void pick({ search: pages }).catch(() => undefined);
    await flush();

    const key = pressInBlock('a');

    expect(key.reachedEditor).toBe(true);
    expect(key.event.defaultPrevented).toBe(false);
  });

  it('rejects on Escape and keeps it from the editor', async () => {
    const picked = pick({ search: pages });

    await flush();

    expect(pressInBlock('Escape').reachedEditor).toBe(false);
    await expect(picked).rejects.toThrow();
    expect(options()).toHaveLength(0);
  });

  it('closes on Backspace when nothing is typed, and deletes nothing', async () => {
    const picked = pick({ search: pages });

    await flush();

    const key = pressInBlock('Backspace');

    expect(key.event.defaultPrevented).toBe(true);
    expect(key.reachedEditor).toBe(false);
    await expect(picked).rejects.toThrow();
  });

  it('lets Backspace delete a typed character', async () => {
    void pick({ search: pages }).catch(() => undefined);
    await flush();
    typeQuery('no');

    const key = pressInBlock('Backspace');

    expect(key.event.defaultPrevented).toBe(false);
    expect(key.reachedEditor).toBe(true);
    expect(anchor.getAttribute('aria-expanded')).toBe('true');
  });

  it('rejects on a press outside the picker', async () => {
    const picked = pick({ search: pages });

    await flush();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    await expect(picked).rejects.toThrow();
  });

  it('stops listening for keys once closed', async () => {
    const picked = pick({ search: pages });

    await flush();
    pressInBlock('Escape');
    await picked.catch(() => undefined);

    expect(pressInBlock('Enter').reachedEditor).toBe(true);
    expect(pressInBlock('Backspace').event.defaultPrevented).toBe(false);
  });

  it('rejects and closes when the signal aborts', async () => {
    const abort = new AbortController();
    const picked = pick({ search: pages }, abort.signal);

    await flush();
    abort.abort();

    await expect(picked).rejects.toThrow();
    expect(options()).toHaveLength(0);
    expect(pressInBlock('Enter').reachedEditor).toBe(true);
  });
});
