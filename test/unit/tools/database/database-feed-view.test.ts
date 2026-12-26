import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { DatabaseFeedView } from '../../../../src/tools/database/database-feed-view';
import type { FeedViewOptions } from '../../../../src/tools/database/database-feed-view';
import type { DatabaseRow, DatabaseViewConfig, PropertyDefinition } from '../../../../src/tools/database/types';
import { HINT_DELAY, destroy as destroyTooltip } from '../../../../src/components/utils/tooltip';
import { hover, shownHint } from './hint-harness';
import { watchImageSources } from '../../helpers/watch-sources';

const schema: PropertyDefinition[] = [
  { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'p-notes', name: 'Notes', type: 'text', position: 'a1' },
  { id: 'p-hidden', name: 'Hidden', type: 'text', position: 'a2' },
];

const view: DatabaseViewConfig = {
  id: 'v1',
  name: 'Feed',
  type: 'feed',
  position: 'a0',
  sorts: [],
  filters: [],
  visibleProperties: ['p-notes'],
  properties: [{ id: 'p-title', visible: true }, { id: 'p-notes', visible: true }, { id: 'p-hidden', visible: false }],
};

const rows: DatabaseRow[] = [
  { id: 'r1', position: 'a0', properties: { 'p-title': 'Launch', 'p-notes': 'Bring cake', 'p-hidden': 'secret' }, meta: { createdBy: 'u1', createdAt: Date.parse('2026-10-09T10:00:00Z') } },
  { id: 'r2', position: 'a1', properties: { 'p-title': '' } },
];

const bodies: Record<string, Array<{ type: string; data: unknown }>> = {
  r1: [
    { type: 'header', data: { text: 'Plan', level: 2 } },
    { type: 'paragraph', data: { text: 'Step <b>one</b>' } },
    { type: 'image', data: { url: 'https://example.com/a.png' } },
    { type: 'image', data: { url: 'javascript:alert(1)' } },
  ],
};

const openRow = vi.fn();
const footer = vi.fn();

/** Feeds share one age timer, so every test destroys its views. */
const rendered: DatabaseFeedView[] = [];

const render = (overrides: Partial<FeedViewOptions> = {}): HTMLElement => {
  const feed = new DatabaseFeedView({
    view,
    schema,
    rows,
    total: rows.length,
    titlePropertyId: 'p-title',
    i18n: { t: (key: string) => key },
    locale: 'en-US',
    bodyOf: (rowId) => bodies[rowId] ?? [],
    personName: (id) => (id === 'u1' ? 'Ada' : undefined),
    handlers: { openRow, loadMore: vi.fn() },
    ...overrides,
  });
  const el = feed.createView();

  rendered.push(feed);
  document.body.appendChild(el);

  return el;
};

const card = (el: HTMLElement, rowId: string): HTMLElement | null => el.querySelector(`[data-blok-database-feed-card][data-row-id="${rowId}"]`);

describe('DatabaseFeedView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.textContent = '';
  });

  afterEach(() => {
    rendered.splice(0).forEach((feed) => feed.destroy());
    vi.restoreAllMocks();
  });

  // notion-motion.md Round 33 §5 (r33-feed-*.raw): an edited post reads "12m (edited)"; "(edited)" is its own
  // element after the time. An unedited post shows only the time.
  it('marks an edited post "(edited)" after its time, and leaves an unedited one alone', () => {
    const at = Date.parse('2026-10-09T10:00:00Z');
    const el = render({
      rows: [
        { ...rows[0], meta: { createdBy: 'u1', createdAt: at, lastEditedAt: at + 60_000 } },
        { id: 'r3', position: 'a2', properties: { 'p-title': 'Same' }, meta: { createdBy: 'u1', createdAt: at, lastEditedAt: at } },
      ],
      total: 2,
    });
    const edited = (rowId: string): Element | null | undefined => card(el, rowId)?.querySelector('[data-blok-database-feed-time] + [data-blok-database-feed-edited]');

    expect(edited('r1')?.textContent).toBe('tools.database.feedEdited');
    expect(card(el, 'r3')?.querySelector('[data-blok-database-feed-edited]')).toBeNull();
  });

  // notion-motion.md Round 33 §5: the Layout page's "Show author byline" switch, on by default.
  it('draws no byline when the view turns the author byline off', () => {
    expect(card(render(), 'r1')?.querySelector('[data-blok-database-feed-byline]')).not.toBeNull();
    expect(card(render({ view: { ...view, showAuthorByline: false } }), 'r1')?.querySelector('[data-blok-database-feed-byline]')).toBeNull();
  });

  // research/30 B6 measured the date cell only; the feed time keeps "N days ago".
  it('writes a post time three days back as "3 days ago"', () => {
    const el = render({ rows: [{ ...rows[0], meta: { createdBy: 'u1', createdAt: Date.now() - 3 * 86_400_000 } }], total: 1 });

    expect(el.querySelector('[data-blok-database-feed-time]')?.textContent).toBe('3 days ago');
  });

  // research/35 §19: a post made about half an hour ago reads "31m"; research/33 saw "5h" on older ones.
  it.each([[31 * 60_000, '31m'], [5 * 3_600_000 + 10 * 60_000, '5h']])('writes a post %ims old as %s', (age, shown) => {
    const el = render({ rows: [{ ...rows[0], meta: { createdBy: 'u1', createdAt: Date.now() - age } }], total: 1 });

    expect(el.querySelector('[data-blok-database-feed-time]')?.textContent).toBe(shown);
  });

  // research/36 §10: under a minute "Just now", then 1m…59m, then 1h; the age is rounded down.
  it.each([[0, 'tools.database.feedJustNow'], [59_000, 'tools.database.feedJustNow'], [60_000, '1m'], [3_599_000, '59m'], [3_600_000, '1h']])(
    'writes a post %ims old as %s', (age, shown) => {
      const el = render({ rows: [{ ...rows[0], meta: { createdBy: 'u1', createdAt: Date.now() - age } }], total: 1 });

      expect(el.querySelector('[data-blok-database-feed-time]')?.textContent).toBe(shown);
    },
  );

  // research/36 §10: Notion re-reads the time every 30 s with the page left open.
  describe('live age', () => {
    const now = Date.parse('2026-10-22T09:35:00Z');
    const live = (age: number): { feed: DatabaseFeedView; time: () => string | null | undefined } => {
      const feed = new DatabaseFeedView({
        view, schema, total: 1, titlePropertyId: 'p-title', locale: 'en-US',
        rows: [{ ...rows[0], meta: { createdBy: 'u1', createdAt: now - age } }],
        i18n: { t: (key: string) => key },
        bodyOf: () => [],
        handlers: { openRow, loadMore: vi.fn() },
      });
      const el = feed.createView();

      document.body.appendChild(el);

      return { feed, time: () => el.querySelector('[data-blok-database-feed-time]')?.textContent };
    };

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(now);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('updates the shown age on a 30 s tick without a redraw', () => {
      const { feed, time } = live(55_000);

      expect(time()).toBe('tools.database.feedJustNow');
      vi.advanceTimersByTime(29_999);
      expect(time()).toBe('tools.database.feedJustNow');
      vi.advanceTimersByTime(1);
      expect(time()).toBe('1m');
      vi.advanceTimersByTime(3_540_000);
      expect(time()).toBe('1h');
      feed.destroy();
    });

    it('runs one shared timer and stops it with the last view', () => {
      const base = vi.getTimerCount();
      const { feed, time } = live(55_000);

      expect(vi.getTimerCount()).toBe(base + 1);
      feed.destroy();
      expect(vi.getTimerCount()).toBe(base);
      vi.advanceTimersByTime(60_000);
      expect(time()).toBe('tools.database.feedJustNow');
    });

    it('starts no timer when no card shows a time', () => {
      const base = vi.getTimerCount();
      const feed = new DatabaseFeedView({
        view, schema, rows: [rows[1]], total: 1, titlePropertyId: 'p-title', locale: 'en-US',
        i18n: { t: (key: string) => key }, bodyOf: () => [], handlers: { openRow, loadMore: vi.fn() },
      });

      feed.createView();
      expect(vi.getTimerCount()).toBe(base);
      feed.destroy();
    });
  });

  // research/35 §19: hovering "31m" shows "Created October 22, 2026 at 5:43:51 AM".
  it('the post time hints when the page was made, to the second, after the hint delay', () => {
    destroyTooltip();
    vi.useFakeTimers();
    try {
      const at = new Date(2026, 9, 22, 5, 43, 51);
      const el = render({
        rows: [{ ...rows[0], meta: { createdBy: 'u1', createdAt: at.getTime() } }],
        total: 1,
        i18n: { t: (key: string, vars?: Record<string, string | number>) => `${key}|${String(vars?.date)}|${String(vars?.time)}` },
      });
      const time = el.querySelector<HTMLElement>('[data-blok-database-feed-time]');
      const date = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'long', day: 'numeric' }).format(at);
      const clock = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(at);

      expect([date, clock.replace(/\s/g, ' ')]).toEqual(['October 22, 2026', '5:43:51 AM']);
      hover(time);
      vi.advanceTimersByTime(HINT_DELAY - 1);
      expect(shownHint()).toBeNull();
      vi.advanceTimersByTime(1);
      expect(shownHint()?.text).toBe(`tools.database.feedCreatedAt|${date}|${clock}`);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stacks one card per row in a list', () => {
    const el = render();

    expect(el.getAttribute('role')).toBe('list');
    expect([...el.querySelectorAll('[data-blok-database-feed-card]')].map((c) => c.getAttribute('data-row-id'))).toEqual(['r1', 'r2']);
  });

  // research/23 §6: an anonymous form answer has no author; its byline says so.
  it('names an anonymous form answer\'s author "Anonymous"', () => {
    const anonymous: DatabaseRow = { id: 'r3', position: 'a2', properties: { 'p-title': 'Resp' }, meta: { anonymous: true, createdAt: Date.parse('2026-10-09T10:00:00Z') } };
    const el = render({ rows: [anonymous], total: 1 });

    expect(card(el, 'r3')?.querySelector('[data-blok-database-feed-author]')?.textContent).toBe('tools.database.personAnonymous');
  });

  // notion-motion.md Round 32 §3 Feed: the byline starts with the author's round avatar.
  describe('byline avatar', () => {
    const avatarOf = (el: HTMLElement, rowId: string): Element | null | undefined =>
      card(el, rowId)?.querySelector('[data-blok-database-feed-byline]')?.firstElementChild;

    it('draws the author\'s initial before the name when there is no picture', () => {
      const avatar = avatarOf(render(), 'r1');

      expect(avatar?.getAttribute('data-blok-database-person-initial')).toBe('A');
      expect(avatar?.getAttribute('aria-hidden')).toBe('true');
    });

    it('shows the author\'s picture when the host has one', () => {
      const avatar = avatarOf(render({ personAvatar: (id) => (id === 'u1' ? 'https://example.com/ada.png' : undefined) }), 'r1');

      expect(avatar?.tagName).toBe('IMG');
      expect(avatar?.getAttribute('src')).toBe('https://example.com/ada.png');
      expect(avatar?.getAttribute('alt')).toBe('');
      expect(avatar?.hasAttribute('data-blok-database-person-avatar')).toBe(true);
    });

    it('loads the picture only near the screen', () => {
      const sources = watchImageSources();

      render({ personAvatar: () => 'https://example.com/ada.png' });

      expect(sources.length).toBeGreaterThan(0);
      expect(sources.filter(({ loading }) => loading !== 'lazy')).toEqual([]);
    });

    it('drops an unsafe picture URL and keeps the initial', () => {
      const avatar = avatarOf(render({ personAvatar: () => 'javascript:alert(1)' }), 'r1');

      expect(avatar?.tagName).toBe('SPAN');
      expect(avatar?.getAttribute('data-blok-database-person-initial')).toBe('A');
    });

    it('draws a blank avatar for an anonymous answer', () => {
      const anonymous: DatabaseRow = { id: 'r3', position: 'a2', properties: { 'p-title': 'Resp' }, meta: { anonymous: true } };
      const avatar = avatarOf(render({ rows: [anonymous], total: 1 }), 'r3');

      expect(avatar?.getAttribute('data-blok-database-person-initial')).toBe('');
    });
  });

  it('shows the title, the author byline and only the visible properties', () => {
    const first = card(render(), 'r1');

    expect(first?.querySelector('[data-blok-database-feed-title]')?.textContent).toBe('Launch');
    expect(first?.querySelector('[data-blok-database-feed-author]')?.textContent).toContain('Ada');
    expect(first?.textContent).toContain('Bring cake');
    expect(first?.textContent).not.toContain('secret');
  });

  // research/35 §4: outside the table header a value always hints its name.
  it('a property value hints its name, after the hint delay, with no native title', () => {
    destroyTooltip();
    vi.useFakeTimers();
    try {
      const el = render();
      const prop = card(el, 'r1')?.querySelector<HTMLElement>('[data-blok-database-feed-property][data-property-id="p-notes"]');

      expect(prop?.title).toBe('');
      hover(prop);
      vi.advanceTimersByTime(HINT_DELAY);
      expect(shownHint()).toEqual({ text: 'Notes', placement: 'left' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders the page content read-only, as text, with safe images only', () => {
    const body = card(render(), 'r1')?.querySelector('[data-blok-database-feed-body]');

    expect(body?.querySelector('[data-level="h2"]')?.textContent).toBe('Plan');
    expect(body?.textContent).toContain('Step one');
    expect(body?.querySelector('b')).toBeNull();
    expect([...(body?.querySelectorAll('img') ?? [])].map((img) => img.getAttribute('src'))).toEqual(['https://example.com/a.png']);
    expect(body?.querySelector('[contenteditable]')).toBeNull();
  });

  it('opens the row from its title', () => {
    card(render(), 'r1')?.querySelector<HTMLElement>('[data-blok-database-feed-title]')?.click();

    expect(openRow).toHaveBeenCalledWith('r1');
  });

  it('shows a placeholder for an untitled row', () => {
    expect(card(render(), 'r2')?.querySelector('[data-blok-database-feed-title]')?.getAttribute('data-placeholder')).toBe('tools.database.cardTitlePlaceholder');
  });

  it('offers Load more when the view holds more rows than it shows', () => {
    const loadMore = vi.fn();
    const el = render({ total: 5, handlers: { openRow, loadMore } });

    el.querySelector<HTMLElement>('[data-blok-database-feed-more]')?.click();
    expect(loadMore).toHaveBeenCalled();
    expect(render().querySelector('[data-blok-database-feed-more]')).toBeNull();
  });

  // notion-motion.md Round 48 §C: Notion caps the preview at 500 and shows a "See more" chip when it runs over.
  describe('the See more chip', () => {
    const observers: Array<{ disconnect: () => void; fire: () => void }> = [];
    const heights = (scroll: number, client: number): void => {
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(scroll);
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(client);
    };
    const chipOf = (el: HTMLElement): HTMLButtonElement | null =>
      card(el, 'r1')?.querySelector<HTMLButtonElement>('[data-blok-database-feed-body] > [data-blok-database-feed-fade] > [data-blok-database-feed-see-more]') ?? null;
    const bodyOf = (el: HTMLElement): HTMLElement | null => card(el, 'r1')?.querySelector<HTMLElement>('[data-blok-database-feed-body]') ?? null;

    beforeEach(() => {
      observers.length = 0;
      vi.stubGlobal('ResizeObserver', class {
        private readonly callback: () => void;
        private live = true;
        readonly disconnect = vi.fn(() => {
          this.live = false;
        });
        constructor(callback: () => void) {
          this.callback = callback;
          observers.push({ disconnect: this.disconnect, fire: () => this.live && this.callback() });
        }
        observe(): void {}
        unobserve(): void {}
      });
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('shows over a fade when the preview runs past its cap, and goes when it fits', () => {
      const el = render();

      heights(668, 500);
      observers.forEach((observer) => observer.fire());

      expect(chipOf(el)?.textContent?.trim()).toBe('tools.database.feedSeeMore');

      heights(300, 300);
      observers.forEach((observer) => observer.fire());
      expect(chipOf(el)).toBeNull();
      expect(bodyOf(el)?.querySelector('[data-blok-database-feed-fade]')).toBeNull();
    });

    // notion-motion.md Round 49 §A1: the click lifts the cap in place, with no peek, and drops the chip and the fade.
    it('expands the preview in place on click, without opening the row', () => {
      const el = render();

      heights(668, 500);
      observers.forEach((observer) => observer.fire());
      chipOf(el)?.click();

      expect(openRow).not.toHaveBeenCalled();
      expect(bodyOf(el)?.hasAttribute('data-expanded')).toBe(true);
      expect(bodyOf(el)?.querySelector('[data-blok-database-feed-fade]')).toBeNull();
      observers.forEach((observer) => observer.fire());
      expect(chipOf(el)).toBeNull();
    });

    // notion-motion.md Round 49 §A1: after a tab switch the preview is capped again; the open state is not saved.
    it('caps the preview again when the view is built anew', () => {
      const first = render();

      heights(668, 500);
      observers.forEach((observer) => observer.fire());
      chipOf(first)?.click();
      const again = render();

      observers.forEach((observer) => observer.fire());
      expect(bodyOf(again)?.hasAttribute('data-expanded')).toBe(false);
      expect(chipOf(again)).not.toBeNull();
    });

    it('stays away from a preview that fits', () => {
      const el = render();

      heights(300, 300);
      observers.forEach((observer) => observer.fire());
      expect(chipOf(el)).toBeNull();
    });

    it('stops watching when the feed goes', () => {
      render();
      rendered.splice(0).forEach((feed) => feed.destroy());

      expect(observers.length).toBeGreaterThan(0);
      observers.forEach((observer) => expect(observer.disconnect).toHaveBeenCalled());
    });
  });

  it('hands each card a footer slot to the host, for comments and reactions', () => {
    const destroy = vi.fn();

    footer.mockReturnValue(destroy);
    const feed = new DatabaseFeedView({
      view, schema, rows, total: 2, titlePropertyId: 'p-title', i18n: { t: (k: string) => k }, locale: 'en-US',
      bodyOf: () => [], handlers: { openRow, loadMore: vi.fn() }, footer,
    });

    feed.createView();
    expect(footer).toHaveBeenCalledWith(expect.objectContaining({ rowId: 'r1', holder: expect.any(HTMLElement) }));
    feed.destroy();
    expect(destroy).toHaveBeenCalledTimes(2);
  });
});
