import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { DatabaseTimelineView } from '../../../../src/tools/database/database-timeline-view';
import type { DatabaseTimelineViewOptions, TimelineGroup, TimelineHandlers } from '../../../../src/tools/database/database-timeline-view';
import { TIMELINE_DAY_WIDTH, timelineWindow } from '../../../../src/tools/database/timeline-dates';
import { dependencyArrow } from '../../../../src/tools/database/timeline-arrow-path';
import { daysBetween } from '../../../../src/tools/database/calendar-dates';
import { IconArrowLeftSmall16, IconArrowRightSmall16, IconChevronDoubleRight16 } from '../../../../src/components/icons';
import type { DatabaseRow, DatabaseViewConfig, PropertyDefinition, SelectOption } from '../../../../src/tools/database/types';

/** An icon string as the DOM serializes it once it is set as innerHTML. */
const markup = (svg: string): string => Object.assign(document.createElement('span'), { innerHTML: svg }).innerHTML;

const schema: PropertyDefinition[] = [
  { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'p-due', name: 'Due', type: 'date', position: 'a1' },
  { id: 'p-end', name: 'End', type: 'date', position: 'a2' },
  { id: 'p-notes', name: 'Notes', type: 'text', position: 'a3' },
];

const row = (id: string, title: string, due: string | null, extra: DatabaseRow['properties'] = {}): DatabaseRow =>
  ({ id, position: id, properties: { 'p-title': title, 'p-due': due, ...extra } });

const timelineView = (overrides: Partial<DatabaseViewConfig> = {}): DatabaseViewConfig => ({
  id: 'v1', name: 'Timeline', type: 'timeline', position: 'a0', sorts: [], filters: [], visibleProperties: [], ...overrides,
});

const makeHandlers = (): TimelineHandlers => ({
  openRow: vi.fn(),
  addRow: vi.fn(),
  writeDates: vi.fn(),
  moveRow: vi.fn(),
  setZoom: vi.fn(),
  openZoomMenu: vi.fn(),
  navigate: vi.fn(),
  toggleTable: vi.fn(),
  loadMore: vi.fn(),
  openCalculationMenu: vi.fn(),
});

const i18n = { t: (key: string) => key } as unknown as DatabaseTimelineViewOptions['i18n'];

const CENTER = '2026-10-09';

const rows = (): DatabaseRow[] => [
  row('r1', 'Launch', '2026-10-09'),
  row('r2', 'Trip', '2026-10-12/2026-10-14', { 'p-notes': 'Bring snacks' }),
  row('r3', 'Someday', null),
];

const single = (list: DatabaseRow[]): TimelineGroup[] => [{ key: '', label: '', rows: list, total: list.length }];

interface Mounted {
  root: HTMLElement;
  handlers: TimelineHandlers;
  view: DatabaseTimelineView;
}

const mount = (overrides: Partial<DatabaseTimelineViewOptions> = {}): Mounted => {
  const handlers = makeHandlers();
  const view = new DatabaseTimelineView({
    readOnly: false,
    i18n,
    view: timelineView(),
    schema,
    groups: single(rows()),
    grouped: false,
    titlePropertyId: 'p-title',
    startPropertyId: 'p-due',
    endPropertyId: undefined,
    center: CENTER,
    today: CENTER,
    locale: 'en-US',
    handlers,
    ...overrides,
  });
  const root = view.createView();

  document.body.appendChild(root);

  return { root, handlers, view };
};

const bars = (root: HTMLElement): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('[data-blok-database-timeline-bar]')];
const bar = (root: HTMLElement, rowId: string): HTMLElement => {
  const found = bars(root).find((el) => el.getAttribute('data-row-id') === rowId);

  if (found === undefined) {
    throw new Error(`no bar ${rowId}`);
  }

  return found;
};
const canvas = (root: HTMLElement): HTMLElement => {
  const el = root.querySelector<HTMLElement>('[data-blok-database-timeline-canvas]');

  if (el === null) {
    throw new Error('no canvas');
  }

  return el;
};
const scroller = (root: HTMLElement): HTMLElement => {
  const el = root.querySelector<HTMLElement>('[data-blok-database-timeline-scroller]');

  if (el === null) {
    throw new Error('no scroller');
  }

  return el;
};

// An own property, not vi.spyOn: spyOn would reuse measurePillText's prototype spy and change every element's box.
const rect = (el: HTMLElement, left: number, top: number, width: number, height: number): void => {
  const box = { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) };

  Object.defineProperty(el, 'getBoundingClientRect', { configurable: true, value: () => box });
};

const pointer = (type: string, target: EventTarget, x: number, y: number): void => {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 1 }));
};

const key = (target: EventTarget, name: string): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });

  target.dispatchEvent(event);

  return event;
};

const shiftKey = (target: EventTarget, name: string): void => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, shiftKey: true, bubbles: true, cancelable: true }));
};

const windowStart = timelineWindow(CENTER, 'month').start;
/** Pixels from the canvas start to the start of `day` at month zoom. */
/** The CSSOM keeps six significant digits of a length, as browsers do. */
const expectCssClose = (actual: number, expected: number): void => {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(Math.max(Math.abs(expected), 100) * 1e-5);
};

const px = (day: string): number => daysBetween(windowStart, day) * TIMELINE_DAY_WIDTH.month;

const realRect = HTMLElement.prototype.getBoundingClientRect;

/** jsdom lays nothing out: a labelled pill reads as 12px text (6.5 a character, near Notion's) plus its 6px pads. */
const measurePillText = (): void => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (!this.hasAttribute('data-blok-database-timeline-range')) {
      return realRect.call(this);
    }
    const width = this.hasAttribute('data-split') ? parseFloat(this.style.width) : 12 + 6.5 * (this.textContent ?? '').length;

    return { left: 0, top: 0, width, height: 22, right: width, bottom: 22, x: 0, y: 0, toJSON: () => ({}) };
  });
};

describe('DatabaseTimelineView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    measurePillText();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  describe('layout', () => {
    it('draws one row per dated item with the table hidden, and a bar sized by its days', () => {
      const { root } = mount();
      const width = TIMELINE_DAY_WIDTH.month;

      // findings C03: an undated item has no lane while the table is hidden.
      expect([...root.querySelectorAll('[data-blok-database-timeline-row]')].map((el) => el.getAttribute('data-row-id'))).toEqual(['r1', 'r2']);
      expect(bars(root).map((el) => el.getAttribute('data-row-id'))).toEqual(['r1', 'r2']);
      // notion-motion.md Round 71 §3: 2px in from the first day's start and 1px short of the last day's end, as in Hours and Quarter.
      expect(bar(root, 'r2').style.width).toBe(`${3 * width - 3}px`);
      expect(bar(root, 'r2').style.insetInlineStart).toBe(`${px('2026-10-12') + 2}px`);
    });

    // notion-motion.md Round 48 A5: in Quarter, Year and 5 Years a bar starts 2px into its span and is max(span - 3, 11) wide.
    it.each([
      ['quarter', 3, 33],
      ['quarter', 1, 11],
      ['year', 3, 12],
      ['5_years', 3, 11],
    ] as const)('%s zoom insets a %i-day bar to Notion\'s %ipx, 2px in', (zoom, days, width) => {
      const end = days === 1 ? '2026-10-12' : `2026-10-12/2026-10-${String(11 + days)}`;
      const { root } = mount({ view: timelineView({ timelineZoom: zoom }), groups: single([row('r1', 'Trip', end)]) });
      const start = daysBetween(timelineWindow(CENTER, zoom).start, '2026-10-12') * TIMELINE_DAY_WIDTH[zoom];

      expect(bar(root, 'r1').style.width).toBe(`${width}px`);
      expect(bar(root, 'r1').style.insetInlineStart).toBe(`${start + 2}px`);
    });

    it('marks the zoom level and draws the canvas as wide as the window', () => {
      const { root } = mount({ view: timelineView({ timelineZoom: 'year' }) });
      const window = timelineWindow(CENTER, 'year');

      expect(root.getAttribute('data-zoom')).toBe('year');
      expect(canvas(root).style.width).toBe(`${window.days * TIMELINE_DAY_WIDTH.year}px`);
    });

    it('places bars from a start and a separate end property', () => {
      const { root } = mount({
        endPropertyId: 'p-end',
        groups: single([row('r1', 'Build', '2026-10-05', { 'p-end': '2026-10-08' })]),
      });

      expect(bar(root, 'r1').style.width).toBe(`${4 * TIMELINE_DAY_WIDTH.month - 3}px`);
    });

    it('shows the title and the visible properties on a bar, and skips empty ones', () => {
      const { root } = mount({ view: timelineView({ properties: [{ id: 'p-notes', visible: true }] }) });

      expect(bar(root, 'r2').querySelector('[data-blok-database-timeline-bar-title]')?.textContent).toBe('Trip');
      expect(bar(root, 'r2').querySelector('[data-property-id="p-notes"]')?.textContent).toContain('Bring snacks');
      expect(bar(root, 'r1').querySelector('[data-property-id="p-notes"]')).toBeNull();
    });

    // notion-spec-2 §21.9 (timeline-bar.png): after a bar a person is the avatar alone, as in a list row.
    it('shows a person after a bar as the avatar alone, the name kept for screen readers', () => {
      const withOwner: PropertyDefinition[] = [...schema, { id: 'p-own', name: 'Owner', type: 'person', position: 'a4' }];
      const { root } = mount({
        schema: withOwner,
        view: timelineView({ properties: [{ id: 'p-own', visible: true }] }),
        groups: single([row('r1', 'Launch', '2026-10-09', { 'p-own': [{ id: 'u1' }] })]),
        cellContext: { people: [{ id: 'u1', name: 'Ada' }] },
      });
      const chip = bar(root, 'r1').querySelector('[data-property-id="p-own"] [data-blok-database-person-chip]');

      expect(chip?.querySelector('[data-blok-database-sr-only]')?.textContent).toBe('Ada');
      expect([...(chip?.childNodes ?? [])].some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() !== '')).toBe(false);
    });

    // notion-spec-2 §21.9 (timeline-bar.png): a file chip after a bar starts with the page glyph.
    it('starts a file chip after a bar with the page glyph', () => {
      const withFiles: PropertyDefinition[] = [...schema, { id: 'p-files', name: 'Files', type: 'files', position: 'a4' }];
      const { root } = mount({
        schema: withFiles,
        view: timelineView({ properties: [{ id: 'p-files', visible: true }] }),
        groups: single([row('r1', 'Launch', '2026-10-09', { 'p-files': [{ id: 'f1', name: 'notes.pdf', url: 'https://example.com/notes.pdf' }] })]),
      });
      const chip = bar(root, 'r1').querySelector('[data-property-id="p-files"] [data-blok-database-file-chip]');

      expect(chip?.firstElementChild?.hasAttribute('data-blok-database-file-chip-icon')).toBe(true);
    });

    // notion-spec-2 §24.1 (113-timeline-url.png): the table's cut after a bar, scheme hidden.
    it('cuts a URL after a bar as the table does', () => {
      const withSite: PropertyDefinition[] = [...schema, { id: 'p-site', name: 'Site', type: 'url', position: 'a4' }];
      const { root } = mount({
        schema: withSite,
        view: timelineView({ properties: [{ id: 'p-site', visible: true }] }),
        groups: single([row('r1', 'Launch', '2026-10-09', { 'p-site': 'https://example.com/abc/defg/hijk/lmno' })]),
      });
      const link = bar(root, 'r1').querySelector('[data-property-id="p-site"] a[href]');

      expect(link?.textContent).toBe('example.com/abc…k/lmno');
      expect(link?.querySelector('[data-blok-database-url-path]')?.textContent).toBe('/abc…k/lmno');
    });

    it('labels today\'s dot with the locale\'s day number', () => {
      const { root } = mount({ locale: 'ar-EG' });

      expect(root.querySelector('[data-blok-database-timeline-today-dot]')?.textContent)
        .toBe(new Intl.DateTimeFormat('ar-EG', { day: 'numeric' }).format(new Date(2026, 9, 9)));
    });

    // notion-motion.md Round 33 §4 (r33-timeline-*.raw): at 15:11 the line sits 25/40 into today's column,
    // and it moves with the clock, a minute at a time.
    describe('today line', () => {
      const lineAt = (root: HTMLElement): number =>
        parseFloat(root.querySelector<HTMLElement>('[data-blok-database-timeline-today-line]')?.style.insetInlineStart ?? '');

      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
        vi.setSystemTime(new Date(2026, 9, 9, 15, 11));
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      it('marks the time of day in today\'s column', () => {
        expectCssClose(lineAt(mount().root), px(CENTER) + 40 * (15 * 60 + 11) / 1440);
      });

      it('moves as the minutes pass', () => {
        const { root } = mount();

        vi.advanceTimersByTime(2 * 60_000);

        expectCssClose(lineAt(root), px(CENTER) + 40 * (15 * 60 + 13) / 1440);
      });

      it('stops its clock on destroy', () => {
        const { view } = mount();

        expect(vi.getTimerCount()).toBeGreaterThan(0);
        view.destroy();

        expect(vi.getTimerCount()).toBe(0);
      });
    });

    // notion-motion.md Round 34 §5 (r34-timeline-hours-nowlabel.raw, r33-timeline-nowline-hours-1.raw): Hours zoom
    // names the time on the now-line in the tick row, centres each tick on its time, has no day pill,
    // and drops the ticks the label would cover.
    describe('hours zoom now label', () => {
      const NOW_LABEL = '[data-blok-database-timeline-now-label]';
      const hours = (): HTMLElement => mount({ view: timelineView({ timelineZoom: 'hours' }) }).root;
      const hoursStart = timelineWindow(CENTER, 'hours').start;
      const tickAt = (root: HTMLElement, hour: number, minute: number): HTMLElement => {
        const index = daysBetween(hoursStart, CENTER) * 96 + hour * 4 + minute / 15;
        const tick = root.querySelectorAll<HTMLElement>('[data-blok-database-timeline-units] > [data-day]')[index];

        if (tick === undefined) throw new Error('no tick');

        return tick;
      };
      const xOf = (el: HTMLElement | null): number => parseFloat(el?.style.insetInlineStart ?? '');

      /** Lays out the label 48.58 wide on its x and each tick's text 44 wide on its time. */
      const layout = (): void => {
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
          const owner = this.parentElement;
          const isLabel = owner?.matches(NOW_LABEL) === true;

          // A hidden tick has no box.
          if (owner?.hidden === true) return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) };
          const center = owner === null ? 0 : xOf(owner) + (isLabel ? 0 : parseFloat(owner.style.width) / 2);
          const width = isLabel ? 48.58 : 44;

          return { left: center - width / 2, right: center + width / 2, top: 0, bottom: 14, width, height: 14, x: center - width / 2, y: 0, toJSON: () => ({}) };
        });
      };

      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'queueMicrotask'] });
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      it('reads the time in the locale\'s clock, on the now-line, with no day pill', () => {
        vi.setSystemTime(new Date(2026, 9, 9, 17, 38));
        const root = hours();
        const label = root.querySelector<HTMLElement>(`[data-blok-database-timeline-units] > ${NOW_LABEL}`);

        expect(label?.textContent).toMatch(/^5:38\sPM$/);
        expectCssClose(xOf(label), xOf(root.querySelector<HTMLElement>('[data-blok-database-timeline-today-line]')));
        expect(root.querySelector('[data-blok-database-timeline-today-dot]')).toBeNull();
        vi.advanceTimersByTime(60_000);
        expect(label?.textContent).toMatch(/^5:39\sPM$/);
      });

      it('centres each tick on its time', () => {
        vi.setSystemTime(new Date(2026, 9, 9, 17, 38));
        const tick = tickAt(hours(), 17, 15);
        const time = (daysBetween(hoursStart, CENTER) + (17 * 60 + 15) / 1440) * TIMELINE_DAY_WIDTH.hours;

        expectCssClose(xOf(tick) + parseFloat(tick.style.width) / 2, time);
        expect(tick.textContent).toMatch(/^5:15\sPM$/);
      });

      // At 5:38 Notion drops 5:30 and 5:45 (39 and 34 px away) and keeps 5:15 and 6:00 (112 and 107).
      it('hides the ticks the label covers, and keeps the rest', () => {
        vi.setSystemTime(new Date(2026, 9, 9, 17, 38));
        layout();
        const root = hours();

        vi.runAllTicks();
        expect([[17, 15], [17, 30], [17, 45], [18, 0]].map(([h, m]) => tickAt(root, h, m).hidden)).toEqual([false, true, true, false]);
      });

      // At 3:29 Notion drops 3:30 and keeps 3:15 and 3:45 (68 and 78 px away).
      it('keeps a tick 68 px away', () => {
        vi.setSystemTime(new Date(2026, 9, 9, 15, 29));
        layout();
        const root = hours();

        vi.runAllTicks();
        expect([[15, 15], [15, 30], [15, 45]].map(([h, m]) => tickAt(root, h, m).hidden)).toEqual([false, true, false]);
      });

      it('keeps a tick hidden while the label still covers it', () => {
        vi.setSystemTime(new Date(2026, 9, 9, 17, 38));
        layout();
        const root = hours();

        vi.runAllTicks();
        vi.advanceTimersByTime(60_000);
        expect(tickAt(root, 17, 30).hidden).toBe(true);
      });

      it('brings a tick back once the line has moved off it', () => {
        vi.setSystemTime(new Date(2026, 9, 9, 17, 38));
        layout();
        const root = hours();

        vi.runAllTicks();
        vi.advanceTimersByTime(3 * 60_000);
        expect(tickAt(root, 17, 30).hidden).toBe(false);
      });
    });

    // notion-motion.md Round 47 A1b (r47-n-tl-day-today.raw): Day zoom names the time on the now-line ("2:58 PM"),
    // centres each hour tick on its hour, and draws no 22px day pill.
    it('day zoom names the time on the now-line, centres hour ticks and draws no day pill', () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'queueMicrotask'] });
      vi.setSystemTime(new Date(2026, 9, 9, 14, 58));
      const root = mount({ view: timelineView({ timelineZoom: 'day' }) }).root;
      const ticks = root.querySelectorAll<HTMLElement>('[data-blok-database-timeline-units] > [data-day]');
      const width = TIMELINE_DAY_WIDTH.day / 24;

      expect(root.querySelector('[data-blok-database-timeline-units] > [data-blok-database-timeline-now-label]')?.textContent).toMatch(/^2:58\sPM$/);
      expect(root.querySelector('[data-blok-database-timeline-today-dot]')).toBeNull();
      expectCssClose(parseFloat(ticks[1].style.insetInlineStart), width - width / 2);
      vi.useRealTimers();
    });

    // notion-motion.md Round 48 A1, A2, A4 (r48-n-<zoom>-hdr.raw): Quarter, Year and 5 Years put each label on its
    // unit's start line, the today circle on today's start, hide the ticks the circle covers, and draw month lines in the body.
    describe('far zoom header (Round 48)', () => {
      const MONDAY = '2026-11-16';
      const xOf = (el: Element | null | undefined): number => parseFloat((el as HTMLElement | null)?.style.insetInlineStart ?? '');
      const far = (zoom: 'quarter' | 'year' | '5_years' | 'month'): HTMLElement =>
        mount({ view: timelineView({ timelineZoom: zoom }), center: MONDAY, today: MONDAY }).root;
      const ticks = (root: HTMLElement): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('[data-blok-database-timeline-units] > [data-day]')];
      const tickOn = (root: HTMLElement, day: string): HTMLElement => {
        const tick = ticks(root).find((el) => el.getAttribute('data-day') === day);

        if (tick === undefined) throw new Error(`no tick ${day}`);

        return tick;
      };
      const px = (root: HTMLElement, day: string, zoom: 'quarter' | 'year' | '5_years' | 'month'): number =>
        daysBetween(timelineWindow(MONDAY, zoom).start, day) * TIMELINE_DAY_WIDTH[zoom];

      /** The dot is 22 wide on its x; a tick's text is 7 a digit, centred in its box. */
      const layout = (): void => {
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
          const owner = this.parentElement;
          const isDot = this.hasAttribute('data-blok-database-timeline-today-dot');
          const hidden = owner?.hidden === true;
          const tickCenter = owner === null ? 0 : xOf(owner) + parseFloat(owner.style.width) / 2;
          const center = isDot ? xOf(this) : tickCenter;
          const textWidth = isDot ? 22 : 7 * (this.textContent ?? '').length;
          const width = hidden ? 0 : textWidth;

          return { left: center - width / 2, right: center + width / 2, top: 0, bottom: 14, width, height: 14, x: center - width / 2, y: 0, toJSON: () => ({}) };
        });
      };

      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'queueMicrotask'] });
        vi.setSystemTime(new Date(2026, 10, 16, 18, 27));
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      it.each([
        ['quarter', '2026-11-02'],
        ['year', '2026-11-02'],
        ['5_years', '2026-12-01'],
      ] as const)('%s zoom centres each tick label on its start line', (zoom, day) => {
        const root = far(zoom);
        const tick = tickOn(root, day);

        expectCssClose(xOf(tick) + parseFloat(tick.style.width) / 2, px(root, day, zoom));
      });

      it.each(['quarter', 'year', '5_years'] as const)('%s zoom keeps the today circle, on the start of today, and has no now label', (zoom) => {
        const root = far(zoom);

        expectCssClose(xOf(root.querySelector('[data-blok-database-timeline-today-dot]')), px(root, MONDAY, zoom));
        expect(root.querySelector('[data-blok-database-timeline-now-label]')).toBeNull();
      });

      it('month zoom keeps the circle in the middle of today', () => {
        const root = far('month');

        expect(xOf(root.querySelector('[data-blok-database-timeline-today-dot]'))).toBe(px(root, MONDAY, 'month') + TIMELINE_DAY_WIDTH.month / 2);
      });

      it.each([
        ['quarter', ['2026-11-16'], ['2026-11-09', '2026-11-23']],
        ['year', ['2026-11-16'], ['2026-11-09', '2026-11-23']],
        ['5_years', ['2026-11-01', '2026-12-01'], ['2026-10-01', '2027-01-01']],
      ] as const)('%s zoom hides the tick labels the today circle covers', (zoom, covered, kept) => {
        layout();
        const root = far(zoom);

        vi.runAllTicks();
        expect(covered.map((day) => tickOn(root, day).hidden)).toEqual(covered.map(() => true));
        expect(kept.map((day) => tickOn(root, day).hidden)).toEqual(kept.map(() => false));
      });

      // notion-motion.md Round 48 A4: Week and Bi-week write "T 17"; on today "M" stays and the circle sits on the number.
      describe('weekday letters', () => {
        const near = (zoom: 'week' | 'bi_week'): HTMLElement =>
          mount({ view: timelineView({ timelineZoom: zoom }), center: MONDAY, today: MONDAY }).root;
        const DOT = '[data-blok-database-timeline-today-dot]';

        it.each(['week', 'bi_week'] as const)('%s zoom writes the weekday letter before each day number', (zoom) => {
          const tick = tickOn(near(zoom), '2026-11-17');

          expect(tick.querySelector('[data-blok-database-timeline-weekday]')?.textContent).toBe('T');
          expect(tick.querySelector('[data-blok-database-timeline-day-number]')?.textContent).toBe('17');
          expect(tick.firstElementChild?.textContent).toBe('T17');
        });

        it.each(['week', 'bi_week'] as const)('%s zoom puts the today circle on today\'s number, after its letter', (zoom) => {
          const dot = near(zoom).querySelector<HTMLElement>(DOT);

          expect(dot?.parentElement?.hasAttribute('data-blok-database-timeline-day-number')).toBe(true);
          expect(dot?.closest('[data-day]')?.getAttribute('data-day')).toBe(MONDAY);
          expect(dot?.style.insetInlineStart).toBe('');
        });

        it('keeps today\'s tick, letter and circle, though the circle covers its number', () => {
          vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            const tick = this.closest<HTMLElement>('[data-day]');
            const center = tick === null ? 0 : xOf(tick) + parseFloat(tick.style.width) / 2;
            const width = this.matches(DOT) ? 22 : 7 * (this.textContent ?? '').length;

            return { left: center - width / 2, right: center + width / 2, top: 0, bottom: 14, width, height: 14, x: center - width / 2, y: 0, toJSON: () => ({}) };
          });
          const root = near('week');

          vi.runAllTicks();
          expect(tickOn(root, MONDAY).hidden).toBe(false);
          expect(tickOn(root, '2026-11-17').hidden).toBe(false);
        });
      });

      it.each(['quarter', 'year', '5_years'] as const)('%s zoom draws a body line on the 1st of every month', (zoom) => {
        const root = far(zoom);
        const window = timelineWindow(MONDAY, zoom);
        const firsts = Array.from({ length: window.days }, (_, i) => i).filter((i) => {
          const date = new Date(2026, 0, 1);

          date.setFullYear(Number(window.start.slice(0, 4)), Number(window.start.slice(5, 7)) - 1, Number(window.start.slice(8)) + i);

          return date.getDate() === 1;
        });
        const lines = [...root.querySelectorAll('[data-blok-database-timeline-background] > [data-blok-database-timeline-month-line]')];

        expect(lines.map(xOf)).toEqual(firsts.map((i) => i * TIMELINE_DAY_WIDTH[zoom]));
      });

      // notion-motion.md Round 48 A1 (fitted to four reads): the toolbar names the tick unit under the chart's
      // left edge, by its start. At 18:27 in a 708 view: Year "August 2026" (the week of Aug 31), Quarter
      // "October 2026" (the week of Oct 12), 5 Years "2025" (the year alone).
      it.each([
        ['year', 'August 2026'],
        ['quarter', 'October 2026'],
        ['5_years', '2025'],
      ] as const)('%s zoom names the unit under the left edge in the toolbar', (zoom, label) => {
        const root = far(zoom);

        Object.defineProperty(scroller(root), 'clientWidth', { value: 708, configurable: true });
        vi.runAllTicks();

        expect(root.querySelector('[data-blok-database-timeline-month]')?.textContent).toBe(label);
      });

      it('draws no month lines at month zoom', () => {
        expect(far('month').querySelector('[data-blok-database-timeline-month-line]')).toBeNull();
      });
    });

    // notion-motion.md Round 35 Part B (r35-timeline-hours-open.raw, r35-timeline-hours-grid.raw).
    describe('hours zoom opens at now (Round 35)', () => {
      const VIEWPORT = 708;
      const hoursStart = timelineWindow(CENTER, 'hours').start;
      const nowX = (hour: number, minute: number): number =>
        (daysBetween(hoursStart, CENTER) + (hour * 60 + minute) / 1440) * TIMELINE_DAY_WIDTH.hours;
      /** Mounts, gives the scroller a width, then lets the first draw scroll. */
      const open = (overrides: Partial<DatabaseTimelineViewOptions> = {}): HTMLElement => {
        const { root } = mount(overrides);

        Object.defineProperty(scroller(root), 'clientWidth', { value: VIEWPORT, configurable: true });
        vi.runAllTicks();

        return root;
      };

      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'queueMicrotask'] });
        vi.setSystemTime(new Date(2026, 9, 9, 19, 46));
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      it('centres the now-line in the viewport, and again when the view opens a second time', () => {
        const first = open({ view: timelineView({ timelineZoom: 'hours' }) });
        const line = first.querySelector<HTMLElement>('[data-blok-database-timeline-today-line]');

        expect(scroller(first).scrollLeft).toBeCloseTo(nowX(19, 46) - VIEWPORT / 2, 5);
        expectCssClose(parseFloat(line?.style.insetInlineStart ?? ''), nowX(19, 46));
        document.body.innerHTML = '';
        expect(scroller(open({ view: timelineView({ timelineZoom: 'hours' }) })).scrollLeft).toBeCloseTo(nowX(19, 46) - VIEWPORT / 2, 5);
      });

      it('centres on the stored day\'s start when that day is not today', () => {
        const root = open({ view: timelineView({ timelineZoom: 'hours' }), today: '2026-10-08' });

        expect(scroller(root).scrollLeft).toBeCloseTo(nowX(0, 0) - VIEWPORT / 2, 5);
      });

      // notion-motion.md Round 46 B "Initial scroll": at 12:50 the now-line sits at the scroller centre, today's column 21.4 left of it.
      it('month zoom also centres the now-line, not the start of today', () => {
        vi.setSystemTime(new Date(2026, 9, 9, 12, 50));
        const root = open();
        const start = timelineWindow(CENTER, 'month').start;

        expect(scroller(root).scrollLeft).toBeCloseTo((daysBetween(start, CENTER) + 770 / 1440) * TIMELINE_DAY_WIDTH.month - VIEWPORT / 2, 5);
      });

      it('month zoom centres the stored day\'s start when that day is not today', () => {
        const root = open({ today: '2026-10-08' });
        const start = timelineWindow(CENTER, 'month').start;

        expect(scroller(root).scrollLeft).toBe(daysBetween(start, CENTER) * TIMELINE_DAY_WIDTH.month - VIEWPORT / 2);
      });

      // notion-motion.md Round 47 A1: Notion centres the now moment in every zoom, on open and on Today.
      // 5 Years was too coarse to tell apart in Notion; it takes the same rule.
      it.each(['day', 'week', 'bi_week', 'quarter', 'year', '5_years'] as const)('%s zoom centres the now-line too', (zoom) => {
        vi.setSystemTime(new Date(2026, 9, 9, 12, 50));
        const root = open({ view: timelineView({ timelineZoom: zoom }) });
        const start = timelineWindow(CENTER, zoom).start;

        expect(scroller(root).scrollLeft).toBeCloseTo((daysBetween(start, CENTER) + 770 / 1440) * TIMELINE_DAY_WIDTH[zoom] - VIEWPORT / 2, 5);
      });

      it('draws a line every 15 minutes in the body, on the ticks, and none at other zooms', () => {
        const root = open({ view: timelineView({ timelineZoom: 'hours' }) });
        const lines = [...root.querySelectorAll<HTMLElement>('[data-blok-database-timeline-background] > [data-blok-database-timeline-tick-line]')];
        const ticks = [...root.querySelectorAll<HTMLElement>('[data-blok-database-timeline-units] > [data-day]')];

        expect(lines).toHaveLength(timelineWindow(CENTER, 'hours').days * 96);
        lines.forEach((el, i) => {
          expectCssClose(parseFloat(el.style.insetInlineStart), parseFloat(ticks[i].style.insetInlineStart) + parseFloat(ticks[i].style.width) / 2);
        });
        document.body.innerHTML = '';
        expect(open().querySelector('[data-blok-database-timeline-tick-line]')).toBeNull();
      });

      // notion-motion.md Round 48 A3: Day has a line every hour, Week every day; Bi-week and Month none.
      it('draws a line every hour in Day and every day in Week, on the ticks', () => {
        const linesOf = (root: HTMLElement): number[] =>
          [...root.querySelectorAll<HTMLElement>('[data-blok-database-timeline-background] > [data-blok-database-timeline-tick-line]')]
            .map((el) => parseFloat(el.style.insetInlineStart));
        const day = open({ view: timelineView({ timelineZoom: 'day' }) });
        const ticks = [...day.querySelectorAll<HTMLElement>('[data-blok-database-timeline-units] > [data-day]')];

        expect(linesOf(day)).toHaveLength(timelineWindow(CENTER, 'day').days * 24);
        linesOf(day).forEach((x, i) => {
          expectCssClose(x, parseFloat(ticks[i].style.insetInlineStart) + parseFloat(ticks[i].style.width) / 2);
        });

        document.body.innerHTML = '';
        const week = open({ view: timelineView({ timelineZoom: 'week' }) });

        expect(linesOf(week)).toEqual(Array.from({ length: timelineWindow(CENTER, 'week').days }, (_, i) => i * TIMELINE_DAY_WIDTH.week));

        document.body.innerHTML = '';
        expect(linesOf(open({ view: timelineView({ timelineZoom: 'bi_week' }) }))).toEqual([]);
      });

      it('has one tick row under a toolbar that reads the full date', () => {
        const root = open({ view: timelineView({ timelineZoom: 'hours' }) });

        expect(root.querySelector('[data-blok-database-timeline-groups]')).toBeNull();
        expect(root.style.getPropertyValue('--blok-database-timeline-header-rows')).toBe('1');
        expect(root.querySelector('[data-blok-database-timeline-month]')?.textContent).toBe('October 9, 2026');
        document.body.innerHTML = '';
        expect(open().querySelector('[data-blok-database-timeline-month]')?.textContent).toMatch(/^[A-Z][a-z]+ 2026$/);
      });

      it('reads the full date in the editor\'s locale', () => {
        const root = open({ view: timelineView({ timelineZoom: 'hours' }), locale: 'de-DE' });

        expect(root.querySelector('[data-blok-database-timeline-month]')?.textContent).toBe('9. Oktober 2026');
      });

      it('sets the day period of a tick apart, inside the text the now label measures', () => {
        const root = open({ view: timelineView({ timelineZoom: 'hours' }) });
        const index = daysBetween(hoursStart, CENTER) * 96 + 17 * 4 + 1;
        const tick = root.querySelectorAll<HTMLElement>('[data-blok-database-timeline-units] > [data-day]')[index];
        const period = tick?.firstElementChild?.querySelector('[data-blok-database-timeline-day-period]');

        expect(period?.textContent).toBe('PM');
        expect(tick?.textContent).toMatch(/^5:15\sPM$/);
      });

      it('has no day period span in a 24-hour locale', () => {
        const root = open({ view: timelineView({ timelineZoom: 'hours' }), locale: 'de-DE' });

        expect(root.querySelector('[data-blok-database-timeline-day-period]')).toBeNull();
      });
    });

    it('shades weekends at day-level zoom and not at year zoom', () => {
      expect(mount().root.querySelectorAll('[data-blok-database-timeline-weekend]').length).toBeGreaterThan(0);
      document.body.innerHTML = '';
      expect(mount({ view: timelineView({ timelineZoom: 'year' }) }).root.querySelectorAll('[data-blok-database-timeline-weekend]')).toHaveLength(0);
    });

    // notion-motion.md Round 35 Part B: on a Sunday, Notion's Hours body is rgb(253), the bare canvas.
    it('does not shade a Sunday in Hours zoom', () => {
      const sunday = '2026-11-15';
      const { root } = mount({ view: timelineView({ timelineZoom: 'hours' }), center: sunday, today: sunday });

      expect(root.querySelectorAll('[data-blok-database-timeline-weekend]')).toHaveLength(0);
      expect(root.querySelector('[data-blok-database-timeline-background]')).not.toBeNull();
    });

    it('says so when the database has no date property', () => {
      const { root } = mount({ startPropertyId: undefined });

      expect(root.querySelector('[data-blok-database-timeline-empty]')?.textContent).toBe('tools.database.timelineNoDateProperty');
      expect(bars(root)).toHaveLength(0);
    });

    it('draws a group header with its count before each group\'s rows', () => {
      const option: SelectOption = { id: 'o1', label: 'Doing', color: 'blue', position: 'a0' };
      const { root } = mount({
        grouped: true,
        groups: [
          { key: 'o1', label: 'Doing', option, rows: [row('r1', 'Launch', CENTER)], total: 1 },
          { key: 'none', label: 'No Status', rows: [], total: 0 },
        ],
      });
      const headers = [...root.querySelectorAll('[data-blok-database-timeline-group]')];

      expect(headers.map((h) => h.getAttribute('data-group-key'))).toEqual(['o1', 'none']);
      expect(headers[0].querySelector('[data-blok-database-timeline-group-count]')?.textContent).toBe('1');
    });

    it('offers "Load more" when a group has more rows than shown', () => {
      const { root, handlers } = mount({ groups: [{ key: '', label: '', rows: rows().slice(0, 2), total: 5 }] });
      const more = root.querySelector<HTMLElement>('[data-blok-database-timeline-load-more]');

      more?.click();
      expect(handlers.loadMore).toHaveBeenCalledWith('');
    });
  });

  describe('table panel', () => {
    // notion-motion.md Round 54 §4: « and the month text follow the panel's end (603 → 1003 with Date and Status shown).
    it('tells the toolbar how many columns past Name the panel shows', () => {
      const { root } = mount({
        view: timelineView({ showTimelineTable: true, tableProperties: [{ id: 'p-due', visible: true }, { id: 'p-notes', visible: true }] }),
      });

      expect(root.style.getPropertyValue('--blok-database-timeline-table-more')).toBe('2');
    });

    it('keeps an undated item\'s empty lane while the table shows, so panel rows and lanes line up (findings C03)', () => {
      const { root } = mount({ view: timelineView({ showTimelineTable: true }) });

      expect([...root.querySelectorAll('[data-blok-database-timeline-row]')].map((el) => el.getAttribute('data-row-id'))).toEqual(['r1', 'r2', 'r3']);
    });

    // findings C14: "Aa Name" headers, page icons on the rows, "+ New" as the panel's last row.
    it('draws each header with its type glyph and each title with its page icon', () => {
      const { root } = mount({ view: timelineView({ showTimelineTable: true }) });
      const header = root.querySelector('[data-blok-database-timeline-table-header] [data-property-id="p-title"]');
      const title = root.querySelector('[data-blok-database-timeline-table-row][data-row-id="r1"] [data-blok-database-timeline-table-title]');

      expect(header?.querySelector('[data-blok-database-timeline-table-header-icon] svg')).not.toBeNull();
      expect(header?.textContent?.trim()).toBe('Name');
      expect(title?.firstElementChild?.hasAttribute('data-blok-database-page-icon-placeholder')).toBe(true);
    });

    // notion-motion.md Round 53 §3: the panel never scrolls sideways; a sideways wheel over it scrolls the chart.
    it('turns a sideways wheel over the panel into a chart scroll, and leaves an upright one alone', () => {
      const { root } = mount({ view: timelineView({ showTimelineTable: true }) });
      const panel = root.querySelector<HTMLElement>('[data-blok-database-timeline-table]');
      const chart = scroller(root);

      if (panel === null) throw new Error('no panel');
      chart.scrollLeft = 1000;
      const sideways = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 300, deltaY: 10 });

      panel.dispatchEvent(sideways);
      expect(chart.scrollLeft).toBe(1300);
      expect(sideways.defaultPrevented).toBe(true);

      const upright = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 5, deltaY: 100 });

      panel.dispatchEvent(upright);
      expect(chart.scrollLeft).toBe(1300);
      expect(upright.defaultPrevented).toBe(false);
    });

    it('ends the panel with "+ New", and the canvas lane beside it stays empty', () => {
      const { root, handlers } = mount({ view: timelineView({ showTimelineTable: true }) });
      const add = root.querySelector<HTMLElement>('[data-blok-database-timeline-table] [data-blok-database-timeline-table-new]');

      expect(add?.nextElementSibling?.hasAttribute('data-blok-database-timeline-table-footer')).toBe(true);
      expect(root.querySelector('[data-blok-database-timeline-new-lane] [data-blok-database-timeline-new]')).toBeNull();
      expect(root.querySelector('[data-blok-database-timeline-new-lane]')).not.toBeNull();
      add?.click();
      // notion-motion.md Round 50 §5: the panel's row gets no date at Month zoom too.
      expect(handlers.addRow).toHaveBeenCalledWith(null, {});
    });

    it('is hidden by default and its toggle asks to show it', () => {
      const { root, handlers } = mount();
      const toggle = root.querySelector<HTMLElement>('[data-blok-database-timeline-table-toggle]');

      expect(root.querySelector('[data-blok-database-timeline-table]')).toBeNull();
      expect(toggle?.getAttribute('aria-pressed')).toBe('false');
      toggle?.click();
      expect(handlers.toggleTable).toHaveBeenCalled();
    });

    // timeline.png / tlcollapse.png: the days keep their x when the table toggles.
    it('hands the toggle where the first day sits on the window', () => {
      const { root, handlers } = mount({ view: timelineView({ showTimelineTable: true }) });
      const el = scroller(root);

      rect(root, 100, 0, 1000, 400);
      rect(el, 380, 0, 720, 400);
      el.scrollLeft = 600;
      root.querySelector<HTMLElement>('[data-blok-database-timeline-table-toggle]')?.click();
      expect(handlers.toggleTable).toHaveBeenCalledWith({ start: '2026-07-01', at: -220 });
    });

    it('a draw handed that place scrolls so the first day sits there again', async () => {
      const { root } = mount({ origin: { start: '2026-07-01', at: -220 } });
      const el = scroller(root);

      rect(root, 100, 0, 1000, 400);
      rect(el, 100, 0, 1000, 400);
      await Promise.resolve();
      expect(el.scrollLeft).toBe(320);
    });

    // notion-motion.md Round 46 B "Opening the panel": dates keep their window x. The view's own box moves when the panel opens.
    it.each([
      { name: 'opening', before: { root: 531, chart: 531 }, after: { root: 270, chart: 646 }, expected: 2686 + 115 },
      { name: 'closing', before: { root: 270, chart: 646 }, after: { root: 531, chart: 531 }, expected: 2686 - 115 },
    ])('$name the table keeps every day at the same window x, though the view\'s box moves', async ({ before, after, expected }) => {
      const first = mount();

      rect(first.root, before.root, 0, 1230, 400);
      rect(scroller(first.root), before.chart, 0, 708, 400);
      await Promise.resolve();
      scroller(first.root).scrollLeft = 2686;
      first.root.querySelector<HTMLElement>('[data-blok-database-timeline-table-toggle]')?.click();
      const handed = vi.mocked(first.handlers.toggleTable).mock.calls[0]?.[0];
      const second = mount({ origin: handed });

      rect(second.root, after.root, 0, 1230, 400);
      rect(scroller(second.root), after.chart, 0, 708, 400);
      await Promise.resolve();
      expect(scroller(second.root).scrollLeft).toBe(expected);
    });

    it('a place from another window is ignored: the draw centres as usual', async () => {
      const handed = mount({ origin: { start: '2026-08-01', at: -320 } }).root;
      const plain = mount().root;

      await Promise.resolve();
      expect(scroller(handed).scrollLeft).toBe(scroller(plain).scrollLeft);
      expect(scroller(handed).scrollLeft).not.toBe(320);
    });

    it('lists the table properties, not the bar properties, with one row per item', () => {
      const { root } = mount({
        view: timelineView({
          showTimelineTable: true,
          properties: [{ id: 'p-notes', visible: true }],
          tableProperties: [{ id: 'p-due', visible: true }],
        }),
      });
      const table = root.querySelector('[data-blok-database-timeline-table]');
      const headers = [...(table?.querySelectorAll('[data-blok-database-timeline-table-header] [data-property-id]') ?? [])];

      expect(headers.map((h) => h.getAttribute('data-property-id'))).toEqual(['p-title', 'p-due']);
      expect(table?.querySelectorAll('[data-blok-database-timeline-table-row]')).toHaveLength(3);
      expect(root.querySelector('[data-blok-database-timeline-table-toggle]')?.getAttribute('aria-pressed')).toBe('true');
    });

    it('ends with a calculation footer that reuses the table footer cells', () => {
      const { root } = mount({ view: timelineView({ showTimelineTable: true, calculations: [{ id: 'p-title', fn: 'count' }] }) });
      const footer = root.querySelector('[data-blok-database-timeline-table] [data-blok-database-timeline-table-footer]');
      const title = footer?.querySelector('[data-blok-database-table-calc][data-property-id="p-title"]');

      expect(title?.querySelector('[data-blok-database-table-calc-label]')?.textContent).toBe('tools.database.calcCount');
      expect(title?.querySelector('[data-blok-database-table-calc-value]')?.textContent).toBe('3');
    });

    it('asks to pick a calculation from an empty footer cell, and not when read-only', () => {
      const { root, handlers } = mount({ view: timelineView({ showTimelineTable: true, tableProperties: [{ id: 'p-due', visible: true }] }) });
      const cell = root.querySelector<HTMLElement>('[data-blok-database-timeline-table-footer] [data-property-id="p-due"]');

      expect(cell?.querySelector('[data-blok-database-table-calc-placeholder]')?.textContent).toBe('tools.database.tableCalculate');
      cell?.click();
      expect(handlers.openCalculationMenu).toHaveBeenCalledWith(cell, 'p-due');

      const readOnly = mount({ readOnly: true, view: timelineView({ showTimelineTable: true }) });

      expect(readOnly.root.querySelector('[data-blok-database-timeline-table-footer] button')).toBeNull();
      // notion-motion.md Round 11 "Read-only database": no "Calculate" node at all.
      expect(readOnly.root.querySelector('[data-blok-database-timeline-table-footer] [data-blok-database-table-calc-placeholder]')).toBeNull();
    });

    // notion-motion.md Round 56 §9: a panel title click, or Cmd+click, opens the title editor in place; no peek, no pick.
    it.each([{ metaKey: false }, { metaKey: true }])('edits a row\'s title in place on a panel title click (metaKey $metaKey)', ({ metaKey }) => {
      const renameRow = vi.fn();
      const pickRow = vi.fn();
      const { root, handlers } = mount({ view: timelineView({ showTimelineTable: true }), handlers: { ...makeHandlers(), renameRow, pickRow } });
      const title = root.querySelector<HTMLElement>('[data-blok-database-timeline-table-row][data-row-id="r2"] [data-blok-database-timeline-table-title]');

      title?.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey }));
      const input = document.querySelector<HTMLInputElement>('[data-blok-database-cell-input="title"]');

      expect(input).toHaveFocus();
      expect(handlers.openRow).not.toHaveBeenCalled();
      expect(pickRow).not.toHaveBeenCalled();
      if (input === null) throw new Error('no input');
      input.value = 'Holiday';
      key(input, 'Enter');
      expect(renameRow).toHaveBeenCalledWith('r2', 'Holiday');
    });

    // notion-motion.md Round 57 §5: a panel row's title has the table's OPEN pill, which opens the row in the peek.
    it('opens a row from the OPEN pill in its panel title, without editing the title', () => {
      const { root, handlers } = mount({ view: timelineView({ showTimelineTable: true }) });
      const open = root.querySelector<HTMLElement>('[data-blok-database-timeline-table-row][data-row-id="r2"] [data-blok-database-timeline-table-title] [data-blok-database-table-open]');

      expect(open?.lastElementChild?.textContent).toBe('tools.database.tableOpen');
      expect(open?.querySelector('[data-blok-database-table-open-icon] svg')).not.toBeNull();
      open?.click();
      expect(handlers.openRow).toHaveBeenCalledWith('r2');
      expect(document.querySelector('[data-blok-database-cell-input="title"]')).toBeNull();
    });

    it('still opens a row from its panel title when read-only', () => {
      const { root, handlers } = mount({ readOnly: true, view: timelineView({ showTimelineTable: true }) });

      root.querySelector<HTMLElement>('[data-blok-database-timeline-table-row][data-row-id="r2"] [data-blok-database-timeline-table-title]')?.click();
      expect(handlers.openRow).toHaveBeenCalledWith('r2');
      expect(document.querySelector('[data-blok-database-cell-input="title"]')).toBeNull();
    });

    it('edits from anywhere in the title cell, and renames it without dropping its comment badge', () => {
      const commentBadges = { databaseId: 'db', count: (rowId: string) => (rowId === 'r2' ? 1 : 0), open: vi.fn() };
      const { root, handlers, view } = mount({ view: timelineView({ showTimelineTable: true }), commentBadges });
      const cell = root.querySelector<HTMLElement>('[data-blok-database-timeline-table-row][data-row-id="r2"] [data-property-id="p-title"]');

      cell?.click();
      expect(document.querySelector('[data-blok-database-cell-input="title"]')).not.toBeNull();
      expect(handlers.openRow).not.toHaveBeenCalled();

      view.updateRowTitle(root, 'r2', 'Holiday');
      expect(cell?.textContent).toContain('Holiday');
      expect(cell?.querySelector('[data-blok-database-comment-badge]')).not.toBeNull();
    });
  });

  describe('toolbar', () => {
    it('opens the zoom menu and goes to today', () => {
      const { root, handlers } = mount();
      const zoom = root.querySelector<HTMLElement>('[data-blok-database-timeline-zoom]');

      expect(zoom?.textContent?.trim()).toBe('tools.database.timelineZoomMonth');
      zoom?.click();
      expect(handlers.openZoomMenu).toHaveBeenCalledWith(zoom);
      root.querySelector<HTMLElement>('[data-blok-database-timeline-today]')?.click();
      expect(handlers.navigate).toHaveBeenCalledWith(CENTER);
    });

    it('shows "Manage in Calendar" before the zoom when the host gives it, and calls it on click (research/26 §4d)', () => {
      const manage = vi.fn();
      const { root } = mount({ readOnly: true, handlers: undefined, manageInCalendar: { label: 'Manage in Calendar', onClick: manage } });
      const button = root.querySelector<HTMLElement>('[data-blok-database-timeline-manage-calendar]');

      expect(button?.textContent?.trim()).toBe('Manage in Calendar');
      // research/30 B4: the calendar icon only; the "leaves this app" arrow is on the View settings row alone.
      expect(button?.querySelectorAll('svg')).toHaveLength(1);
      expect(button?.nextElementSibling?.hasAttribute('data-blok-database-timeline-zoom')).toBe(true);
      button?.click();
      expect(manage).toHaveBeenCalledTimes(1);
    });

    // notion-motion.md Timeline: after a table toggle the old chevron shrinks out over the new one.
    it('keeps the old chevron, mirrored and hidden from readers, on the draw after a table toggle', () => {
      const { root } = mount({ tableSwapped: true });
      const toggle = root.querySelector('[data-blok-database-timeline-table-toggle]');
      const old = toggle?.querySelector('[data-blok-database-timeline-toggle-out]');

      expect(old?.innerHTML).toBe(markup(IconChevronDoubleRight16));
      expect(old?.getAttribute('aria-hidden')).toBe('true');
      expect(toggle?.hasAttribute('data-swapped')).toBe(true);
    });

    it('draws one chevron when the table was not just toggled', () => {
      const { root } = mount();

      expect(root.querySelector('[data-blok-database-timeline-toggle-out]')).toBeNull();
      expect(root.querySelector('[data-blok-database-timeline-table-toggle]')?.hasAttribute('data-swapped')).toBe(false);
    });

    // findings C05: » toggle, the shown month, then Month ⌄ · ‹ · Today · ›.
    it('draws Notion\'s parts in order: » toggle, the month, the zoom with a chevron, ‹ Today ›', () => {
      const { root } = mount();
      const bar = root.querySelector('[data-blok-database-timeline-toolbar]');
      const order = [...(bar?.children ?? [])].map((el) => [...el.attributes].map((a) => a.name).find((n) => n.startsWith('data-blok-database-timeline-')));

      expect(order).toEqual([
        'data-blok-database-timeline-table-toggle',
        'data-blok-database-timeline-month',
        'data-blok-database-timeline-toolbar-spacer',
        'data-blok-database-timeline-zoom',
        'data-blok-database-timeline-prev',
        'data-blok-database-timeline-today',
        'data-blok-database-timeline-next',
      ]);
      expect(root.querySelector('[data-blok-database-timeline-table-toggle]')?.innerHTML).toBe(markup(IconChevronDoubleRight16));
      expect(root.querySelector('[data-blok-database-timeline-zoom] svg')).not.toBeNull();
      expect(root.querySelector('[data-blok-database-timeline-prev]')?.getAttribute('aria-label')).toBe('tools.database.timelinePrevious');
      expect(root.querySelector('[data-blok-database-timeline-next]')?.getAttribute('aria-label')).toBe('tools.database.timelineNext');
    });

    it('names the month at the screen\'s start, and follows a scroll', () => {
      const { root, view } = mount();
      const month = (): string | null | undefined => root.querySelector('[data-blok-database-timeline-month]')?.textContent;

      expect(month()).toBe('October 2026');
      const el = scroller(root);

      Object.defineProperty(el, 'clientWidth', { value: 400, configurable: true });
      el.scrollLeft = px('2026-11-02');
      view.refreshOffscreen();
      expect(month()).toBe('November 2026');
    });

    // notion-motion.md Round 48 A1: Day zoom reads "November 16, 2026" while Nov 17 starts further right.
    it('names the day under the screen\'s start at Day zoom, even part-way into it', () => {
      const { root, view } = mount({ view: timelineView({ timelineZoom: 'day' }), locale: 'de-DE' });
      const el = scroller(root);
      const dayStart = timelineWindow(CENTER, 'day').start;

      Object.defineProperty(el, 'clientWidth', { value: 400, configurable: true });
      el.scrollLeft = (daysBetween(dayStart, '2026-10-12') + 0.6) * TIMELINE_DAY_WIDTH.day;
      view.refreshOffscreen();
      expect(root.querySelector('[data-blok-database-timeline-month]')?.textContent).toBe('12. Oktober 2026');
    });

    it('‹ and › scroll by one screen', () => {
      const { root } = mount();
      const el = scroller(root);

      Object.defineProperty(el, 'clientWidth', { value: 400, configurable: true });
      el.scrollLeft = 1000;
      root.querySelector<HTMLElement>('[data-blok-database-timeline-next]')?.click();
      expect(el.scrollLeft).toBe(1400);
      root.querySelector<HTMLElement>('[data-blok-database-timeline-prev]')?.click();
      expect(el.scrollLeft).toBe(1000);
    });

    it('has no month row in the header at day-level zooms, and keeps it at quarter zoom (findings C06)', () => {
      expect(mount().root.querySelector('[data-blok-database-timeline-groups]')).toBeNull();
      document.body.innerHTML = '';
      expect(mount({ view: timelineView({ timelineZoom: 'quarter' }) }).root.querySelector('[data-blok-database-timeline-groups]')).not.toBeNull();
    });

    it('has no "Manage in Calendar" without the host lever', () => {
      const { root } = mount();

      expect(root.querySelector('[data-blok-database-timeline-manage-calendar]')).toBeNull();
    });

    // findings C07: "+ New" is the canvas's last lane and makes a 5-day bar.
    it('puts "+ New" in a lane at the end of the canvas, and adds a 5-day bar from it', () => {
      const { root, handlers } = mount();
      const button = root.querySelector<HTMLElement>('[data-blok-database-timeline-new]');

      expect(canvas(root).lastElementChild?.hasAttribute('data-blok-database-timeline-new-lane')).toBe(true);
      expect(button?.closest('[data-blok-database-timeline-new-lane]')).not.toBeNull();
      button?.click();
      expect(handlers.addRow).toHaveBeenCalledWith(null, { start: '2026-10-09/2026-10-13' });
    });

    // notion-motion.md Round 72 §2 B "Height with no lanes": with no dated row (or no row) the view keeps room under "+ New".
    it('marks the canvas when "+ New" is its only lane', () => {
      expect(canvas(mount({ groups: single([row('r3', 'Someday', null)]) }).root).hasAttribute('data-no-lanes')).toBe(true);
      document.body.innerHTML = '';
      expect(canvas(mount({ groups: single([]) }).root).hasAttribute('data-no-lanes')).toBe(true);
      document.body.innerHTML = '';
      expect(canvas(mount().root).hasAttribute('data-no-lanes')).toBe(false);
      document.body.innerHTML = '';
      // Measured with the table hidden only.
      expect(canvas(mount({ groups: single([]), view: timelineView({ showTimelineTable: true }) }).root).hasAttribute('data-no-lanes')).toBe(false);
    });

    // notion-motion.md Round 78 §1 (r78-n-tl-calc-undated-never.raw): with the table shown and no dated row, never calculated,
    // Notion keeps the 36 Calculate row right under "+ New" (485.2–521.2, then 521.2–557.2).
    it('keeps the Calculate row under "+ New" when no row is dated and no calculation is set', () => {
      const { root } = mount({ groups: single([row('r3', 'Someday', null)]), view: timelineView({ showTimelineTable: true }) });
      const add = root.querySelector('[data-blok-database-timeline-table-new]');

      expect(add?.nextElementSibling?.hasAttribute('data-blok-database-timeline-table-footer')).toBe(true);
      expect(root.querySelector('[data-blok-database-timeline-table]')?.hasAttribute('data-no-dated')).toBe(false);
    });

    // r6-notion-b item 19: an undated row's lane shows a 5-day placeholder bar at the hovered day; a press places it.
    describe('undated row placeholder', () => {
      const lane = (root: HTMLElement): HTMLElement => {
        const el = root.querySelector<HTMLElement>('[data-blok-database-timeline-row][data-row-id="r3"]');

        if (el === null) throw new Error('no undated lane');

        return el;
      };
      const placeholder = (root: HTMLElement): HTMLElement | null => root.querySelector<HTMLElement>('[data-blok-database-timeline-no-date-ghost]');

      it('puts a 5-day placeholder named after the row at the hovered day', () => {
        const { root } = mount({ view: timelineView({ showTimelineTable: true }) });

        rect(canvas(root), 0, 0, timelineWindow(CENTER, 'month').days * 40, 400);
        pointer('pointermove', lane(root), px('2026-10-20') + 20, 100);

        expect(placeholder(root)?.parentElement).toBe(lane(root));
        expect(placeholder(root)?.getAttribute('data-day')).toBe('2026-10-20');
        expect(placeholder(root)?.style.insetInlineStart).toBe(`${px('2026-10-20') + 2}px`);
        expect(placeholder(root)?.style.width).toBe('197px');
        expect(placeholder(root)?.textContent).toBe('Someday');
        expect(root.querySelectorAll('[data-blok-database-timeline-no-date-ghost]')).toHaveLength(1);

        lane(root).dispatchEvent(new PointerEvent('pointerleave'));
        expect(placeholder(root)?.hasAttribute('data-day')).toBe(false);
      });

      it('a press on it sets those 5 days on release, wherever the pointer is let go', () => {
        const { root, handlers } = mount({ view: timelineView({ showTimelineTable: true }) });

        rect(canvas(root), 0, 0, timelineWindow(CENTER, 'month').days * 40, 400);
        pointer('pointermove', lane(root), px('2026-10-20') + 20, 100);
        const ghost = placeholder(root);

        if (ghost === null) throw new Error('no placeholder');
        pointer('pointerdown', ghost, px('2026-10-20') + 20, 100);
        // The placeholder does not stretch or move with the pointer.
        pointer('pointermove', document, px('2026-10-24') + 20, 100);
        expect(ghost.getAttribute('data-day')).toBe('2026-10-20');
        expect(handlers.writeDates).not.toHaveBeenCalled();

        pointer('pointerup', document, px('2026-10-27') + 20, 100);
        expect(handlers.writeDates).toHaveBeenCalledTimes(1);
        expect(handlers.writeDates).toHaveBeenCalledWith('r3', { start: '2026-10-20/2026-10-24' });
      });

      it('read-only lanes show no placeholder', () => {
        const { root } = mount({ readOnly: true, view: timelineView({ showTimelineTable: true }) });

        expect(placeholder(root)).toBeNull();
      });
    });

    // notion-motion.md Round 24 §4 Timeline: hovering the "+ New" lane shows a 197x34 ghost bar at the hovered day.
    describe('"+ New" lane ghost bar', () => {
      const lane = (root: HTMLElement): HTMLElement => {
        const el = root.querySelector<HTMLElement>('[data-blok-database-timeline-new-lane]');

        if (el === null) throw new Error('no lane');

        return el;
      };
      const ghost = (root: HTMLElement): HTMLElement | null => root.querySelector<HTMLElement>('[data-blok-database-timeline-new-ghost]');
      const range = (root: HTMLElement): HTMLElement | null => root.querySelector<HTMLElement>('[data-blok-database-timeline-range]');
      const splitLabels = (root: HTMLElement): string[] | null =>
        range(root)?.hasAttribute('data-split') === true ? [...(range(root)?.children ?? [])].map((el) => el.textContent ?? '') : null;

      it('puts a 5-day ghost bar at the hovered day and pills those days in the header', () => {
        const { root } = mount();

        rect(canvas(root), 0, 0, timelineWindow(CENTER, 'month').days * 40, 400);
        pointer('pointermove', lane(root), px('2026-10-20') + 20, 390);

        expect(ghost(root)?.style.insetInlineStart).toBe(`${px('2026-10-20') + 2}px`);
        expect(ghost(root)?.style.width).toBe('197px');
        expect(ghost(root)?.getAttribute('data-day')).toBe('2026-10-20');
        expect(range(root)?.style.insetInlineStart).toBe(`${px('2026-10-20')}px`);
        expect(range(root)?.style.width).toBe(`${5 * TIMELINE_DAY_WIDTH.month}px`);
        expect(range(root)?.textContent).toBe('');
      });

      // notion-motion.md Round 90 §1 #4: at Year and 5 Years the ghost pill is span + 8, its start date at the left, its end at the right, no year.
      it.each([
        ['year', '2026-10-12', ['Oct 12', 'Nov 8']],
        ['5_years', '2026-10-12', ['Oct 12', 'Feb 28']],
      ] as const)('names the ghost\'s first and last day at the ends of its pill at %s zoom', (zoom, day, labels) => {
        const width = TIMELINE_DAY_WIDTH[zoom];
        const zx = daysBetween(timelineWindow(CENTER, zoom).start, day) * width;
        const { root } = mount({ view: timelineView({ timelineZoom: zoom }) });

        rect(canvas(root), 0, 0, timelineWindow(CENTER, zoom).days * width, 400);
        pointer('pointermove', lane(root), zx + width / 2, 390);

        expect(splitLabels(root)).toEqual(labels);
        expect(range(root)?.style.width).toBe('148px');
        expect(range(root)?.style.insetInlineStart).toBe(`${zx}px`);
      });

      it('drops the header pill when the pointer leaves the lane', () => {
        const { root } = mount();

        rect(canvas(root), 0, 0, timelineWindow(CENTER, 'month').days * 40, 400);
        pointer('pointermove', lane(root), px('2026-10-20') + 20, 390);
        lane(root).dispatchEvent(new PointerEvent('pointerleave'));

        expect(range(root)).toBeNull();
        expect(ghost(root)?.hasAttribute('data-day')).toBe(false);
      });

      // notion-motion.md Round 25 §4: the click makes a 5-day bar from the hovered day.
      it('adds a 5-day bar starting on the hovered day when the ghost is clicked', () => {
        const { root, handlers } = mount();

        rect(canvas(root), 0, 0, timelineWindow(CENTER, 'month').days * 40, 400);
        pointer('pointermove', lane(root), px('2026-10-20') + 20, 390);
        ghost(root)?.click();
        expect(handlers.addRow).toHaveBeenCalledWith(null, { start: '2026-10-20/2026-10-24' });
      });

      // notion-motion.md Round 48 A9: at Day zoom the ghost is 3 hours (153.3 = 3h - 3) and the click writes a timed range.
      // Notion started it at 6:30 with the pointer near 6:45; why is unread, so Blok takes the hovered 15-minute slot.
      it('puts a 3-hour ghost on the hovered 15-minute slot at Day zoom, and adds that timed bar', () => {
        const dayStart = timelineWindow(CENTER, 'day').start;
        const perMinute = TIMELINE_DAY_WIDTH.day / 1440;
        const slot = daysBetween(dayStart, CENTER) * TIMELINE_DAY_WIDTH.day + (18 * 60 + 30) * perMinute;
        const { root, handlers } = mount({ view: timelineView({ timelineZoom: 'day' }) });

        rect(canvas(root), 0, 0, timelineWindow(CENTER, 'day').days * TIMELINE_DAY_WIDTH.day, 400);
        pointer('pointermove', lane(root), slot + 10 * perMinute, 390);

        expectCssClose(parseFloat(ghost(root)?.style.insetInlineStart ?? ''), slot + 2);
        expectCssClose(parseFloat(ghost(root)?.style.width ?? ''), 180 * perMinute - 3);

        pointer('pointermove', lane(root), slot + 20 * perMinute, 390);
        expectCssClose(parseFloat(ghost(root)?.style.insetInlineStart ?? ''), slot + 15 * perMinute + 2);

        pointer('pointermove', lane(root), slot + 10 * perMinute, 390);
        ghost(root)?.click();
        expect(handlers.addRow).toHaveBeenCalledWith(null, { start: '2026-10-09T18:30/2026-10-09T21:30' });
      });

      it('writes a timed start and end for a Day-zoom ghost when the view has an end property', () => {
        const dayStart = timelineWindow(CENTER, 'day').start;
        const perMinute = TIMELINE_DAY_WIDTH.day / 1440;
        const { root, handlers } = mount({ view: timelineView({ timelineZoom: 'day' }), endPropertyId: 'p-end' });

        rect(canvas(root), 0, 0, timelineWindow(CENTER, 'day').days * TIMELINE_DAY_WIDTH.day, 400);
        pointer('pointermove', lane(root), daysBetween(dayStart, CENTER) * TIMELINE_DAY_WIDTH.day + (22 * 60 + 50) * perMinute, 390);
        ghost(root)?.click();
        expect(handlers.addRow).toHaveBeenCalledWith(null, { start: '2026-10-09T22:45', end: '2026-10-10T01:45' });
      });

      // notion-motion.md Round 89 §1 #3: at Quarter the ghost is 165 wide (14 days of 12, less 3). Round 90: the click makes that bar.
      it('puts a 14-day ghost at Quarter zoom, and adds that bar', () => {
        const start = timelineWindow(CENTER, 'quarter').start;
        const qx = (day: string): number => daysBetween(start, day) * TIMELINE_DAY_WIDTH.quarter;
        const { root, handlers } = mount({ view: timelineView({ timelineZoom: 'quarter' }) });

        rect(canvas(root), 0, 0, timelineWindow(CENTER, 'quarter').days * TIMELINE_DAY_WIDTH.quarter, 400);
        pointer('pointermove', lane(root), qx('2026-10-20') + 6, 390);

        expect(ghost(root)?.style.insetInlineStart).toBe(`${qx('2026-10-20') + 2}px`);
        expect(ghost(root)?.style.width).toBe('165px');
        expect(range(root)?.style.width).toBe(`${14 * TIMELINE_DAY_WIDTH.quarter + 8}px`);
        expect(splitLabels(root)).toEqual(['Oct 20', 'Nov 2']);

        ghost(root)?.click();
        expect(handlers.addRow).toHaveBeenCalledWith(null, { start: '2026-10-20/2026-11-02' });
      });

      // notion-motion.md Round 90 §1 #2: every bar is days x day width - 3. Notion's click length was read at Quarter only.
      it.each([
        ['week', 1, '2026-10-09', '2026-10-09'],
        ['bi_week', 3, '2026-10-09', '2026-10-09/2026-10-11'],
        ['year', 28, '2026-10-12', '2026-10-12/2026-11-08'],
        ['5_years', 140, '2026-10-12', '2026-10-12/2027-02-28'],
      ] as const)('puts a ghost of Notion\'s length at %s zoom (%i days), and adds that bar', (zoom, days, day, written) => {
        const width = TIMELINE_DAY_WIDTH[zoom];
        const start = timelineWindow(CENTER, zoom).start;
        const zx = daysBetween(start, day) * width;
        const { root, handlers } = mount({ view: timelineView({ timelineZoom: zoom }) });

        rect(canvas(root), 0, 0, timelineWindow(CENTER, zoom).days * width, 400);
        pointer('pointermove', lane(root), zx + width / 2, 390);

        expect(ghost(root)?.getAttribute('data-day')).toBe(day);
        expect(ghost(root)?.style.width).toBe(`${days * width - 3}px`);

        ghost(root)?.click();
        expect(handlers.addRow).toHaveBeenCalledWith(null, { start: written });
      });

      // notion-motion.md Round 90 §1 #2: Hours is a 1-hour ghost (288.7) in the hovered hour. Its snap is unread: Blok floors to the hour.
      it('puts a 1-hour ghost on the hovered hour at Hours zoom, and adds that timed bar', () => {
        const hoursStart = timelineWindow(CENTER, 'hours').start;
        const perMinute = TIMELINE_DAY_WIDTH.hours / 1440;
        const midnight = daysBetween(hoursStart, CENTER) * TIMELINE_DAY_WIDTH.hours;
        const { root, handlers } = mount({ view: timelineView({ timelineZoom: 'hours' }) });

        rect(canvas(root), 0, 0, timelineWindow(CENTER, 'hours').days * TIMELINE_DAY_WIDTH.hours, 400);
        pointer('pointermove', lane(root), midnight + (14 * 60 + 40) * perMinute, 390);

        expectCssClose(parseFloat(ghost(root)?.style.width ?? ''), 60 * perMinute - 3);
        expectCssClose(parseFloat(ghost(root)?.style.insetInlineStart ?? ''), midnight + 14 * 60 * perMinute + 2);

        ghost(root)?.click();
        expect(handlers.addRow).toHaveBeenCalledWith(null, { start: '2026-10-09T14:00/2026-10-09T15:00' });
      });

      // notion-motion.md Round 90 §1 #4 (r90-n-tl-hours-newlane.raw, r90-n-tl-day-newlane.raw): no header pill at Hours or Day.
      it.each(['hours', 'day'] as const)('pills nothing in the header for the ghost at %s zoom', (zoom) => {
        const width = TIMELINE_DAY_WIDTH[zoom];
        const zx = daysBetween(timelineWindow(CENTER, zoom).start, CENTER) * width;
        const { root } = mount({ view: timelineView({ timelineZoom: zoom }) });

        rect(canvas(root), 0, 0, timelineWindow(CENTER, zoom).days * width, 400);
        pointer('pointermove', lane(root), zx + width / 2, 390);

        expect(range(root)).toBeNull();
        expect(root.querySelector('[data-range-edge]')).toBeNull();
        expect(ghost(root)?.hasAttribute('data-day')).toBe(true);
      });

      it('has no ghost when read-only', () => {
        expect(ghost(mount({ readOnly: true }).root)).toBeNull();
      });
    });

    it('names a new bar in place: Enter keeps it selected, Escape keeps the name and drops the selection', () => {
      const renameRow = vi.fn();
      const pickRow = vi.fn();
      const { root, view } = mount({ handlers: { ...makeHandlers(), renameRow, pickRow } });

      view.editTitle('r1');
      const input = bar(root, 'r1').querySelector('input');

      expect(input?.placeholder).toBe('tools.database.cardNamePlaceholder');
      expect(input).toHaveFocus();
      if (input === null) throw new Error('no input');
      input.value = 'Kappa';
      key(input, 'Enter');
      expect(renameRow).toHaveBeenCalledWith('r1', 'Kappa');
      expect(pickRow).toHaveBeenCalledWith('r1', false);

      view.editTitle('r2');
      const second = bar(root, 'r2').querySelector('input');

      if (second === null) throw new Error('no input');
      second.value = 'Lambda';
      key(second, 'Escape');
      expect(renameRow).toHaveBeenCalledWith('r2', 'Lambda');
      expect(pickRow).toHaveBeenCalledTimes(1);
    });

    // notion-motion.md Round 71 §3 "Escape on an empty draft": Notion keeps the untitled row and selects it.
    it('selects a new bar left unnamed by Escape', () => {
      const renameRow = vi.fn();
      const pickRow = vi.fn();
      const { root, view } = mount({ groups: single([row('r1', '', '2026-10-12')]), handlers: { ...makeHandlers(), renameRow, pickRow } });

      view.editTitle('r1');
      const input = bar(root, 'r1').querySelector('input');

      if (input === null) throw new Error('no input');
      key(input, 'Escape');
      expect(pickRow).toHaveBeenCalledWith('r1', false);
      expect(renameRow).not.toHaveBeenCalled();
    });

    // notion-motion.md Round 50 §5: a row with no bar is named in a box over its panel title.
    it('names a new undated row over its panel title', () => {
      const renameRow = vi.fn();
      const { root, view } = mount({ view: timelineView({ showTimelineTable: true }), handlers: { ...makeHandlers(), renameRow } });

      view.editTitle('r3');
      const input = document.querySelector<HTMLInputElement>('[data-blok-database-cell-input="title"]');

      expect(input).toHaveFocus();
      expect(input?.placeholder).toBe('');
      expect(view.interacting).toBe(true);
      expect(root.querySelector('[data-blok-database-timeline-table-row][data-row-id="r3"]')?.hasAttribute('data-blok-database-editor-open')).toBe(true);
      if (input === null) throw new Error('no input');
      input.value = 'Zeta';
      key(input, 'Enter');
      expect(renameRow).toHaveBeenCalledWith('r3', 'Zeta');
      expect(view.interacting).toBe(false);
    });

    it('has no "+ New", resize handles or drag handles when read-only', () => {
      const { root } = mount({ readOnly: true });

      expect(root.querySelector('[data-blok-database-timeline-new]')).toBeNull();
      expect(root.querySelector('[data-blok-database-timeline-resize]')).toBeNull();
      expect(root.querySelector('[data-blok-database-timeline-row-handle]')).toBeNull();
    });
  });

  describe('opening and keyboard', () => {
    it('opens a bar on click and on Enter', () => {
      const { root, handlers } = mount();

      bar(root, 'r1').click();
      expect(handlers.openRow).toHaveBeenCalledWith('r1');
      key(bar(root, 'r2'), 'Enter');
      expect(handlers.openRow).toHaveBeenCalledWith('r2');
    });

    it('owns its keyboard and makes one bar tabbable', () => {
      const { root } = mount();

      expect(scroller(root).hasAttribute('data-blok-keyboard-owner')).toBe(true);
      expect(bars(root).map((el) => el.tabIndex)).toEqual([0, -1]);
    });

    it('moves between bars with Up and Down', () => {
      const { root } = mount();

      bar(root, 'r1').focus();
      key(bar(root, 'r1'), 'ArrowDown');
      expect(bar(root, 'r2')).toHaveFocus();
      key(bar(root, 'r2'), 'ArrowUp');
      expect(bar(root, 'r1')).toHaveFocus();
    });

    it('selects the bar Up and Down reach, and Shift extends the selection, as the list does (findings K10)', () => {
      const lassoRows = vi.fn();
      const { root } = mount({ handlers: { ...makeHandlers(), lassoRows } });

      bar(root, 'r1').focus();
      key(bar(root, 'r1'), 'ArrowDown');
      expect(lassoRows).toHaveBeenLastCalledWith(['r2']);
      shiftKey(bar(root, 'r2'), 'ArrowUp');
      expect(bar(root, 'r1')).toHaveFocus();
      expect(lassoRows).toHaveBeenLastCalledWith(['r1', 'r2']);
      key(bar(root, 'r1'), 'ArrowDown');
      expect(lassoRows).toHaveBeenLastCalledWith(['r2']);
    });

    it('selects nothing in a read-only timeline', () => {
      const lassoRows = vi.fn();
      const { root } = mount({ readOnly: true, handlers: { ...makeHandlers(), lassoRows } });

      key(bar(root, 'r1'), 'ArrowDown');
      expect(bar(root, 'r2')).toHaveFocus();
      expect(lassoRows).not.toHaveBeenCalled();
    });

    it('leaves the canvas and the selection alone on Left and Right: panning is Shift+wheel and drag (findings K10)', () => {
      const lassoRows = vi.fn();
      const { root } = mount({ handlers: { ...makeHandlers(), lassoRows } });
      const el = scroller(root);

      el.scrollLeft = 500;
      expect(key(el, 'ArrowRight').defaultPrevented).toBe(true);
      expect(el.scrollLeft).toBe(500);
      expect(key(bar(root, 'r1'), 'ArrowLeft').defaultPrevented).toBe(true);
      expect(el.scrollLeft).toBe(500);
      expect(lassoRows).not.toHaveBeenCalled();
    });

    it('zooms in with + or = and out with -', () => {
      const { root, handlers } = mount();

      key(scroller(root), '+');
      expect(handlers.setZoom).toHaveBeenLastCalledWith('bi_week');
      key(scroller(root), '=');
      expect(handlers.setZoom).toHaveBeenLastCalledWith('bi_week');
      key(scroller(root), '-');
      expect(handlers.setZoom).toHaveBeenLastCalledWith('quarter');
    });

    it('leaves keys alone with a modifier, so browser zoom still works', () => {
      const { root, handlers } = mount();
      const event = new KeyboardEvent('keydown', { key: '+', metaKey: true, bubbles: true, cancelable: true });

      scroller(root).dispatchEvent(event);
      expect(handlers.setZoom).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);
    });
  });

  describe('"No date" (findings C03)', () => {
    const panel = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-blok-testid="database-no-date"]');
    const items = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-blok-database-no-date-row]')];
    const openPanel = (view: DatabaseTimelineView): void => {
      const anchor = document.createElement('button');

      document.body.appendChild(anchor);
      view.noDateControl()?.open(anchor);
    };
    /** The screen starts on Oct 14, as in the measured Notion timeline. */
    const showFrom = (root: HTMLElement, view: DatabaseTimelineView): void => {
      const el = scroller(root);

      Object.defineProperty(el, 'clientWidth', { value: 720, configurable: true });
      el.scrollLeft = px('2026-10-14');
      view.refreshOffscreen();
    };

    it('counts the undated items for the database toolbar, and has none when read-only or when all are dated', () => {
      expect(mount().view.noDateControl()?.count).toBe(1);
      expect(mount().view.noDateControl()?.label).toBe('tools.database.calendarNoDate');
      expect(mount({ readOnly: true }).view.noDateControl()).toBeUndefined();
      expect(mount({ groups: single([row('r1', 'Launch', CENTER)]) }).view.noDateControl()).toBeUndefined();
    });

    it('lists them with the timeline hint, and "Open" opens one', () => {
      const { view, handlers } = mount();

      openPanel(view);
      expect(panel()?.textContent).toContain('tools.database.timelineNoDateHint');
      expect(items().map((el) => el.getAttribute('data-row-id'))).toEqual(['r3']);
      items()[0].querySelector<HTMLElement>('[data-blok-database-no-date-open]')?.click();
      expect(handlers.openRow).toHaveBeenCalledWith('r3');
    });

    it('a click puts the item on the timeline as a 5-day bar from the second shown day', () => {
      const { root, view, handlers } = mount();

      showFrom(root, view);
      openPanel(view);
      items()[0].click();
      expect(handlers.writeDates).toHaveBeenCalledWith('r3', { start: '2026-10-15/2026-10-19' });
    });

    it('writes the start and end properties when the bar has both', () => {
      const { root, view, handlers } = mount({ endPropertyId: 'p-end' });

      showFrom(root, view);
      openPanel(view);
      items()[0].click();
      expect(handlers.writeDates).toHaveBeenCalledWith('r3', { start: '2026-10-15', end: '2026-10-19' });
    });
  });

  describe('off-screen arrows', () => {
    it('shows an arrow on a row whose bar is before or after the screen, and jumps to it', () => {
      const { root, handlers, view } = mount({
        groups: single([row('r1', 'Early', '2026-09-02'), row('r2', 'Late', '2027-03-01'), row('r3', 'Now', CENTER)]),
      });
      const start = px('2026-10-05');
      const el = scroller(root);

      Object.defineProperty(el, 'clientWidth', { value: 400, configurable: true });
      el.scrollLeft = start;
      view.refreshOffscreen();

      const arrow = (rowId: string, side: string): HTMLElement | null =>
        root.querySelector<HTMLElement>(`[data-blok-database-timeline-row][data-row-id="${rowId}"] [data-blok-database-timeline-offscreen="${side}"]`);

      expect(arrow('r1', 'before')?.hidden).toBe(false);
      expect(arrow('r2', 'after')?.hidden).toBe(false);
      expect(arrow('r3', 'before')?.hidden).toBe(true);
      expect(arrow('r3', 'after')?.hidden).toBe(true);

      arrow('r1', 'before')?.click();
      expect(el.scrollLeft).toBeLessThan(start);

      arrow('r2', 'after')?.click();
      expect(handlers.navigate).toHaveBeenCalledWith('2027-03-01');
    });

    // notion-motion.md Round 54 §1: a Day-zoom range ends at its end date's 00:00, so a screen starting there has it off to the left.
    it('shows the "before" chip for a Day-zoom range that ends where the screen starts', () => {
      const { root, view } = mount({ view: timelineView({ timelineZoom: 'day' }), groups: single([row('r1', 'Alpha', '2026-10-12/2026-10-16')]) });
      const el = scroller(root);

      Object.defineProperty(el, 'clientWidth', { value: 400, configurable: true });
      el.scrollLeft = daysBetween(timelineWindow(CENTER, 'day').start, '2026-10-16') * TIMELINE_DAY_WIDTH.day + 10;
      view.refreshOffscreen();

      expect(root.querySelector<HTMLElement>('[data-blok-database-timeline-row][data-row-id="r1"] [data-blok-database-timeline-offscreen="before"]')?.hidden).toBe(false);
    });

    // findings C17: a bar cut by the screen's start keeps a "←" chip before its title.
    it('marks a bar that starts before the screen and still shows, and its chip jumps to its start', () => {
      const { root, view } = mount();
      const el = scroller(root);

      Object.defineProperty(el, 'clientWidth', { value: 400, configurable: true });
      el.scrollLeft = px('2026-10-13');
      view.refreshOffscreen();

      expect(bar(root, 'r2').hasAttribute('data-clipped-start')).toBe(true);
      expect(bar(root, 'r1').hasAttribute('data-clipped-start')).toBe(false);
      const chip = bar(root, 'r2').querySelector<HTMLElement>('[data-blok-database-timeline-bar-chip]');

      expect(chip?.nextElementSibling?.firstElementChild?.hasAttribute('data-blok-database-timeline-bar-title')).toBe(true);
      chip?.click();
      expect(el.scrollLeft).toBeLessThan(px('2026-10-13'));
    });

    it('keeps the icon, the title and the values of a bar in one part, in that order', () => {
      const { root } = mount({
        view: timelineView({ properties: [{ id: 'p-notes', visible: true }] }),
        groups: single([{ ...row('r1', 'Trip', '2026-10-09', { 'p-notes': 'Bring snacks' }), icon: '🧭' }]),
      });
      const content = bar(root, 'r1').querySelector('[data-blok-database-timeline-bar-content]');

      expect([...(content?.children ?? [])].map((el) => el.textContent)).toEqual(['🧭', 'Trip', 'Bring snacks']);
    });

    it.each([
      { name: 'a name with room before the "→" chip', width: 40, marked: false },
      { name: 'a name that reaches the "→" chip', width: 60, marked: true },
    ])('$name: marked $marked', ({ width, marked }) => {
      const { root, view } = mount();
      const el = scroller(root);
      const content = bar(root, 'r2').querySelector('[data-blok-database-timeline-bar-content]');

      Object.defineProperty(el, 'clientWidth', { value: 400, configurable: true });
      if (content !== null) Object.defineProperty(content, 'offsetWidth', { value: width, configurable: true });
      el.scrollLeft = px('2026-10-04');
      view.refreshOffscreen();

      expect(bar(root, 'r2').hasAttribute('data-clipped-end')).toBe(true);
      expect(bar(root, 'r2').hasAttribute('data-name-at-end')).toBe(marked);
    });

    it('marks a bar that lies wholly before the screen, until it is back', () => {
      const { root, view } = mount();
      const el = scroller(root);

      Object.defineProperty(el, 'clientWidth', { value: 400, configurable: true });
      el.scrollLeft = px('2026-10-11');
      view.refreshOffscreen();
      expect(bar(root, 'r1').hasAttribute('data-before-screen')).toBe(true);
      expect(bar(root, 'r2').hasAttribute('data-before-screen')).toBe(false);

      el.scrollLeft = px('2026-10-08');
      view.refreshOffscreen();
      expect(bar(root, 'r1').hasAttribute('data-before-screen')).toBe(false);
    });

    // notion-motion.md Timeline (tlcollapse.png, Gamma): a bar cut by the screen's end shows a "→" chip at that end.
    it('marks a bar that runs past the screen\'s end, and its "→" chip jumps to it', () => {
      const { root, view } = mount();
      const el = scroller(root);

      Object.defineProperty(el, 'clientWidth', { value: 400, configurable: true });
      el.scrollLeft = px('2026-10-04');
      view.refreshOffscreen();

      expect(bar(root, 'r2').hasAttribute('data-clipped-end')).toBe(true);
      expect(bar(root, 'r1').hasAttribute('data-clipped-end')).toBe(false);
      const chip = bar(root, 'r2').querySelector<HTMLElement>('[data-blok-database-timeline-bar-chip="end"]');

      expect(chip?.innerHTML).toBe(markup(IconArrowRightSmall16));
      chip?.click();
      expect(el.scrollLeft).toBeGreaterThan(px('2026-10-04'));
    });

    it('scrolls a bar cut at both ends forward from its "→" chip, to its end', () => {
      const { root, view } = mount({ groups: single([row('r1', 'Long', '2026-10-01/2026-10-20')]) });
      const el = scroller(root);

      Object.defineProperty(el, 'clientWidth', { value: 400, configurable: true });
      el.scrollLeft = px('2026-10-05');
      view.refreshOffscreen();

      expect(bar(root, 'r1').hasAttribute('data-clipped-start')).toBe(true);
      expect(bar(root, 'r1').hasAttribute('data-clipped-end')).toBe(true);
      bar(root, 'r1').querySelector<HTMLElement>('[data-blok-database-timeline-bar-chip="end"]')?.click();

      // The end day, with one day of room after it.
      expect(el.scrollLeft).toBe(px('2026-10-22') - 400);
    });

    // A Day zoom day (1250) is wider than the screen: a jump lands the bar's edge on the screen edge, with no day of room.
    it('brings a bar onto the screen at day zoom, where a day is wider than the screen', () => {
      const view = timelineView({ timelineZoom: 'day' });
      const { root, view: timeline } = mount({ view, groups: single([row('r1', 'Early', '2026-10-07'), row('r2', 'Long', '2026-10-06/2026-10-11')]) });
      const el = scroller(root);
      const start = timelineWindow(CENTER, 'day').start;
      const at = (day: string): number => daysBetween(start, day) * TIMELINE_DAY_WIDTH.day;

      Object.defineProperty(el, 'clientWidth', { value: 708, configurable: true });
      el.scrollLeft = at('2026-10-09');
      timeline.refreshOffscreen();
      root.querySelector<HTMLElement>('[data-blok-database-timeline-row][data-row-id="r1"] [data-blok-database-timeline-offscreen="before"]')?.click();
      expect(el.scrollLeft).toBe(at('2026-10-07'));

      el.scrollLeft = at('2026-10-09');
      timeline.refreshOffscreen();
      bar(root, 'r2').querySelector<HTMLElement>('[data-blok-database-timeline-bar-chip="end"]')?.click();
      // notion-motion.md Round 54 §1: the range is drawn to its end date's 00:00, so that is the edge brought on screen.
      expect(el.scrollLeft).toBe(at('2026-10-11') - 708);
    });

    // research/26 §4d: Notion draws a straight arrow in the chip, not a chevron.
    it('draws a straight arrow pointing to the side the bar is on', () => {
      const { root } = mount({ groups: single([row('r1', 'Early', '2026-09-02')]) });
      const glyph = (side: string): string | undefined =>
        root.querySelector(`[data-blok-database-timeline-offscreen="${side}"]`)?.innerHTML;

      expect(glyph('before')).toBe(markup(IconArrowLeftSmall16));
      expect(glyph('after')).toBe(markup(IconArrowRightSmall16));
    });
  });

  describe('dragging bars', () => {
    const layOut = (root: HTMLElement): void => {
      rect(canvas(root), 0, 0, timelineWindow(CENTER, 'month').days * 40, 400);
    };
    const xOf = (day: string): number => px(day) + 20;

    it('moves a bar by the days it is dragged', () => {
      const { root, handlers } = mount();

      layOut(root);
      pointer('pointerdown', bar(root, 'r2'), xOf('2026-10-12'), 50);
      pointer('pointermove', document, xOf('2026-10-14'), 50);
      pointer('pointerup', document, xOf('2026-10-14'), 50);

      expect(handlers.writeDates).toHaveBeenCalledWith('r2', { start: '2026-10-14/2026-10-16' });
    });

    // research/r14-notion-db1-db2.md db-timeline-bar-edge-autoscroll: near the scroller's edge Notion scrolls while the
    // pointer moves, for a move and for a stretch, and not while it is held still.
    it.each(['move', 'end'] as const)('scrolls the chart while a %s drag moves at its edge, and not while it holds still', (mode) => {
      const { root, handlers } = mount();
      const el = scroller(root);
      const start = px('2026-10-12') - 300;
      const now = vi.spyOn(performance, 'now').mockReturnValue(0);
      const target = mode === 'move' ? bar(root, 'r2') : bar(root, 'r2').querySelector<HTMLElement>('[data-blok-database-timeline-resize="end"]');

      if (target === null) throw new Error('no end handle');
      el.scrollLeft = start;
      rect(el, 0, 0, 700, 400);
      Object.defineProperty(canvas(root), 'getBoundingClientRect', {
        configurable: true,
        value: () => ({ left: -el.scrollLeft, top: 0, width: 4000, height: 400, right: 4000 - el.scrollLeft, bottom: 400, x: -el.scrollLeft, y: 0, toJSON: () => ({}) }),
      });
      pointer('pointerdown', target, 320, 50);
      pointer('pointermove', document, 698, 50);
      now.mockReturnValue(100);
      pointer('pointermove', document, 699, 50);
      now.mockReturnValue(200);
      pointer('pointermove', document, 698, 50);
      const moved = el.scrollLeft;

      expect(moved).toBeGreaterThan(start + 100);
      now.mockReturnValue(1200);
      expect(el.scrollLeft).toBe(moved);
      pointer('pointerup', document, 698, 50);

      const write = vi.mocked(handlers.writeDates).mock.calls.at(-1)?.[1];
      // One date property: a stretch writes the range's end into `start`.
      const written = mode === 'move' ? write?.start?.slice(0, 10) : write?.start?.split('/')[1];
      const unscrolled = daysBetween(windowStart, '2026-10-12') + Math.floor((698 + start - px('2026-10-12')) / 40);

      expect(daysBetween(windowStart, written ?? '2026-10-12')).toBeGreaterThan(unscrolled);
    });

    /** A 700-wide chart scrolled to `start`, with the canvas following the scroll. */
    const edgeChart = (root: HTMLElement, start: number): HTMLElement => {
      const el = scroller(root);

      el.scrollLeft = start;
      rect(el, 0, 0, 700, 400);
      Object.defineProperty(canvas(root), 'getBoundingClientRect', {
        configurable: true,
        value: () => ({ left: -el.scrollLeft, top: 0, width: 4000, height: 400, right: 4000 - el.scrollLeft, bottom: 400, x: -el.scrollLeft, y: 0, toJSON: () => ({}) }),
      });

      return el;
    };

    // database-auto-scroll.ts (notion-motion.md Round 17 §1, Round 18 §1): the move that enters the edge zone does
    // not scroll, and none starts past the edge. A drag that ends past the chart's side keeps the day it shows.
    it('does not scroll when a bar drag jumps past the chart edge, or on the move that enters the edge zone', () => {
      const { root } = mount();
      const start = px('2026-10-12') - 300;
      const el = edgeChart(root, start);
      const now = vi.spyOn(performance, 'now').mockReturnValue(0);

      pointer('pointerdown', bar(root, 'r2'), 320, 50);
      pointer('pointermove', document, 400, 50);
      now.mockReturnValue(100);
      pointer('pointermove', document, 690, 50);
      expect(el.scrollLeft).toBe(start);
      now.mockReturnValue(200);
      pointer('pointermove', document, 740, 50);
      now.mockReturnValue(300);
      pointer('pointermove', document, 760, 50);
      expect(el.scrollLeft).toBe(start);
    });

    it('keeps a started edge scroll going while the pointer moves past the edge', () => {
      const { root } = mount();
      const start = px('2026-10-12') - 300;
      const el = edgeChart(root, start);
      const now = vi.spyOn(performance, 'now').mockReturnValue(0);

      pointer('pointerdown', bar(root, 'r2'), 320, 50);
      pointer('pointermove', document, 690, 50);
      now.mockReturnValue(100);
      pointer('pointermove', document, 692, 50);
      const started = el.scrollLeft;

      expect(started).toBeGreaterThan(start);
      now.mockReturnValue(200);
      pointer('pointermove', document, 740, 50);
      expect(el.scrollLeft).toBeGreaterThan(started);
    });

    // research/r14-notion-db1-db2.md db-timeline-multi-bar-move: every selected bar moves by the same days, durations kept.
    it('moves every selected bar by the days a selected bar is dragged, in one write', () => {
      const writeDatesMany = vi.fn();
      const handlers = { ...makeHandlers(), selected: () => ['r1', 'r2'], writeDatesMany };
      const { root } = mount({ handlers });

      layOut(root);
      pointer('pointerdown', bar(root, 'r2'), xOf('2026-10-12'), 50);
      pointer('pointermove', document, xOf('2026-10-14'), 50);

      expect(bar(root, 'r1').style.insetInlineStart).toBe(`${px('2026-10-11') + 2}px`);
      pointer('pointerup', document, xOf('2026-10-14'), 50);

      expect(writeDatesMany).toHaveBeenCalledWith([
        { rowId: 'r1', write: { start: '2026-10-11' } },
        { rowId: 'r2', write: { start: '2026-10-14/2026-10-16' } },
      ]);
      expect(handlers.writeDates).not.toHaveBeenCalled();
    });

    it('moves a timed bar by the hours it is dragged when zoomed to hours', () => {
      const hoursStart = timelineWindow(CENTER, 'hours').start;
      const hourPx = TIMELINE_DAY_WIDTH.hours / 24;
      const xAt = (hour: number): number => daysBetween(hoursStart, CENTER) * TIMELINE_DAY_WIDTH.hours + hour * hourPx + 5;
      const { root, handlers } = mount({
        view: timelineView({ timelineZoom: 'hours' }),
        groups: single([row('r1', 'Call', '2026-10-09T09:00')]),
      });

      rect(canvas(root), 0, 0, timelineWindow(CENTER, 'hours').days * TIMELINE_DAY_WIDTH.hours, 400);

      expect(bar(root, 'r1').style.insetInlineStart).toBe(`${daysBetween(hoursStart, CENTER) * TIMELINE_DAY_WIDTH.hours + 9 * hourPx + 2}px`);

      pointer('pointerdown', bar(root, 'r1'), xAt(9), 50);
      pointer('pointermove', document, xAt(12), 50);
      pointer('pointerup', document, xAt(12), 50);

      expect(handlers.writeDates).toHaveBeenCalledWith('r1', { start: '2026-10-09T12:00' });
    });

    // notion-motion.md Round 48 A9: a 60px Day-zoom drag moved an all-day bar 1h15m, and it stayed 24 hours wide.
    it('moves a bar at Day zoom by 15-minute steps, an all-day bar becoming timed', () => {
      const dayStart = timelineWindow(CENTER, 'day').start;
      const midnight = daysBetween(dayStart, CENTER) * TIMELINE_DAY_WIDTH.day;
      const { root, handlers } = mount({
        view: timelineView({ timelineZoom: 'day' }),
        groups: single([row('r1', 'Gamma', CENTER)]),
      });

      rect(canvas(root), 0, 0, timelineWindow(CENTER, 'day').days * TIMELINE_DAY_WIDTH.day, 400);
      pointer('pointerdown', bar(root, 'r1'), midnight + 300, 50);
      pointer('pointermove', document, midnight + 360, 50);

      expectCssClose(parseFloat(bar(root, 'r1').style.insetInlineStart), midnight + 75 * (TIMELINE_DAY_WIDTH.day / 1440) + 2);
      expectCssClose(parseFloat(bar(root, 'r1').style.width), TIMELINE_DAY_WIDTH.day - 3);

      pointer('pointerup', document, midnight + 360, 50);

      expect(handlers.writeDates).toHaveBeenCalledWith('r1', { start: '2026-10-09T01:15/2026-10-10T01:15' });
    });

    // notion-motion.md Round 54 §1: Day zoom draws an all-day range to its end date's 00:00 (Nov 16 → 20 is 4997, Nov 18 → 19 is 1247).
    it.each([
      ['2026-10-12/2026-10-16', 4],
      ['2026-10-12/2026-10-13', 1],
      ['2026-10-12', 1],
    ] as const)('draws %s at Day zoom %i day(s) wide', (due, days) => {
      const { root } = mount({ view: timelineView({ timelineZoom: 'day' }), groups: single([row('r1', 'Alpha', due)]) });

      expectCssClose(parseFloat(bar(root, 'r1').style.width), days * TIMELINE_DAY_WIDTH.day - 3);
    });

    it('draws a range from a separate end property to its end date\'s 00:00 at Day zoom', () => {
      const { root } = mount({
        view: timelineView({ timelineZoom: 'day' }),
        endPropertyId: 'p-end',
        groups: single([row('r1', 'Alpha', '2026-10-12', { 'p-end': '2026-10-16' })]),
      });

      expectCssClose(parseFloat(bar(root, 'r1').style.width), 4 * TIMELINE_DAY_WIDTH.day - 3);
    });

    // notion-motion.md Round 54 §1: Beta's end edge +30px read "Nov 19, 12:30 AM" mid-drag and wrote Nov 19 12:30 AM.
    it('drags a range\'s end edge from its end date\'s midnight at Day zoom', () => {
      const dayStart = timelineWindow(CENTER, 'day').start;
      const endMidnight = daysBetween(dayStart, '2026-10-13') * TIMELINE_DAY_WIDTH.day;
      const { root, handlers } = mount({
        view: timelineView({ timelineZoom: 'day' }),
        groups: single([row('r1', 'Beta', '2026-10-12/2026-10-13')]),
      });
      const handle = bar(root, 'r1').querySelector('[data-blok-database-timeline-resize="end"]');

      if (handle === null) throw new Error('no handle');
      rect(canvas(root), 0, 0, timelineWindow(CENTER, 'day').days * TIMELINE_DAY_WIDTH.day, 400);
      pointer('pointerdown', handle, endMidnight, 50);
      expect(bar(root, 'r1').querySelector('[data-blok-database-timeline-edge-readout="end"]')?.textContent).toBe('Oct 13, 12:00 AM');
      pointer('pointermove', document, endMidnight + 30, 50);
      expect(bar(root, 'r1').querySelector('[data-blok-database-timeline-edge-readout="end"]')?.textContent).toBe('Oct 13, 12:30 AM');
      expectCssClose(parseFloat(bar(root, 'r1').style.width), (1440 + 30) * (TIMELINE_DAY_WIDTH.day / 1440) - 3);
      pointer('pointerup', document, endMidnight + 30, 50);

      expect(handlers.writeDates).toHaveBeenCalledWith('r1', { start: '2026-10-12T00:00/2026-10-13T00:30' });
    });

    // notion-motion.md Round 46 B: after a move the bar is left selected. Round 47 A3: a resized bar is selected mid-drag.
    it('leaves a moved bar selected, and not an unmoved one', () => {
      const landRow = vi.fn();
      const { root } = mount({ handlers: { ...makeHandlers(), landRow } });

      layOut(root);
      pointer('pointerdown', bar(root, 'r2'), xOf('2026-10-12'), 50);
      pointer('pointermove', document, xOf('2026-10-14'), 50);
      pointer('pointerup', document, xOf('2026-10-14'), 50);
      expect(landRow).toHaveBeenCalledWith('r2');
      expect(landRow).toHaveBeenCalledTimes(1);

      pointer('pointerdown', bar(root, 'r1'), xOf('2026-10-09'), 50);
      pointer('pointerup', document, xOf('2026-10-09'), 50);
      expect(landRow).toHaveBeenCalledTimes(1);
    });

    // notion-motion.md Round 48 A8: an edge press selects the bar at once, before any move, and it stays selected.
    it('selects a bar when its edge is pressed', () => {
      const landRow = vi.fn();
      const { root } = mount({ handlers: { ...makeHandlers(), landRow } });
      const end = bar(root, 'r1').querySelector('[data-blok-database-timeline-resize="end"]');

      layOut(root);
      if (end === null) throw new Error('no handle');
      pointer('pointerdown', end, xOf('2026-10-09'), 50);
      expect(landRow).toHaveBeenCalledWith('r1');
      pointer('pointermove', document, xOf('2026-10-11'), 50);
      pointer('pointermove', document, xOf('2026-10-12'), 50);
      pointer('pointerup', document, xOf('2026-10-12'), 50);
      expect(landRow).toHaveBeenCalledTimes(1);
    });

    // notion-motion.md Round 49 B9: an edge pressed and let go with no move leaves the bar selected and opens no peek.
    it('does not open the bar when its edge is pressed and let go without a move', () => {
      const handlers = { ...makeHandlers(), landRow: vi.fn() };
      const { root } = mount({ handlers });
      const end = bar(root, 'r1').querySelector<HTMLElement>('[data-blok-database-timeline-resize="end"]');

      layOut(root);
      if (end === null) throw new Error('no handle');
      pointer('pointerdown', end, xOf('2026-10-09'), 50);
      pointer('pointerup', document, xOf('2026-10-09'), 50);
      end.click();

      expect(handlers.openRow).not.toHaveBeenCalled();
      expect(handlers.writeDates).not.toHaveBeenCalled();
      expect(handlers.landRow).toHaveBeenCalledWith('r1');
    });

    it('drags the end edge to a later day', () => {
      const { root, handlers } = mount();
      const handle = bar(root, 'r1').querySelector('[data-blok-database-timeline-resize="end"]');

      layOut(root);
      if (handle === null) throw new Error('no handle');
      pointer('pointerdown', handle, xOf('2026-10-09'), 50);
      pointer('pointermove', document, xOf('2026-10-11'), 50);
      pointer('pointerup', document, xOf('2026-10-11'), 50);

      expect(handlers.writeDates).toHaveBeenCalledWith('r1', { start: '2026-10-09/2026-10-11' });
    });

    it('drags the start edge of a two-property bar and writes only the start', () => {
      const { root, handlers } = mount({
        endPropertyId: 'p-end',
        groups: single([row('r1', 'Build', '2026-10-05', { 'p-end': '2026-10-08' })]),
      });
      const handle = bar(root, 'r1').querySelector('[data-blok-database-timeline-resize="start"]');

      layOut(root);
      if (handle === null) throw new Error('no handle');
      pointer('pointerdown', handle, xOf('2026-10-05'), 50);
      pointer('pointermove', document, xOf('2026-10-03'), 50);
      pointer('pointerup', document, xOf('2026-10-03'), 50);

      expect(handlers.writeDates).toHaveBeenCalledWith('r1', { start: '2026-10-03' });
    });

    // notion-motion.md Round 91 §1 #1: a handle sticks out past the bar, so its press can land on the next day.
    // An edge moves by the days dragged, not to the day under the pointer.
    it.each([
      ['end', '2026-10-09', '2026-10-10', { end: '2026-10-09' }],
      ['start', '2026-10-04', '2026-10-03', { start: '2026-10-04' }],
    ] as const)('moves the %s edge one day for a one-day drag pressed just outside the bar', (edge, pressDay, toDay, written) => {
      const { root, handlers } = mount({
        endPropertyId: 'p-end',
        groups: single([row('r1', 'Build', '2026-10-05', { 'p-end': '2026-10-08' })]),
      });
      const handle = bar(root, 'r1').querySelector(`[data-blok-database-timeline-resize="${edge}"]`);

      layOut(root);
      if (handle === null) throw new Error('no handle');
      pointer('pointerdown', handle, xOf(pressDay), 50);
      pointer('pointermove', document, xOf(toDay), 50);
      pointer('pointerup', document, xOf(toDay), 50);

      expect(handlers.writeDates).toHaveBeenCalledWith('r1', written);
    });

    // notion-motion.md Round 91 §1 #1: back at the press point the bar is let go unchanged.
    it.each(['start', 'end'] as const)('leaves the bar unchanged when the %s edge comes back to its press point', (edge) => {
      const { root, handlers } = mount({ groups: single([row('r1', 'Alpha', '2026-10-15')]) });
      const handle = bar(root, 'r1').querySelector(`[data-blok-database-timeline-resize="${edge}"]`);
      const pressDay = edge === 'end' ? '2026-10-16' : '2026-10-14';

      layOut(root);
      if (handle === null) throw new Error('no handle');
      pointer('pointerdown', handle, xOf(pressDay), 50);
      pointer('pointermove', document, xOf(edge === 'end' ? '2026-10-17' : '2026-10-13'), 50);
      pointer('pointermove', document, xOf(pressDay), 50);
      pointer('pointerup', document, xOf(pressDay), 50);

      expect(handlers.writeDates).not.toHaveBeenCalled();
    });

    it('leaves a moved bar unchanged when it comes back to its press point', () => {
      const { root, handlers } = mount({ groups: single([row('r1', 'Alpha', '2026-10-15')]) });

      layOut(root);
      pointer('pointerdown', bar(root, 'r1'), xOf('2026-10-15'), 50);
      pointer('pointermove', document, xOf('2026-10-16'), 50);
      pointer('pointermove', document, xOf('2026-10-15'), 50);
      pointer('pointerup', document, xOf('2026-10-15'), 50);

      expect(handlers.writeDates).not.toHaveBeenCalled();
    });

    it('does not open the bar after a drag, and still opens on the next click', async () => {
      const { root, handlers } = mount();

      layOut(root);
      pointer('pointerdown', bar(root, 'r1'), xOf('2026-10-09'), 50);
      pointer('pointermove', document, xOf('2026-10-10'), 50);
      expect(root.hasAttribute('data-dragging')).toBe(true);
      pointer('pointerup', document, xOf('2026-10-10'), 50);
      bar(root, 'r1').click();
      expect(handlers.openRow).not.toHaveBeenCalled();
      await new Promise((resolve) => setTimeout(resolve, 0));
      bar(root, 'r1').click();
      expect(handlers.openRow).toHaveBeenCalledWith('r1');
    });

    it('writes nothing after Escape, and reports a drag as interacting', () => {
      const { root, handlers, view } = mount();

      layOut(root);
      pointer('pointerdown', bar(root, 'r1'), xOf('2026-10-09'), 50);
      pointer('pointermove', document, xOf('2026-10-12'), 50);
      expect(view.interacting).toBe(true);
      key(document, 'Escape');
      pointer('pointerup', document, xOf('2026-10-12'), 50);

      expect(handlers.writeDates).not.toHaveBeenCalled();
      expect(view.interacting).toBe(false);
    });

    // shots/notion db-timeline-bar-escape.key: no ring, no hover fill and no link handle under the still pointer.
    it.each(['move', 'end'] as const)('shows no ring and rests the bar after Escape ends a %s', (mode) => {
      const { root } = mount();
      const pressed = bar(root, 'r1');
      const target = mode === 'move' ? pressed : pressed.querySelector('[data-blok-database-timeline-resize="end"]');

      if (target === null) throw new Error('no edge');
      layOut(root);
      pressed.focus();
      pointer('pointerdown', target, xOf('2026-10-09'), 50);
      pointer('pointermove', document, xOf('2026-10-12'), 50);
      key(document, 'Escape');

      expect(pressed).toHaveFocus();
      expect(pressed.hasAttribute('data-ring-held')).toBe(true);
      expect(root.hasAttribute('data-resting')).toBe(true);
      pointer('pointerup', document, xOf('2026-10-12'), 50);
      pointer('pointermove', document, xOf('2026-10-12') + 1, 50);
      expect(root.hasAttribute('data-resting')).toBe(false);
    });

    // A drop redraws the view, so the mark sits on the container the tool keeps.
    it('rests the kept container after a drop, until the pointer moves', () => {
      const host = document.createElement('div');
      const { root } = mount();

      host.setAttribute('data-blok-database-board-container', '');
      document.body.appendChild(host);
      host.appendChild(root);
      layOut(root);
      pointer('pointerdown', bar(root, 'r1'), xOf('2026-10-09'), 50);
      pointer('pointermove', document, xOf('2026-10-12'), 50);
      expect(host.hasAttribute('data-resting')).toBe(false);
      pointer('pointerup', document, xOf('2026-10-12'), 50);

      expect(host.hasAttribute('data-resting')).toBe(true);
      pointer('pointermove', document, xOf('2026-10-12') + 1, 50);
      expect(host.hasAttribute('data-resting')).toBe(false);
      host.remove();
    });

    it('keeps Cmd+Z from the editor while a bar is dragged', () => {
      const { root } = mount();

      layOut(root);
      pointer('pointerdown', bar(root, 'r1'), xOf('2026-10-09'), 50);
      pointer('pointermove', document, xOf('2026-10-12'), 50);
      const undo = new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', metaKey: true, bubbles: true, cancelable: true });

      document.dispatchEvent(undo);
      pointer('pointerup', document, xOf('2026-10-12'), 50);

      expect(undo.defaultPrevented).toBe(true);
    });

    it('does not drag when read-only', () => {
      const { root, handlers } = mount({ readOnly: true });

      layOut(root);
      pointer('pointerdown', bar(root, 'r1'), xOf('2026-10-09'), 50);
      pointer('pointermove', document, xOf('2026-10-12'), 50);
      pointer('pointerup', document, xOf('2026-10-12'), 50);
      expect(handlers.writeDates).not.toHaveBeenCalled();
    });
  });

  describe('drag feedback (findings C15)', () => {
    const layOut = (root: HTMLElement): void => {
      rect(canvas(root), 0, 0, timelineWindow(CENTER, 'month').days * 40, 400);
    };
    const xOf = (day: string): number => px(day) + 20;
    const range = (root: HTMLElement): HTMLElement | null => root.querySelector<HTMLElement>('[data-blok-database-timeline-range]');
    const edges = (root: HTMLElement): Array<string | null> =>
      [...root.querySelectorAll('[data-blok-database-timeline-units] > [data-range-edge]')].map((el) => el.getAttribute('data-day'));

    it('marks the resized range in the header and reads the moving edge beside it', () => {
      const { root } = mount();
      const handle = bar(root, 'r1').querySelector('[data-blok-database-timeline-resize="end"]');

      layOut(root);
      if (handle === null) throw new Error('no handle');
      pointer('pointerdown', handle, xOf('2026-10-09'), 50);
      pointer('pointermove', document, xOf('2026-10-11'), 50);

      expect(range(root)?.style.insetInlineStart).toBe(`${px('2026-10-09')}px`);
      expect(range(root)?.style.width).toBe(`${3 * TIMELINE_DAY_WIDTH.month}px`);
      expect(edges(root)).toEqual(['2026-10-09', '2026-10-11']);
      expect(bar(root, 'r1').querySelector('[data-blok-database-timeline-edge-readout="end"]')?.textContent).toBe('Oct 11');

      pointer('pointerup', document, xOf('2026-10-11'), 50);
      expect(range(root)).toBeNull();
      expect(edges(root)).toEqual([]);
      expect(root.querySelector('[data-blok-database-timeline-edge-readout]')).toBeNull();
    });

    // notion-motion.md Round 49 B9: the edge readout shows from the press, before any move, and stays after a release with no move.
    it('reads the pressed edge at once and keeps it after a release with no move', () => {
      const { root } = mount();
      const handle = bar(root, 'r1').querySelector('[data-blok-database-timeline-resize="end"]');

      layOut(root);
      if (handle === null) throw new Error('no handle');
      pointer('pointerdown', handle, xOf('2026-10-09'), 50);
      expect(bar(root, 'r1').querySelector('[data-blok-database-timeline-edge-readout="end"]')?.textContent).toBe('Oct 9');

      pointer('pointerup', document, xOf('2026-10-09'), 50);
      expect(bar(root, 'r1').querySelector('[data-blok-database-timeline-edge-readout="end"]')?.textContent).toBe('Oct 9');
    });

    // r9-notion item 2: hovering an edge, with no press, shows its day readout; leaving the edge drops it.
    it('reads a hovered edge with no press, and drops the readout when the pointer leaves the edge', () => {
      const { root } = mount();
      const handle = bar(root, 'r1').querySelector('[data-blok-database-timeline-resize="end"]');

      layOut(root);
      if (handle === null) throw new Error('no handle');
      handle.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, clientX: xOf('2026-10-09'), clientY: 50 }));
      expect(bar(root, 'r1').querySelector('[data-blok-database-timeline-edge-readout="end"]')?.textContent).toBe('Oct 9');

      handle.dispatchEvent(new PointerEvent('pointerleave', { clientX: xOf('2026-10-07'), clientY: 50 }));
      expect(root.querySelector('[data-blok-database-timeline-edge-readout]')).toBeNull();
    });

    // The hovered edge's readout belongs to the drag once pressed: leaving the edge mid-resize keeps it.
    it('keeps a hovered edge\'s readout through a press and a resize that leaves the edge', () => {
      const { root } = mount();
      const handle = bar(root, 'r1').querySelector('[data-blok-database-timeline-resize="end"]');

      layOut(root);
      if (handle === null) throw new Error('no handle');
      handle.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, clientX: xOf('2026-10-09'), clientY: 50 }));
      pointer('pointerdown', handle, xOf('2026-10-09'), 50);
      pointer('pointermove', document, xOf('2026-10-11'), 50);
      handle.dispatchEvent(new PointerEvent('pointerleave', { clientX: xOf('2026-10-11'), clientY: 50 }));

      expect(bar(root, 'r1').querySelector('[data-blok-database-timeline-edge-readout="end"]')).not.toBeNull();
      pointer('pointerup', document, xOf('2026-10-11'), 50);
    });

    // notion-motion.md Round 50 §2: the kept readout lives while the pointer is on the edge. Escape and a press do not drop it there.
    it('drops the kept readout when the pointer leaves the edge, and keeps it on Escape while there', () => {
      const { root } = mount();
      const handle = bar(root, 'r1').querySelector('[data-blok-database-timeline-resize="end"]');

      layOut(root);
      if (handle === null) throw new Error('no handle');
      pointer('pointerdown', handle, xOf('2026-10-09'), 50);
      pointer('pointerup', document, xOf('2026-10-09'), 50);
      key(document, 'Escape');
      expect(bar(root, 'r1').querySelector('[data-blok-database-timeline-edge-readout="end"]')?.textContent).toBe('Oct 9');

      handle.dispatchEvent(new PointerEvent('pointerleave', { clientX: xOf('2026-10-12'), clientY: 50 }));
      expect(root.querySelector('[data-blok-database-timeline-edge-readout]')).toBeNull();
    });

    // notion-motion.md Round 49 B9: at Day zoom the readout of a timed bar carries the time ("Nov 19, 7:30 AM").
    it('reads a timed edge with its time at Day zoom', () => {
      const { root } = mount({
        view: timelineView({ timelineZoom: 'day' }),
        groups: single([row('r1', 'Tb', '2026-10-09T04:30/2026-10-09T07:30')]),
      });
      const handle = bar(root, 'r1').querySelector('[data-blok-database-timeline-resize="end"]');

      if (handle === null) throw new Error('no handle');
      pointer('pointerdown', handle, 100, 50);
      expect(bar(root, 'r1').querySelector('[data-blok-database-timeline-edge-readout="end"]')?.textContent).toBe('Oct 9, 7:30 AM');
    });

    // notion-motion.md Round 51 §2, Round 50 §3: at Day zoom a pressed all-day edge reads its midnight ("Nov 18, 12:00 AM").
    it.each(['start', 'end'] as const)('reads a pressed all-day %s edge at Day zoom with 12:00 AM', (edge) => {
      const { root } = mount({
        view: timelineView({ timelineZoom: 'day' }),
        groups: single([row('r1', 'Ad', '2026-10-09')]),
      });
      const handle = bar(root, 'r1').querySelector(`[data-blok-database-timeline-resize="${edge}"]`);

      if (handle === null) throw new Error('no handle');
      pointer('pointerdown', handle, 100, 50);
      expect(bar(root, 'r1').querySelector(`[data-blok-database-timeline-edge-readout="${edge}"]`)?.textContent).toBe('Oct 9, 12:00 AM');
    });

    it('marks the moved range too, with no readout', () => {
      const { root } = mount();

      layOut(root);
      pointer('pointerdown', bar(root, 'r2'), xOf('2026-10-12'), 50);
      pointer('pointermove', document, xOf('2026-10-14'), 50);

      expect(range(root)?.style.insetInlineStart).toBe(`${px('2026-10-14')}px`);
      expect(edges(root)).toEqual(['2026-10-14', '2026-10-16']);
      expect(root.querySelector('[data-blok-database-timeline-edge-readout]')).toBeNull();
      key(document, 'Escape');
      expect(range(root)).toBeNull();
    });
  });

  // notion-motion.md Timeline (tlhover.png): hovering a bar marks its days in the header at once.
  describe('bar hover marks its days in the header', () => {
    const range = (root: HTMLElement): HTMLElement | null => root.querySelector<HTMLElement>('[data-blok-database-timeline-range]');
    const edges = (root: HTMLElement): Array<string | null> =>
      [...root.querySelectorAll('[data-blok-database-timeline-units] > [data-range-edge]')].map((el) => el.getAttribute('data-day'));
    const over = (target: Element, related: Element | null = null): void => {
      target.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, relatedTarget: related }));
    };
    const out = (target: Element, related: Element | null): void => {
      target.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, relatedTarget: related }));
    };

    it('shows the pill over the bar\'s days, with its first and last day in ink', () => {
      const { root } = mount();

      over(bar(root, 'r2'));

      expect(range(root)?.hasAttribute('data-hover')).toBe(true);
      expect(range(root)?.style.insetInlineStart).toBe(`${px('2026-10-12')}px`);
      expect(range(root)?.style.width).toBe(`${3 * TIMELINE_DAY_WIDTH.month}px`);
      expect(edges(root)).toEqual(['2026-10-12', '2026-10-14']);
    });

    it('keeps the pill while the pointer moves inside the bar, and drops it when the pointer leaves', () => {
      const { root } = mount();
      const title = bar(root, 'r2').querySelector('[data-blok-database-timeline-bar-title]');

      if (title === null) throw new Error('no title');
      over(bar(root, 'r2'));
      out(bar(root, 'r2'), title);
      expect(range(root)).not.toBeNull();

      out(title, canvas(root));
      expect(range(root)).toBeNull();
      expect(edges(root)).toEqual([]);
    });

    it('moves the pill to the next bar hovered', () => {
      const { root } = mount();

      over(bar(root, 'r2'));
      out(bar(root, 'r2'), bar(root, 'r1'));
      over(bar(root, 'r1'), bar(root, 'r2'));

      expect(range(root)?.style.insetInlineStart).toBe(`${px('2026-10-09')}px`);
      expect(edges(root)).toEqual(['2026-10-09']);
    });

    // notion-motion.md Round 88 §1 #5: at Quarter the pill names the bar's day ("Oct 15"), mid-drag too ("Oct 18").
    it('names the bar\'s day in the pill at Quarter zoom, live as the bar is dragged', () => {
      const { root } = mount({ view: timelineView({ timelineZoom: 'quarter' }) });
      const qx = (day: string): number => daysBetween(timelineWindow(CENTER, 'quarter').start, day) * TIMELINE_DAY_WIDTH.quarter;

      rect(canvas(root), 0, 0, timelineWindow(CENTER, 'quarter').days * TIMELINE_DAY_WIDTH.quarter, 400);
      over(bar(root, 'r1'));

      expect(range(root)?.textContent).toBe('Oct 9');
      expect(range(root)?.hasAttribute('data-label')).toBe(true);
      expect(range(root)?.style.width).toBe('');
      expect(range(root)?.getAttribute('aria-hidden')).toBe('true');

      pointer('pointerdown', bar(root, 'r1'), qx('2026-10-09') + 6, 50);
      pointer('pointermove', document, qx('2026-10-12') + 6, 50);
      expect(range(root)?.textContent).toBe('Oct 12');
      expect(range(root)?.hasAttribute('data-label')).toBe(true);
      pointer('pointerup', document, qx('2026-10-12') + 6, 50);
    });

    // notion-motion.md Round 89 §1 #1: a multi-day bar's pill names its range, "Nov 16 – 20", plain spaces round the en dash.
    it('names a multi-day bar\'s range in the Quarter pill, live as the bar is dragged', () => {
      const { root } = mount({ view: timelineView({ timelineZoom: 'quarter' }) });
      const qx = (day: string): number => daysBetween(timelineWindow(CENTER, 'quarter').start, day) * TIMELINE_DAY_WIDTH.quarter;

      rect(canvas(root), 0, 0, timelineWindow(CENTER, 'quarter').days * TIMELINE_DAY_WIDTH.quarter, 400);
      over(bar(root, 'r2'));

      expect(range(root)?.textContent).toBe('Oct 12 \u2013 14');

      pointer('pointerdown', bar(root, 'r2'), qx('2026-10-12') + 6, 50);
      pointer('pointermove', document, qx('2026-10-15') + 6, 50);
      expect(range(root)?.textContent).toBe('Oct 15 \u2013 17');
      pointer('pointerup', document, qx('2026-10-15') + 6, 50);
    });

    // notion-motion.md Round 89 §1 #2: Year and 5 Years draw the same text pill as Quarter. Their mid-drag pill is unread.
    it.each(['year', '5_years'] as const)('names the bar\'s days in the pill at %s zoom', (zoom) => {
      const { root } = mount({ view: timelineView({ timelineZoom: zoom }) });

      over(bar(root, 'r1'));
      expect(range(root)?.textContent).toBe('Oct 9');
      expect(range(root)?.hasAttribute('data-label')).toBe(true);
      expect(range(root)?.style.width).toBe('');

      over(bar(root, 'r2'));
      expect(range(root)?.textContent).toBe('Oct 12 \u2013 14');
    });

    // notion-motion.md Round 90 §1 #5: "Dec 25 – Jan 7" across a year, with no years. Round 89: a single other-year day is "Jan 12".
    it.each(['year', '5_years'] as const)('names a range across a year with no years at %s zoom', (zoom) => {
      const { root } = mount({
        view: timelineView({ timelineZoom: zoom }),
        groups: single([row('r1', 'Turn', '2026-12-25/2027-01-07'), row('r2', 'Later', '2027-01-12')]),
      });

      over(bar(root, 'r1'));
      expect(range(root)?.textContent).toBe('Dec 25 \u2013 Jan 7');
      over(bar(root, 'r2'), bar(root, 'r1'));
      expect(range(root)?.textContent).toBe('Jan 12');
    });

    // notion-motion.md Round 91 §1 #2: at Quarter the pill stays compact up to 8 days, span + 8 wide at least (104), and splits from 9 days (116).
    it('keeps the Quarter pill compact through 8 days of a resize and splits it at 9', () => {
      const start = timelineWindow(CENTER, 'quarter').start;
      const qx = (day: string): number => daysBetween(start, day) * TIMELINE_DAY_WIDTH.quarter + 6;
      const { root } = mount({ view: timelineView({ timelineZoom: 'quarter' }), groups: single([row('r1', 'Alpha', '2026-10-15')]) });
      const handle = bar(root, 'r1').querySelector('[data-blok-database-timeline-resize="end"]');

      rect(canvas(root), 0, 0, timelineWindow(CENTER, 'quarter').days * TIMELINE_DAY_WIDTH.quarter, 400);
      if (handle === null) throw new Error('no handle');
      pointer('pointerdown', handle, qx('2026-10-16'), 50);
      pointer('pointermove', document, qx('2026-10-21'), 50);
      expect(range(root)?.textContent).toBe('Oct 15 – 20');
      expect(range(root)?.style.minWidth).toBe(`${6 * TIMELINE_DAY_WIDTH.quarter + 8}px`);

      pointer('pointermove', document, qx('2026-10-23'), 50);
      expect(range(root)?.hasAttribute('data-split')).toBe(false);
      expect(range(root)?.textContent).toBe('Oct 15 – 22');
      expect(range(root)?.style.minWidth).toBe('104px');

      pointer('pointermove', document, qx('2026-10-24'), 50);
      expect(range(root)?.hasAttribute('data-split')).toBe(true);
      expect([...(range(root)?.children ?? [])].map((el) => el.textContent)).toEqual(['Oct 15', 'Oct 23']);
      expect(range(root)?.style.width).toBe('116px');
    });

    // notion-motion.md Round 90 §1 #6: a 14-day bar at Quarter has a 176 pill (span + 8), "Nov 14" at the left, "Nov 27" at the right.
    it('splits a wide bar\'s Quarter pill into its first and last day, span + 8 wide', () => {
      const { root } = mount({
        view: timelineView({ timelineZoom: 'quarter' }),
        groups: single([row('r1', 'Wide', '2026-11-14/2026-11-27'), row('r2', 'Narrow', '2026-10-12/2026-10-14')]),
      });
      const qx = (day: string): number => daysBetween(timelineWindow(CENTER, 'quarter').start, day) * TIMELINE_DAY_WIDTH.quarter;

      over(bar(root, 'r1'));
      expect(range(root)?.hasAttribute('data-split')).toBe(true);
      expect([...(range(root)?.children ?? [])].map((el) => el.textContent)).toEqual(['Nov 14', 'Nov 27']);
      expect(range(root)?.style.width).toBe('176px');
      expect(range(root)?.style.insetInlineStart).toBe(`${qx('2026-11-14')}px`);

      over(bar(root, 'r2'), bar(root, 'r1'));
      expect(range(root)?.hasAttribute('data-split')).toBe(false);
      expect(range(root)?.textContent).toBe('Oct 12 \u2013 14');
      expect(range(root)?.style.width).toBe('');
    });

    it('keeps the Month pill a bare span, with no day named', () => {
      const { root } = mount();

      over(bar(root, 'r2'));

      expect(range(root)?.textContent).toBe('');
      expect(range(root)?.hasAttribute('data-label')).toBe(false);
    });

    it('leaves a drag\'s pill alone when the pointer leaves the bar mid-drag', () => {
      const { root } = mount();

      rect(canvas(root), 0, 0, timelineWindow(CENTER, 'month').days * 40, 400);
      over(bar(root, 'r1'));
      pointer('pointerdown', bar(root, 'r1'), px('2026-10-09') + 20, 50);
      pointer('pointermove', document, px('2026-10-12') + 20, 50);
      out(bar(root, 'r1'), canvas(root));

      expect(range(root)?.hasAttribute('data-hover')).toBe(false);
      expect(edges(root)).toEqual(['2026-10-12']);
      pointer('pointerup', document, px('2026-10-12') + 20, 50);
    });
  });

  describe('hours zoom: 15-minute snap (research/22 §9)', () => {
    const hoursStart = timelineWindow(CENTER, 'hours').start;
    /** Canvas pixels to midnight of CENTER. */
    const midnight = daysBetween(hoursStart, CENTER) * TIMELINE_DAY_WIDTH.hours;
    const perMinute = TIMELINE_DAY_WIDTH.hours / 1440;
    const at = (minutes: number): number => midnight + minutes * perMinute;
    /** The bar's start past its hour: the 1px line, then 1px clear. */
    const START = 2;
    const startOf = (el: HTMLElement): number => parseFloat(el.style.insetInlineStart);
    const widthOf = (el: HTMLElement): number => parseFloat(el.style.width);
    const mountHours = (overrides: Partial<DatabaseTimelineViewOptions> = {}): Mounted => {
      const mounted = mount({
        view: timelineView({ timelineZoom: 'hours' }),
        groups: single([row('r1', 'Call', '2026-10-09T03:00/2026-10-09T04:00')]),
        ...overrides,
      });

      rect(canvas(mounted.root), 0, 0, timelineWindow(CENTER, 'hours').days * TIMELINE_DAY_WIDTH.hours, 400);

      return mounted;
    };
    const readout = (root: HTMLElement, edge: 'start' | 'end'): string | null | undefined =>
      bar(root, 'r1').querySelector(`[data-blok-database-timeline-edge-readout="${edge}"]`)?.textContent;
    const handleOf = (root: HTMLElement, edge: 'start' | 'end'): HTMLElement => {
      const handle = bar(root, 'r1').querySelector<HTMLElement>(`[data-blok-database-timeline-resize="${edge}"]`);

      if (handle === null) throw new Error('no handle');

      return handle;
    };

    // notion-motion.md Round 51 §4: Notion's 1-hour bar and its ghost are 288.7 wide, 3 under the hour.
    // Round 53 §1: it starts 1.03 after its hour line's pixel; Blok's line pixel is the one after the hour.
    it('draws a 1-hour bar 3px under the hour, 1px clear of its hour line', () => {
      const { root } = mountHours();

      expectCssClose(widthOf(bar(root, 'r1')), 60 * perMinute - 3);
      expectCssClose(startOf(bar(root, 'r1')), at(180) + START);
    });

    // notion-motion.md Round 51 §4: Notion's header band showed no pill on an Hours edge press.
    it('draws no header pill over an edge, on its press or while it is dragged', () => {
      const { root } = mountHours();
      const handle = handleOf(root, 'end');
      const pill = (): Element | null => root.querySelector('[data-blok-database-timeline-range]');

      bar(root, 'r1').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
      expect(pill()).not.toBeNull();
      handle.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, relatedTarget: bar(root, 'r1') }));
      expect(pill()).toBeNull();
      pointer('pointerdown', handle, at(239), 50);
      expect(pill()).toBeNull();
      pointer('pointermove', document, at(247), 50);
      expect(pill()).toBeNull();
    });

    it('rounds a move to the nearest 15 minutes on drop', () => {
      const { root, handlers } = mountHours();

      pointer('pointerdown', bar(root, 'r1'), at(200), 50);
      pointer('pointermove', document, at(208), 50);
      pointer('pointerup', document, at(208), 50);

      expect(handlers.writeDates).toHaveBeenCalledWith('r1', { start: '2026-10-09T03:15/2026-10-09T04:15' });
    });

    it('writes nothing for a move under half a step, and moves back a step past half', () => {
      const { root, handlers } = mountHours();

      pointer('pointerdown', bar(root, 'r1'), at(200), 50);
      pointer('pointermove', document, at(194), 50);
      pointer('pointerup', document, at(194), 50);
      expect(handlers.writeDates).not.toHaveBeenCalled();

      pointer('pointerdown', bar(root, 'r1'), at(200), 50);
      pointer('pointermove', document, at(179), 50);
      pointer('pointerup', document, at(179), 50);
      expect(handlers.writeDates).toHaveBeenCalledWith('r1', { start: '2026-10-09T02:45/2026-10-09T03:45' });
    });

    // notion-motion.md Round 53 §2: a move that rounds to no change leaves the bar where it was, not where it was dropped.
    it('puts the bar back where it was after a move that rounds to no change', () => {
      const { root, handlers } = mountHours();

      pointer('pointerdown', bar(root, 'r1'), at(200), 50);
      pointer('pointermove', document, at(206), 50);
      pointer('pointerup', document, at(206), 50);

      expectCssClose(startOf(bar(root, 'r1')), at(180) + START);
      expectCssClose(widthOf(bar(root, 'r1')), 60 * perMinute - 3);
      expect(handlers.writeDates).not.toHaveBeenCalled();
    });

    // notion-motion.md Round 53 §4: an all-day bar's pressed edge reads "Nov 17, 12:00 AM" at Hours.
    it('reads an all-day bar\'s pressed edge with its midnight', () => {
      const { root } = mountHours({ groups: single([row('r1', 'Day', CENTER)]) });

      pointer('pointerdown', handleOf(root, 'start'), at(1), 50);

      expect(readout(root, 'start')).toBe('Oct 9, 12:00 AM');
      pointer('pointerup', document, at(1), 50);
    });

    it('drags a move as a ghost that follows the pointer unsnapped, with no readout', () => {
      const { root } = mountHours();

      pointer('pointerdown', bar(root, 'r1'), at(200), 50);
      pointer('pointermove', document, at(208), 50);

      expectCssClose(startOf(bar(root, 'r1')), at(188) + START);
      expectCssClose(widthOf(bar(root, 'r1')), 60 * perMinute - 3);
      expect(bar(root, 'r1').hasAttribute('data-dragging')).toBe(true);
      expect(root.querySelector('[data-blok-database-timeline-edge-readout]')).toBeNull();
    });

    // notion-motion.md Round 51 §4: Hours reads the edge in the same light box as Day and Month, from the press on.
    it('snaps a left-edge resize live and shows the new start beside the edge', () => {
      const { root, handlers } = mountHours();
      const handle = handleOf(root, 'start');

      pointer('pointerdown', handle, at(181), 50);
      expect(readout(root, 'start')).toBe('Oct 9, 3:00 AM');
      pointer('pointermove', document, at(173), 50);

      expectCssClose(startOf(bar(root, 'r1')), at(165) + START);
      expectCssClose(widthOf(bar(root, 'r1')), 75 * perMinute - 3);
      expect(readout(root, 'start')).toBe('Oct 9, 2:45 AM');

      pointer('pointerup', document, at(173), 50);

      expect(handlers.writeDates).toHaveBeenCalledWith('r1', { start: '2026-10-09T02:45/2026-10-09T04:00' });
      expect(root.querySelector('[data-blok-database-timeline-edge-readout]')).toBeNull();
    });

    it('reads the unchanged start while a left-edge resize is under half a step', () => {
      const { root, handlers } = mountHours();
      const handle = handleOf(root, 'start');

      pointer('pointerdown', handle, at(181), 50);
      pointer('pointermove', document, at(176), 50);

      expect(readout(root, 'start')).toBe('Oct 9, 3:00 AM');
      pointer('pointerup', document, at(176), 50);
      expect(handlers.writeDates).not.toHaveBeenCalled();
    });

    it('snaps a right-edge resize the same way and reads the new end', () => {
      const { root, handlers } = mountHours();
      const handle = handleOf(root, 'end');

      pointer('pointerdown', handle, at(239), 50);
      pointer('pointermove', document, at(247), 50);

      expectCssClose(widthOf(bar(root, 'r1')), 75 * perMinute - 3);
      expect(readout(root, 'end')).toBe('Oct 9, 4:15 AM');
      pointer('pointerup', document, at(247), 50);

      expect(handlers.writeDates).toHaveBeenCalledWith('r1', { start: '2026-10-09T03:00/2026-10-09T04:15' });
    });

    it('puts the bar back and hides the readout on Escape', () => {
      const { root, handlers } = mountHours();

      pointer('pointerdown', handleOf(root, 'start'), at(181), 50);
      pointer('pointermove', document, at(150), 50);
      key(document, 'Escape');

      expectCssClose(startOf(bar(root, 'r1')), at(180) + START);
      expectCssClose(widthOf(bar(root, 'r1')), 60 * perMinute - 3);
      expect(root.querySelector('[data-blok-database-timeline-edge-readout]')).toBeNull();
      expect(handlers.writeDates).not.toHaveBeenCalled();
    });
  });

  describe('Day zoom (notion-motion.md Round 49 B6, B8, B10)', () => {
    const dayStart = timelineWindow(CENTER, 'day').start;
    const midnight = daysBetween(dayStart, CENTER) * TIMELINE_DAY_WIDTH.day;
    const perMinute = TIMELINE_DAY_WIDTH.day / 1440;
    const at = (minutes: number): number => midnight + minutes * perMinute;
    const mountDay = (overrides: Partial<DatabaseTimelineViewOptions> = {}): Mounted => {
      const mounted = mount({ view: timelineView({ timelineZoom: 'day' }), ...overrides });

      rect(canvas(mounted.root), 0, 0, timelineWindow(CENTER, 'day').days * TIMELINE_DAY_WIDTH.day, 400);

      return mounted;
    };
    const range = (root: HTMLElement): HTMLElement | null => root.querySelector<HTMLElement>('[data-blok-database-timeline-range]');

    // B8: Tb "4:30 AM → 7:30 AM" with the centre at 4:33; Zeta "7:00 AM → 10:00 AM" with the centre at 7:07.
    it.each([
      [4 * 60 + 33, '2026-10-09T04:30/2026-10-09T07:30'],
      [7 * 60 + 7, '2026-10-09T07:00/2026-10-09T10:00'],
    ])('a "No date" pick with the chart centre at minute %i writes 3 hours floored to 15 minutes', (centre, written) => {
      const { root, view, handlers } = mountDay();
      const el = scroller(root);

      Object.defineProperty(el, 'clientWidth', { value: 720, configurable: true });
      el.scrollLeft = at(centre) - 360;
      view.noDateControl()?.open(document.body.appendChild(document.createElement('button')));
      document.querySelector<HTMLElement>('[data-blok-database-no-date-row]')?.click();

      expect(handlers.writeDates).toHaveBeenCalledWith('r3', { start: written });
    });

    it('the table panel "+ New" adds a row with no date', () => {
      const { root, handlers } = mountDay({ view: timelineView({ timelineZoom: 'day', showTimelineTable: true }) });

      root.querySelector<HTMLElement>('[data-blok-database-timeline-table-new]')?.click();

      expect(handlers.addRow).toHaveBeenCalledWith(null, {});
    });

    // notion-motion.md Round 50 §3: an all-day bar's edge drag at Day zoom turns it timed, by 15 minutes.
    it('turns an all-day bar timed when its edge is dragged', () => {
      const { root, handlers } = mountDay({ groups: single([row('r1', 'Gamma', '2026-10-09')]) });
      const handle = bar(root, 'r1').querySelector<HTMLElement>('[data-blok-database-timeline-resize="end"]');

      if (handle === null) throw new Error('no handle');
      pointer('pointerdown', handle, at(24 * 60), 50);
      pointer('pointermove', document, at(24 * 60) + 30, 50);
      pointer('pointerup', document, at(24 * 60) + 30, 50);

      expect(handlers.writeDates).toHaveBeenCalledWith('r1', { start: '2026-10-09T00:00/2026-10-10T00:30' });
    });

    // B6: from 8:30, +18px → 8:45, +10px → 9:00, +25px → 9:30.
    it.each([
      [18, '2026-10-09T05:30/2026-10-09T08:45'],
      [10, '2026-10-09T05:30/2026-10-09T08:45'],
      [25, '2026-10-09T05:30/2026-10-09T09:00'],
    ])('snaps a right-edge resize of %ipx to the nearest 15 minutes', (dx, written) => {
      const { root, handlers } = mountDay({ groups: single([row('r1', 'Tb', '2026-10-09T05:30/2026-10-09T08:30')]) });
      const handle = bar(root, 'r1').querySelector<HTMLElement>('[data-blok-database-timeline-resize="end"]');

      if (handle === null) throw new Error('no handle');
      pointer('pointerdown', handle, at(510), 50);
      pointer('pointermove', document, at(510) + dx, 50);
      pointer('pointerup', document, at(510) + dx, 50);

      expect(handlers.writeDates).toHaveBeenCalledWith('r1', { start: written });
    });

    it('reads the dragged edge with its time', () => {
      const { root } = mountDay({ groups: single([row('r1', 'Tb', '2026-10-09T05:30/2026-10-09T08:30')]) });
      const handle = bar(root, 'r1').querySelector<HTMLElement>('[data-blok-database-timeline-resize="end"]');

      if (handle === null) throw new Error('no handle');
      pointer('pointerdown', handle, at(510), 50);
      pointer('pointermove', document, at(510) + 18, 50);

      expect(bar(root, 'r1').querySelector('[data-blok-database-timeline-edge-readout="end"]')?.textContent).toBe('Oct 9, 8:45 AM');
      pointer('pointerup', document, at(510) + 18, 50);
    });

    // B10: Notion drew no pill under a pressed, moved or selected timed bar at Day zoom.
    it('draws no header pill for a hovered or dragged bar', () => {
      const { root } = mountDay({ groups: single([row('r1', 'Tb', '2026-10-09T05:30/2026-10-09T08:30')]) });

      bar(root, 'r1').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
      expect(range(root)).toBeNull();

      pointer('pointerdown', bar(root, 'r1'), at(400), 50);
      pointer('pointermove', document, at(400) + 60, 50);
      expect(range(root)).toBeNull();
      pointer('pointerup', document, at(400) + 60, 50);
    });

    // B10: Week zoom keeps a 188 pill (180 + 8) under a timed bar.
    it('keeps the whole-day pill for a timed bar at Week zoom', () => {
      const { root } = mount({ view: timelineView({ timelineZoom: 'week' }), groups: single([row('r1', 'Tb', '2026-10-09T05:30/2026-10-09T08:30')]) });

      bar(root, 'r1').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
      expect(range(root)).not.toBeNull();
    });
  });

  describe('reordering rows', () => {
    const layOutRows = (root: HTMLElement): void => {
      [...root.querySelectorAll<HTMLElement>('[data-blok-database-timeline-row]')].forEach((el, i) => rect(el, 0, 100 + i * 36, 2000, 36));
    };
    // r8-notion.md §5: Notion's only row ⋮⋮ is the table panel's; the chart lanes have none.
    const handle = (root: HTMLElement, rowId: string): HTMLElement => {
      const el = root.querySelector<HTMLElement>(`[data-blok-database-timeline-table-row][data-row-id="${rowId}"] [data-blok-database-timeline-table-row-handle]`);

      if (el === null) throw new Error('no handle');

      return el;
    };
    const withTable = timelineView({ showTimelineTable: true });

    // Core leaves Shift-click inside a selection owner to the view's own range pick.
    it('owns Shift-click on its rows and bars', () => {
      const { root } = mount({ view: withTable });

      expect(bar(root, 'r1').closest('[data-blok-selection-owner]')).not.toBeNull();
      expect(root.querySelector('[data-blok-database-timeline-table-row]')?.closest('[data-blok-selection-owner]')).not.toBeNull();
    });

    it('shows no row handle in the chart lanes, only in the table panel', () => {
      const { root } = mount({ view: withTable });

      expect(root.querySelector('[data-blok-database-timeline-row] [data-blok-database-timeline-row-handle]')).toBeNull();
      expect(root.querySelector('[data-blok-database-timeline-table-row] [data-blok-database-timeline-table-row-handle]')).not.toBeNull();
    });

    it('drops a row below another by its handle', () => {
      const { root, handlers } = mount({ view: withTable });

      layOutRows(root);
      pointer('pointerdown', handle(root, 'r1'), 5, 110);
      pointer('pointermove', document, 5, 100 + 36 + 30);
      pointer('pointerup', document, 5, 100 + 36 + 30);

      expect(handlers.moveRow).toHaveBeenCalledWith(expect.objectContaining({ rowId: 'r1', afterRowId: 'r2', groupKey: '', fromGroupKey: '' }));
    });

    // Notion (shots db-timeline-row-reorder.mid, db-timeline-row-between-groups.mid): a 4px line over the chart only,
    // none over the title panel, and a copy of the bar follows the pointer; the bar itself keeps its ink.
    it('marks the drop with a line across the chart and carries a copy of the bar', () => {
      const { root } = mount({ view: withTable });

      layOutRows(root);
      rect(root, 0, 80, 2000, 400);
      rect(scroller(root), 280, 80, 1720, 400);
      pointer('pointerdown', handle(root, 'r1'), 5, 110);
      pointer('pointermove', document, 5, 100 + 36 + 30);
      const line = document.querySelector<HTMLElement>('[data-blok-database-drop-line]');
      const ghost = root.querySelector<HTMLElement>('[data-blok-database-timeline-row-ghost]:not([data-blok-database-timeline-table-row-copy])');

      expect(line?.style.height).toBe('4px');
      expect(line?.style.left).toBe('280px');
      expect(line?.style.width).toBe('1720px');
      expect(line?.style.top).toBe(`${100 + 72 - 2}px`);
      expect(ghost).not.toBeNull();
      expect(ghost?.hasAttribute('data-row-id')).toBe(false);
      expect(ghost?.querySelector('button')).toBeNull();
      pointer('pointerup', document, 5, 100 + 36 + 30);

      expect(document.querySelector('[data-blok-database-drop-line]')).toBeNull();
      expect(root.querySelector('[data-blok-database-timeline-row-ghost]')).toBeNull();
    });

    // research/verify/db2.json, db-timeline-row-reorder: Notion's copy is the title row and the bar, both faded.
    it('carries a copy of the title row too, without its gutter, and drops both copies', () => {
      const { root } = mount({ view: timelineView({ showTimelineTable: true }) });

      layOutRows(root);
      rect(root, 0, 80, 2000, 400);
      pointer('pointerdown', handle(root, 'r1'), 5, 110);
      pointer('pointermove', document, 5, 100 + 36 + 30);
      const copies = [...root.querySelectorAll<HTMLElement>('[data-blok-database-timeline-row-ghost]')];
      const title = copies.find((el) => el.hasAttribute('data-blok-database-timeline-table-row-copy'));

      expect(copies).toHaveLength(2);
      expect(title?.querySelector('[data-blok-database-timeline-table-row-gutter]')).toBeNull();
      // Notion's title copy keeps its OPEN button.
      expect(title?.querySelector('[data-blok-database-table-open]')).not.toBeNull();
      expect(title?.hasAttribute('data-blok-database-timeline-table-row')).toBe(false);
      pointer('pointerup', document, 5, 100 + 36 + 30);

      expect(root.querySelector('[data-blok-database-timeline-row-ghost]')).toBeNull();
    });

    // research/r14-notion-db1-db2.md db-gallery-timeline-reorder-sorted-refused: Notion shows the line in a sorted timeline; the tool asks to remove sorting.
    it('drags a row from its handle in a sorted view, line and all, and hands the drop to the tool', () => {
      const { root, handlers } = mount({ view: timelineView({ showTimelineTable: true, sorts: [{ propertyId: 'p-due', direction: 'asc' }] }) });

      layOutRows(root);
      pointer('pointerdown', handle(root, 'r1'), 5, 110);
      pointer('pointermove', document, 5, 100 + 36 + 30);
      expect(document.querySelector('[data-blok-database-drop-line]')).not.toBeNull();
      pointer('pointerup', document, 5, 100 + 36 + 30);

      expect(handlers.moveRow).toHaveBeenCalledWith(expect.objectContaining({ rowId: 'r1' }));
    });
  });

  // Ledger D27: arrows ship (72b7c159). The tool turns `arrowsBy` into pairs (database-dependencies-tool.test.ts:91); the view draws the pairs.
  describe('dependency arrows', () => {
    // shots/notion db-timeline-dependency-link.f1, .first-mid: gray with a head until it is over a bar.
    it('draws the draft arrow with a head from the start, and marks it once it has a target', () => {
      const { root } = mount({ handlers: { ...makeHandlers(), link: vi.fn() } });
      const hit: { el: Element | null } = { el: null };
      const elementFromPoint = document.elementFromPoint;
      const preview = (): Element | null => root.querySelector('[data-blok-database-timeline-link-preview]');

      document.elementFromPoint = () => hit.el;
      try {
        pointer('pointerdown', bar(root, 'r1').querySelector('[data-blok-database-timeline-link-handle]') ?? root, 100, 50);
        pointer('pointermove', document, 140, 60);
        expect(preview()?.querySelector('[data-arrow]')?.getAttribute('d')).not.toBe('');
        expect(preview()?.hasAttribute('data-target')).toBe(false);

        hit.el = bar(root, 'r2');
        pointer('pointermove', document, 180, 60);
        expect(preview()?.hasAttribute('data-target')).toBe(true);
        pointer('pointerup', document, 180, 60);
      } finally {
        document.elementFromPoint = elementFromPoint;
      }
    });

    // shots/notion db-timeline-dependency-link.saved-f600.
    it('marks the link handle of a bar that has a dependency', () => {
      const { root } = mount({ handlers: { ...makeHandlers(), link: vi.fn() }, groups: single([...rows().slice(0, 2), row('r4', 'Free', '2026-10-20')]), arrows: [{ from: 'r1', to: 'r2' }] });
      const linked = (id: string): boolean | undefined => bar(root, id).querySelector('[data-blok-database-timeline-link-handle]')?.hasAttribute('data-linked');

      expect([linked('r1'), linked('r2'), linked('r4')]).toEqual([true, true, false]);
    });

    const arrows = (root: HTMLElement): string[] => [...root.querySelectorAll('[data-blok-database-timeline-arrow]')]
      .map((arrow) => `${arrow.getAttribute('data-from') ?? ''}>${arrow.getAttribute('data-to') ?? ''}${arrow.hasAttribute('data-conflict') ? '!' : ''}`);

    it('draws one arrow per dependency it is given, marking one into an item that starts before its blocker ends', () => {
      const { root } = mount({
        view: timelineView({ arrowsBy: 'p-notes' }),
        arrows: [{ from: 'r1', to: 'r2' }, { from: 'r2', to: 'r1' }],
      });

      expect(arrows(root)).toEqual(['r1>r2', 'r2>r1!']);
    });

    // notion-motion.md Round 54 §1: at Day zoom a range ends at its end date's 00:00, so its arrow leaves from there.
    it('starts an arrow out of a Day-zoom range at the range\'s drawn end', () => {
      const { root } = mount({
        view: timelineView({ timelineZoom: 'day', arrowsBy: 'p-notes' }),
        groups: single([row('r1', 'Alpha', '2026-10-12/2026-10-16'), row('r2', 'Next', '2026-10-17')]),
        arrows: [{ from: 'r1', to: 'r2' }],
      });
      const from = daysBetween(timelineWindow(CENTER, 'day').start, '2026-10-16') * TIMELINE_DAY_WIDTH.day;

      expect(root.querySelector<HTMLElement>('[data-blok-database-timeline-arrow]')?.style.getPropertyValue('--blok-database-arrow-from')).toBe(`${from}px`);
    });

    it('skips an arrow whose end has no dates', () => {
      const { root } = mount({ arrows: [{ from: 'r1', to: 'r3' }, { from: 'r1', to: 'r2' }] });

      expect(arrows(root)).toEqual(['r1>r2']);
    });

    // r5-notion.md §1: one 2px path with 16px corners, an open chevron, a 16px clear stroke that takes the pointer,
    // and a remove mark shown on hover in the chevron's place.
    it('draws each arrow as Notion\'s path, chevron, pointer stroke and hover mark', async () => {
      const { root } = mount({
        view: timelineView({ arrowsBy: 'p-notes' }),
        arrows: [{ from: 'r1', to: 'r2' }],
      });

      root.querySelectorAll<HTMLElement>('[data-blok-database-timeline-row]').forEach((line, index) => {
        Object.defineProperty(line, 'offsetTop', { value: index * 36, configurable: true });
        Object.defineProperty(line, 'offsetHeight', { value: 36, configurable: true });
      });
      await Promise.resolve();

      const arrow = root.querySelector<SVGElement>('[data-blok-database-timeline-arrow]');
      const part = (name: string): Element | null => arrow?.querySelector(`[data-blok-database-timeline-arrow-part="${name}"]`) ?? null;
      const from = parseFloat(arrow?.style.getPropertyValue('--blok-database-arrow-from') ?? '');
      const to = parseFloat(arrow?.style.getPropertyValue('--blok-database-arrow-to') ?? '');
      const drawn = dependencyArrow(from, 18, to, 54);

      expect(arrow?.closest('svg')).not.toBeNull();
      expect(part('line')?.getAttribute('d')).toBe(drawn.line);
      expect(part('hit')?.getAttribute('d')).toBe(drawn.line);
      expect(part('head')?.getAttribute('points')).toBe(drawn.head);
      expect(part('remove')?.querySelector('svg')).not.toBeNull();
    });

    it('reads no arrowsBy itself: with no pairs given, it draws no arrow layer', () => {
      const { root } = mount({ view: timelineView({ arrowsBy: 'p-notes' }) });

      expect(root.querySelector('[data-blok-database-timeline-arrows]')).toBeNull();
    });
  });

  it('drops its document listeners on destroy', () => {
    const { root, view, handlers } = mount();

    rect(canvas(root), 0, 0, 10_000, 400);
    pointer('pointerdown', bar(root, 'r1'), 1500, 50);
    view.destroy();
    pointer('pointermove', document, 1700, 50);
    pointer('pointerup', document, 1700, 50);
    expect(handlers.writeDates).not.toHaveBeenCalled();
  });
});

// notion-motion.md Round 76 §6 "grouped by Status, table hidden": each group is a header, one empty lane per
// undated row, then its own "+ New"; the next group follows.
describe('DatabaseTimelineView grouped with undated rows', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  const twoGroups = (): TimelineGroup[] => [
    { key: 'k1', label: 'Not started', rows: [row('a', 'Alpha', null), row('b', 'Beta', null)], total: 2 },
    { key: 'k2', label: 'In progress', rows: [row('g', 'Gamma', null)], total: 1 },
  ];

  const order = (root: HTMLElement): string[] => [...canvas(root).children]
    .map((el) => {
      if (el.hasAttribute('data-blok-database-timeline-group')) return `group:${el.getAttribute('data-group-key') ?? ''}`;
      if (el.hasAttribute('data-blok-database-timeline-row')) return `row:${el.getAttribute('data-row-id') ?? ''}`;
      if (el.hasAttribute('data-blok-database-timeline-new-lane')) return `new:${el.getAttribute('data-group-key') ?? ''}`;

      return '';
    })
    .filter((part) => part !== '');

  it('gives each undated row a lane and each group its own "+ New"', () => {
    const { root } = mount({ grouped: true, groups: twoGroups() });

    expect(order(root)).toEqual(['group:k1', 'row:a', 'row:b', 'new:k1', 'group:k2', 'row:g', 'new:k2']);
    expect(bars(root)).toHaveLength(0);
  });

  it('adds the row to the group whose "+ New" was clicked', () => {
    const { root, handlers } = mount({ grouped: true, groups: twoGroups() });
    const button = root.querySelector<HTMLElement>('[data-blok-database-timeline-new-lane][data-group-key="k2"] [data-blok-database-timeline-new]');

    button?.click();
    expect(handlers.addRow).toHaveBeenCalledWith('k2', { start: '2026-10-09/2026-10-13' });
  });

  it('marks the canvas so the view ends 12 under the last "+ New"', () => {
    expect(canvas(mount({ grouped: true, groups: twoGroups() }).root).hasAttribute('data-grouped-lanes')).toBe(true);
    document.body.innerHTML = '';
    expect(canvas(mount().root).hasAttribute('data-grouped-lanes')).toBe(false);
  });

  // Grouped with the table shown is unmeasured: the panel keeps its one "+ New" and the canvas its one trailing lane.
  it('keeps one trailing lane when the table shows', () => {
    const { root } = mount({ grouped: true, groups: twoGroups(), view: timelineView({ showTimelineTable: true }) });

    expect(order(root)).toEqual(['group:k1', 'row:a', 'row:b', 'group:k2', 'row:g', 'new:']);
    expect(canvas(root).hasAttribute('data-grouped-lanes')).toBe(false);
  });

  // findings C03, Round 72: ungrouped with the table hidden, an undated row still has no lane.
  it('still gives an ungrouped undated row no lane', () => {
    const { root } = mount();

    expect(order(root)).toEqual(['row:r1', 'row:r2', 'new:']);
  });
});

// notion-motion.md Round 114 §1 #7: a panel row shows a + and a ⋮⋮ on its left on hover; a ⋮⋮ click opens the row menu.
describe('DatabaseTimelineView table panel row gutter', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  const withPanel = (overrides: Partial<DatabaseTimelineViewOptions> = {}): Mounted & { openRowMenu: ReturnType<typeof vi.fn>; addRowBelow: ReturnType<typeof vi.fn> } => {
    const openRowMenu = vi.fn();
    const addRowBelow = vi.fn();
    const handlers = { ...makeHandlers(), openRowMenu, addRowBelow };
    const mounted = mount({ view: timelineView({ showTimelineTable: true }), handlers, ...overrides });

    return { ...mounted, handlers, openRowMenu, addRowBelow };
  };
  const panelRow = (root: HTMLElement, rowId: string): HTMLElement => {
    const el = root.querySelector<HTMLElement>(`[data-blok-database-timeline-table-row][data-row-id="${rowId}"]`);

    if (el === null) throw new Error('no panel row');

    return el;
  };
  const gutterPart = (root: HTMLElement, rowId: string, part: 'add' | 'handle'): HTMLElement | null =>
    panelRow(root, rowId).querySelector<HTMLElement>(`:scope > [data-blok-database-timeline-table-row-gutter] > [data-blok-database-timeline-table-row-${part}]`);

  it('gives each panel row a + then a ⋮⋮, out of the Tab order', () => {
    const { root } = withPanel();
    const add = gutterPart(root, 'r1', 'add');
    const handle = gutterPart(root, 'r1', 'handle');

    expect(add?.nextElementSibling).toBe(handle);
    expect(add?.getAttribute('aria-label')).toBe('tools.database.tableAddBelow');
    expect(handle?.getAttribute('aria-label')).toBe('tools.database.tableDragHandle');
    expect(add?.tabIndex).toBe(-1);
    expect(handle?.tabIndex).toBe(-1);
  });

  it('a ⋮⋮ click opens that row\'s menu from the ⋮⋮', () => {
    const { root, openRowMenu } = withPanel();
    const handle = gutterPart(root, 'r2', 'handle');

    handle?.click();

    expect(openRowMenu).toHaveBeenCalledWith(handle, panelRow(root, 'r2'), 'r2');
  });

  it('a + click adds a row below that row', () => {
    const { root, addRowBelow, openRowMenu } = withPanel();

    gutterPart(root, 'r1', 'add')?.click();

    expect(addRowBelow).toHaveBeenCalledWith(null, 'r1');
    expect(openRowMenu).not.toHaveBeenCalled();
  });

  it('drags a row by its panel ⋮⋮, and the drag opens no menu', () => {
    const { root, handlers, openRowMenu } = withPanel();

    [...root.querySelectorAll<HTMLElement>('[data-blok-database-timeline-row]')].forEach((el, i) => rect(el, 0, 100 + i * 36, 2000, 36));
    const handle = gutterPart(root, 'r1', 'handle');

    if (handle === null) throw new Error('no handle');
    pointer('pointerdown', handle, 5, 110);
    pointer('pointermove', document, 5, 100 + 36 + 30);
    pointer('pointerup', document, 5, 100 + 36 + 30);
    handle.click();

    // With the panel shown, the undated r3 has a lane too.
    expect(handlers.moveRow).toHaveBeenCalledWith({ rowId: 'r1', afterRowId: 'r2', beforeRowId: 'r3', groupKey: '', fromGroupKey: '' });
    expect(openRowMenu).not.toHaveBeenCalled();
  });

  it('has no gutter when read-only', () => {
    const { root } = withPanel({ readOnly: true });

    expect(root.querySelector('[data-blok-database-timeline-table-row-gutter]')).toBeNull();
  });
});
