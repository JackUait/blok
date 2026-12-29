import type { I18n } from '../../../types';
import type { DatabaseViewRenderer } from './database-view-renderer';
import { fileChipIcon, rowPageGlyph, showsPageIcon, shrinkRelationGlyphs } from './page-icon';
import type { DatabaseRow, DatabaseViewConfig, PropertyDefinition } from './types';
import { renderCellValue } from './cells';
import { rowCellContext } from './reminders';
import type { CellContext } from './cells';
import { readPropertyValue } from './property-values';
import { resolveLocale, toLocalDate } from './cells/date-format';
import {
  addDays,
  calendarWeeks,
  eventSpan,
  isWeekend,
  layoutWeek,
  moveDateValue,
  resizeDateValue,
  shiftAnchor,
  visibleDays,
} from './calendar-dates';
import type { PlacedEvent } from './calendar-dates';
import { resolveCalendarRange, resolveShowWeekends, resolveViewProperties, resolveWrapCells } from './view-settings';
import { isHistoryKey } from './database-keyboard';
import { syncCommentBadge } from './database-comment-badge';
import type { CommentBadges } from './database-comment-badge';
import { getElementDirection } from '../../components/utils/direction';
import { IconChevronLeft20, IconChevronRight20, IconPlus20, IconCalendar16 } from '../../components/icons';
import { PopoverRegistry } from '../../components/utils/popover/popover-registry';
import { openNoDatePanel } from './database-no-date';
import { openDayPages } from './database-calendar-day';
import type { NoDateControl } from './database-no-date';
import type { DatabasePanel } from './database-panel';
import { prefersReducedMotion } from '../../components/utils/reduced-motion';
import { promoteToTopLayer } from '../../components/utils/top-layer';
import { hideRingUntilBlur, holdTintUntilPress } from './rest-after-drop';

export interface CalendarHandlers {
  openRow: (rowId: string) => void;
  /** Adds a row dated `day` (`YYYY-MM-DD`), and opens it when `open` is set. */
  addRow: (day: string, open?: boolean) => void;
  /**
   * The row's new date value, as a stored string. `landedOn` is the day a moved event was dropped on.
   * `dropped` marks a value a drag set (a resize lands on no day), so the redraw hides the day "+".
   */
  setDate: (rowId: string, value: string, landedOn?: string, dropped?: boolean) => void;
  /** Show the range around `anchor`, then focus `focusDay` when given. */
  navigate: (anchor: string, focusDay?: string) => void;
  /** Shift-click: select the event without opening it. Absent when read-only. */
  pickRow?: (rowId: string) => void;
  /** A margin lasso across the grid: these events become the selection. Absent when read-only. */
  lassoRows?: (rowIds: string[]) => void;
  /** The selected rows, so a drag of one selected event carries the others. */
  selected?: () => string[];
  /** Several selected events moved to `landedOn`: one write, and they stay selected. */
  setDates?: (writes: Array<{ rowId: string; value: string }>, landedOn: string) => void;
  /** An Alt drag: a copy of the event lands on `landedOn` with `value`; the event stays. */
  duplicateTo?: (rowId: string, value: string, landedOn: string) => void;
}

export interface DatabaseCalendarViewOptions {
  readOnly: boolean;
  i18n: Pick<I18n, 't'> & Partial<Pick<I18n, 'getLocale'>>;
  view: DatabaseViewConfig;
  /** Localized schema. */
  schema: PropertyDefinition[];
  /** Rows after the view's filters and sorts. */
  rows: DatabaseRow[];
  titlePropertyId: string;
  /** The date property that places rows, or undefined when the database has none. */
  datePropertyId: string | undefined;
  /** Any day inside the range to show. */
  anchor: string;
  today: string;
  /** 0 = Sunday … 6 = Saturday. */
  weekStart: number;
  handlers?: CalendarHandlers;
  /** Days too narrow for names: a dot marks a day with pages, and a press on the day lists them. */
  compact?: boolean;
  locale?: string;
  /** What cells need from the host: relation titles, computed result types. */
  cellContext?: Partial<CellContext>;
  /** A day to focus once drawn: keyboard navigation that crossed into a new range. */
  focusDay?: string;
  /** Drawn right after a drop: the day "+" stays hidden until the pointer moves, as in Notion. */
  afterDrop?: boolean;
  /** The anchor shown before this draw. Days in both months start at their old ink and fade to the new one. */
  inkFrom?: string;
  commentBadges?: CommentBadges;
  /** The host's "Manage in Calendar" (`config.calendar`), a toolbar button. Read-only keeps it. */
  manageInCalendar?: { label: string; onClick: () => void };
}

const DRAG_THRESHOLD = 6;

/** Matches the `transition: opacity` on `[data-blok-database-calendar-drop-fade]` in database.css. */
const DROP_DAY_FADE_MS = 200;

/** `place`: a row dragged out of the "No date" list. */
type DragMode = 'move' | 'start' | 'end' | 'place';

interface DragState {
  rowId: string;
  mode: DragMode;
  /** The day under the pointer at press, so a moved range keeps it under the pointer. */
  grabDay: string;
  startX: number;
  startY: number;
  active: boolean;
  overDay: string | null;
  /** The press point inside the event, so the ghost keeps it under the pointer. */
  grabOffset: { x: number; y: number };
  ghost: HTMLElement | null;
  /** Other selected events a move carries, each ghost kept at its place from the pressed one (db-calendar-multi-event-drag). */
  carried: Array<{ rowId: string; ghost: HTMLElement | null; dx: number; dy: number }>;
}

/**
 * Notion's calendar layout (research/03 §6): a month or a week of days, each
 * row's date placing an event card, multi-day events drawn as bars across a
 * week row.
 */
export class DatabaseCalendarView implements DatabaseViewRenderer {
  private readonly options: DatabaseCalendarViewOptions;
  private root: HTMLElement | null = null;
  private drag: DragState | null = null;
  /** A resize in progress: the row's would-be date, drawn live. */
  private preview: { rowId: string; value: string } | null = null;
  private noDatePanel: DatabasePanel | null = null;
  private dayPanel: DatabasePanel | null = null;
  /** A drag box started on empty grid space (research/23 §2c). */
  private box: { startX: number; startY: number; el: HTMLElement | null; picked: string | null } | null = null;
  private suppressClick = false;
  /** The press found a menu open: its click only closes the menu. */
  private pressClosedMenu = false;
  private gestureClosedMenu = false;
  /** Days in grid order, for arrow keys. */
  private shownDays: string[] = [];
  private columns = 7;
  /** The one day cell in the Tab order. */
  private stopDay: string | undefined;

  /** Each day the last month drew, and whether it was inside that month. */
  private readonly inkBefore = new Map<string, boolean>();

  constructor(options: DatabaseCalendarViewOptions) {
    this.options = options;
    const from = options.inkFrom;

    if (from !== undefined && this.range === 'month') {
      for (const dayIso of calendarWeeks({ anchor: from, range: 'month', weekStart: options.weekStart }).flat()) {
        this.inkBefore.set(dayIso, dayIso.startsWith(from.slice(0, 7)));
      }
    }
  }

  get interacting(): boolean {
    return this.drag?.active === true;
  }

  private t(key: string, vars?: Record<string, string>): string {
    return this.options.i18n.t(key, vars);
  }

  private get range(): 'month' | 'week' {
    return resolveCalendarRange(this.options.view);
  }

  private get canEdit(): boolean {
    return !this.options.readOnly && this.options.handlers !== undefined;
  }

  createView(): HTMLDivElement {
    const root = document.createElement('div');

    root.setAttribute('data-blok-database-calendar', '');
    root.setAttribute('data-range', this.range);
    root.toggleAttribute('data-compact', this.options.compact === true);
    root.setAttribute('role', 'region');
    root.setAttribute('aria-label', this.t('tools.database.calendarLabel'));
    root.style.setProperty('--blok-database-calendar-event-lines', String(this.visibleProperties().length));
    // notion-motion.md Round 25 §5: "Wrap page titles" makes every card two lines tall.
    root.toggleAttribute('data-wrap-titles', resolveWrapCells(this.options.view));
    this.root = root;

    root.appendChild(this.createToolbar());

    if (this.options.datePropertyId === undefined) {
      const empty = document.createElement('div');

      empty.setAttribute('data-blok-database-calendar-empty', '');
      empty.textContent = this.t('tools.database.calendarNoDateProperty');
      root.appendChild(empty);

      return root;
    }

    root.appendChild(this.createGrid());
    root.addEventListener('click', this.onClick);
    root.addEventListener('dblclick', this.onDoubleClick);
    root.addEventListener('keydown', this.onKeyDown);
    root.addEventListener('pointerdown', this.onPointerDown);
    if (this.options.afterDrop === true) {
      this.hidePlusUntilMove(root);
    }

    if (root.querySelector('[data-ink-from]') !== null) {
      // The tool attaches the view after createView returns. Reading the style
      // there commits the old ink, so dropping the stamp runs the transition.
      queueMicrotask(() => {
        const cells = [...root.querySelectorAll<HTMLElement>('[data-ink-from]')];

        cells.forEach((cell) => {
          const number = cell.querySelector('[data-blok-database-calendar-day-number]');

          if (number !== null && root.isConnected) {
            getComputedStyle(number).getPropertyValue('color');
          }
        });
        cells.forEach((cell) => cell.removeAttribute('data-ink-from'));
      });
    }

    if (this.options.focusDay !== undefined) {
      const focusDay = this.options.focusDay;

      // The tool attaches the view after createView returns.
      queueMicrotask(() => this.dayCell(focusDay)?.focus());
    }

    return root;
  }

  private createToolbar(): HTMLElement {
    const bar = document.createElement('div');

    bar.setAttribute('data-blok-database-calendar-toolbar', '');

    const title = document.createElement('div');

    title.setAttribute('data-blok-database-calendar-title', '');
    title.setAttribute('aria-live', 'polite');
    title.textContent = new Intl.DateTimeFormat(resolveLocale(this.options.locale), { month: 'long', year: 'numeric' })
      .format(toLocalDate(this.firstDayOfRange()));

    const nav = document.createElement('div');

    nav.setAttribute('data-blok-database-calendar-nav', '');
    const week = this.range === 'week';
    const button = (attr: string, label: string, icon?: string): HTMLButtonElement => {
      const el = document.createElement('button');

      el.type = 'button';
      el.setAttribute(attr, '');
      if (icon === undefined) {
        el.textContent = label;
      } else {
        el.setAttribute('aria-label', label);
        el.innerHTML = icon;
      }
      nav.appendChild(el);

      return el;
    };

    const calendar = this.options.manageInCalendar;

    if (calendar !== undefined) {
      const manage = document.createElement('button');

      manage.type = 'button';
      manage.setAttribute('data-blok-database-calendar-manage-calendar', '');
      manage.innerHTML = IconCalendar16;
      manage.append(calendar.label);
      // Its own listener: the root's click handling needs handlers, and read-only has none.
      manage.addEventListener('click', () => calendar.onClick());
      nav.appendChild(manage);
    }
    button(
      'data-blok-database-calendar-prev',
      this.t(week ? 'tools.database.calendarPreviousWeek' : 'tools.database.calendarPreviousMonth'),
      IconChevronLeft20
    );
    button('data-blok-database-calendar-today', this.t('tools.database.calendarToday'));
    button(
      'data-blok-database-calendar-next',
      this.t(week ? 'tools.database.calendarNextWeek' : 'tools.database.calendarNextMonth'),
      IconChevronRight20
    );
    bar.append(title, nav);

    return bar;
  }

  /** Rows the date property leaves off the grid (research/08: Notion's "No date (N)"). */
  private undatedRows(): DatabaseRow[] {
    const dateId = this.options.datePropertyId;

    return dateId === undefined ? [] : this.options.rows.filter((row) => eventSpan(row.properties[dateId]) === null);
  }

  /** The database toolbar's "No date (N)" (findings C04). Undefined when nothing lacks a date, or read-only. */
  noDateControl(): NoDateControl | undefined {
    const rows = this.undatedRows();
    const handlers = this.options.handlers;

    if (rows.length === 0 || !this.canEdit || handlers === undefined) {
      return undefined;
    }

    return {
      count: rows.length,
      label: this.t('tools.database.calendarNoDate', { count: String(rows.length) }),
      icon: IconCalendar16,
      open: (anchor) => {
        this.noDatePanel = openNoDatePanel({
          anchor,
          i18n: this.options.i18n,
          rows,
          titlePropertyId: this.options.titlePropertyId,
          hint: this.t('tools.database.calendarNoDateHint'),
          rowHasBody: (rowId) => this.options.cellContext?.rowHasBody?.(rowId) === true,
          // Unmeasured in Notion: a click dates the page today.
          pick: (rowId) => handlers.setDate(rowId, this.options.today),
          open: (rowId) => handlers.openRow(rowId),
          press: (rowId, event) => {
            this.drag = { rowId, mode: 'place', grabDay: '', startX: event.clientX, startY: event.clientY, active: false, overDay: null, grabOffset: { x: 0, y: 0 }, ghost: null, carried: [] };
            this.listenForDrag();
          },
        });
      },
    };
  }

  /** In week range the title names the week's month by its first shown day. */
  private firstDayOfRange(): string {
    return this.range === 'week'
      ? calendarWeeks({ anchor: this.options.anchor, range: 'week', weekStart: this.options.weekStart })[0][0]
      : this.options.anchor;
  }

  private createGrid(): HTMLElement {
    const showWeekends = resolveShowWeekends(this.options.view);
    const weeks = calendarWeeks({ anchor: this.options.anchor, range: this.range, weekStart: this.options.weekStart })
      .map((week) => visibleDays(week, showWeekends));
    const month = this.options.anchor.slice(0, 7);
    const grid = document.createElement('div');

    this.columns = weeks[0]?.length ?? 7;
    this.shownDays = weeks.flat();
    grid.setAttribute('data-blok-database-calendar-grid', '');
    grid.setAttribute('role', 'grid');
    grid.setAttribute('data-blok-keyboard-owner', '');
    // Core leaves Shift-click inside to pickRow and hands a margin lasso to onLasso.
    grid.setAttribute('data-blok-selection-owner', '');
    grid.addEventListener('blok-lasso', this.onLasso);
    grid.setAttribute('aria-label', this.t('tools.database.calendarLabel'));
    if (this.options.readOnly) {
      grid.setAttribute('aria-readonly', 'true');
    }
    grid.style.setProperty('--blok-database-calendar-columns', String(this.columns));

    const header = document.createElement('div');
    const weekday = new Intl.DateTimeFormat(resolveLocale(this.options.locale), { weekday: 'short' });

    header.setAttribute('data-blok-database-calendar-weekdays', '');
    header.setAttribute('role', 'row');
    for (const dayIso of weeks[0] ?? []) {
      const cell = document.createElement('div');

      cell.setAttribute('role', 'columnheader');
      cell.textContent = weekday.format(toLocalDate(dayIso));
      header.appendChild(cell);
    }
    grid.appendChild(header);

    const focusDay = this.options.focusDay;

    this.stopDay = [focusDay, this.options.today].find((d) => d !== undefined && this.shownDays.includes(d))
      ?? this.shownDays.find((d) => d.startsWith(month)) ?? this.shownDays[0];
    for (const week of weeks) {
      grid.appendChild(this.createWeek(week, month));
    }
    setEventTabStops(grid);
    grid.addEventListener('keydown', this.onGridTab);
    grid.addEventListener('focusin', this.onGridEnter);
    grid.addEventListener('focusin', this.onDayFocus);
    watchTab();

    return grid;
  }

  private createWeek(week: string[], month: string): HTMLElement {
    const rowEl = document.createElement('div');
    const compact = this.options.compact === true;
    const placed = compact ? [] : layoutWeek(week, this.events());
    const lanes = placed.reduce((max, p) => Math.max(max, p.lane + 1), 0);
    const dayNumber = new Intl.DateTimeFormat(resolveLocale(this.options.locale), { day: 'numeric' });
    const firstOfMonth = new Intl.DateTimeFormat(resolveLocale(this.options.locale), { month: 'short', day: 'numeric' });

    rowEl.setAttribute('data-blok-database-calendar-week', '');
    rowEl.setAttribute('role', 'row');
    rowEl.style.setProperty('--blok-database-calendar-lanes', String(lanes));

    week.forEach((dayIso, col) => {
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-database-calendar-day', '');
      cell.setAttribute('data-day', dayIso);
      cell.setAttribute('role', 'gridcell');
      // notion-motion.md Round 96 §1 #2, Round 97 §1 #3: Notion has no key path into the days.
      // Blok keeps one day in the Tab order, after the events (onGridTab), so a keyboard can reach them.
      cell.tabIndex = dayIso === this.stopDay ? 0 : -1;
      if (dayIso === this.options.today) {
        cell.setAttribute('data-today', '');
        cell.setAttribute('aria-current', 'date');
      }
      if (this.range === 'month' && !dayIso.startsWith(month)) {
        cell.setAttribute('data-outside', '');
      }
      const before = this.inkBefore.get(dayIso);

      if (before !== undefined && before !== dayIso.startsWith(month) && dayIso !== this.options.today) {
        cell.setAttribute('data-ink-from', before ? 'inside' : 'outside');
      }
      if (isWeekend(dayIso)) {
        cell.setAttribute('data-weekend', '');
      }

      const number = document.createElement('div');

      number.setAttribute('data-blok-database-calendar-day-number', '');
      // notion-motion.md Round 86 §1 #5 (r86-n-cal-labels.raw): Notion's "Nov 1 " ends in a space, so its ink sits 4px off the edge.
      // Today's pill is unmeasured on a 1st and keeps the bare label.
      number.textContent = dayIso.endsWith('-01') ? `${firstOfMonth.format(toLocalDate(dayIso))}${dayIso === this.options.today ? '' : ' '}` : dayNumber.format(toLocalDate(dayIso));
      if (dayIso.endsWith('-01')) {
        number.setAttribute('data-month-start', '');
      }
      cell.appendChild(number);

      if (compact) {
        this.markDay(cell, dayIso);
      }

      if (this.canEdit && !compact) {
        const add = document.createElement('button');

        add.type = 'button';
        add.tabIndex = dayIso === this.stopDay ? 0 : -1;
        add.setAttribute('data-blok-database-calendar-add', '');
        add.setAttribute('aria-label', this.t('tools.database.calendarNewOnDay'));
        add.innerHTML = IconPlus20;
        cell.appendChild(add);
      }

      for (const event of placed.filter((p) => p.startCol === col)) {
        cell.appendChild(this.createEvent(event));
      }
      rowEl.appendChild(cell);
    });

    return rowEl;
  }

  private titleOf(row: DatabaseRow): string {
    const title = row.properties[this.options.titlePropertyId];

    return typeof title === 'string' && title !== '' ? title : this.t('tools.database.cardTitlePlaceholder');
  }

  private rowsOfDay(dayIso: string): DatabaseRow[] {
    return this.rowsOn(dayIso).flatMap((id) => this.options.rows.filter((row) => row.id === id));
  }

  private markDay(cell: HTMLElement, dayIso: string): void {
    const rows = this.rowsOfDay(dayIso);

    if (rows.length === 0) return;
    const dot = document.createElement('span');

    dot.setAttribute('data-blok-database-calendar-dot', '');
    dot.setAttribute('role', 'img');
    dot.setAttribute('aria-label', rows.length === 1
      ? this.titleOf(rows[0])
      : this.t('tools.database.chartDrilldownCount', { count: String(rows.length) }));
    cell.appendChild(dot);
  }

  private openDay(dayIso: string): void {
    const anchor = this.dayCell(dayIso);
    const handlers = this.options.handlers;

    if (anchor === null || handlers === undefined) return;
    this.dayPanel?.close();
    this.dayPanel = openDayPages({
      anchor,
      i18n: this.options.i18n,
      day: dayIso,
      locale: resolveLocale(this.options.locale),
      rowsOn: (day) => this.rowsOfDay(day),
      titleOf: (row) => this.titleOf(row),
      rowHasBody: (rowId) => this.options.cellContext?.rowHasBody?.(rowId) === true,
      open: (rowId) => handlers.openRow(rowId),
      ...(this.canEdit ? { add: (day: string) => handlers.addRow(day, true) } : {}),
    });
  }

  private events(): Array<{ id: string; start: string; end: string }> {
    const dateId = this.options.datePropertyId;

    if (dateId === undefined) {
      return [];
    }

    return this.options.rows.flatMap((row) => {
      const span = eventSpan(this.preview?.rowId === row.id ? this.preview.value : row.properties[dateId]);

      return span === null ? [] : [{ id: row.id, ...span }];
    });
  }

  private createEvent(placed: PlacedEvent): HTMLElement {
    const row = this.options.rows.find((r) => r.id === placed.id);
    const el = document.createElement('div');
    const title = row?.properties[this.options.titlePropertyId];

    el.setAttribute('data-blok-database-calendar-event', '');
    el.setAttribute('data-row-id', placed.id);
    el.setAttribute('role', 'button');
    el.tabIndex = -1;
    el.style.setProperty('--blok-database-calendar-span', String(placed.endCol - placed.startCol + 1));
    el.style.setProperty('--blok-database-calendar-lane', String(placed.lane));
    if (placed.continuesBefore) {
      el.setAttribute('data-continues-before', '');
    }
    if (placed.continuesAfter) {
      el.setAttribute('data-continues-after', '');
    }

    if (this.canEdit && !placed.continuesBefore) {
      el.appendChild(this.createHandle('start'));
    }

    const titleEl = document.createElement('span');

    titleEl.setAttribute('data-blok-database-calendar-event-title', '');
    titleEl.textContent = typeof title === 'string' ? title : '';
    if (titleEl.textContent === '') {
      titleEl.setAttribute('data-placeholder', this.t('tools.database.cardTitlePlaceholder'));
    }
    const icon = row !== undefined && showsPageIcon(this.options.view)
      ? rowPageGlyph(row, this.options.cellContext?.rowHasBody?.(row.id) === true, false, true)
      : null;

    if (icon !== null) {
      el.appendChild(icon);
    }
    el.appendChild(titleEl);
    // Day cells are gridcells: refreshCommentBadges gives them tabIndex -1 too.
    if (this.options.commentBadges !== undefined) {
      syncCommentBadge(titleEl, placed.id, this.options.commentBadges, this.options.i18n, { tabIndex: -1 });
    }

    for (const property of this.visibleProperties()) {
      const cell = renderCellValue(property, row === undefined ? undefined : readPropertyValue(row, property), {
        ...this.options.cellContext,
        i18n: this.options.i18n,
        readOnly: true,
        locale: this.options.locale,
        shortUrls: true,
        ...rowCellContext(row, property.id),
      });

      cell.querySelectorAll('[data-blok-database-file-chip]').forEach((chip) => chip.prepend(fileChipIcon()));
      shrinkRelationGlyphs(cell);
      // notion-spec-2 §21.9: a card's checkbox has the property name beside it, as on the board.
      if (property.type === 'checkbox' && !cell.hasAttribute('data-empty')) {
        const name = document.createElement('span');

        name.setAttribute('data-blok-database-checkbox-name', '');
        name.setAttribute('aria-hidden', 'true');
        name.textContent = property.name;
        cell.appendChild(name);
      }
      if (!cell.hasAttribute('data-empty')) {
        const item = document.createElement('span');

        item.setAttribute('data-blok-database-calendar-event-property', '');
        item.setAttribute('data-property-id', property.id);
        item.appendChild(cell);
        el.appendChild(item);
      }
    }

    if (this.canEdit && !placed.continuesAfter) {
      el.appendChild(this.createHandle('end'));
    }

    return el;
  }

  private visibleProperties(): PropertyDefinition[] {
    return resolveViewProperties(this.options.view, this.options.schema)
      .filter((p) => p.visible && p.id !== this.options.titlePropertyId)
      .flatMap((p) => this.options.schema.filter((property) => property.id === p.id));
  }

  private createHandle(edge: 'start' | 'end'): HTMLElement {
    const handle = document.createElement('span');

    handle.setAttribute('data-blok-database-calendar-resize', edge);
    handle.setAttribute('aria-hidden', 'true');

    return handle;
  }

  private dayCell(dayIso: string): HTMLElement | null {
    return [...(this.root?.querySelectorAll<HTMLElement>('[data-blok-database-calendar-day]') ?? [])]
      .find((cell) => cell.getAttribute('data-day') === dayIso) ?? null;
  }

  /** The row ids covering a day, in lane order. */
  private rowsOn(dayIso: string): string[] {
    return layoutWeek([dayIso], this.events()).map((placed) => placed.id);
  }

  private readonly onClick = (event: MouseEvent): void => {
    // A double-click whose first press closed a menu adds nothing either.
    this.gestureClosedMenu = (event.detail > 1 && this.gestureClosedMenu) || this.pressClosedMenu;
    if (this.suppressClick) {
      this.suppressClick = false;

      return;
    }

    const target = event.target instanceof Element ? event.target : null;
    const handlers = this.options.handlers;

    if (target === null || handlers === undefined) {
      return;
    }

    const step = target.closest('[data-blok-database-calendar-prev]') !== null ? -1 : 1;

    if (target.closest('[data-blok-database-calendar-prev], [data-blok-database-calendar-next]') !== null) {
      handlers.navigate(shiftAnchor(this.options.anchor, this.range, step));

      return;
    }

    if (target.closest('[data-blok-database-calendar-today]') !== null) {
      handlers.navigate(this.options.today);

      return;
    }

    const pressedDay = this.options.compact === true
      ? target.closest('[data-blok-database-calendar-day]')?.getAttribute('data-day') ?? null
      : null;

    if (pressedDay !== null) {
      this.openDay(pressedDay);

      return;
    }

    const add = target.closest('[data-blok-database-calendar-add]');
    const addDay = add?.closest('[data-blok-database-calendar-day]')?.getAttribute('data-day');

    if (addDay !== null && addDay !== undefined && this.canEdit) {
      handlers.addRow(addDay, true);

      return;
    }

    const rowId = target.closest('[data-blok-database-calendar-event]')?.getAttribute('data-row-id');

    if (rowId === null || rowId === undefined) {
      this.clearOnPlainClick(target, event);

      return;
    }
    // research/22 §1: Shift selects without opening; Cmd/Ctrl-click does nothing.
    if (event.shiftKey) {
      handlers.pickRow?.(rowId);

      return;
    }
    if (event.metaKey || event.ctrlKey) {
      return;
    }
    handlers.openRow(rowId);
  };

  /** The day an editable click on a day's empty space lands on. Shift and Alt count only where `shiftAlt` allows them. */
  private emptyDayAt(target: Element, event: MouseEvent, shiftAlt = false): string | null {
    const dayIso = target.closest('[data-blok-database-calendar-day]')?.getAttribute('data-day');

    if (dayIso === null || dayIso === undefined || !this.canEdit || this.gestureClosedMenu || event.metaKey || event.ctrlKey
      || (!shiftAlt && (event.shiftKey || event.altKey))
      || target.closest('[data-blok-database-calendar-event], button, a, input, [role="button"]') !== null) {
      return null;
    }

    return dayIso;
  }

  /** research/31 §6: a single click on a day's empty space only clears the selection. */
  private clearOnPlainClick(target: Element, event: MouseEvent): void {
    if (this.emptyDayAt(target, event) !== null) {
      this.options.handlers?.lassoRows?.([]);
    }
  }

  /** research/31 §6: only a double-click on a day (its number too) adds a page on that day and opens it; research/35 §6: Shift or Alt too. */
  private readonly onDoubleClick = (event: MouseEvent): void => {
    const dayIso = event.target instanceof Element && this.options.compact !== true ? this.emptyDayAt(event.target, event, true) : null;

    if (dayIso !== null) {
      this.options.handlers?.addRow(dayIso, true);
    }
  };

  /** research/22 §1: a lasso from the page margin picks every event it touches. */
  private readonly onLasso = (event: Event): void => {
    const lassoRows = this.options.handlers?.lassoRows;

    if (!(event instanceof CustomEvent) || lassoRows === undefined) {
      return;
    }
    const detail: unknown = event.detail;
    const band = typeof detail === 'object' && detail !== null && 'rect' in detail ? detail.rect : null;

    if (isBand(band)) {
      event.preventDefault();
    }
    lassoRows(isBand(band) ? this.eventsIn(band) : []);
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    const target = event.target instanceof HTMLElement ? event.target : null;

    const onEvent = target?.matches('[data-blok-database-calendar-event]') === true;

    if (onEvent && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      target?.click();

      return;
    }

    // notion-motion.md Round 97 §1 #3: arrows on a focused event do nothing, and the page does not scroll.
    // Round 104 §1 #8: the same on the month buttons (read on Today and Next month).
    if (onEvent || target?.closest('[data-blok-database-calendar-nav]') != null) {
      if (event.key.startsWith('Arrow')) event.preventDefault();

      return;
    }

    const dayIso = target?.hasAttribute('data-blok-database-calendar-day') === true ? target.getAttribute('data-day') : null;

    if (dayIso === null || dayIso === undefined) {
      return;
    }

    if (event.key === 'Enter') {
      const first = this.rowsOn(dayIso)[0];

      event.preventDefault();
      if (this.options.compact === true) {
        this.openDay(dayIso);

        return;
      }
      if (first !== undefined) {
        this.options.handlers?.openRow(first);
      }

      return;
    }

    const next = this.arrowTarget(dayIso, event.key);

    if (next === null) {
      return;
    }
    event.preventDefault();

    const cell = this.dayCell(next);

    if (cell === null) {
      this.options.handlers?.navigate(next, next);

      return;
    }

    this.moveStop(cell);
    cell.focus();
  };

  private moveStop(cell: HTMLElement): void {
    this.stopDay = cell.getAttribute('data-day') ?? undefined;
    this.root?.querySelectorAll<HTMLElement>('[data-blok-database-calendar-day], [data-blok-database-calendar-add]').forEach((el) => {
      el.setAttribute('tabindex', el === cell || el.parentElement === cell ? '0' : '-1');
    });
  }

  /** Every event, then the day stop and its "+". The day sits among the events in the DOM, so Tab is steered. */
  private tabOrder(grid: HTMLElement): HTMLElement[] {
    const stops = gridTabbables(grid);
    const day = stops.filter((el) => el.matches('[data-blok-database-calendar-day], [data-blok-database-calendar-add]'));

    return [...stops.filter((el) => !day.includes(el)), ...day];
  }

  /** Steps through tabOrder. The two ends stay native, so Tab enters and leaves the grid as usual. */
  private readonly onGridTab = (event: KeyboardEvent): void => {
    const grid = event.currentTarget;
    const target = event.target;

    if (event.key !== 'Tab' || event.metaKey || event.ctrlKey || event.altKey || !(grid instanceof HTMLElement) || !(target instanceof HTMLElement)) {
      return;
    }
    const order = this.tabOrder(grid);
    const index = order.indexOf(target);

    if (index === -1) {
      return;
    }
    const next = order[index + (event.shiftKey ? -1 : 1)];

    if (next !== undefined) {
      event.preventDefault();
      next.focus();

      return;
    }
    // From the DOM's first or last stop, the browser's own Tab leaves the grid.
    const stops = gridTabbables(grid);

    (event.shiftKey ? stops[0] : stops.at(-1))?.focus();
  };

  /** A day that gets focus any way, a mouse click too, takes the stop, as the arrow keys do. */
  private readonly onDayFocus = (event: FocusEvent): void => {
    if (event.target instanceof HTMLElement && event.target.matches('[data-blok-database-calendar-day]')) {
      this.moveStop(event.target);
    }
  };

  /** Tab into the grid lands on the first event, Shift+Tab into it on the last stop, whatever the DOM puts first. */
  private readonly onGridEnter = (event: FocusEvent): void => {
    const grid = event.currentTarget;
    const from = event.relatedTarget;
    const target = event.target;

    // Coming back from the browser's own controls, focus has no relatedTarget.
    if (!tabState.tabbing || !(grid instanceof HTMLElement) || !(target instanceof HTMLElement) || (from instanceof Node && grid.contains(from))) {
      return;
    }
    const stops = gridTabbables(grid);
    const order = this.tabOrder(grid);
    const fromAfter = tabState.back;
    const want = fromAfter ? order.at(-1) : order[0];

    if (target === (fromAfter ? stops.at(-1) : stops[0]) && want !== undefined && want !== target) {
      want.focus();
    }
  };

  /** The day an arrow key goes to. Off the grid, the same step in calendar days. */
  private arrowTarget(dayIso: string, key: string): string | null {
    const rtl = getElementDirection(this.root) === 'rtl';
    const index = this.shownDays.indexOf(dayIso);
    const offsets: Record<string, number> = {
      ArrowLeft: rtl ? 1 : -1,
      ArrowRight: rtl ? -1 : 1,
      ArrowUp: -this.columns,
      ArrowDown: this.columns,
    };
    const offset = offsets[key];

    if (offset === undefined) {
      return null;
    }

    const shown = this.shownDays[index + offset];

    if (shown !== undefined) {
      return shown;
    }

    const step = Math.abs(offset) === this.columns ? 7 : 1;
    const candidate = addDays(dayIso, Math.sign(offset) * step);

    return resolveShowWeekends(this.options.view) || !isWeekend(candidate)
      ? candidate
      : addDays(candidate, Math.sign(offset) * (weekendSkip(candidate, Math.sign(offset))));
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    // Read before the registry's document listener closes the menu.
    this.pressClosedMenu = PopoverRegistry.instance.hasOpenPopovers();
    if (event.button !== 0 || !this.canEdit || this.options.compact === true || !(event.target instanceof Element)) {
      return;
    }

    if (event.target.closest('[data-blok-database-comment-badge]') !== null) {
      return;
    }

    const eventEl = event.target.closest('[data-blok-database-calendar-event]');
    const rowId = eventEl?.getAttribute('data-row-id');

    if (eventEl === null && this.options.handlers?.lassoRows !== undefined && event.target.closest('[data-blok-database-calendar-day]') !== null && event.target.closest('button, a, input, [role="button"]') === null) {
      this.startBox(event);

      return;
    }

    const edge = event.target.closest('[data-blok-database-calendar-resize]')?.getAttribute('data-blok-database-calendar-resize');
    const grabDay = this.dayAt(event.clientX, event.clientY);

    if (rowId === null || rowId === undefined || grabDay === null || eventEl === null) {
      return;
    }
    const box = eventEl.getBoundingClientRect();
    const mode = edge === 'start' || edge === 'end' ? edge : 'move';
    const selected = mode === 'move' && this.options.handlers?.setDates !== undefined ? this.options.handlers.selected?.() ?? [] : [];

    this.drag = {
      rowId,
      mode,
      grabDay,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      overDay: grabDay,
      grabOffset: { x: event.clientX - box.left, y: event.clientY - box.top },
      ghost: null,
      carried: selected.includes(rowId)
        ? selected.filter((id) => id !== rowId && this.eventParts(id).length > 0).map((id) => ({ rowId: id, ghost: null, dx: 0, dy: 0 }))
        : [],
    };
    this.listenForDrag();
  };

  private startBox(event: PointerEvent): void {
    this.box = { startX: event.clientX, startY: event.clientY, el: null, picked: null };
    document.addEventListener('pointermove', this.onBoxMove);
    document.addEventListener('pointerup', this.endBox);
    document.addEventListener('pointercancel', this.endBox);
    // Keeps the drag from selecting the day numbers' text.
    document.addEventListener('selectstart', this.preventDefault);
  }

  private readonly preventDefault = (event: Event): void => {
    event.preventDefault();
  };

  private readonly onBoxMove = (event: PointerEvent): void => {
    const box = this.box;
    const grid = this.root?.querySelector<HTMLElement>('[data-blok-database-calendar-grid]');

    if (box === null || grid === null || grid === undefined) {
      return;
    }
    if (box.el === null) {
      if (Math.hypot(event.clientX - box.startX, event.clientY - box.startY) < DRAG_THRESHOLD) {
        return;
      }
      box.el = document.createElement('div');
      box.el.setAttribute('data-blok-database-calendar-lasso', '');
      box.el.setAttribute('aria-hidden', 'true');
      grid.appendChild(box.el);
      // Hides the day "+" under the band, as Notion does.
      this.root?.setAttribute('data-dragging', 'lasso');
    }

    const band = {
      left: Math.min(box.startX, event.clientX),
      top: Math.min(box.startY, event.clientY),
      right: Math.max(box.startX, event.clientX),
      bottom: Math.max(box.startY, event.clientY),
    };
    const origin = grid.getBoundingClientRect();

    Object.assign(box.el.style, {
      left: `${band.left - origin.left}px`,
      top: `${band.top - origin.top}px`,
      width: `${band.right - band.left}px`,
      height: `${band.bottom - band.top}px`,
    });

    const touched = this.eventsIn(band);
    const key = touched.join(' ');

    if (key !== box.picked) {
      box.picked = key;
      this.options.handlers?.lassoRows?.(touched);
    }
  };

  /** Notion shows no day "+" under the pointer right after a drop or a drag box, until the pointer moves. */
  private hidePlusUntilMove(root: HTMLElement | null = this.root): void {
    root?.setAttribute('data-dragging', 'drop');
    root?.addEventListener('pointermove', () => {
      if (root.getAttribute('data-dragging') === 'drop') root.removeAttribute('data-dragging');
    }, { once: true });
  }

  private readonly endBox = (): void => {
    const drew = this.box !== null && this.box.el !== null;

    this.box?.el?.remove();
    this.box = null;
    if (this.root?.getAttribute('data-dragging') === 'lasso') this.root.removeAttribute('data-dragging');
    if (drew) this.hidePlusUntilMove();
    document.removeEventListener('pointermove', this.onBoxMove);
    document.removeEventListener('pointerup', this.endBox);
    document.removeEventListener('pointercancel', this.endBox);
    document.removeEventListener('selectstart', this.preventDefault);
    if (drew) {
      this.guardNextClick(true);
    }
  };

  /** Row ids of the events a client-coordinate band touches, in grid order. */
  private eventsIn(band: { left: number; top: number; right: number; bottom: number }): string[] {
    const touched = new Set<string>();

    this.root?.querySelectorAll<HTMLElement>('[data-blok-database-calendar-event]').forEach((el) => {
      const r = el.getBoundingClientRect();
      const rowId = el.getAttribute('data-row-id');

      if (rowId !== null && r.right > band.left && r.left < band.right && r.bottom > band.top && r.top < band.bottom) {
        touched.add(rowId);
      }
    });

    return [...touched];
  }

  private listenForDrag(): void {
    document.addEventListener('pointermove', this.onPointerMove);
    document.addEventListener('pointerup', this.onPointerUp);
    document.addEventListener('pointercancel', this.cancelDrag);
    // Window capture: the keys of picked events listen on document in capture and would take Escape first.
    window.addEventListener('keydown', this.onDragKeyDown, true);
  }

  /** Notion tints no day while the pointer is over the "No date" popover that covers the grid. */
  private overOtherSurface(x: number, y: number): boolean {
    if (typeof document.elementFromPoint !== 'function') {
      return false;
    }
    const hit = document.elementFromPoint(x, y);

    return hit !== null && this.root?.contains(hit) !== true;
  }

  /**
   * Notion's drop day fades its tint out after a "No date" row lands. The drop redraws the grid,
   * so a copy on the page does the fade, as the table's drop line does.
   */
  private fadeDropDay(day: string): void {
    const cell = this.dayCell(day);

    if (cell === null || prefersReducedMotion()) {
      return;
    }
    const box = cell.getBoundingClientRect();
    const fade = document.createElement('div');

    fade.setAttribute('data-blok-database-calendar-drop-fade', '');
    fade.setAttribute('aria-hidden', 'true');
    Object.assign(fade.style, {
      position: 'fixed',
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
      pointerEvents: 'none',
      backgroundColor: getComputedStyle(cell).getPropertyValue('--blok-blue-fill-selection-overlay').trim(),
    });
    document.body.appendChild(fade);
    // The fade starts once the redrawn grid has painted (two frames), so the drop day holds its tint
    // while the landed event appears. Notion's f2 keeps about half the tint (dnd lab).
    requestAnimationFrame(() => requestAnimationFrame(() => {
      fade.style.opacity = '0';
      window.setTimeout(() => fade.remove(), DROP_DAY_FADE_MS);
    }));
  }

  private dayAt(x: number, y: number): string | null {
    for (const cell of this.root?.querySelectorAll<HTMLElement>('[data-blok-database-calendar-day]') ?? []) {
      const box = cell.getBoundingClientRect();

      if (x >= box.left && x < box.right && y >= box.top && y < box.bottom) {
        return cell.getAttribute('data-day');
      }
    }

    return null;
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    const drag = this.drag;

    if (drag === null) {
      return;
    }

    if (!drag.active) {
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) <= DRAG_THRESHOLD) {
        return;
      }
      drag.active = true;
      this.root?.setAttribute('data-dragging', drag.mode);
      this.eventParts(drag.rowId).forEach((el) => el.setAttribute('data-dragging', ''));
      // Notion: a "No date" row carries a copy of itself to the day.
      if (drag.mode === 'place') {
        const carried = this.createRowGhost(drag.rowId, drag.startX, drag.startY);

        drag.ghost = carried?.ghost ?? null;
        drag.grabOffset = carried?.grabOffset ?? drag.grabOffset;
      }
      if (drag.mode === 'move') {
        drag.ghost = this.createGhost(drag.rowId);
        const from = this.eventParts(drag.rowId)[0]?.getBoundingClientRect();

        drag.carried = drag.carried.map(({ rowId: carriedId }) => {
          const at = this.eventParts(carriedId)[0]?.getBoundingClientRect();

          this.eventParts(carriedId).forEach((el) => el.setAttribute('data-dragging', 'carried'));
          const ghost = this.createGhost(carriedId);

          ghost?.setAttribute('data-carried', '');

          return { rowId: carriedId, ghost, dx: (at?.left ?? 0) - (from?.left ?? 0), dy: (at?.top ?? 0) - (from?.top ?? 0) };
        });
      }
    }

    const over = drag.mode === 'place' && this.overOtherSurface(event.clientX, event.clientY)
      ? null
      : this.dayAt(event.clientX, event.clientY);

    if (drag.mode === 'start' || drag.mode === 'end') {
      if (over !== null && over !== drag.overDay) {
        drag.overDay = over;
        this.previewResize(drag);
      }

      return;
    }
    this.placeGhost(drag, event.clientX, event.clientY);
    if (over !== drag.overDay) {
      if (drag.overDay !== null) {
        this.dayCell(drag.overDay)?.removeAttribute('data-drop');
      }
      drag.overDay = over;
    }
    if (over === null) return;
    // Notion tints the pickup day only while Alt is held, which would leave a copy there.
    const tinted = over !== drag.grabDay || (drag.mode === 'move' && event.altKey);
    const cell = this.dayCell(over);

    if (cell !== null && cell.hasAttribute('data-drop') !== tinted) cell.toggleAttribute('data-drop', tinted);
  };

  /** A copy of the pressed "No date" row, kept under the pointer where it was grabbed. */
  private createRowGhost(rowId: string, startX: number, startY: number): { ghost: HTMLElement; grabOffset: { x: number; y: number } } | null {
    const source = noDateRow(rowId);
    const grid = this.root?.querySelector('[data-blok-database-calendar-grid]');

    if (source === null || grid === null || grid === undefined) {
      return null;
    }
    const box = source.getBoundingClientRect();
    const ghost = document.createElement('div');

    ghost.setAttribute('data-blok-database-calendar-ghost', 'row');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.width = `${box.width}px`;
    ghost.style.height = `${box.height}px`;
    ghost.append(...[...source.childNodes].map((node) => node.cloneNode(true)));
    grid.appendChild(ghost);
    source.setAttribute('data-dragging', '');
    // The row's popover is in the top layer, so its copy goes there too, over it.
    promoteToTopLayer(ghost);

    return { ghost, grabOffset: { x: startX - box.left, y: startY - box.top } };
  }

  /** A faded copy of the event that follows the pointer unsnapped (Notion's move). */
  private createGhost(rowId: string): HTMLElement | null {
    const source = this.eventParts(rowId)[0];
    const grid = this.root?.querySelector('[data-blok-database-calendar-grid]');

    if (source === undefined || grid === null || grid === undefined) {
      return null;
    }
    const box = source.getBoundingClientRect();
    const ghost = document.createElement('div');

    ghost.setAttribute('data-blok-database-calendar-ghost', '');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.width = `${box.width}px`;
    ghost.style.height = `${box.height}px`;
    ghost.append(...[...source.childNodes].map((node) => node.cloneNode(true)));
    ghost.querySelectorAll('[data-blok-database-calendar-resize], [data-blok-database-comment-badge]').forEach((el) => el.remove());
    grid.appendChild(ghost);

    return ghost;
  }

  private placeGhost(drag: DragState, x: number, y: number): void {
    const ghost = drag.ghost;
    // A copy of a "No date" row is fixed in the window.
    const origin = drag.mode === 'place' ? { left: 0, top: 0 } : ghost?.parentElement?.getBoundingClientRect();

    if (ghost === null || origin === undefined) {
      return;
    }
    const left = x - drag.grabOffset.x - origin.left;
    const top = y - drag.grabOffset.y - origin.top;

    Object.assign(ghost.style, { left: `${left}px`, top: `${top}px` });
    drag.carried.forEach((item) => {
      if (item.ghost !== null) Object.assign(item.ghost.style, { left: `${left + item.dx}px`, top: `${top + item.dy}px` });
    });
  }

  /** Redraws the events with the dragged edge on `overDay`. */
  private previewResize(drag: DragState): void {
    const dateId = this.options.datePropertyId;
    const value = dateId === undefined ? undefined : this.options.rows.find((r) => r.id === drag.rowId)?.properties[dateId];
    const next = drag.overDay === null || drag.mode === 'move' || drag.mode === 'place' ? null : resizeDateValue(value, drag.mode, drag.overDay);

    this.preview = next === null ? null : { rowId: drag.rowId, value: next };
    this.redrawEvents();
    this.eventParts(drag.rowId).forEach((el) => el.setAttribute('data-dragging', ''));
  }

  /** Lays the events out again in the drawn day cells, so the cells keep their focus and layout. */
  private redrawEvents(): void {
    this.root?.querySelectorAll<HTMLElement>('[data-blok-database-calendar-week]').forEach((weekEl) => {
      const cells = [...weekEl.querySelectorAll<HTMLElement>(':scope > [data-blok-database-calendar-day]')];
      const week = cells.map((cell) => cell.getAttribute('data-day') ?? '');
      const placed = layoutWeek(week, this.events());

      weekEl.style.setProperty('--blok-database-calendar-lanes', String(placed.reduce((max, p) => Math.max(max, p.lane + 1), 0)));
      cells.forEach((cell, col) => {
        cell.querySelectorAll(':scope > [data-blok-database-calendar-event]').forEach((el) => el.remove());
        placed.filter((p) => p.startCol === col).forEach((p) => cell.appendChild(this.createEvent(p)));
      });
    });
    if (this.root !== null) {
      setEventTabStops(this.root);
    }
  }

  private eventParts(rowId: string): HTMLElement[] {
    return [...(this.root?.querySelectorAll<HTMLElement>('[data-blok-database-calendar-event]') ?? [])]
      .filter((el) => el.getAttribute('data-row-id') === rowId);
  }

  private readonly onPointerUp = (event: PointerEvent): void => {
    const drag = this.drag;

    this.endDrag();

    if (drag === null || !drag.active) {
      return;
    }

    this.guardNextClick(true);

    if (drag.mode === 'place') {
      if (drag.overDay !== null) {
        this.fadeDropDay(drag.overDay);
      }
      // Notion keeps the popover open while its row drags; the drop dates the row, so it goes at once.
      this.noDatePanel?.closeAtOnce();
      this.noDatePanel = null;
      if (drag.overDay !== null) {
        this.options.handlers?.setDate(drag.rowId, drag.overDay, drag.overDay);
      }

      return;
    }

    const dateId = this.options.datePropertyId;
    const value = dateId === undefined ? undefined : this.options.rows.find((r) => r.id === drag.rowId)?.properties[dateId];
    const span = eventSpan(value);

    if (drag.overDay === null || span === null || dateId === undefined) {
      return;
    }

    // Notion's day drop starts the event on that day and keeps its span; the grab day does not count.
    const next = drag.mode === 'move'
      ? moveDateValue(value, drag.overDay === drag.grabDay ? span.start : drag.overDay)
      : resizeDateValue(value, drag.mode, drag.overDay);
    const duplicateTo = this.options.handlers?.duplicateTo;

    // research/r14-notion-db1-db2.md db-calendar-event-modifier-duplicate: Alt at the release copies the event instead.
    if (drag.mode === 'move' && event.altKey && duplicateTo !== undefined && next !== null && drag.overDay !== drag.grabDay) {
      duplicateTo(drag.rowId, next, drag.overDay);

      return;
    }
    if (drag.mode === 'move' && drag.carried.length > 0) {
      this.dropCarried(drag, drag.overDay, dateId);

      return;
    }
    if (next !== null && next !== value && drag.mode === 'move') {
      this.options.handlers?.setDate(drag.rowId, next, drag.overDay);
    } else if (next !== null && next !== value) {
      this.options.handlers?.setDate(drag.rowId, next, undefined, true);
    }
  };

  /** Every carried event lands on `day` with the pressed one, in view order (Notion drops their offsets). */
  private dropCarried(drag: DragState, day: string, dateId: string): void {
    const ids = new Set([drag.rowId, ...drag.carried.map((item) => item.rowId)]);

    if (day === drag.grabDay) return;
    const writes = this.options.rows.filter((row) => ids.has(row.id)).flatMap((row) => {
      const value = row.properties[dateId];
      const next = eventSpan(value) === null ? null : moveDateValue(value, day);

      return next === null || next === value ? [] : [{ rowId: row.id, value: next }];
    });

    if (writes.length > 0) this.options.handlers?.setDates?.(writes, day);
  }

  private readonly onDragKeyDown = (event: KeyboardEvent): void => {
    // The editor's undo would rewrite rows under the drag.
    if (isHistoryKey(event)) {
      event.preventDefault();
    }
    if (event.key === 'Escape') {
      if (this.drag?.active === true) event.stopPropagation();
      this.cancelDrag();
    }
  };

  private readonly cancelDrag = (): void => {
    const drag = this.drag;
    const wasActive = drag?.active === true;

    this.endDrag();
    this.guardNextClick(wasActive);
    if (!wasActive || drag.mode === 'place') return;
    this.hidePlusUntilMove();
    const pressed = this.eventParts(drag.rowId)[0];

    if (pressed === undefined) return;
    // A stretch redraws the event, which drops its focus.
    if (document.activeElement === document.body) pressed.focus({ preventScroll: true });
    hideRingUntilBlur(pressed);
    if (drag.mode === 'move') holdTintUntilPress(pressed);
  };

  private endDrag(): void {
    const drag = this.drag;

    if (drag !== null) {
      if (drag.overDay !== null) {
        this.dayCell(drag.overDay)?.removeAttribute('data-drop');
      }
      drag.ghost?.remove();
      if (drag.mode === 'place') noDateRow(drag.rowId)?.removeAttribute('data-dragging');
      drag.carried.forEach((item) => {
        item.ghost?.remove();
        this.eventParts(item.rowId).forEach((el) => el.removeAttribute('data-dragging'));
      });
      if (this.preview !== null) {
        this.preview = null;
        this.redrawEvents();
      }
      this.eventParts(drag.rowId).forEach((el) => el.removeAttribute('data-dragging'));
    }
    this.root?.removeAttribute('data-dragging');
    this.drag = null;
    document.removeEventListener('pointermove', this.onPointerMove);
    document.removeEventListener('pointerup', this.onPointerUp);
    document.removeEventListener('pointercancel', this.cancelDrag);
    window.removeEventListener('keydown', this.onDragKeyDown, true);
  }

  /**
   * Eats the click the browser fires right after a drag's pointerup. Cleared
   * on the next task: a drag released outside the view sends that click
   * elsewhere, and the guard must not eat the person's next real click.
   */
  private guardNextClick(on: boolean): void {
    this.suppressClick = on;
    if (on) {
      setTimeout(() => {
        this.suppressClick = false;
      }, 0);
    }
  }

  destroy(): void {
    this.endDrag();
    this.endBox();
    this.noDatePanel?.close();
    this.dayPanel?.close();
  }

  appendRow(): void {
    // The tool redraws the calendar after a row is added.
  }

  removeRow(wrapper: HTMLElement, rowId: string): void {
    [...wrapper.querySelectorAll('[data-blok-database-calendar-event]')]
      .filter((el) => el.getAttribute('data-row-id') === rowId)
      .forEach((el) => el.remove());
  }

  updateRowTitle(wrapper: HTMLElement, rowId: string, title: string): void {
    [...wrapper.querySelectorAll('[data-blok-database-calendar-event]')]
      .filter((el) => el.getAttribute('data-row-id') === rowId)
      .forEach((el) => {
        const titleEl = el.querySelector('[data-blok-database-calendar-event-title]');

        if (titleEl !== null) {
          titleEl.textContent = title;
        }
      });
  }
}

/** The row's line in the open "No date" popover. */
const noDateRow = (rowId: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-blok-database-no-date-row][data-row-id="${CSS.escape(rowId)}"]`);

/** Days to add past `day` (a weekend day) to reach a weekday going in `direction`. */
const weekendSkip = (day: string, direction: number): number => {
  const ahead = Array.from({ length: 2 }, (_, i) => addDays(day, direction * (i + 1)));

  return ahead.findIndex((d) => !isWeekend(d)) + 1;
};

const isBand = (value: unknown): value is { left: number; top: number; right: number; bottom: number } =>
  typeof value === 'object' && value !== null && 'left' in value && 'top' in value && 'right' in value && 'bottom' in value;

/** True only while a Tab key moves focus, so focus put back by code (a closing menu) is never redirected. */
const tabState = { tabbing: false, back: false, watched: false };

const watchTab = (): void => {
  if (tabState.watched) return;
  tabState.watched = true;
  // One listener for the page, never removed: the flag lives no longer than the key's own focus move.
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    tabState.tabbing = true;
    tabState.back = event.shiftKey;
    setTimeout(() => {
      tabState.tabbing = false;
    });
  }, true);
  // Bubbling, so it runs after the grid's own focusin: the flag covers only the focus move the key made.
  document.addEventListener('focusin', () => {
    tabState.tabbing = false;
  });
};

const gridTabbables = (grid: HTMLElement): HTMLElement[] => [...grid.querySelectorAll<HTMLElement>('[tabindex="0"]')];

/** One Tab stop per event: its first part, so an event that starts before the shown range still gets one. */
const setEventTabStops = (root: HTMLElement): void => {
  const seen = new Set<string>();

  root.querySelectorAll<HTMLElement>('[data-blok-database-calendar-event]').forEach((el) => {
    const rowId = el.getAttribute('data-row-id') ?? '';

    el.setAttribute('tabindex', seen.has(rowId) ? '-1' : '0');
    seen.add(rowId);
  });
};
