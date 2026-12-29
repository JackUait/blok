import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { DatabaseCalendarView } from '../../../../src/tools/database/database-calendar-view';
import { DatabasePanel } from '../../../../src/tools/database/database-panel';
import type { CalendarHandlers, DatabaseCalendarViewOptions } from '../../../../src/tools/database/database-calendar-view';
import type { DatabaseRow, DatabaseViewConfig, PropertyDefinition } from '../../../../src/tools/database/types';
import { menuWidthPx } from '../../../../src/components/utils/popover/menu-width';
import { PopoverRegistry } from '../../../../src/components/utils/popover/popover-registry';

const schema: PropertyDefinition[] = [
  { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'p-due', name: 'Due', type: 'date', position: 'a1' },
  { id: 'p-notes', name: 'Notes', type: 'text', position: 'a2' },
];

const row = (id: string, title: string, due: string | null, extra: DatabaseRow['properties'] = {}): DatabaseRow =>
  ({ id, position: id, properties: { 'p-title': title, 'p-due': due, ...extra } });

const calendarView = (overrides: Partial<DatabaseViewConfig> = {}): DatabaseViewConfig => ({
  id: 'v1', name: 'Calendar', type: 'calendar', position: 'a0', sorts: [], filters: [], visibleProperties: [], ...overrides,
});

const makeHandlers = (): CalendarHandlers => ({
  openRow: vi.fn(),
  addRow: vi.fn(),
  setDate: vi.fn(),
  navigate: vi.fn(),
});

const i18n = { t: (key: string) => key } as unknown as DatabaseCalendarViewOptions['i18n'];

interface Mounted {
  root: HTMLElement;
  handlers: CalendarHandlers;
  view: DatabaseCalendarView;
}

const mount = (overrides: Partial<DatabaseCalendarViewOptions> = {}): Mounted => {
  const handlers = makeHandlers();
  const view = new DatabaseCalendarView({
    readOnly: false,
    i18n,
    view: calendarView(),
    schema,
    rows: [row('r1', 'Launch', '2026-10-09'), row('r2', 'Trip', '2026-10-12/2026-10-14'), row('r3', 'Someday', null)],
    titlePropertyId: 'p-title',
    datePropertyId: 'p-due',
    anchor: '2026-10-09',
    today: '2026-10-09',
    weekStart: 0,
    locale: 'en-US',
    handlers,
    ...overrides,
  });
  const root = view.createView();

  document.body.appendChild(root);

  return { root, handlers, view };
};

const days = (root: HTMLElement): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('[data-blok-database-calendar-day]')];
const day = (root: HTMLElement, iso: string): HTMLElement => {
  const found = days(root).find((el) => el.getAttribute('data-day') === iso);

  if (found === undefined) {
    throw new Error(`no day ${iso}`);
  }

  return found;
};
const events = (root: HTMLElement, rowId?: string): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>('[data-blok-database-calendar-event]')]
    .filter((el) => rowId === undefined || el.getAttribute('data-row-id') === rowId);

const rect = (el: HTMLElement, left: number, top: number, width = 100, height = 100): void => {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}),
  });
};

/** Lays the grid out 100px a day, 100px a week, from the first shown day. */
const layOut = (root: HTMLElement): void => {
  const columns = root.querySelectorAll('[data-blok-database-calendar-week]')[0]?.querySelectorAll('[data-blok-database-calendar-day]').length ?? 7;

  days(root).forEach((el, i) => rect(el, (i % columns) * 100, Math.floor(i / columns) * 100));
};

const pointer = (type: string, target: EventTarget, x: number, y: number): void => {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 1 }));
};

const key = (target: EventTarget, name: string): void => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
};

describe('DatabaseCalendarView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  describe('month grid', () => {
    it('shows every week of the month from the week start, as a grid of days', () => {
      const { root } = mount();
      const all = days(root);

      expect(root.getAttribute('data-range')).toBe('month');
      expect(root.querySelector('[data-blok-database-calendar-grid]')?.getAttribute('role')).toBe('grid');
      expect(all).toHaveLength(35);
      expect(all[0].getAttribute('data-day')).toBe('2026-09-27');
      expect(all[34].getAttribute('data-day')).toBe('2026-10-31');
      expect(all[0].getAttribute('role')).toBe('gridcell');
    });

    // notion-motion.md Round 86 §1 #5 (r86-n-cal-labels.raw): Notion's "Nov 1" text node ends in a space, which keeps its ink 4px off the right edge.
    it('ends a month-start label with a kept space, and a plain day number with none', () => {
      const { root } = mount();
      const label = (iso: string): string | null | undefined => day(root, iso).querySelector('[data-blok-database-calendar-day-number]')?.textContent;

      expect(label('2026-10-01')).toBe('Oct 1 ');
      expect(label('2026-10-02')).toBe('2');
    });

    // database.css draws today's circle a fixed 24 on a day number; a month-start label keeps its padded pill.
    it('marks a month-start label, and no plain day number', () => {
      const { root } = mount();
      const number = (iso: string): Element | null => day(root, iso).querySelector('[data-blok-database-calendar-day-number]');

      expect(number('2026-10-01')?.hasAttribute('data-month-start')).toBe(true);
      expect(number('2026-10-12')?.hasAttribute('data-month-start')).toBe(false);
    });

    it('starts the week on the configured day', () => {
      const { root } = mount({ weekStart: 1 });

      expect(days(root)[0].getAttribute('data-day')).toBe('2026-09-28');
      expect(root.querySelectorAll('[role="columnheader"]')).toHaveLength(7);
    });

    it('marks today, the days outside the month and the weekends', () => {
      const { root } = mount();

      expect(day(root, '2026-10-09').hasAttribute('data-today')).toBe(true);
      expect(day(root, '2026-10-08').hasAttribute('data-today')).toBe(false);
      expect(day(root, '2026-09-30').hasAttribute('data-outside')).toBe(true);
      expect(day(root, '2026-10-01').hasAttribute('data-outside')).toBe(false);
      expect(day(root, '2026-10-10').hasAttribute('data-weekend')).toBe(true);
      expect(day(root, '2026-10-09').hasAttribute('data-weekend')).toBe(false);
    });

    it('hides Saturday and Sunday when weekends are off', () => {
      const { root } = mount({ view: calendarView({ showWeekends: false }) });

      expect(days(root)).toHaveLength(25);
      expect(days(root).some((el) => el.hasAttribute('data-weekend'))).toBe(false);
      expect(root.querySelectorAll('[role="columnheader"]')).toHaveLength(5);
    });

    // notion-motion.md Round 25 §5: "Wrap page titles" is the view's wrap setting; off by default.
    it('marks the calendar when page titles wrap, and only then', () => {
      expect(mount().root.hasAttribute('data-wrap-titles')).toBe(false);
      document.body.innerHTML = '';
      expect(mount({ view: calendarView({ wrapCells: true }) }).root.hasAttribute('data-wrap-titles')).toBe(true);
    });

    it('shows one week in week range', () => {
      const { root } = mount({ view: calendarView({ calendarRange: 'week' }) });

      expect(root.getAttribute('data-range')).toBe('week');
      expect(days(root).map((el) => el.getAttribute('data-day'))).toEqual([
        '2026-10-04', '2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10',
      ]);
    });
  });

  describe('events', () => {
    it('puts each event in the cell of its first day, with its title', () => {
      const { root } = mount();
      const [launch] = events(root, 'r1');

      expect(launch.closest('[data-blok-database-calendar-day]')?.getAttribute('data-day')).toBe('2026-10-09');
      expect(launch.querySelector('[data-blok-database-calendar-event-title]')?.textContent).toBe('Launch');
    });

    it('leaves out rows with no date', () => {
      const { root } = mount();

      expect(events(root, 'r3')).toHaveLength(0);
    });

    it('spans a range across its days', () => {
      const { root } = mount();
      const [trip] = events(root, 'r2');

      expect(trip.style.getPropertyValue('--blok-database-calendar-span')).toBe('3');
      expect(trip.style.getPropertyValue('--blok-database-calendar-lane')).toBe('0');
    });

    it('splits a range at the end of a week row and marks the cut ends', () => {
      const { root } = mount({ rows: [row('r1', 'Long', '2026-10-09/2026-10-13')] });
      const parts = events(root, 'r1');

      expect(parts).toHaveLength(2);
      expect(parts[0].style.getPropertyValue('--blok-database-calendar-span')).toBe('2');
      expect(parts[0].hasAttribute('data-continues-after')).toBe(true);
      expect(parts[1].closest('[data-blok-database-calendar-day]')?.getAttribute('data-day')).toBe('2026-10-11');
      expect(parts[1].hasAttribute('data-continues-before')).toBe(true);
    });

    it('stacks overlapping events on lanes and makes the week tall enough', () => {
      const { root } = mount({ rows: [row('a', 'A', '2026-10-12/2026-10-14'), row('b', 'B', '2026-10-13')] });
      const week = day(root, '2026-10-13').closest<HTMLElement>('[data-blok-database-calendar-week]');

      expect(events(root, 'b')[0].style.getPropertyValue('--blok-database-calendar-lane')).toBe('1');
      expect(week?.style.getPropertyValue('--blok-database-calendar-lanes')).toBe('2');
    });

    it('shows visible properties on the event card and skips empty ones', () => {
      const properties = [{ id: 'p-title', visible: true }, { id: 'p-notes', visible: true }];
      const { root } = mount({
        view: calendarView({ properties }),
        rows: [row('r1', 'Launch', '2026-10-09', { 'p-notes': 'Bring cake' }), row('r2', 'Quiet', '2026-10-10')],
      });

      expect(events(root, 'r1')[0].querySelector('[data-blok-database-calendar-event-property]')?.textContent).toBe('Bring cake');
      expect(events(root, 'r2')[0].querySelector('[data-blok-database-calendar-event-property]')).toBeNull();
    });

    // notion-spec-2 §21.9 (calendar-card.png): a card's checkbox has the property name beside it, as on the board.
    it('shows a checkbox with its property name beside it', () => {
      const withDone: PropertyDefinition[] = [...schema, { id: 'p-done', name: 'Done', type: 'checkbox', position: 'a3' }];
      const { root } = mount({
        schema: withDone,
        view: calendarView({ properties: [{ id: 'p-title', visible: true }, { id: 'p-done', visible: true }] }),
        rows: [row('r1', 'Launch', '2026-10-09', { 'p-done': true })],
      });
      const name = events(root, 'r1')[0].querySelector('[data-blok-database-calendar-event-property] [data-blok-database-checkbox-name]');

      expect(name?.textContent).toBe('Done');
      expect(name?.parentElement?.querySelector('[data-blok-database-checkbox]')).not.toBeNull();
      expect(name?.parentElement?.lastElementChild).toBe(name);
    });

    // notion-spec-2 §21.9 (calendar-card.png): a file chip starts with the page glyph, as on the board.
    it('starts a file chip with the page glyph', () => {
      const withFiles: PropertyDefinition[] = [...schema, { id: 'p-files', name: 'Files', type: 'files', position: 'a3' }];
      const { root } = mount({
        schema: withFiles,
        view: calendarView({ properties: [{ id: 'p-title', visible: true }, { id: 'p-files', visible: true }] }),
        rows: [row('r1', 'Launch', '2026-10-09', { 'p-files': [{ id: 'f1', name: 'notes.pdf', url: 'https://example.com/notes.pdf' }] })],
      });
      const chip = events(root, 'r1')[0].querySelector('[data-blok-database-file-chip]');

      expect(chip?.firstElementChild?.hasAttribute('data-blok-database-file-chip-icon')).toBe(true);
    });

    // notion-spec-2 §21.9, §21.7: a card URL drops the scheme and greys the path, as on the board.
    it('shortens a card URL as the board card does', () => {
      const withUrl: PropertyDefinition[] = [...schema, { id: 'p-url', name: 'URL', type: 'url', position: 'a3' }];
      const { root } = mount({
        schema: withUrl,
        view: calendarView({ properties: [{ id: 'p-title', visible: true }, { id: 'p-url', visible: true }] }),
        rows: [row('r1', 'Launch', '2026-10-09', { 'p-url': 'https://example.com/a/b' })],
      });
      const link = events(root, 'r1')[0].querySelector('[data-blok-database-cell-link]');

      expect(link?.textContent).toBe('example.com/a/b');
      expect(link?.querySelector('[data-blok-database-url-path]')?.textContent).toBe('/a/b');
    });

    // Each shown property is its own card line, so lanes must grow by that many lines.
    it('tells the grid how many property lines a card can have', () => {
      const properties = [{ id: 'p-title', visible: true }, { id: 'p-notes', visible: true }];
      const lines = (root: HTMLElement): string => root.style.getPropertyValue('--blok-database-calendar-event-lines');

      expect(lines(mount({ view: calendarView({ properties }) }).root)).toBe('1');
      expect(lines(mount({ view: calendarView({ properties: [{ id: 'p-title', visible: true }] }) }).root)).toBe('0');
    });

    it('opens an event on click', () => {
      const { root, handlers } = mount();

      events(root, 'r1')[0].click();

      expect(handlers.openRow).toHaveBeenCalledWith('r1');
    });

    // research/22 §1: Shift picks, Cmd/Ctrl does nothing.
    it('picks an event on Shift-click instead of opening it, and ignores Cmd/Ctrl-click', () => {
      const pickRow = vi.fn();
      const { root, handlers } = mount();

      handlers.pickRow = pickRow;
      events(root, 'r1')[0].dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
      events(root, 'r1')[0].dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
      events(root, 'r1')[0].dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));

      expect(pickRow).toHaveBeenCalledTimes(1);
      expect(pickRow).toHaveBeenCalledWith('r1');
      expect(handlers.openRow).not.toHaveBeenCalled();
    });

    it('marks its grid as picking its own items, so core leaves a Shift-click on an event to it', () => {
      const { root } = mount();

      expect(events(root, 'r1')[0].closest('[data-blok-selection-owner]')).toBe(root.querySelector('[data-blok-database-calendar-grid]'));
    });

    describe('a lasso core hands over (blok-lasso)', () => {
      const lasso = (root: HTMLElement, band: { left: number; top: number; right: number; bottom: number } | null): CustomEvent => {
        const event = new CustomEvent('blok-lasso', { cancelable: true, detail: { rect: band } });

        root.querySelector('[data-blok-database-calendar-grid]')?.dispatchEvent(event);

        return event;
      };

      it('picks every event the band touches, across days, and takes the band', () => {
        const lassoRows = vi.fn();
        const { root } = mount({ handlers: { ...makeHandlers(), lassoRows } });

        rect(events(root, 'r1')[0], 0, 0, 90, 20);
        events(root, 'r2').forEach((el) => rect(el, 300, 100, 290, 20));

        const event = lasso(root, { left: -50, top: 10, right: 320, bottom: 110 });

        expect(lassoRows).toHaveBeenLastCalledWith(['r1', 'r2']);
        expect(event.defaultPrevented).toBe(true);

        lasso(root, { left: -50, top: 10, right: 50, bottom: 15 });
        expect(lassoRows).toHaveBeenLastCalledWith(['r1']);
      });

      it('drops its picks when the band leaves for other blocks', () => {
        const lassoRows = vi.fn();
        const { root } = mount({ handlers: { ...makeHandlers(), lassoRows } });

        lasso(root, null);

        expect(lassoRows).toHaveBeenLastCalledWith([]);
      });

      it('leaves the band to core when read-only', () => {
        const { root } = mount();

        expect(lasso(root, { left: 0, top: 0, right: 500, bottom: 500 }).defaultPrevented).toBe(false);
      });
    });

    describe('a drag box started inside the grid (research/23 §2c)', () => {
      const band = (root: HTMLElement): HTMLElement | null => root.querySelector('[data-blok-database-calendar-lasso]');
      const setUp = (): Mounted & { lassoRows: ReturnType<typeof vi.fn> } => {
        const lassoRows = vi.fn();
        const mounted = mount({ handlers: { ...makeHandlers(), lassoRows } });

        layOut(mounted.root);
        rect(events(mounted.root, 'r1')[0], 505, 175, 90, 20);
        events(mounted.root, 'r2').forEach((el) => rect(el, 105, 230, 290, 20));

        return { ...mounted, lassoRows };
      };

      it('picks every event it touches across days, creates nothing, and the click after it opens nothing', () => {
        const { root, handlers, lassoRows } = setUp();
        const start = day(root, '2026-10-10');

        pointer('pointerdown', start, 650, 180);
        pointer('pointermove', document, 400, 200);
        expect(band(root)).not.toBeNull();
        // The day "+" hides under the band, as in Notion.
        expect(root.getAttribute('data-dragging')).toBe('lasso');
        pointer('pointermove', document, 150, 240);
        pointer('pointerup', document, 150, 240);
        start.dispatchEvent(new MouseEvent('click', { bubbles: true }));

        expect([...(lassoRows.mock.lastCall?.[0] ?? [])].sort()).toEqual(['r1', 'r2']);
        expect(band(root)).toBeNull();
        // research/verify/db2.json, db-calendar-lasso-events: Notion shows no day "+" after the release either.
        expect(root.getAttribute('data-dragging')).toBe('drop');
        root.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
        expect(root.hasAttribute('data-dragging')).toBe(false);
        expect(handlers.addRow).not.toHaveBeenCalled();
        expect(handlers.openRow).not.toHaveBeenCalled();
        expect(handlers.setDate).not.toHaveBeenCalled();
      });

      it('stops the text selection a drag in the grid would start', () => {
        const { root } = setUp();

        pointer('pointerdown', day(root, '2026-10-10'), 650, 180);
        const selectStart = new Event('selectstart', { bubbles: true, cancelable: true });

        day(root, '2026-10-10').dispatchEvent(selectStart);
        pointer('pointerup', document, 650, 180);

        expect(selectStart.defaultPrevented).toBe(true);
      });

      it('a box that touches no event replaces the picks with nothing', () => {
        const { root, lassoRows } = setUp();

        pointer('pointerdown', day(root, '2026-10-24'), 650, 380);
        pointer('pointermove', document, 620, 360);
        pointer('pointerup', document, 620, 360);

        expect(lassoRows).toHaveBeenCalledExactlyOnceWith([]);
      });

      it('a press without a drag picks nothing', () => {
        const { root, lassoRows } = setUp();

        pointer('pointerdown', day(root, '2026-10-10'), 650, 180);
        pointer('pointerup', document, 651, 181);

        expect(lassoRows).not.toHaveBeenCalled();
        expect(band(root)).toBeNull();
      });

      it('read-only: draws no box', () => {
        const { root } = mount({ readOnly: true });

        layOut(root);
        pointer('pointerdown', day(root, '2026-10-10'), 650, 180);
        pointer('pointermove', document, 150, 240);

        expect(band(root)).toBeNull();
        pointer('pointerup', document, 150, 240);
      });
    });

    it('shows a comment badge after the title, out of the tab order', () => {
      const { root } = mount({ commentBadges: { databaseId: 'db', count: (rowId) => (rowId === 'r1' ? 3 : 0), open: vi.fn() } });
      const badge = events(root, 'r1')[0].querySelector<HTMLElement>('[data-blok-database-calendar-event-title] + [data-blok-database-comment-badge]');

      expect(badge?.querySelector('[data-blok-database-comment-count]')?.textContent).toBe('3');
      expect(badge?.tabIndex).toBe(-1);
      expect(events(root, 'r2')[0].querySelector('[data-blok-database-comment-badge]')).toBeNull();
    });

    it('does not start a move from the comment badge', () => {
      const { root, handlers } = mount({ commentBadges: { databaseId: 'db', count: () => 1, open: vi.fn() } });
      const badge = events(root, 'r1')[0].querySelector<HTMLElement>('[data-blok-database-comment-badge]');

      if (badge === null) throw new Error('no badge');
      layOut(root);
      pointer('pointerdown', badge, 550, 110);
      pointer('pointermove', document, 650, 110);
      pointer('pointerup', document, 650, 110);

      expect(handlers.setDate).not.toHaveBeenCalled();
    });

    it('shows a message instead of a grid when the database has no date property', () => {
      const { root } = mount({ datePropertyId: undefined });

      expect(root.querySelector('[data-blok-database-calendar-grid]')).toBeNull();
      expect(root.querySelector('[data-blok-database-calendar-empty]')?.textContent).toBe('tools.database.calendarNoDateProperty');
    });
  });

  describe('navigation', () => {
    it('goes to the previous and next month and back to today', () => {
      const { root, handlers } = mount({ anchor: '2026-12-20' });

      root.querySelector<HTMLElement>('[data-blok-database-calendar-prev]')?.click();
      root.querySelector<HTMLElement>('[data-blok-database-calendar-next]')?.click();
      root.querySelector<HTMLElement>('[data-blok-database-calendar-today]')?.click();

      expect(handlers.navigate).toHaveBeenNthCalledWith(1, '2026-11-01');
      expect(handlers.navigate).toHaveBeenNthCalledWith(2, '2027-01-01');
      expect(handlers.navigate).toHaveBeenNthCalledWith(3, '2026-10-09');
    });

    // notion-motion.md Calendar: days shown in both months fade their digit ink over 100ms.
    it('starts the days shared with the last month at their old ink, then lets go so the colour transition runs', async () => {
      const { root } = mount({ anchor: '2026-10-01', inkFrom: '2026-09-01' });

      expect(day(root, '2026-09-28').getAttribute('data-ink-from')).toBe('inside');
      expect(day(root, '2026-10-02').getAttribute('data-ink-from')).toBe('outside');
      expect(day(root, '2026-10-10').hasAttribute('data-ink-from')).toBe(false);

      await Promise.resolve();

      expect(root.querySelectorAll('[data-ink-from]')).toHaveLength(0);
    });

    it('stamps no old ink on a first draw', () => {
      const { root } = mount({ anchor: '2026-10-01' });

      expect(root.querySelectorAll('[data-ink-from]')).toHaveLength(0);
    });

    it('steps a week at a time in week range', () => {
      const { root, handlers } = mount({ view: calendarView({ calendarRange: 'week' }) });

      root.querySelector<HTMLElement>('[data-blok-database-calendar-next]')?.click();

      expect(handlers.navigate).toHaveBeenCalledWith('2026-10-16');
    });

    it('still navigates when read-only', () => {
      const { root, handlers } = mount({ readOnly: true });

      root.querySelector<HTMLElement>('[data-blok-database-calendar-next]')?.click();

      expect(handlers.navigate).toHaveBeenCalledWith('2026-11-01');
    });

    // research/28:129, pal/L-calendar.png: the button sits right before the previous arrow.
    it('shows "Manage in Calendar" before the previous arrow when the host gives it, and calls it on click, read-only too', () => {
      const manage = vi.fn();
      const { root } = mount({ readOnly: true, handlers: undefined, manageInCalendar: { label: 'Manage in Calendar', onClick: manage } });
      const button = root.querySelector<HTMLElement>('[data-blok-database-calendar-manage-calendar]');

      expect(button?.textContent?.trim()).toBe('Manage in Calendar');
      // research/30 B4: the calendar icon only; the "leaves this app" arrow is on the View settings row alone.
      expect(button?.querySelectorAll('svg')).toHaveLength(1);
      expect(button?.nextElementSibling?.hasAttribute('data-blok-database-calendar-prev')).toBe(true);
      button?.click();
      expect(manage).toHaveBeenCalledTimes(1);
    });

    it('has no "Manage in Calendar" without the host lever', () => {
      const { root } = mount();

      expect(root.querySelector('[data-blok-database-calendar-manage-calendar]')).toBeNull();
    });
  });

  describe('adding a row on a day', () => {
    // research/35 §6: "+" opens the new page in the view's open mode.
    it('offers "+" on each day that adds a row on that date and opens it', () => {
      const { root, handlers } = mount();

      day(root, '2026-10-20').querySelector<HTMLElement>('[data-blok-database-calendar-add]')?.click();

      expect(handlers.addRow).toHaveBeenCalledExactlyOnceWith('2026-10-20', true);
    });

    // research/31 §6: only a real double-click made a page dated that day, and opened it.
    const doubleClick = (target: HTMLElement, init: MouseEventInit = {}): void => {
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, ...init }));
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2, ...init }));
      target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2, ...init }));
    };

    it('a single click in a day cell adds nothing', () => {
      const { root, handlers } = mount();

      day(root, '2026-10-20').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      day(root, '2026-10-20').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));

      expect(handlers.addRow).not.toHaveBeenCalled();
      expect(handlers.openRow).not.toHaveBeenCalled();
    });

    it('a double-click in a day cell adds one row on that date and opens it', () => {
      const { root, handlers } = mount();

      doubleClick(day(root, '2026-10-20'));

      expect(handlers.addRow).toHaveBeenCalledExactlyOnceWith('2026-10-20', true);
      expect(handlers.openRow).not.toHaveBeenCalled();
    });

    it('a double-click on the day number adds a row on that date too', () => {
      const { root, handlers } = mount();
      const number = day(root, '2026-10-08').querySelector<HTMLElement>('[data-blok-database-calendar-day-number]');

      if (number === null) throw new Error('no day number');
      doubleClick(number);

      expect(handlers.addRow).toHaveBeenCalledExactlyOnceWith('2026-10-08', true);
    });

    it('with events selected, a single click on an empty day clears the selection and adds nothing', () => {
      const lassoRows = vi.fn();
      const handlers = { ...makeHandlers(), lassoRows };
      const { root } = mount({ handlers });

      day(root, '2026-10-20').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));

      expect(lassoRows).toHaveBeenCalledExactlyOnceWith([]);
      expect(handlers.addRow).not.toHaveBeenCalled();
    });

    it('with events selected, a double-click on an empty day clears the selection and adds a row', () => {
      const lassoRows = vi.fn();
      const handlers = { ...makeHandlers(), lassoRows };
      const { root } = mount({ handlers });

      doubleClick(day(root, '2026-10-20'));

      expect(lassoRows).toHaveBeenCalledWith([]);
      expect(handlers.addRow).toHaveBeenCalledExactlyOnceWith('2026-10-20', true);
    });

    it('a double-click on an event opens it and adds nothing', () => {
      const { root, handlers } = mount();

      doubleClick(events(root, 'r1')[0]);

      expect(handlers.openRow).toHaveBeenCalledWith('r1');
      expect(handlers.addRow).not.toHaveBeenCalled();
    });

    // Notion's double-click on "+" is unmeasured: only its clicks add.
    it('the dblclick event on "+" adds nothing of its own', () => {
      const { root, handlers } = mount();
      const add = day(root, '2026-10-20').querySelector<HTMLElement>('[data-blok-database-calendar-add]');

      if (add === null) throw new Error('no +');
      add.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));

      expect(handlers.addRow).not.toHaveBeenCalled();
    });

    // research/35 §6: Shift and Alt double-clicks act as plain ones.
    it.each([
      ['Shift', { shiftKey: true }],
      ['Alt', { altKey: true }],
    ])('a %s-double-click in a day cell adds one row on that date and opens it', (_name, modifiers) => {
      const { root, handlers } = mount();

      doubleClick(day(root, '2026-10-20'), modifiers);

      expect(handlers.addRow).toHaveBeenCalledExactlyOnceWith('2026-10-20', true);
    });

    // Unmeasured in Notion (Cmd untried, Ctrl not read): kept as before.
    it.each([
      ['Cmd', { metaKey: true }],
      ['Ctrl', { ctrlKey: true }],
    ])('a %s-double-click in a day cell adds nothing', (_name, modifiers) => {
      const { root, handlers } = mount();

      doubleClick(day(root, '2026-10-20'), modifiers);

      expect(handlers.addRow).not.toHaveBeenCalled();
    });

    it('a double-click whose first press closes an open menu only closes it', () => {
      const { root, handlers } = mount();
      const cell = day(root, '2026-10-20');
      const press = (detail: number): void => {
        cell.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
        document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
        cell.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
      };

      vi.spyOn(PopoverRegistry.instance, 'hasOpenPopovers').mockReturnValue(true);
      cell.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
      vi.mocked(PopoverRegistry.instance.hasOpenPopovers).mockReturnValue(false);
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      cell.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      press(2);
      cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));

      expect(handlers.addRow).not.toHaveBeenCalled();

      press(1);
      press(2);
      cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));

      expect(handlers.addRow).toHaveBeenCalledExactlyOnceWith('2026-10-20', true);
    });

    it('read-only: a double-click in a day cell adds nothing', () => {
      const { root, handlers } = mount({ readOnly: true });

      doubleClick(day(root, '2026-10-20'));

      expect(handlers.addRow).not.toHaveBeenCalled();
    });

    it('has no "+" when read-only', () => {
      const { root } = mount({ readOnly: true });

      expect(root.querySelector('[data-blok-database-calendar-add]')).toBeNull();
    });
  });

  describe('keyboard', () => {
    const addOf = (cell: HTMLElement): HTMLElement | null => cell.querySelector<HTMLElement>('[data-blok-database-calendar-add]');
    const tab = (target: Element, shiftKey = false): KeyboardEvent => {
      const press = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });

      target.dispatchEvent(press);

      return press;
    };
    const stopDays = (root: HTMLElement): string[] => days(root).filter((el) => el.tabIndex === 0).map((el) => el.getAttribute('data-day') ?? '');

    // notion-motion.md Round 96 §1 #2 (r96-n-cal-event-tab.raw): Tab from Next Month lands on the first event.
    // Notion has no key path into the days; Blok keeps one day as a Tab stop after the events, so a keyboard can reach them.
    it('makes each event a Tab stop, and today\'s cell and its "+" too', () => {
      const { root } = mount();

      expect(events(root).filter((el) => el.tabIndex === 0).map((el) => el.getAttribute('data-row-id'))).toEqual(['r1', 'r2']);
      expect(stopDays(root)).toEqual(['2026-10-09']);
      expect(addOf(day(root, '2026-10-09'))?.tabIndex).toBe(0);
      expect(root.querySelectorAll('[data-blok-database-calendar-add]:not([tabindex="-1"])')).toHaveLength(1);
      expect(root.querySelector('[data-blok-database-calendar-grid]')?.hasAttribute('data-blok-keyboard-owner')).toBe(true);
    });

    it('a month with no events still has a Tab stop: today', () => {
      const { root } = mount({ rows: [] });

      expect(events(root)).toEqual([]);
      expect(stopDays(root)).toEqual(['2026-10-09']);
    });

    it('without today on screen, the stop is the month\'s first day', () => {
      const { root } = mount({ anchor: '2026-11-05' });

      expect(stopDays(root)).toEqual(['2026-11-01']);
    });

    it('the stop follows a day the redraw was asked to focus', () => {
      const { root } = mount({ focusDay: '2026-10-21' });

      expect(stopDays(root)).toEqual(['2026-10-21']);
    });

    it('Tab walks the events first, then the day stop and its "+"; Shift+Tab walks back', () => {
      const { root } = mount();
      const [r1] = events(root, 'r1');
      const [r2] = events(root, 'r2');
      const today = day(root, '2026-10-09');

      r1.focus();
      expect(tab(r1).defaultPrevented).toBe(true);
      expect(r2).toHaveFocus();
      tab(r2);
      expect(today).toHaveFocus();
      tab(today);
      expect(addOf(today)).toHaveFocus();
      tab(addOf(today) ?? root, true);
      expect(today).toHaveFocus();
      tab(today, true);
      expect(r2).toHaveFocus();
    });

    it('a "+" reached by the keyboard adds a page on its day', () => {
      const { root, handlers } = mount();
      const today = day(root, '2026-10-09');

      today.focus();
      tab(today);
      (document.activeElement as HTMLElement | null)?.click();

      expect(handlers.addRow).toHaveBeenCalledExactlyOnceWith('2026-10-09', true);
    });

    it('gives an event that spans weeks one Tab stop, on its first part', () => {
      const { root } = mount({ rows: [row('r1', 'Long', '2026-09-30/2026-10-06')] });
      const parts = events(root, 'r1');

      expect(parts.length).toBe(2);
      expect(parts.map((el) => el.tabIndex)).toEqual([0, -1]);
    });

    it('keeps one Tab stop per event after a redraw during a drag', () => {
      const { root } = mount();

      layOut(root);
      const handle = events(root, 'r1')[0].querySelector<HTMLElement>('[data-blok-database-calendar-resize="end"]');

      pointer('pointerdown', handle ?? root, 595, 110);
      pointer('pointermove', document, 150, 210);

      expect(events(root, 'r1').map((el) => el.tabIndex)).toEqual([0, -1]);
      expect(events(root, 'r2').map((el) => el.tabIndex)).toEqual([0]);
      key(document, 'Escape');
    });

    it('opens a focused event on Space, like a click', () => {
      const { root, handlers } = mount();

      events(root, 'r1')[0].focus();
      key(document.activeElement ?? root, ' ');

      expect(handlers.openRow).toHaveBeenCalledExactlyOnceWith('r1');
    });

    it('opens a focused event on Enter, like a click', () => {
      const { root, handlers } = mount();

      events(root, 'r1')[0].focus();
      key(document.activeElement ?? root, 'Enter');

      expect(handlers.openRow).toHaveBeenCalledExactlyOnceWith('r1');
    });

    // notion-motion.md Round 97 §1 #3: arrows on a focused event do nothing, and the page does not scroll.
    it.each(['ArrowDown', 'ArrowRight', 'ArrowLeft', 'ArrowUp'])('keeps focus on a focused event on %s', (name) => {
      const { root, handlers } = mount();
      const event = events(root, 'r1')[0];
      const press = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });

      event.focus();
      event.dispatchEvent(press);

      expect(event).toHaveFocus();
      expect(press.defaultPrevented).toBe(true);
      expect(handlers.navigate).not.toHaveBeenCalled();
    });

    // notion-motion.md Round 104 §1 #8 (r104-n-cal-kb-today-*.raw): arrows on Today or Next month move nothing, the page included.
    it.each(['today', 'next', 'prev'])('keeps the page still on arrows over the %s button', (which) => {
      const { root, handlers } = mount();
      const button = root.querySelector<HTMLElement>(`[data-blok-database-calendar-${which}]`);

      if (button === null) throw new Error(`no ${which} button`);
      button.focus();
      for (const name of ['ArrowDown', 'ArrowRight', 'ArrowLeft', 'ArrowUp']) {
        const press = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });

        button.dispatchEvent(press);
        expect(press.defaultPrevented, name).toBe(true);
      }
      expect(button).toHaveFocus();
      expect(handlers.navigate).not.toHaveBeenCalled();
    });

    it('moves between days with the arrow keys', () => {
      const { root } = mount();

      day(root, '2026-10-09').focus();
      key(document.activeElement ?? root, 'ArrowRight');
      expect(document.activeElement?.getAttribute('data-day')).toBe('2026-10-10');
      key(document.activeElement ?? root, 'ArrowDown');
      expect(document.activeElement?.getAttribute('data-day')).toBe('2026-10-17');
      key(document.activeElement ?? root, 'ArrowLeft');
      key(document.activeElement ?? root, 'ArrowUp');
      expect(document.activeElement?.getAttribute('data-day')).toBe('2026-10-09');
    });

    it('moves the day stop and its "+" with the arrow keys', () => {
      const { root } = mount();

      day(root, '2026-10-09').focus();
      key(document.activeElement ?? root, 'ArrowRight');

      expect(stopDays(root)).toEqual(['2026-10-10']);
      expect(addOf(day(root, '2026-10-10'))?.tabIndex).toBe(0);
      expect(addOf(day(root, '2026-10-09'))?.tabIndex).toBe(-1);
    });

    // A mouse click focuses the day it lands on, so that day takes the stop, as the arrow keys do.
    it('moves the day stop and its "+" to a day that gets focus another way', () => {
      const { root } = mount();
      const clicked = day(root, '2026-10-20');

      clicked.focus();

      expect(stopDays(root)).toEqual(['2026-10-20']);
      expect(addOf(clicked)?.tabIndex).toBe(0);
      expect(addOf(day(root, '2026-10-09'))?.tabIndex).toBe(-1);
      expect(tab(clicked).defaultPrevented).toBe(true);
      expect(addOf(clicked)).toHaveFocus();
    });

    it('flips Left and Right in a right-to-left editor', () => {
      const { root } = mount();

      root.setAttribute('dir', 'rtl');
      root.style.direction = 'rtl';
      day(root, '2026-10-09').focus();
      key(document.activeElement ?? root, 'ArrowRight');

      expect(document.activeElement?.getAttribute('data-day')).toBe('2026-10-08');
    });

    it('asks for the next range when an arrow leaves the grid', () => {
      const { root, handlers } = mount();

      day(root, '2026-10-31').focus();
      key(document.activeElement ?? root, 'ArrowRight');

      expect(handlers.navigate).toHaveBeenCalledWith('2026-11-01', '2026-11-01');
    });

    it('opens the first item of the day on Enter', () => {
      const { root, handlers } = mount();

      day(root, '2026-10-13').focus();
      key(document.activeElement ?? root, 'Enter');
      day(root, '2026-10-15').focus();
      key(document.activeElement ?? root, 'Enter');

      expect(handlers.openRow).toHaveBeenCalledTimes(1);
      expect(handlers.openRow).toHaveBeenCalledWith('r2');
    });

    it('focuses a day after a redraw when asked', async () => {
      const { root } = mount({ focusDay: '2026-10-21' });

      await Promise.resolve();

      expect(day(root, '2026-10-21')).toHaveFocus();
    });
  });

  describe('drag', () => {
    /** Sunday 2026-10-04 is column 0 of week row 1 (top 100). */
    it('moves an event to the day it is dropped on', () => {
      const { root, handlers } = mount();

      layOut(root);
      const launch = events(root, 'r1')[0];

      pointer('pointerdown', launch, 550, 110);
      pointer('pointermove', document, 350, 210);
      expect(day(root, '2026-10-14').getAttribute('data-drop')).toBe('');
      pointer('pointerup', document, 350, 210);

      expect(handlers.setDate).toHaveBeenCalledWith('r1', '2026-10-14', '2026-10-14');
      expect(handlers.openRow).not.toHaveBeenCalled();
      expect(day(root, '2026-10-14').hasAttribute('data-drop')).toBe(false);
    });

    // Notion: the day the event is picked up from takes no tint; only a day it moves onto does.
    it('does not tint the day the event is picked up from', () => {
      const { root } = mount();

      layOut(root);
      pointer('pointerdown', events(root, 'r1')[0], 550, 110);
      pointer('pointermove', document, 560, 112);
      expect(root.getAttribute('data-dragging')).toBe('move');
      expect(root.querySelector('[data-drop]')).toBeNull();
      pointer('pointermove', document, 350, 210);
      expect(day(root, '2026-10-14').hasAttribute('data-drop')).toBe(true);
      pointer('pointerup', document, 350, 210);
    });

    it('waits for more than 6px before a move starts', () => {
      const { root } = mount();

      layOut(root);
      pointer('pointerdown', events(root, 'r1')[0], 550, 110);
      pointer('pointermove', document, 556, 110);
      expect(root.hasAttribute('data-dragging')).toBe(false);
      pointer('pointermove', document, 557, 110);
      expect(root.getAttribute('data-dragging')).toBe('move');
      pointer('pointerup', document, 557, 110);
    });

    // Notion shows no day "+" under the pointer right after a drop; it comes back once the pointer moves.
    it('keeps the day "+" hidden after a drop until the pointer moves', () => {
      const { root } = mount({ afterDrop: true });

      expect(root.getAttribute('data-dragging')).toBe('drop');
      root.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
      expect(root.hasAttribute('data-dragging')).toBe(false);
    });

    it('keeps Cmd+Z from the editor while an event is dragged', () => {
      const { root } = mount();

      layOut(root);
      pointer('pointerdown', events(root, 'r1')[0], 550, 110);
      pointer('pointermove', document, 350, 210);
      const undo = new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', metaKey: true, bubbles: true, cancelable: true });

      document.dispatchEvent(undo);
      pointer('pointerup', document, 350, 210);

      expect(undo.defaultPrevented).toBe(true);
    });

    // research/r14-notion-db1-db2.md db-calendar-multiday-event-across-weeks: Notion's day drop sets the start to that day.
    it('keeps the range length and starts it on the drop day, wherever it was grabbed', () => {
      const { root, handlers } = mount();

      layOut(root);
      // Trip is Mon 12 → Wed 14 (row 2). Grab it on Tue 13 and drop on Fri 23.
      pointer('pointerdown', events(root, 'r2')[0], 250, 210);
      pointer('pointermove', document, 550, 310);
      pointer('pointerup', document, 550, 310);

      expect(handlers.setDate).toHaveBeenCalledWith('r2', '2026-10-23/2026-10-25', '2026-10-23');
    });

    // research/r14-notion-db1-db2.md db-calendar-multi-event-drag: every selected event moves, one ghost each,
    // and all land on the pointer day (offsets dropped), in one write.
    it('moves every selected event to the drop day, one ghost each, when a selected event is dragged', () => {
      const setDates = vi.fn();
      const handlers = { ...makeHandlers(), selected: () => ['r1', 'r2'], setDates };
      const { root } = mount({ handlers });

      layOut(root);
      pointer('pointerdown', events(root, 'r1')[0], 550, 110);
      pointer('pointermove', document, 550, 310);

      expect(root.querySelectorAll('[data-blok-database-calendar-ghost]')).toHaveLength(2);
      pointer('pointerup', document, 550, 310);

      expect(setDates).toHaveBeenCalledWith([
        { rowId: 'r1', value: '2026-10-23' },
        { rowId: 'r2', value: '2026-10-23/2026-10-25' },
      ], '2026-10-23');
      expect(handlers.setDate).not.toHaveBeenCalled();
    });

    it('moves only the pressed event when it is not in the selection', () => {
      const setDates = vi.fn();
      const handlers = { ...makeHandlers(), selected: () => ['r2'], setDates };
      const { root } = mount({ handlers });

      layOut(root);
      pointer('pointerdown', events(root, 'r1')[0], 550, 110);
      pointer('pointermove', document, 550, 310);

      expect(root.querySelectorAll('[data-blok-database-calendar-ghost]')).toHaveLength(1);
      pointer('pointerup', document, 550, 310);

      expect(setDates).not.toHaveBeenCalled();
      expect(handlers.setDate).toHaveBeenCalledWith('r1', '2026-10-23', '2026-10-23');
    });

    // research/r14-notion-db1-db2.md db-calendar-event-modifier-duplicate: Alt held, the original stays and a copy lands on the drop day.
    it('copies the event to the drop day when Alt is held at the release', () => {
      const duplicateTo = vi.fn();
      const handlers = { ...makeHandlers(), duplicateTo };
      const { root } = mount({ handlers });
      const alt = (type: string, target: EventTarget, x: number, y: number): void => {
        target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 1, altKey: true }));
      };

      layOut(root);
      alt('pointerdown', events(root, 'r1')[0], 550, 110);
      alt('pointermove', document, 550, 310);
      alt('pointerup', document, 550, 310);

      expect(duplicateTo).toHaveBeenCalledWith('r1', '2026-10-23', '2026-10-23');
      expect(handlers.setDate).not.toHaveBeenCalled();
    });

    it('drags the end edge to span more days', () => {
      const { root, handlers } = mount();

      layOut(root);
      const handle = events(root, 'r1')[0].querySelector<HTMLElement>('[data-blok-database-calendar-resize="end"]');

      expect(handle).not.toBeNull();
      pointer('pointerdown', handle ?? root, 595, 110);
      pointer('pointermove', document, 150, 210);
      pointer('pointerup', document, 150, 210);

      // A resize lands nowhere, but its redraw keeps the day "+" hidden (research/verify/db2.json).
      expect(handlers.setDate).toHaveBeenCalledWith('r1', '2026-10-09/2026-10-12', undefined, true);
    });

    it('stretches the event live while its edge is dragged, with no day tint, and snaps back on Escape', () => {
      const { root } = mount();

      layOut(root);
      const handle = events(root, 'r1')[0].querySelector<HTMLElement>('[data-blok-database-calendar-resize="end"]');

      pointer('pointerdown', handle ?? root, 595, 110);
      pointer('pointermove', document, 150, 210);

      // Fri 9 → Mon 12 crosses the week break: two parts of two days.
      const parts = events(root, 'r1');

      expect(parts.map((el) => el.style.getPropertyValue('--blok-database-calendar-span'))).toEqual(['2', '2']);
      expect(parts[0].hasAttribute('data-continues-after')).toBe(true);
      expect(root.querySelector('[data-drop]')).toBeNull();
      expect(root.getAttribute('data-dragging')).toBe('end');

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(events(root, 'r1').map((el) => el.style.getPropertyValue('--blok-database-calendar-span'))).toEqual(['1']);
    });

    it('a move keeps the event in place and drags a ghost copy that follows the pointer', () => {
      const { root } = mount();

      layOut(root);
      const grid = root.querySelector<HTMLElement>('[data-blok-database-calendar-grid]');

      if (grid !== null) rect(grid, 0, 0, 700, 600);
      const launch = events(root, 'r1')[0];

      rect(launch, 504, 132, 92, 28);
      launch.setAttribute('data-blok-database-row-selected', '');
      pointer('pointerdown', launch, 550, 140);
      pointer('pointermove', document, 357, 213);

      const ghost = root.querySelector<HTMLElement>('[data-blok-database-calendar-ghost]');

      expect(ghost).not.toBeNull();
      expect(ghost?.getAttribute('aria-hidden')).toBe('true');
      expect(ghost?.hasAttribute('data-blok-database-row-selected')).toBe(false);
      expect(ghost?.hasAttribute('data-blok-database-calendar-event')).toBe(false);
      // Unsnapped: the grab point stays under the pointer.
      expect(ghost?.style.left).toBe('311px');
      expect(ghost?.style.top).toBe('205px');
      expect(events(root, 'r1')).toEqual([launch]);
      expect(day(root, '2026-10-14').getAttribute('data-drop')).toBe('');

      pointer('pointerup', document, 357, 213);
      expect(root.querySelector('[data-blok-database-calendar-ghost]')).toBeNull();
    });

    it('drags the start edge earlier', () => {
      const { root, handlers } = mount();

      layOut(root);
      const handle = events(root, 'r1')[0].querySelector<HTMLElement>('[data-blok-database-calendar-resize="start"]');

      pointer('pointerdown', handle ?? root, 505, 110);
      pointer('pointermove', document, 250, 110);
      pointer('pointerup', document, 250, 110);

      expect(handlers.setDate).toHaveBeenCalledWith('r1', '2026-10-06/2026-10-09', undefined, true);
    });

    it('still opens the next clicked event after a drag that ended outside the calendar', async () => {
      const { root, handlers } = mount();

      layOut(root);
      pointer('pointerdown', events(root, 'r1')[0], 550, 110);
      pointer('pointermove', document, 350, 210);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      pointer('pointerup', document, 2000, 2000);
      await new Promise((resolve) => setTimeout(resolve, 0));
      events(root, 'r2')[0].click();

      expect(handlers.openRow).toHaveBeenCalledWith('r2');
    });

    it('has no resize handle on a cut end', () => {
      const { root } = mount({ rows: [row('r1', 'Long', '2026-10-09/2026-10-13')] });
      const [first, second] = events(root, 'r1');

      expect(first.querySelector('[data-blok-database-calendar-resize="end"]')).toBeNull();
      expect(first.querySelector('[data-blok-database-calendar-resize="start"]')).not.toBeNull();
      expect(second.querySelector('[data-blok-database-calendar-resize="start"]')).toBeNull();
    });

    // The selection keys listen on document in the capture phase and stop Escape there.
    it('cancels the drag on Escape before the selection keys take it, and keeps the pick', () => {
      const stopKey = vi.fn((event: Event) => event.stopPropagation());
      const { root, handlers } = mount();

      document.addEventListener('keydown', stopKey, true);
      try {
        layOut(root);
        pointer('pointerdown', events(root, 'r1')[0], 550, 110);
        pointer('pointermove', document, 350, 210);
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

        expect(root.querySelector('[data-blok-database-calendar-ghost]')).toBeNull();
        pointer('pointerup', document, 350, 210);
      } finally {
        document.removeEventListener('keydown', stopKey, true);
      }
      expect(stopKey).not.toHaveBeenCalled();
      expect(handlers.setDate).not.toHaveBeenCalled();
    });

    // shots/notion db-calendar-event-escape.key: no ring, the event keeps its hover fill, no day "+".
    it('shows no ring and no day "+" after Escape, and keeps the hover fill until the next press', () => {
      const { root } = mount();

      layOut(root);
      const launch = events(root, 'r1')[0];

      launch.focus();
      pointer('pointerdown', launch, 550, 110);
      pointer('pointermove', document, 350, 210);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

      expect(launch).toHaveFocus();
      expect(launch.hasAttribute('data-ring-held')).toBe(true);
      expect(launch.hasAttribute('data-tint-held')).toBe(true);
      expect(root.getAttribute('data-dragging')).toBe('drop');
      pointer('pointerup', document, 350, 210);
      pointer('pointerdown', document, 10, 590);
      expect(launch.hasAttribute('data-tint-held')).toBe(false);
    });

    it('gives the focus back to the redrawn event, with no ring, after Escape ends a stretch', () => {
      const { root } = mount();

      layOut(root);
      const launch = events(root, 'r1')[0];

      launch.focus();
      pointer('pointerdown', launch.querySelector('[data-blok-database-calendar-resize="end"]') ?? root, 595, 110);
      pointer('pointermove', document, 150, 210);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

      const redrawn = events(root, 'r1')[0];

      expect(redrawn).toHaveFocus();
      expect(redrawn.hasAttribute('data-ring-held')).toBe(true);
      expect(redrawn.hasAttribute('data-tint-held')).toBe(false);
    });

    // shots/notion db-calendar-multi-event-drag.drag: only the pressed event and its copy are gray.
    it('marks the carried events and their copies apart from the pressed one', () => {
      const handlers = { ...makeHandlers(), selected: () => ['r1', 'r2'], setDates: vi.fn() };
      const { root } = mount({ handlers });

      layOut(root);
      pointer('pointerdown', events(root, 'r1')[0], 550, 110);
      pointer('pointermove', document, 550, 310);

      expect(events(root, 'r1')[0].getAttribute('data-dragging')).toBe('');
      expect(events(root, 'r2')[0].getAttribute('data-dragging')).toBe('carried');
      expect([...root.querySelectorAll('[data-blok-database-calendar-ghost]')].map((el) => el.hasAttribute('data-carried'))).toEqual([false, true]);
      pointer('pointerup', document, 550, 310);
    });

    // shots/notion db-calendar-event-modifier-duplicate.alt: the pickup day is tinted too while Alt is held.
    it('tints the pickup day only while Alt is held', () => {
      const { root } = mount({ handlers: { ...makeHandlers(), duplicateTo: vi.fn() } });
      const move = (altKey: boolean): void => {
        document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 560, clientY: 130, pointerId: 1, altKey }));
      };

      layOut(root);
      pointer('pointerdown', events(root, 'r1')[0], 550, 110);
      move(false);
      expect(day(root, '2026-10-09').hasAttribute('data-drop')).toBe(false);
      move(true);
      expect(day(root, '2026-10-09').hasAttribute('data-drop')).toBe(true);
      move(false);
      expect(day(root, '2026-10-09').hasAttribute('data-drop')).toBe(false);
      pointer('pointerup', document, 560, 130);
    });

    it('writes nothing when dropped on the day it started on, or after Escape', () => {
      const { root, handlers } = mount();

      layOut(root);
      const launch = events(root, 'r1')[0];

      pointer('pointerdown', launch, 550, 110);
      pointer('pointermove', document, 560, 120);
      pointer('pointerup', document, 560, 120);
      pointer('pointerdown', launch, 550, 110);
      pointer('pointermove', document, 350, 210);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      pointer('pointerup', document, 350, 210);

      expect(handlers.setDate).not.toHaveBeenCalled();
    });

    it('does not drag when read-only, and reports a drag as interacting', () => {
      const readOnly = mount({ readOnly: true });

      layOut(readOnly.root);
      expect(readOnly.root.querySelector('[data-blok-database-calendar-resize]')).toBeNull();
      pointer('pointerdown', events(readOnly.root, 'r1')[0], 550, 110);
      pointer('pointermove', document, 350, 210);
      pointer('pointerup', document, 350, 210);
      expect(readOnly.handlers.setDate).not.toHaveBeenCalled();

      const { root, view } = mount();

      layOut(root);
      pointer('pointerdown', events(root, 'r1')[0], 550, 110);
      pointer('pointermove', document, 350, 210);
      expect(view.interacting).toBe(true);
      view.destroy();
      expect(view.interacting).toBe(false);
    });
  });
  describe('"No date" (research/08, findings C04)', () => {
    const panel = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-blok-testid="database-no-date"]');
    const items = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-blok-database-no-date-row]')];
    const openPanel = (view: DatabaseCalendarView): HTMLElement => {
      const anchor = document.createElement('button');

      document.body.appendChild(anchor);
      view.noDateControl()?.open(anchor);

      return anchor;
    };

    // notion-motion.md Round 46 §B "No date (1)": Notion's popover opens 4 under the toolbar button.
    it('opens the panel 4px under the button', () => {
      const { view } = mount();
      const anchor = document.createElement('button');

      document.body.appendChild(anchor);
      anchor.getBoundingClientRect = () => new DOMRect(1100, 275, 80, 24);
      view.noDateControl()?.open(anchor);

      expect(panel()?.closest<HTMLElement>('[data-blok-popover]')?.style.top).toBe('303px');
    });

    it('leaves the month bar to the arrows: the count is a control for the database toolbar', () => {
      const { root, view } = mount();

      expect(root.querySelector('[data-blok-database-calendar-no-date]')).toBeNull();
      expect(view.noDateControl()?.count).toBe(1);
      expect(view.noDateControl()?.label).toBe('tools.database.calendarNoDate');
    });

    it('has no control when every row has a date, or when read-only', () => {
      expect(mount({ rows: [row('r1', 'Launch', '2026-10-09')] }).view.noDateControl()).toBeUndefined();
      expect(mount({ readOnly: true }).view.noDateControl()).toBeUndefined();
    });

    it('opens a popover at the menu width table\'s width with a focused search, the hint and each undated page with "Open"', () => {
      const { view, handlers } = mount();

      openPanel(view);
      const search = panel()?.querySelector<HTMLInputElement>('input');

      expect(panel()?.style.width).toBe(menuWidthPx('db-calendar-no-date'));
      expect(search).toHaveFocus();
      expect(search?.placeholder).toBe('tools.database.noDateSearch');
      expect(panel()?.textContent).toContain('tools.database.calendarNoDateHint');
      expect(items().map((el) => el.querySelector('[data-blok-database-no-date-title]')?.textContent)).toEqual(['Someday']);
      expect(items()[0].querySelector('[data-blok-database-page-icon-placeholder]')).not.toBeNull();
      items()[0].querySelector<HTMLElement>('[data-blok-database-no-date-open]')?.click();
      expect(handlers.openRow).toHaveBeenCalledWith('r3');
      expect(handlers.setDate).not.toHaveBeenCalled();
    });

    it('filters the pages by the search', () => {
      const { view } = mount({ rows: [row('r3', 'Someday', null), row('r4', 'Maybe', null)] });

      openPanel(view);
      const search = panel()?.querySelector<HTMLInputElement>('input');

      if (search === null || search === undefined) throw new Error('no search');
      search.value = 'may';
      search.dispatchEvent(new Event('input'));
      expect(items().map((el) => el.querySelector('[data-blok-database-no-date-title]')?.textContent)).toEqual(['Maybe']);
    });

    it('dates a clicked page today', () => {
      const { view, handlers } = mount();

      openPanel(view);
      items()[0].click();
      expect(handlers.setDate).toHaveBeenCalledWith('r3', '2026-10-09');
      expect(panel()).toBeNull();
    });

    // research/verify/db2.json, db-calendar-no-date-row-place: Notion keeps the popover open while the row drags.
    it('dates a page dragged from the popover onto a day, keeping the popover open until the drop', () => {
      const { root, view, handlers } = mount();

      layOut(root);
      openPanel(view);
      pointer('pointerdown', items()[0], 900, 10);
      pointer('pointermove', document, 350, 210);
      expect(panel()).not.toBeNull();
      expect(day(root, '2026-10-14').getAttribute('data-drop')).toBe('');
      // Notion carries a copy of the row with the pointer.
      expect(root.querySelector('[data-blok-database-calendar-ghost="row"]')?.textContent).toContain('Someday');
      // The copy floats over the open popover, which is in the top layer; the source row stays gray.
      expect(root.querySelector('[data-blok-database-calendar-ghost="row"]')?.hasAttribute('data-blok-top-layer')).toBe(true);
      expect(items()[0].hasAttribute('data-dragging')).toBe(true);
      pointer('pointerup', document, 350, 210);
      expect(root.querySelector('[data-blok-database-calendar-ghost]')).toBeNull();
      expect(panel()).toBeNull();

      // It lands on the day, so the tool picks it, as Notion halos the landed event.
      expect(handlers.setDate).toHaveBeenCalledWith('r3', '2026-10-14', '2026-10-14');
      expect(handlers.openRow).not.toHaveBeenCalled();
    });

    // r8-audit-db db-calendar-no-date-row-place: 60ms after the drop Notion's popover is gone, with no fade.
    it('closes the popover at once when a dragged row lands on a day', () => {
      const { root, view } = mount();
      const closeAtOnce = vi.spyOn(DatabasePanel.prototype, 'closeAtOnce');

      layOut(root);
      openPanel(view);
      pointer('pointerdown', items()[0], 900, 10);
      pointer('pointermove', document, 350, 210);
      pointer('pointerup', document, 350, 210);

      expect(closeAtOnce).toHaveBeenCalledTimes(1);
    });

    // dnd lab db-calendar-no-date-row-place f1: over the popover Notion tints no day, though one lies under it.
    it('tints no day while the pointer is over the popover', () => {
      const { root, view } = mount();

      layOut(root);
      openPanel(view);
      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => panel() });
      try {
        pointer('pointerdown', items()[0], 900, 10);
        pointer('pointermove', document, 350, 210);
        expect(root.querySelector('[data-drop]')).toBeNull();
        pointer('pointerup', document, 350, 210);
      } finally {
        Reflect.deleteProperty(document, 'elementFromPoint');
      }
    });

    // dnd lab db-calendar-no-date-row-place f2: Notion's drop day keeps its tint a moment after the drop, fading out.
    it('fades the drop day tint out after the drop', () => {
      vi.useFakeTimers();
      try {
        const { root, view } = mount();

        layOut(root);
        openPanel(view);
        pointer('pointerdown', items()[0], 900, 10);
        pointer('pointermove', document, 350, 210);
        pointer('pointerup', document, 350, 210);
        const fade = document.querySelector<HTMLElement>('[data-blok-database-calendar-drop-fade]');

        expect(fade).not.toBeNull();
        // Full tint until the redrawn grid has painted (two frames), then the 200ms fade.
        expect(fade?.style.opacity).not.toBe('0');
        vi.advanceTimersByTime(40);
        expect(fade?.style.opacity).toBe('0');
        vi.advanceTimersByTime(200);
        expect(document.querySelector('[data-blok-database-calendar-drop-fade]')).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
