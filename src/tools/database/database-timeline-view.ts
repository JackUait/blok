import { DATA_ATTR } from '../../components/constants/data-attributes';
import type { I18n } from '../../../types';
import type { DatabaseViewRenderer } from './database-view-renderer';
import { DatabaseDropLine } from './database-drop-line';
import { fileChipIcon, pageIconElement, rowPageGlyph, showsPageIcon } from './page-icon';
import { propertyTypeMeta } from './database-property-types';
import type { DatabaseRow, DatabaseViewConfig, PropertyDefinition, SelectOption, TimelineZoom } from './types';
import type { GalleryDropResult } from './database-gallery-view';
import { createOptionPill, openCellEditor, renderCellValue } from './cells';
import { showAvatarsOnly } from './avatar-only';
import { rowCellContext } from './reminders';
import type { CellContext, CellEditorHandle } from './cells';
import { readPropertyValue } from './property-values';
import { addDays, daysBetween, isWeekend, startOfWeek } from './calendar-dates';
import { formatClock, formatShortDatePart, resolveLocale, toLocalDate } from './cells/date-format';
import type { EventSpan } from './calendar-dates';
import {
  TIMELINE_DAY_WIDTH,
  barGeometry,
  hourBarGeometry,
  headerUnits,
  moveBar,
  moveBarByMinutes,
  newBarWrite,
  newTimedBarWrite,
  offscreenSide,
  resizeBar,
  resizeAllDayByMinutes,
  resizeBarByMinutes,
  SNAP_MINUTES,
  snapMinutes,
  timedEdges,
  timelineSpan,
  timelineWindow,
  visibleRange,
  zoomStep,
} from './timeline-dates';
import type { BarValues, BarWrite, TimelineWindow } from './timeline-dates';
import { resolveCalculations, resolveCountCaps, resolveShowTimelineTable, resolveTimelineTableProperties, resolveTimelineZoom, resolveViewProperties } from './view-settings';
import { createOpenButton, fillCalculationCell, paintOpenButton, pressOpenButton } from './database-table-view';
import type { RowPeek } from './database-table-view';
import { isHistoryKey } from './database-keyboard';
import { listAutoScrollSpeed } from './database-auto-scroll';
import { getElementDirection } from '../../components/utils/direction';
import { startInlineRename } from '../../components/utils/inline-rename';
import { syncCommentBadge } from './database-comment-badge';
import type { CommentBadges } from './database-comment-badge';
import { createRowGutter } from './database-row-gutter';
import { hideRingUntilBlur, restView } from './rest-after-drop';
import { openNoDatePanel } from './database-no-date';
import type { NoDateControl } from './database-no-date';
import type { DatabasePanel } from './database-panel';
import { IconChevronDown20, IconChevronLeft20, IconChevronRight20, IconArrowLeftSmall16, IconArrowRightSmall16, IconCalendar16, IconChevronDoubleRight16, IconClearContentsFilled16, IconPlus16 } from '../../components/icons';
import { dependencyArrow } from './timeline-arrow-path';

export interface TimelineGroup {
  /** '' when the timeline is not grouped. */
  key: string;
  label: string;
  option?: SelectOption;
  /** The rows shown, already cut to the load limit. */
  rows: DatabaseRow[];
  /** Rows in the group before the cut. */
  total: number;
}

export interface TimelineHandlers {
  openRow: (rowId: string) => void;
  /** Cmd/Ctrl- or Shift-click on a row: add it to the selection instead of opening it. */
  pickRow?: (rowId: string, range: boolean) => void;
  /** Arrow keys on the bars: the selection becomes exactly these rows, as in the list and gallery. */
  lassoRows?: (rowIds: string[]) => void;
  /** A bar moved to new dates, or one being resized, is selected (notion-motion.md Round 46 B, Round 47 A3). */
  landRow?: (rowId: string) => void;
  /** Group key, or null when the timeline is not grouped; the new bar's dates. */
  addRow: (groupKey: string | null, write: BarWrite) => void;
  /** The panel row's +: a dateless row right below `rowId`. */
  addRowBelow?: (groupKey: string | null, rowId: string) => void;
  /** The panel row's ⋮⋮ was clicked: its row menu, from the ⋮⋮. */
  openRowMenu?: (handle: HTMLElement, rowEl: HTMLElement, rowId: string) => void;
  /** A title typed into a new bar. */
  renameRow?: (rowId: string, title: string) => void;
  /** New stored values for the start and/or end property. */
  writeDates: (rowId: string, write: BarWrite) => void;
  /** The selected rows, so a drag of one selected bar carries the others. */
  selected?: () => string[];
  /** Several selected bars moved together: one write, and they stay selected. */
  writeDatesMany?: (writes: Array<{ rowId: string; write: BarWrite }>) => void;
  moveRow: (result: GalleryDropResult) => void;
  setZoom: (zoom: TimelineZoom) => void;
  openZoomMenu: (anchor: HTMLElement) => void;
  /** Redraw centred on `day`. */
  navigate: (day: string) => void;
  /** `origin` is where the days sit now, for the next draw to keep. */
  toggleTable: (origin?: TimelineOrigin) => void;
  loadMore: (groupKey: string) => void;
  /**
   * A link drawn from one bar's handle onto another: `from` now blocks `to`.
   * A returned promise means the link is still being asked about: the arrow stays until it settles.
   */
  link?: (fromRowId: string, toRowId: string) => void | Promise<void>;
  /** A table panel footer cell was clicked: pick its calculation. */
  openCalculationMenu?: (anchor: HTMLElement, propertyId: string) => void;
}

/** Where the drawn window's first day sits: px on the window's inline axis. */
export interface TimelineOrigin {
  start: string;
  at: number;
}

export interface DatabaseTimelineViewOptions {
  readOnly: boolean;
  i18n: Pick<I18n, 't'> & Partial<Pick<I18n, 'getLocale'>>;
  view: DatabaseViewConfig;
  /** Localized schema. */
  schema: PropertyDefinition[];
  groups: TimelineGroup[];
  grouped: boolean;
  titlePropertyId: string;
  /** The date property that places bars, or undefined when the database has none. */
  startPropertyId: string | undefined;
  /** A separate end property, or undefined when the start property holds the range. */
  endPropertyId: string | undefined;
  /** The day in the middle of the drawn window. */
  center: string;
  today: string;
  handlers?: TimelineHandlers;
  /** notion-motion.md Round 58 §5: the panel row's OPEN reads CLOSE while its row is in the side peek. */
  peek?: RowPeek;
  locale?: string;
  /** What cells need from the host: relation titles, computed result types. */
  cellContext?: Partial<CellContext>;
  /** Dependency arrows (the view's `arrowsBy`), from the blocking row to the blocked one. */
  arrows?: Array<{ from: string; to: string }>;
  /** Sub-item depth of a row, for the indent of nested rows. */
  depthOf?: (rowId: string) => number;
  /** Comment counts. Only the table panel rows show a badge; bars never do (research/22 §11). */
  commentBadges?: CommentBadges;
  /** The host's "Manage in Calendar" (`config.calendar`), a toolbar button. Read-only keeps it. */
  manageInCalendar?: { label: string; onClick: () => void };
  /** This draw follows a table toggle: the old chevron shrinks out over the new one. */
  tableSwapped?: boolean;
  /** A window with no room for the side table: neither it nor its button is drawn, whatever the view saved. */
  compact?: boolean;
  /** Draw the days here instead of centring on `center`, when the window still starts on `origin.start`. */
  origin?: TimelineOrigin;
}

const DRAG_THRESHOLD = 4;
/** Notion's edge scroll was read with one pointer move per ~100ms (r14 db-timeline-bar-edge-autoscroll); a longer pause scrolls no more. */
const EDGE_SCROLL_MAX_STEP_MS = 100;

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Half the height of the link curve's arrowhead, and its depth. */
const LINK_ARROW = 4;

const pillFormat = (locale: string): Intl.DateTimeFormat => new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' });

/**
 * notion-motion.md Round 89 §1 #1: "Nov 16 – 20", plain spaces round the en dash (some Intl builds give thin ones).
 * Round 90 §1 #5: across a year "Dec 25 – Jan 7", no years; Intl would add them.
 */
const pillText = (span: EventSpan, locale: string): string => {
  const format = pillFormat(locale);

  return span.start.slice(0, 4) === span.end.slice(0, 4)
    ? format.formatRange(toLocalDate(span.start), toLocalDate(span.end)).replace(/\u2009/g, ' ')
    : `${format.format(toLocalDate(span.start))} \u2013 ${format.format(toLocalDate(span.end))}`;
};
/** notion-motion.md Round 90 §1 #4, #6: a split pill is 4 wider than the span at each end (176 over a 14-day, 168 Quarter span). */
const SPLIT_PILL_OVERHANG = 4;
/**
 * notion-motion.md Round 91 §1 #2: a pill splits only over a span this wide. Notion kept a 96.3 span compact and split a 108.4 one;
 * the exact switch between them is unread, so this is the middle.
 */
const SPLIT_PILL_MIN_SPAN = 102;
const DAY_MINUTES = 24 * 60;
/** notion-motion.md Round 71 §3: a day-zoom bar starts 2px into its first day and stops 1px short of its last (851.4 in a day from 849.4, 37 wide). */
const BAR_START = 2;
const BAR_TRIM = 3;
/** notion-motion.md Round 53 §1: an Hours bar starts 1.03 after its hour line's pixel; here that pixel is the one after the hour. */
const HOURS_BAR_START = 2;
/** notion-motion.md Round 48 A5: Quarter, Year and 5 Years bars start 2px into their span, max(span - 3, 11) wide. */
const FAR_BAR_INSET = 2;
const FAR_BAR_TRIM = 3;
const FAR_BAR_MIN = 11;
/** The 16px chip and the 8px between it and the screen's edge, and a bar's own padding (database.css). */
const BAR_CHIP_ROOM = 24;
const BAR_PADDING = 6;
/** findings C07: Notion's "+ New" made a 5-day bar. */
const NEW_BAR_DAYS = 5;
/** notion-motion.md Round 90 §1 #2: the lane ghost's days at each zoom. Hours and Day draw a timed ghost instead. */
const NEW_BAR_DAYS_BY_ZOOM: Partial<Record<TimelineZoom, number>> = { week: 1, bi_week: 3, month: 5, quarter: 14, year: 28, '5_years': 140 };
/** notion-motion.md Round 88 §1 #5, Round 89 §1 #2: zooms whose bar pill names its days. */
const LABELLED_PILL: ReadonlySet<TimelineZoom> = new Set(['quarter', 'year', '5_years']);
/** notion-motion.md Round 48 A9: at Day zoom Notion's "+ New" made a 3-hour bar (6:30 PM → 9:30 PM). */
const NEW_BAR_DAY_ZOOM_MINUTES = 3 * 60;
/** notion-motion.md Round 90 §1 #2: the Hours ghost is 1 hour. */
const HOUR_MINUTES = 60;
/** Within this share of either canvas end, a scroll redraws around a new centre. */
const EDGE_SHARE = 0.1;
/** notion-motion.md Round 48 A2-A4: zooms whose labels and today circle sit on start lines, with month lines in the body. */
const ON_START_LINE: ReadonlySet<TimelineZoom> = new Set(['quarter', 'year', '5_years']);
const FULL_DATE: Intl.DateTimeFormatOptions = { month: 'long', day: 'numeric', year: 'numeric' };
/** notion-motion.md Round 48 A1: Hours and Day name the whole date ("November 16, 2026"). */
const TOOLBAR_LABEL_PARTS: Partial<Record<TimelineZoom, Intl.DateTimeFormatOptions>> = {
  hours: FULL_DATE,
  day: FULL_DATE,
  '5_years': { year: 'numeric' },
};
/** Zooms whose days are wide enough to shade weekends one by one. */
const DAY_LEVEL: ReadonlySet<TimelineZoom> = new Set(['hours', 'day', 'week', 'bi_week', 'month']);
/** Zooms whose header shows day numbers only: the month is named in the toolbar. */
const MONTH_IN_TOOLBAR: ReadonlySet<TimelineZoom> = new Set(['day', 'week', 'bi_week', 'month']);
/** notion-motion.md Round 35 Part B: Hours zoom has only its tick row; the toolbar names the day. */
const ONE_HEADER_ROW: ReadonlySet<TimelineZoom> = new Set([...MONTH_IN_TOOLBAR, 'hours']);
/** Zooms that draw a timed bar at its time. */
const BY_TIME: ReadonlySet<TimelineZoom> = new Set(['hours', 'day']);
/** Body grid lines a day. Zooms not listed draw none. */
const GRID_LINES_PER_DAY: Partial<Record<TimelineZoom, number>> = { hours: 96, day: 24, week: 1 };

const ZOOM_KEYS: Record<TimelineZoom, string> = {
  hours: 'tools.database.timelineZoomHours',
  day: 'tools.database.timelineZoomDay',
  week: 'tools.database.timelineZoomWeek',
  bi_week: 'tools.database.timelineZoomBiWeek',
  month: 'tools.database.timelineZoomMonth',
  quarter: 'tools.database.timelineZoomQuarter',
  year: 'tools.database.timelineZoomYear',
  '5_years': 'tools.database.timelineZoomFiveYears',
};

export const timelineZoomLabelKey = (zoom: TimelineZoom): string => ZOOM_KEYS[zoom];

interface BarDrag {
  kind: 'bar';
  rowId: string;
  mode: 'move' | 'start' | 'end';
  grabDay: string;
  /** Pixels from the canvas start; hours zoom reads minutes from them. */
  grabPx: number;
  startX: number;
  startY: number;
  active: boolean;
  overDay: string;
  overPx: number;
  /** Other selected bars a move carries (Notion's db-timeline-multi-bar-move). */
  carried: string[];
  /**
   * The chart's scroller and its box, read once when the drag starts. `armed`: the last move was in the edge
   * zone; `running`: a move in the zone has scrolled.
   */
  scroll?: { el: HTMLElement; left: number; right: number; armed: boolean; running: boolean };
  /** When the last pointer move came, for the edge scroll's step. */
  movedAt?: number;
}

interface LinkDrag {
  kind: 'link';
  rowId: string;
  startX: number;
  startY: number;
  active: boolean;
  /** The live curve from the source bar's end to the pointer. */
  preview?: SVGSVGElement;
}

interface RowDrag {
  kind: 'row';
  rowId: string;
  fromGroupKey: string;
  startX: number;
  startY: number;
  active: boolean;
  target: { row: HTMLElement; side: 'before' | 'after' } | null;
  line?: DatabaseDropLine;
  /** Copies of the row's title row and bar that follow the pointer. */
  ghosts?: Array<{ el: HTMLElement; top: number }>;
}

/**
 * Notion's timeline layout (research/03 §7): a horizontal date axis, one row
 * per item with a bar from its start to its end, an optional table panel,
 * zoom, Today and off-screen arrows.
 */
export class DatabaseTimelineView implements DatabaseViewRenderer {
  private readonly options: DatabaseTimelineViewOptions;
  private readonly window: TimelineWindow;
  private root: HTMLElement | null = null;
  private scroller: HTMLElement | null = null;
  private drag: BarDrag | RowDrag | LinkDrag | null = null;
  /** Takes the arrow of a link that is being asked about off the screen. */
  private dropHeldLink: (() => void) | null = null;
  private suppressClick = false;
  private nowTimer: ReturnType<typeof setTimeout> | undefined;
  private nowLine: HTMLElement | null = null;
  /** Hours zoom: the time on the now-line, in the tick row. */
  private nowLabel: HTMLElement | null = null;
  private todayDot: HTMLElement | null = null;
  private selectionAnchor: HTMLElement | null = null;
  private recentring = false;
  private noDatePanel: DatabasePanel | null = null;
  private titleEditor: CellEditorHandle | null = null;

  constructor(options: DatabaseTimelineViewOptions) {
    this.options = options;
    this.window = timelineWindow(options.center, this.zoom);
  }

  get interacting(): boolean {
    return this.drag?.active === true || this.titleEditor?.isOpen === true;
  }

  get viewId(): string {
    return this.options.view.id;
  }

  /** Where the days sit now, for the next draw to keep. */
  get origin(): TimelineOrigin {
    return { start: this.window.start, at: this.chartStart() - this.scrollStart };
  }

  private t(key: string): string {
    return this.options.i18n.t(key);
  }

  private get zoom(): TimelineZoom {
    return resolveTimelineZoom(this.options.view);
  }

  private get dayWidth(): number {
    return TIMELINE_DAY_WIDTH[this.zoom];
  }

  private get canEdit(): boolean {
    return !this.options.readOnly && this.options.handlers !== undefined;
  }

  private get canReorder(): boolean {
    return this.canEdit;
  }

  private get rtl(): boolean {
    return getElementDirection(this.root) === 'rtl';
  }

  createView(): HTMLDivElement {
    const root = document.createElement('div');

    root.setAttribute('data-blok-database-timeline', '');
    root.setAttribute('data-zoom', this.zoom);
    root.style.setProperty('--blok-database-timeline-header-rows', ONE_HEADER_ROW.has(this.zoom) ? '1' : '2');
    root.setAttribute('role', 'region');
    root.setAttribute('aria-label', this.t('tools.database.timelineLabel'));
    this.root = root;
    root.appendChild(this.createToolbar());

    if (this.options.startPropertyId === undefined) {
      const empty = document.createElement('div');

      empty.setAttribute('data-blok-database-timeline-empty', '');
      empty.textContent = this.t('tools.database.timelineNoDateProperty');
      root.appendChild(empty);

      return root;
    }

    const body = document.createElement('div');

    body.setAttribute('data-blok-database-timeline-body', '');
    // Core leaves Shift-click inside to pickRow.
    body.setAttribute(DATA_ATTR.selectionOwner, '');
    if (this.tableShown) {
      body.appendChild(this.createTable());
    }
    body.appendChild(this.createScroller());
    root.appendChild(body);

    root.addEventListener('click', this.onClick);
    root.addEventListener('keydown', this.onKeyDown);
    root.addEventListener('pointerdown', this.onPointerDown);
    root.addEventListener('pointerover', this.onPointerOver);
    root.addEventListener('pointerout', this.onPointerOut);

    // The tool attaches the view after createView returns; only then has the scroller a width.
    queueMicrotask(() => {
      if (this.root?.isConnected !== true) {
        return;
      }
      const origin = this.options.origin;

      if (origin?.start === this.window.start) {
        this.recentring = true;
        this.scrollStart = Math.max(0, this.chartStart() - origin.at);
        this.recentring = false;
        this.refreshOffscreen();
      } else if (this.options.center === this.options.today) {
        // notion-motion.md Round 47 A1: every zoom opens with the now-line in the middle. 5 Years was unreadable there; it follows the rest.
        this.recentring = true;
        this.scrollStart = Math.max(0, this.nowOffset() - (this.scroller?.clientWidth ?? 0) / 2);
        this.recentring = false;
        this.refreshOffscreen();
      } else {
        this.scrollToDay(this.options.center, 'center');
      }
      this.hideCoveredTicks();
    });

    return root;
  }

  private get tableShown(): boolean {
    return this.options.compact !== true && resolveShowTimelineTable(this.options.view);
  }

  private createToolbar(): HTMLElement {
    const bar = document.createElement('div');
    const shown = this.tableShown;

    bar.setAttribute('data-blok-database-timeline-toolbar', '');

    const toggle = document.createElement('button');

    toggle.type = 'button';
    toggle.setAttribute('data-blok-database-timeline-table-toggle', '');
    toggle.setAttribute('aria-pressed', String(shown));
    toggle.setAttribute('aria-label', this.t(shown ? 'tools.database.timelineHideTable' : 'tools.database.timelineShowTable'));
    toggle.innerHTML = IconChevronDoubleRight16;
    if (this.options.tableSwapped === true) {
      const out = document.createElement('span');

      toggle.setAttribute('data-swapped', '');
      out.setAttribute('data-blok-database-timeline-toggle-out', '');
      out.setAttribute('aria-hidden', 'true');
      out.innerHTML = IconChevronDoubleRight16;
      toggle.appendChild(out);
    }

    const month = document.createElement('div');

    month.setAttribute('data-blok-database-timeline-month', '');
    month.textContent = this.monthLabel(this.options.center);

    const spacer = document.createElement('div');

    spacer.setAttribute('data-blok-database-timeline-toolbar-spacer', '');

    const zoom = document.createElement('button');

    zoom.type = 'button';
    zoom.setAttribute('data-blok-database-timeline-zoom', '');
    zoom.setAttribute('aria-haspopup', 'menu');
    zoom.textContent = this.t(ZOOM_KEYS[this.zoom]);
    zoom.insertAdjacentHTML('beforeend', IconChevronDown20);

    const today = document.createElement('button');

    today.type = 'button';
    today.setAttribute('data-blok-database-timeline-today', '');
    today.textContent = this.t('tools.database.timelineToday');
    const step = (attr: string, label: string, icon: string): HTMLButtonElement => {
      const el = document.createElement('button');

      el.type = 'button';
      el.setAttribute(attr, '');
      el.setAttribute('aria-label', this.t(label));
      el.innerHTML = icon;

      return el;
    };

    if (this.options.compact !== true) bar.append(toggle);
    bar.append(month, spacer);

    const calendar = this.options.manageInCalendar;

    if (calendar !== undefined) {
      const manage = document.createElement('button');

      manage.type = 'button';
      manage.setAttribute('data-blok-database-timeline-manage-calendar', '');
      manage.innerHTML = IconCalendar16;
      manage.append(calendar.label);
      // Its own listener: the root's click handling needs edit handlers, and read-only has none.
      manage.addEventListener('click', () => calendar.onClick());
      bar.append(manage);
    }
    bar.append(
      zoom,
      step('data-blok-database-timeline-prev', 'tools.database.timelinePrevious', IconChevronLeft20),
      today,
      step('data-blok-database-timeline-next', 'tools.database.timelineNext', IconChevronRight20)
    );

    return bar;
  }

  /** The database toolbar's "No date (N)" (findings C03). Undefined when every item has a date, or read-only. */
  noDateControl(): NoDateControl | undefined {
    const rows = this.sections.flatMap((group) => group.rows).filter((row) => this.spanOf(row) === null);
    const handlers = this.options.handlers;

    if (rows.length === 0 || !this.canEdit || handlers === undefined) {
      return undefined;
    }

    return {
      count: rows.length,
      label: this.options.i18n.t('tools.database.calendarNoDate', { count: String(rows.length) }),
      icon: IconCalendar16,
      open: (anchor) => {
        this.noDatePanel = openNoDatePanel({
          anchor,
          i18n: this.options.i18n,
          rows,
          titlePropertyId: this.options.titlePropertyId,
          hint: this.t('tools.database.timelineNoDateHint'),
          rowHasBody: (rowId) => this.rowHasBody(rowId),
          pick: (rowId) => handlers.writeDates(rowId, this.zoom === 'day' ? this.newBarAtCentre() : this.newBar()),
          open: (rowId) => handlers.openRow(rowId),
        });
      },
    };
  }

  /**
   * A new bar: NEW_BAR_DAYS long from `day`, else from the second day on screen
   * (findings C07: screen from Oct 14, bar Oct 15–19).
   */
  private newBar(day?: string, time?: string): BarWrite {
    if (day !== undefined && time !== undefined) {
      return newTimedBarWrite(`${day}T${time}`, this.zoom === 'hours' ? HOUR_MINUTES : NEW_BAR_DAY_ZOOM_MINUTES, this.options.endPropertyId !== undefined);
    }
    const viewport = this.scroller?.clientWidth ?? 0;
    const start = day ?? (viewport > 0
      ? addDays(visibleRange({ scrollStart: this.scrollStart, viewport, windowStart: this.window.start, zoom: this.zoom }).first, 1)
      : this.options.today);

    return newBarWrite(start, day === undefined ? NEW_BAR_DAYS : NEW_BAR_DAYS_BY_ZOOM[this.zoom] ?? NEW_BAR_DAYS, this.options.endPropertyId !== undefined);
  }

  /** notion-motion.md Round 49 B8: a Day-zoom "No date" pick is 3 hours from the chart's centre, floored to 15 minutes. */
  private newBarAtCentre(): BarWrite {
    const centre = this.scrollStart + (this.scroller?.clientWidth ?? 0) / 2;
    const day = addDays(this.window.start, Math.floor(centre / this.dayWidth));

    return this.newBar(day, this.slotAt(centre, day));
  }

  private monthLabel(day: string): string {
    // notion-motion.md Round 48 A1 (fitted to four reads): Quarter and Year name the week under the left edge by its Monday; 5 Years names the year alone.
    const parts = TOOLBAR_LABEL_PARTS[this.zoom] ?? { month: 'long', year: 'numeric' };
    const unitStart = this.zoom === 'quarter' || this.zoom === 'year' ? startOfWeek(day, 1) : day;

    return new Intl.DateTimeFormat(resolveLocale(this.options.locale), parts).format(toLocalDate(unitStart));
  }

  /** Every group with its rows, in drawing order, so the table panel and the canvas line up. */
  private get sections(): TimelineGroup[] {
    return this.options.groups;
  }

  private createTable(): HTMLElement {
    const panel = document.createElement('div');
    const properties = resolveTimelineTableProperties(this.options.view, this.options.schema)
      .filter((p) => p.visible)
      .flatMap((p) => this.options.schema.filter((s) => s.id === p.id));

    panel.setAttribute('data-blok-database-timeline-table', '');
    // notion-motion.md Round 54 §4: « and the month text follow the panel's end. The toolbar cannot read the panel's width.
    this.root?.style.setProperty('--blok-database-timeline-table-more', String(Math.max(properties.length - 1, 0)));
    // notion-motion.md Round 53 §3: the panel never scrolls sideways; a sideways wheel over it scrolls the chart.
    panel.addEventListener('wheel', (event) => {
      if (this.scroller === null || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) {
        return;
      }
      event.preventDefault();
      this.scroller.scrollLeft += event.deltaX;
    }, { passive: false });

    const header = document.createElement('div');

    header.setAttribute('data-blok-database-timeline-table-header', '');
    for (const property of properties) {
      const cell = document.createElement('div');

      const glyph = document.createElement('span');

      cell.setAttribute('data-property-id', property.id);
      glyph.setAttribute('data-blok-database-timeline-table-header-icon', '');
      glyph.setAttribute('aria-hidden', 'true');
      glyph.innerHTML = propertyTypeMeta(property.type).icon16;
      cell.append(glyph, property.name);
      header.appendChild(cell);
    }
    panel.appendChild(header);

    for (const group of this.sections) {
      if (this.options.grouped) {
        panel.appendChild(this.createGroupHeader(group, 'table'));
      }
      group.rows.forEach((row) => panel.appendChild(this.createTableRow(row, properties, group.key)));
      if (group.total > group.rows.length) {
        panel.appendChild(this.createSpacer());
      }
    }
    if (this.canEdit) {
      const add = document.createElement('button');

      add.type = 'button';
      add.setAttribute('data-blok-database-timeline-table-new', '');
      add.innerHTML = IconPlus16;
      add.append(this.t('tools.database.timelineNew'));
      panel.appendChild(add);
    }
    panel.appendChild(this.createTableFooter(properties));

    return panel;
  }

  private createTableFooter(properties: PropertyDefinition[]): HTMLElement {
    const footer = document.createElement('div');
    const shown = (property: PropertyDefinition): PropertyDefinition => this.options.cellContext?.valueProperty?.(property) ?? property;
    const calculations = resolveCalculations(this.options.view, this.options.schema.map(shown));
    const caps = resolveCountCaps(this.options.view);
    const rows = this.sections.flatMap((group) => group.rows);
    const handlers = this.options.handlers;

    footer.setAttribute('data-blok-database-timeline-table-footer', '');
    for (const property of properties) {
      const cell = document.createElement(this.canEdit && property.type !== 'button' ? 'button' : 'div');

      cell.setAttribute('data-blok-database-table-calc', '');
      cell.setAttribute('data-property-id', property.id);
      cell.setAttribute('data-type', property.type);
      if (cell instanceof HTMLButtonElement) {
        cell.type = 'button';
        cell.addEventListener('click', () => handlers?.openCalculationMenu?.(cell, property.id));
      }
      fillCalculationCell(cell, {
        fn: calculations.get(property.id), property, shown: shown(property), rows, i18n: this.options.i18n, locale: this.options.locale, capCounts: caps.has(property.id), editable: this.canEdit,
      });
      footer.appendChild(cell);
    }

    return footer;
  }

  private createTableRow(row: DatabaseRow, properties: PropertyDefinition[], groupKey: string): HTMLElement {
    const line = document.createElement('div');

    line.setAttribute('data-blok-database-timeline-table-row', '');
    line.setAttribute(DATA_ATTR.ownControls, '');
    line.setAttribute('data-row-id', row.id);
    line.setAttribute('data-group-key', groupKey);
    if (this.canEdit) {
      line.appendChild(createRowGutter(this.options.i18n, 'timeline-table-row', row.id));
    }
    const depth = this.options.depthOf?.(row.id) ?? 0;

    if (depth > 0) {
      line.setAttribute('data-subitem-depth', String(depth));
      line.style.setProperty('--blok-database-subitem-depth', String(depth));
    }
    for (const property of properties) {
      const cell = document.createElement('div');

      cell.setAttribute('data-property-id', property.id);
      if (property.id === this.options.titlePropertyId) {
        this.fillTitleCell(cell, row);
      } else {
        cell.appendChild(renderCellValue(property, readPropertyValue(row, property), {
          ...this.options.cellContext,
          i18n: this.options.i18n,
          readOnly: true,
          locale: this.options.locale,
          ...rowCellContext(row, property.id),
        }));
      }
      line.appendChild(cell);
    }

    return line;
  }

  /** A click anywhere in the cell edits the title; the text span anchors the comment badge. */
  private fillTitleCell(cell: HTMLElement, row: DatabaseRow): void {
    const title = document.createElement('span');

    cell.setAttribute('data-blok-database-timeline-table-title', '');
    // Takes focus when the row's menu closes (Round 114 §1 #6); Tab still skips it.
    cell.setAttribute('tabindex', '-1');
    title.setAttribute('data-blok-database-timeline-table-title-text', '');
    title.textContent = this.titleOf(row);
    cell.append(rowPageGlyph(row, this.rowHasBody(row.id), true) ?? '', title);
    if (this.options.commentBadges !== undefined) {
      syncCommentBadge(title, row.id, this.options.commentBadges, this.options.i18n);
    }
    // notion-motion.md Round 57 §5: the table's OPEN pill shows on row hover and opens the row.
    if (this.options.handlers !== undefined) {
      const open = createOpenButton();

      paintOpenButton(open, this.options.peek?.rowId() === row.id, this.options.view.openPagesIn ?? 'side', this.options.i18n);
      cell.appendChild(open);
    }
  }

  private createSpacer(): HTMLElement {
    const spacer = document.createElement('div');

    spacer.setAttribute('data-blok-database-timeline-spacer', '');

    return spacer;
  }

  private createScroller(): HTMLElement {
    const scroller = document.createElement('div');
    const canvas = document.createElement('div');

    scroller.setAttribute('data-blok-database-timeline-scroller', '');
    scroller.setAttribute('data-blok-keyboard-owner', '');
    scroller.tabIndex = 0;
    scroller.setAttribute('aria-label', this.t('tools.database.timelineLabel'));
    scroller.addEventListener('scroll', this.onScroll);
    this.scroller = scroller;

    canvas.setAttribute('data-blok-database-timeline-canvas', '');
    canvas.style.width = `${this.window.days * this.dayWidth}px`;
    canvas.style.setProperty('--blok-database-timeline-day', `${this.dayWidth}px`);
    canvas.appendChild(this.createHeader());
    const background = this.createBackground();

    canvas.appendChild(background);
    this.drawMonthLines(background);

    const firstDated = this.sections.flatMap((group) => group.rows).find((row) => this.spanOf(row) !== null)?.id;
    const { tableShown } = this;

    const lanes = { count: 0 };
    // notion-motion.md Round 76 §6: grouped with the table hidden, each group ends in its own "+ New".
    const groupLanes = this.options.grouped && !tableShown;

    for (const group of this.sections) {
      if (this.options.grouped) {
        canvas.appendChild(this.createGroupHeader(group, 'canvas'));
      }
      // findings C03: ungrouped with the table hidden, an undated item has no lane; the toolbar's "No date" lists it.
      // Round 76 §6: grouped, it keeps an empty lane.
      for (const row of group.rows.filter((r) => tableShown || this.options.grouped || this.spanOf(r) !== null)) {
        canvas.appendChild(this.createRow(row, group.key, row.id === firstDated));
        lanes.count += 1;
      }
      if (group.total > group.rows.length) {
        const more = document.createElement('button');

        more.type = 'button';
        more.setAttribute('data-blok-database-timeline-load-more', '');
        more.setAttribute('data-group-key', group.key);
        more.textContent = this.t('tools.database.timelineLoadMore');
        canvas.appendChild(more);
      }
      if (groupLanes && this.canEdit) {
        canvas.appendChild(this.createNewLane(group.key));
      }
    }
    canvas.toggleAttribute('data-grouped-lanes', groupLanes);
    if ((this.options.arrows ?? []).length > 0) {
      canvas.appendChild(this.createArrows());
    }
    if (this.canEdit && !groupLanes) {
      canvas.appendChild(this.createNewLane());
      // notion-motion.md Round 72 §2 B: measured ungrouped, with the table hidden.
      canvas.toggleAttribute('data-no-lanes', lanes.count === 0 && !this.options.grouped && !tableShown);
    }
    scroller.appendChild(canvas);

    return scroller;
  }

  /** findings C07: "+ New" is the canvas's last 36px lane, or each group's when grouped with the table hidden. */
  private createNewLane(groupKey?: string): HTMLElement {
    const lane = document.createElement('div');
    const add = document.createElement('button');

    lane.setAttribute('data-blok-database-timeline-new-lane', '');
    if (groupKey !== undefined) {
      lane.setAttribute('data-group-key', groupKey);
    }
    // With the table shown, "+ New" is the panel's last row; this lane only keeps the rows lined up.
    if (this.tableShown) {
      return lane;
    }
    add.type = 'button';
    add.setAttribute('data-blok-database-timeline-new', '');
    add.innerHTML = IconPlus16;
    add.append(this.t('tools.database.timelineNew'));

    // notion-motion.md Round 24 §4 Timeline: a hovered lane shows a ghost bar at the pointer's day.
    const ghost = document.createElement('div');

    ghost.setAttribute('data-blok-database-timeline-new-ghost', '');
    ghost.setAttribute('aria-hidden', 'true');
    lane.append(add, ghost);
    lane.addEventListener('pointermove', (event) => this.placeGhost(ghost, event.clientX));
    lane.addEventListener('pointerleave', () => {
      ghost.removeAttribute('data-day');
      ghost.removeAttribute('data-time');
      if (this.drag?.active !== true) {
        this.clearDragMarks();
      }
    });

    return lane;
  }

  private placeGhost(ghost: HTMLElement, x: number): void {
    const day = this.dayAt(x);
    const time = BY_TIME.has(this.zoom) ? this.slotAt(this.canvasOffset(x), day, this.zoom === 'hours' ? HOUR_MINUTES : SNAP_MINUTES) : undefined;

    if (this.drag?.active === true || (ghost.getAttribute('data-day') === day && ghost.getAttribute('data-time') === (time ?? null))) {
      return;
    }
    const write = this.newBar(day, time);
    const values = { start: write.start, end: write.end };
    const span = timelineSpan(values.start, values.end);

    if (span === null) {
      return;
    }
    const geometry = this.geometryOf(span, values);

    ghost.setAttribute('data-day', day);
    if (time === undefined) {
      ghost.removeAttribute('data-time');
    } else {
      ghost.setAttribute('data-time', time);
    }
    ghost.style.setProperty('inset-inline-start', `${geometry.offset}px`);
    ghost.style.setProperty('width', `${geometry.width}px`);
    // notion-motion.md Round 90 §1 #4: the ghost's pill names its days as a bar's does. Hours and Day show no pill.
    if (BY_TIME.has(this.zoom)) {
      return;
    }
    this.showRange(span, barGeometry(span, this.window.start, this.zoom), true, true);
  }

  /**
   * The slot at a canvas offset, floored, as `HH:mm`: 15 minutes (notion-motion.md Round 49 B7, B8).
   * The Hours ghost takes whole hours: Notion's snap there is unread.
   */
  private slotAt(offset: number, day: string, step = SNAP_MINUTES): string {
    const minutes = (offset - daysBetween(this.window.start, day) * this.dayWidth) / (this.dayWidth / DAY_MINUTES);
    const slot = Math.min(Math.max(Math.floor(minutes / step) * step, 0), DAY_MINUTES - step);
    const pad = (n: number): string => String(n).padStart(2, '0');

    return `${pad(Math.floor(slot / 60))}:${pad(slot % 60)}`;
  }

  /**
   * findings C07: a new bar's title is typed in the bar. Enter keeps the bar
   * selected; Escape keeps the name and leaves nothing selected, unless the
   * name is empty (notion-motion.md Round 71 §3).
   */
  editTitle(rowId: string): void {
    const barEl = this.rowsOf('[data-blok-database-timeline-bar]').find((el) => el.getAttribute('data-row-id') === rowId);
    const titleEl = barEl?.querySelector<HTMLElement>('[data-blok-database-timeline-bar-title]');

    if (!this.canEdit) {
      return;
    }
    if (barEl === undefined || titleEl === null || titleEl === undefined) {
      this.editTableTitle(rowId);

      return;
    }
    const original = titleEl.textContent ?? '';
    const escaped = { value: false };

    startInlineRename({
      target: titleEl,
      currentValue: original,
      allowEmpty: true,
      escapeCommits: true,
      label: this.t('tools.database.editCardTitle'),
      configureInput: (input) => {
        input.setAttribute('data-blok-database-timeline-title-input', '');
        input.setAttribute('placeholder', this.t('tools.database.cardNamePlaceholder'));
        input.addEventListener('keydown', (event) => {
          escaped.value = event.key === 'Escape';
        });
      },
      buildRestored: (title) => {
        const content = barEl.querySelector<HTMLElement>('[data-blok-database-timeline-bar-content]');

        if (content !== null) this.contentWidths.delete(content);

        return this.createBarTitle(title);
      },
      onCommit: (title) => {
        if (title !== original) {
          this.options.handlers?.renameRow?.(rowId, title);
        }
        if (!escaped.value || title === '') {
          this.options.handlers?.pickRow?.(rowId, false);
        }
      },
    });
  }

  /** notion-motion.md Round 50 §5: a row with no bar is named in the table's title editor, over its panel title. */
  private editTableTitle(rowId: string): void {
    const line = this.rowsOf('[data-blok-database-timeline-table-row]').find((el) => el.getAttribute('data-row-id') === rowId);
    const cell = line?.querySelector<HTMLElement>('[data-blok-database-timeline-table-title]');
    const property = this.options.schema.find((p) => p.id === this.options.titlePropertyId);
    const row = this.findRow(rowId);

    if (line === undefined || cell === null || cell === undefined || property === undefined || row === undefined) {
      return;
    }
    // Round 50 §5: a Name-only row is the anchor (Notion 281 over the 279 row). Round 51 §3: with more columns the
    // Name cell is, 280 at 359; that width comes from the cell's -1px end margin in database.css.
    const anchor = line.querySelectorAll(':scope > [data-property-id]').length === 1 ? line : cell;

    this.titleEditor?.close();
    this.titleEditor = openCellEditor(property, readPropertyValue(row, property), anchor, {
      ...this.options.cellContext,
      i18n: this.options.i18n,
      readOnly: false,
      locale: this.options.locale,
      coverCell: true,
      onCommit: (title) => this.options.handlers?.renameRow?.(rowId, typeof title === 'string' ? title : ''),
    });
  }

  private createBarTitle(title: string): HTMLElement {
    const titleEl = document.createElement('span');

    titleEl.setAttribute('data-blok-database-timeline-bar-title', '');
    titleEl.textContent = title;
    if (title === '') {
      titleEl.setAttribute('data-placeholder', this.t('tools.database.cardTitlePlaceholder'));
    }

    return titleEl;
  }

  /**
   * One arrow per dependency, as Notion draws it: out of the blocker's end,
   * down (or up) to the blocked row, into its start. Days place it across;
   * rows place it down, once the canvas has a layout. An arrow into an item
   * that starts before its blocker ends is a conflict.
   */
  private createArrows(): HTMLElement {
    const layer = document.createElement('div');
    const svg = document.createElementNS(SVG_NS, 'svg');

    layer.setAttribute('data-blok-database-timeline-arrows', '');
    layer.setAttribute('aria-hidden', 'true');
    layer.appendChild(svg);
    for (const { from, to } of this.options.arrows ?? []) {
      const source = this.findRow(from);
      const target = this.findRow(to);
      const fromSpan = source === undefined ? null : this.spanOf(source);
      const toSpan = target === undefined ? null : this.spanOf(target);

      if (source === undefined || target === undefined || fromSpan === null || toSpan === null) continue;
      const out = barGeometry(this.drawnSpan(fromSpan, this.valuesOf(source)), this.window.start, this.zoom);
      const into = barGeometry(this.drawnSpan(toSpan, this.valuesOf(target)), this.window.start, this.zoom);
      const arrow = document.createElementNS(SVG_NS, 'g');

      arrow.setAttribute('data-blok-database-timeline-arrow', '');
      arrow.setAttribute('data-from', from);
      arrow.setAttribute('data-to', to);
      arrow.toggleAttribute('data-conflict', toSpan.start <= fromSpan.end);
      arrow.style.setProperty('--blok-database-arrow-from', `${out.offset + out.width}px`);
      arrow.style.setProperty('--blok-database-arrow-to', `${into.offset}px`);
      // The clear stroke first: the drawn parts sit over it.
      for (const [part, tag] of [['hit', 'path'], ['line', 'path'], ['head', 'polyline']]) {
        const segment = document.createElementNS(SVG_NS, tag);

        segment.setAttribute('data-blok-database-timeline-arrow-part', part);
        arrow.appendChild(segment);
      }
      const remove = document.createElementNS(SVG_NS, 'foreignObject');

      remove.setAttribute('data-blok-database-timeline-arrow-part', 'remove');
      remove.setAttribute('width', '16');
      remove.setAttribute('height', '16');
      remove.innerHTML = `<span>${IconClearContentsFilled16}</span>`;
      arrow.appendChild(remove);
      svg.appendChild(arrow);
    }
    queueMicrotask(() => this.placeArrows(layer));

    return layer;
  }

  /** The rows' vertical middles, read from the layout. */
  private placeArrows(layer: HTMLElement): void {
    const middle = (rowId: string | null): number | null => {
      const line = this.rowsOf('[data-blok-database-timeline-row]').find((el) => el.getAttribute('data-row-id') === rowId);

      return line === undefined ? null : line.offsetTop + line.offsetHeight / 2;
    };

    layer.querySelectorAll<SVGGElement>('[data-blok-database-timeline-arrow]').forEach((arrow) => {
      const y1 = middle(arrow.getAttribute('data-from'));
      const y2 = middle(arrow.getAttribute('data-to'));

      if (y1 === null || y2 === null) return;
      const x1 = parseFloat(arrow.style.getPropertyValue('--blok-database-arrow-from'));
      const x2 = parseFloat(arrow.style.getPropertyValue('--blok-database-arrow-to'));
      const { line, head } = dependencyArrow(x1, y1, x2, y2);
      const part = (name: string): Element | null => arrow.querySelector(`[data-blok-database-timeline-arrow-part="${name}"]`);

      part('hit')?.setAttribute('d', line);
      part('line')?.setAttribute('d', line);
      part('head')?.setAttribute('points', head);
      // Notion's mark: a 16px box on the arrow's end, its centre 8px before the target and 2px above the row's middle.
      part('remove')?.setAttribute('x', String(x2 - 16));
      part('remove')?.setAttribute('y', String(y2 - 10));
    });
  }

  private createHeader(): HTMLElement {
    const header = document.createElement('div');
    const { groups, units } = headerUnits(this.window, this.zoom, this.options.locale ?? 'en-US');
    // notion-motion.md Round 34 §5 and Round 47 A1b: Hours and Day zooms centre each tick on its time; the text sits in a span the now label measures against.
    const ticks = this.zoom === 'hours' || this.zoom === 'day';
    // Round 48 A4: Quarter, Year and 5 Years centre each label on its unit's start line too.
    const centred = ticks || ON_START_LINE.has(this.zoom);
    const line = (attr: string, items: typeof groups, centred = false): HTMLElement => {
      const el = document.createElement('div');

      el.setAttribute(attr, '');
      for (const item of items) {
        const label = document.createElement('div');

        label.setAttribute('data-day', item.day);
        label.style.insetInlineStart = `${centred ? item.offset - item.width / 2 : item.offset}px`;
        label.style.width = `${item.width}px`;
        if (centred) {
          label.appendChild(this.tickText(item.label, item.period));
        } else if (item.weekday !== undefined) {
          label.appendChild(this.weekdayText(item.weekday, item.label));
        } else {
          label.textContent = item.label;
        }
        el.appendChild(label);
      }

      return el;
    };

    header.setAttribute('data-blok-database-timeline-header', '');
    header.setAttribute('aria-hidden', 'true');
    // findings C06: at day-level zooms the toolbar names the month, so the header has no month row.
    if (!ONE_HEADER_ROW.has(this.zoom)) {
      header.append(line('data-blok-database-timeline-groups', groups));
    }
    const unitsRow = line('data-blok-database-timeline-units', units, centred);

    header.append(unitsRow);

    const todayIndex = daysBetween(this.window.start, this.options.today);

    this.nowLabel = null;
    this.todayDot = null;
    // r33-timeline-nowline-hours-1.raw: Notion's Hours header has the now label and no day pill.
    if (ticks && todayIndex >= 0 && todayIndex < this.window.days) {
      const label = document.createElement('div');

      label.setAttribute('data-blok-database-timeline-now-label', '');
      label.appendChild(document.createElement('span'));
      unitsRow.appendChild(label);
      this.nowLabel = label;
    } else if (todayIndex >= 0 && todayIndex < this.window.days) {
      const dot = document.createElement('div');
      // notion-motion.md Round 48 A4: in Week and Bi-week the circle sits on today's number, after its letter.
      const number = unitsRow.querySelector(`:scope > [data-day="${this.options.today}"] [data-blok-database-timeline-day-number]`);

      dot.setAttribute('data-blok-database-timeline-today-dot', '');
      dot.textContent = new Intl.DateTimeFormat(this.options.locale ?? 'en-US', { day: 'numeric' }).format(toLocalDate(this.options.today));
      if (number !== null) {
        number.appendChild(dot);
      } else {
        // Round 48 A4: on today's start line in Quarter, Year and 5 Years; mid-day in Month.
        dot.style.insetInlineStart = `${todayIndex * this.dayWidth + (ON_START_LINE.has(this.zoom) ? 0 : this.dayWidth / 2)}px`;
        header.appendChild(dot);
      }
      this.todayDot = dot;
    }

    return header;
  }

  /** Week and Bi-week: "M 16", the letter then the number, in one span `hideCoveredTicks` measures. */
  private weekdayText(weekday: string, label: string): HTMLElement {
    const text = document.createElement('span');
    const letter = document.createElement('span');
    const number = document.createElement('span');

    letter.setAttribute('data-blok-database-timeline-weekday', '');
    letter.textContent = weekday;
    number.setAttribute('data-blok-database-timeline-day-number', '');
    number.textContent = label;
    text.append(letter, number);

    return text;
  }

  /** A tick's text. Its "AM"/"PM" gets its own span; `hideCoveredTicks` measures the outer one. */
  private tickText(label: string, period: string | undefined): HTMLElement {
    const text = document.createElement('span');
    const at = period === undefined ? -1 : label.lastIndexOf(period);

    if (period === undefined || at < 0) {
      text.textContent = label;

      return text;
    }
    const mark = document.createElement('span');

    mark.setAttribute('data-blok-database-timeline-day-period', '');
    mark.textContent = period;
    text.append(label.slice(0, at), mark, label.slice(at + period.length));

    return text;
  }

  /** Weekend columns and the today line, behind the rows. */
  private createBackground(): HTMLElement {
    const layer = document.createElement('div');

    layer.setAttribute('data-blok-database-timeline-background', '');
    layer.setAttribute('aria-hidden', 'true');
    // notion-motion.md Round 35 Part B: Notion's Hours body is the bare canvas on a Sunday too.
    const weekends = DAY_LEVEL.has(this.zoom) && this.zoom !== 'hours'
      ? Array.from({ length: this.window.days }, (_, i) => i).filter((i) => isWeekend(addDays(this.window.start, i)))
      : [];

    for (const i of weekends) {
      const column = document.createElement('div');

      column.setAttribute('data-blok-database-timeline-weekend', '');
      column.style.insetInlineStart = `${i * this.dayWidth}px`;
      layer.appendChild(column);
    }

    // notion-motion.md Round 35 Part B (r35-timeline-hours-grid.raw): a line on every 15-minute tick, body only.
    // Round 48 A3: Day every hour, Week every day.
    const linesPerDay = GRID_LINES_PER_DAY[this.zoom];

    if (linesPerDay !== undefined) {
      const tick = this.dayWidth / linesPerDay;

      layer.append(...Array.from({ length: this.window.days * linesPerDay }, (_, i) => {
        const line = document.createElement('div');

        line.setAttribute('data-blok-database-timeline-tick-line', '');
        line.style.insetInlineStart = `${i * tick}px`;

        return line;
      }));
    }

    const todayIndex = daysBetween(this.window.start, this.options.today);

    clearTimeout(this.nowTimer);
    if (todayIndex >= 0 && todayIndex < this.window.days) {
      const line = document.createElement('div');

      line.setAttribute('data-blok-database-timeline-today-line', '');
      layer.appendChild(line);
      this.nowLine = line;
      this.placeNowLine(todayIndex);
    }

    return layer;
  }

  private createGroupHeader(group: TimelineGroup, where: 'table' | 'canvas'): HTMLElement {
    const header = document.createElement('div');

    header.setAttribute(where === 'canvas' ? 'data-blok-database-timeline-group' : 'data-blok-database-timeline-table-group', '');
    header.setAttribute('data-group-key', group.key);

    const label = document.createElement('div');

    label.setAttribute('data-blok-database-timeline-group-label', '');
    if (group.option !== undefined) {
      label.appendChild(createOptionPill(group.option));
    } else {
      label.textContent = group.label;
    }

    const count = document.createElement('span');

    count.setAttribute('data-blok-database-timeline-group-count', '');
    count.textContent = String(group.total);
    label.appendChild(count);
    header.appendChild(label);

    return header;
  }

  private rowHasBody(rowId: string): boolean {
    return this.options.cellContext?.rowHasBody?.(rowId) === true;
  }

  private titleOf(row: DatabaseRow): string {
    const title = row.properties[this.options.titlePropertyId];

    return typeof title === 'string' ? title : '';
  }

  private spanOf(row: DatabaseRow): EventSpan | null {
    const startId = this.options.startPropertyId;
    const endId = this.options.endPropertyId;

    if (startId === undefined) {
      return null;
    }

    return timelineSpan(row.properties[startId], endId === undefined ? undefined : row.properties[endId] ?? null);
  }

  private createRow(row: DatabaseRow, groupKey: string, tabbable: boolean): HTMLElement {
    const line = document.createElement('div');
    const span = this.spanOf(row);

    line.setAttribute('data-blok-database-timeline-row', '');
    line.setAttribute('data-row-id', row.id);
    line.setAttribute('data-group-key', groupKey);

    const edge = document.createElement('div');

    edge.setAttribute('data-blok-database-timeline-row-edge', '');
    // No ⋮⋮ in a lane: Notion's only row handle is the table panel's (r8-notion.md §5).
    edge.appendChild(this.createOffscreenArrow('before'));
    line.appendChild(edge);

    if (span !== null) {
      line.appendChild(this.createBar(row, span, tabbable));
    } else if (this.canEdit) {
      this.addNoDatePlaceholder(line, row);
    }

    const end = document.createElement('div');

    end.setAttribute('data-blok-database-timeline-row-end', '');
    end.appendChild(this.createOffscreenArrow('after'));
    line.appendChild(end);

    return line;
  }

  /** The press on an undated row's placeholder, until its release places the bar. */
  private placing: { rowId: string; day: string } | null = null;

  /** r6-notion-b item 19: a hovered undated lane shows a bar named after the row, 5 days from the hovered day. */
  private addNoDatePlaceholder(line: HTMLElement, row: DatabaseRow): void {
    const ghost = document.createElement('div');

    ghost.setAttribute('data-blok-database-timeline-no-date-ghost', '');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.textContent = this.titleOf(row);
    line.appendChild(ghost);
    line.addEventListener('pointermove', (event) => {
      if (this.placing === null) this.placeGhost(ghost, event.clientX);
    });
    line.addEventListener('pointerleave', () => {
      if (this.placing !== null) return;
      ghost.removeAttribute('data-day');
      ghost.removeAttribute('data-time');
      if (this.drag?.active !== true) this.clearDragMarks();
    });
  }

  /** Notion places the placeholder's days on release, wherever the pointer is let go; a drag does not stretch it. */
  private readonly placeOnRelease = (): void => {
    const placing = this.placing;

    this.stopPlacing();
    if (placing !== null) this.options.handlers?.writeDates(placing.rowId, this.newBar(placing.day));
  };

  private readonly stopPlacing = (): void => {
    this.placing = null;
    document.removeEventListener('pointerup', this.placeOnRelease);
    document.removeEventListener('pointercancel', this.stopPlacing);
  };

  private createOffscreenArrow(side: 'before' | 'after'): HTMLElement {
    const arrow = document.createElement('button');

    arrow.type = 'button';
    arrow.hidden = true;
    arrow.tabIndex = -1;
    arrow.setAttribute('data-blok-database-timeline-offscreen', side);
    arrow.setAttribute('aria-label', this.t(side === 'before' ? 'tools.database.timelineJumpBack' : 'tools.database.timelineJumpForward'));
    arrow.innerHTML = side === 'before' ? IconArrowLeftSmall16 : IconArrowRightSmall16;

    return arrow;
  }

  private createBar(row: DatabaseRow, span: EventSpan, tabbable: boolean): HTMLElement {
    const el = document.createElement('div');
    const { offset, width } = this.geometryOf(span, this.valuesOf(row));
    const title = this.titleOf(row);

    el.setAttribute('data-blok-database-timeline-bar', '');
    el.setAttribute('data-row-id', row.id);
    el.setAttribute('role', 'button');
    el.tabIndex = tabbable ? 0 : -1;
    el.style.insetInlineStart = `${offset}px`;
    el.style.width = `${width}px`;

    if (this.canEdit) {
      el.appendChild(this.createHandle('start'));
    }

    el.appendChild(this.createBarChip('start'));

    const titleEl = this.createBarTitle(title);
    const icon = showsPageIcon(this.options.view) ? pageIconElement(row) : null;

    const content = document.createElement('span');

    content.setAttribute('data-blok-database-timeline-bar-content', '');
    if (icon !== null) {
      content.appendChild(icon);
    }
    content.appendChild(titleEl);
    el.appendChild(content);

    for (const property of this.barProperties()) {
      const cell = renderCellValue(property, readPropertyValue(row, property), {
        ...this.options.cellContext,
        i18n: this.options.i18n,
        readOnly: true,
        locale: this.options.locale,
        shortUrls: true,
        ...rowCellContext(row, property.id),
      });

      showAvatarsOnly(cell);
      cell.querySelectorAll('[data-blok-database-file-chip]').forEach((chip) => chip.prepend(fileChipIcon()));
      if (!cell.hasAttribute('data-empty')) {
        const item = document.createElement('span');

        item.setAttribute('data-blok-database-timeline-bar-property', '');
        item.setAttribute('data-property-id', property.id);
        item.appendChild(cell);
        content.appendChild(item);
      }
    }

    el.appendChild(this.createBarChip('end'));
    if (this.canEdit) {
      el.appendChild(this.createHandle('end'));
    }
    if (this.canEdit && this.options.handlers?.link !== undefined) {
      const link = document.createElement('span');

      // Just past the end edge, so it never takes the resize zone.
      link.setAttribute('data-blok-database-timeline-link-handle', '');
      link.toggleAttribute('data-linked', (this.options.arrows ?? []).some((arrow) => arrow.from === row.id || arrow.to === row.id));
      link.setAttribute('aria-hidden', 'true');
      link.innerHTML = IconChevronRight20;
      // The hover rule keys on this, not on `svg`: a tag after :hover restyles every icon under any hovered element.
      link.querySelector('svg')?.setAttribute('data-blok-database-timeline-link-glyph', '');
      el.appendChild(link);
    }

    return el;
  }

  private createBarChip(side: 'start' | 'end'): HTMLElement {
    const chip = document.createElement('span');

    chip.setAttribute('data-blok-database-timeline-bar-chip', side);
    chip.setAttribute('aria-hidden', 'true');
    chip.innerHTML = side === 'start' ? IconArrowLeftSmall16 : IconArrowRightSmall16;

    return chip;
  }

  private barProperties(): PropertyDefinition[] {
    return resolveViewProperties(this.options.view, this.options.schema)
      .filter((p) => p.visible && p.id !== this.options.titlePropertyId)
      .flatMap((p) => this.options.schema.filter((property) => property.id === p.id));
  }

  private createHandle(edge: 'start' | 'end'): HTMLElement {
    const handle = document.createElement('span');

    handle.setAttribute('data-blok-database-timeline-resize', edge);
    handle.setAttribute('aria-hidden', 'true');

    return handle;
  }

  private rowsOf(attr: string): HTMLElement[] {
    return [...(this.root?.querySelectorAll<HTMLElement>(attr) ?? [])];
  }

  private findRow(rowId: string): DatabaseRow | undefined {
    for (const group of this.sections) {
      const found = group.rows.find((r) => r.id === rowId);

      if (found !== undefined) {
        return found;
      }
    }

    return undefined;
  }

  /** Scroll position measured from the inline start, whatever the direction. */
  private get scrollStart(): number {
    const left = this.scroller?.scrollLeft ?? 0;

    return this.rtl ? -left : left;
  }

  private set scrollStart(value: number) {
    if (this.scroller !== null) {
      this.scroller.scrollLeft = this.rtl ? -value : value;
    }
  }

  /**
   * The scroller's inline start in window px, negated in RTL.
   * Not measured from the view: its box widens to the left when the table panel opens.
   */
  private chartStart(): number {
    const chart = this.scroller?.getBoundingClientRect();

    if (chart === undefined) {
      return 0;
    }

    return this.rtl ? -chart.right : chart.left;
  }

  private scrollToDay(day: string, align: 'center' | 'start' | 'end'): void {
    const offset = daysBetween(this.window.start, day) * this.dayWidth;
    const viewport = this.scroller?.clientWidth ?? 0;
    // A day of room beside the day, unless the two would not fit on screen (Day and Hours zooms). Blok's own choice: Notion's Day jump is unmeasured.
    const room = 2 * this.dayWidth <= viewport ? this.dayWidth : 0;
    const target = {
      center: offset - viewport / 2,
      start: offset - room,
      end: offset + this.dayWidth + room - viewport,
    }[align];

    this.recentring = true;
    this.scrollStart = Math.max(0, target);
    this.recentring = false;
    this.refreshOffscreen();
  }

  /** Read once for each drawn bar. A name typed in the bar drops its entry. */
  private readonly contentWidths = new WeakMap<HTMLElement, number>();

  /** Shows the arrow on each row whose bar lies off screen. */
  refreshOffscreen(): void {
    if (this.scroller === null) {
      return;
    }

    const scrollStart = this.scrollStart;
    const viewport = this.scroller.clientWidth;
    const range = visibleRange({ scrollStart, viewport, windowStart: this.window.start, zoom: this.zoom });

    const month = this.root?.querySelector('[data-blok-database-timeline-month]');

    if (month !== null && month !== undefined && viewport > 0) {
      month.textContent = this.monthLabel(range.first);
    }

    // All reads come before the writes, so a scroll lays the page out at most once.
    const lines = this.rowsOf('[data-blok-database-timeline-row]').map((line) => {
      const row = this.findRow(line.getAttribute('data-row-id') ?? '');
      const span = row === undefined ? null : this.spanOf(row);
      const side = span === null || row === undefined || viewport === 0 ? null : offscreenSide(this.drawnSpan(span, this.valuesOf(row)), range);

      const geometry = row === undefined || span === null ? null : this.geometryOf(span, this.valuesOf(row));
      const barEl = line.querySelector('[data-blok-database-timeline-bar]');
      const shown = geometry !== null && side === null;
      const cutStart = shown && geometry.offset < scrollStart;
      const cutEnd = shown && geometry.offset + geometry.width > scrollStart + viewport;

      return { line, side, barEl, cutStart, cutEnd, nameAtEnd: cutEnd && this.contentEnd(barEl, geometry.offset - scrollStart, cutStart) > viewport - BAR_CHIP_ROOM };
    });

    for (const { line, side, barEl, cutStart, cutEnd, nameAtEnd } of lines) {
      line.querySelectorAll('[data-blok-database-timeline-offscreen]').forEach((arrow) => {
        arrow.toggleAttribute('hidden', arrow.getAttribute('data-blok-database-timeline-offscreen') !== side);
      });
      barEl?.toggleAttribute('data-before-screen', side === 'before');
      barEl?.toggleAttribute('data-clipped-start', cutStart);
      barEl?.toggleAttribute('data-clipped-end', cutEnd);
      barEl?.toggleAttribute('data-name-at-end', nameAtEnd);
    }
  }

  /** Where the bar's icon, title and values end, from the screen's start. `x` is the bar's own start. */
  private contentEnd(barEl: Element | null, x: number, cutStart: boolean): number {
    const content = barEl?.querySelector<HTMLElement>('[data-blok-database-timeline-bar-content]') ?? null;

    if (content === null) {
      return 0;
    }
    const width = this.contentWidths.get(content) ?? content.offsetWidth;

    this.contentWidths.set(content, width);

    return (cutStart ? BAR_CHIP_ROOM : x) + BAR_PADDING + width;
  }

  private readonly onScroll = (): void => {
    this.refreshOffscreen();

    const scroller = this.scroller;

    if (this.recentring || scroller === null || scroller.clientWidth === 0) {
      return;
    }

    const total = this.window.days * this.dayWidth;
    const start = this.scrollStart;
    const near = total * EDGE_SHARE;

    if (start < near || start + scroller.clientWidth > total - near) {
      const middle = addDays(this.window.start, Math.floor((start + scroller.clientWidth / 2) / this.dayWidth));

      this.options.handlers?.navigate(middle);
    }
  };

  private stepScreen(direction: 1 | -1): void {
    this.scrollStart = this.scrollStart + direction * (this.scroller?.clientWidth ?? 0);
  }

  /** Brings a bar's start, or with `side` "end" its end, onto the screen. */
  private jumpTo(rowId: string, side: 'start' | 'end' = 'start'): void {
    const row = this.findRow(rowId);
    const span = row === undefined ? null : this.spanOf(row);

    if (row === undefined || span === null) {
      return;
    }

    const day = this.drawnSpan(span, this.valuesOf(row))[side];
    const index = daysBetween(this.window.start, day);

    if (index < 0 || index >= this.window.days) {
      this.options.handlers?.navigate(day);

      return;
    }
    this.scrollToDay(day, side);
  }

  private readonly onClick = (event: MouseEvent): void => {
    if (this.suppressClick) {
      this.suppressClick = false;

      return;
    }

    const target = event.target instanceof Element ? event.target : null;
    const handlers = this.options.handlers;

    if (target === null || handlers === undefined) {
      return;
    }

    const actions: Array<[string, (el: Element) => void]> = [
      ['[data-blok-database-timeline-table-toggle]', () => handlers.toggleTable(this.origin)],
      ['[data-blok-database-timeline-zoom]', (el) => {
        if (el instanceof HTMLElement) {
          handlers.openZoomMenu(el);
        }
      }],
      ['[data-blok-database-timeline-today]', () => handlers.navigate(this.options.today)],
      // Unmeasured in Notion: the step is one screen.
      ['[data-blok-database-timeline-prev]', () => this.stepScreen(-1)],
      ['[data-blok-database-timeline-next]', () => this.stepScreen(1)],
      // notion-motion.md Round 25 §4: the ghost's bar starts on the hovered day.
      ['[data-blok-database-timeline-new], [data-blok-database-timeline-new-ghost], [data-blok-database-timeline-table-new]', (el) => {
        // notion-motion.md Round 49 B8, Round 50 §5: the panel's "+ New" row gets no date, at Day and Month zoom.
        const undated = el.hasAttribute('data-blok-database-timeline-table-new');

        if (this.canEdit) {
          const lane = el.closest('[data-blok-database-timeline-new-lane][data-group-key]')?.getAttribute('data-group-key');
          const groupKey = lane ?? (this.options.grouped ? this.options.groups[0]?.key ?? null : null);

          handlers.addRow(groupKey, undated ? {} : this.newBar(el.getAttribute('data-day') ?? undefined, el.getAttribute('data-time') ?? undefined));
        }
      }],
      ['[data-blok-database-timeline-load-more]', (el) => handlers.loadMore(el.getAttribute('data-group-key') ?? '')],
      [
        '[data-blok-database-timeline-offscreen], [data-blok-database-timeline-bar-chip]',
        (el) => this.jumpTo(el.closest('[data-row-id]')?.getAttribute('data-row-id') ?? '', el.getAttribute('data-blok-database-timeline-bar-chip') === 'end' ? 'end' : 'start'),
      ],
      ['[data-blok-database-timeline-table-row-add]', (el) => {
        const line = el.closest('[data-blok-database-timeline-table-row]');
        const rowId = line?.getAttribute('data-row-id');

        if (rowId !== null && rowId !== undefined) handlers.addRowBelow?.(this.options.grouped ? line?.getAttribute('data-group-key') ?? null : null, rowId);
      }],
      ['[data-blok-database-timeline-table-row-handle]', (el) => {
        const line = el.closest<HTMLElement>('[data-blok-database-timeline-table-row]');
        const rowId = line?.getAttribute('data-row-id');

        if (el instanceof HTMLElement && line !== null && rowId !== null && rowId !== undefined) handlers.openRowMenu?.(el, line, rowId);
      }],
      ['[data-blok-database-table-open]', (el) => pressOpenButton(el, el.closest('[data-row-id]')?.getAttribute('data-row-id') ?? '', this.options.peek, handlers.openRow)],
      ['[data-blok-database-timeline-table-title], [data-blok-database-timeline-bar]', (el) => {
        const rowId = el.closest('[data-row-id]')?.getAttribute('data-row-id');

        if (rowId === null || rowId === undefined) {
          return;
        }
        // notion-motion.md Round 56 §9: a panel title click or Cmd+click edits the title in place; no peek.
        // Read-only and Shift+click on a panel title are unmeasured, so they keep the peek and the pick.
        if (this.canEdit && !event.shiftKey && el.hasAttribute('data-blok-database-timeline-table-title')) {
          this.editTableTitle(rowId);

          return;
        }
        // notion-motion.md Round 54 §3: Shift+click picks a range; Cmd+click picks and opens nothing.
        if (event.metaKey || event.ctrlKey) {
          return;
        }
        if (event.shiftKey && handlers.pickRow !== undefined) {
          handlers.pickRow(rowId, true);
        } else {
          handlers.openRow(rowId);
        }
      }],
    ];

    for (const [selector, run] of actions) {
      const el = target.closest(selector);

      if (el !== null) {
        run(el);

        return;
      }
    }
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    const target = event.target instanceof HTMLElement ? event.target : null;

    if (target === null || event.metaKey || event.ctrlKey || event.altKey || target.closest('input, textarea, [contenteditable="true"]') !== null) {
      return;
    }

    if (target.hasAttribute('data-blok-database-timeline-bar') && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      target.click();

      return;
    }

    if (target.closest('[data-blok-database-timeline-scroller]') === null) {
      return;
    }

    if (event.key === '+' || event.key === '=' || event.key === '-') {
      event.preventDefault();
      this.options.handlers?.setZoom(zoomStep(this.zoom, event.key === '-' ? -1 : 1));

      return;
    }

    // Notion: Left and Right leave the bars and the canvas alone. Panning is Shift+wheel and drag.
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();

      return;
    }

    if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && target.hasAttribute('data-blok-database-timeline-bar')) {
      const all = this.rowsOf('[data-blok-database-timeline-bar]');
      const next = all[all.indexOf(target) + (event.key === 'ArrowDown' ? 1 : -1)];

      event.preventDefault();
      if (next !== undefined) {
        all.forEach((el) => el.setAttribute('tabindex', el === next ? '0' : '-1'));
        next.focus();
        this.selectByKey(all, next, event.shiftKey ? this.selectionAnchor ?? target : next);
      }
    }
  };

  /** Arrows select the bar they reach; Shift+Arrow selects from the anchor to it. The halo is the gray selection. */
  private selectByKey(bars: HTMLElement[], target: HTMLElement, anchor: HTMLElement): void {
    const lasso = this.options.handlers?.lassoRows;

    if (this.options.readOnly || lasso === undefined) {
      return;
    }
    // A redraw may have dropped the old anchor: start again from the target.
    const start = bars.includes(anchor) ? anchor : target;
    const [from, to] = [bars.indexOf(start), bars.indexOf(target)].sort((a, b) => a - b);

    this.selectionAnchor = start;
    lasso(bars.slice(from, to + 1).map((el) => el.getAttribute('data-row-id') ?? ''));
  }

  /** Pixels from the canvas start to a pointer, from the canvas box. */
  private canvasOffset(x: number): number {
    const box = this.root?.querySelector('[data-blok-database-timeline-canvas]')?.getBoundingClientRect();
    const edge = this.rtl ? (box?.right ?? 0) - x : x - (box?.left ?? 0);

    return box === undefined ? 0 : edge;
  }

  /** The day under a pointer. */
  private dayAt(x: number): string {
    return addDays(this.window.start, Math.floor(this.canvasOffset(x) / this.dayWidth));
  }


  /**
   * The days a bar covers on screen. notion-motion.md Round 54 §1: Day zoom draws an all-day range
   * to its end date's 00:00, so its last drawn day is the one before. Month and Week draw through it.
   */
  private drawnSpan(span: EventSpan, values: BarValues): EventSpan {
    if (this.zoom !== 'day' || span.end <= span.start || hourBarGeometry(values, this.window.start) !== null) {
      return span;
    }

    return { start: span.start, end: addDays(span.end, -1) };
  }

  /** Hours and Day zooms place a timed value by its time; every other case by whole days. */
  private geometryOf(span: EventSpan, values: BarValues): { offset: number; width: number } {
    const geometry = (BY_TIME.has(this.zoom) ? hourBarGeometry(values, this.window.start, this.dayWidth) : null)
      ?? barGeometry(this.drawnSpan(span, values), this.window.start, this.zoom);

    if (ON_START_LINE.has(this.zoom)) {
      return { offset: geometry.offset + FAR_BAR_INSET, width: Math.max(geometry.width - FAR_BAR_TRIM, FAR_BAR_MIN) };
    }

    // Round 51 §4: Hours is as wide (288.7 of an hour).
    if (this.zoom === 'hours') {
      return { offset: geometry.offset + HOURS_BAR_START, width: geometry.width - BAR_TRIM };
    }

    return MONTH_IN_TOOLBAR.has(this.zoom) ? { offset: geometry.offset + BAR_START, width: geometry.width - BAR_TRIM } : geometry;
  }

  private valuesOf(row: DatabaseRow): BarValues {
    const endId = this.options.endPropertyId;

    return { start: this.options.startPropertyId === undefined ? undefined : row.properties[this.options.startPropertyId], end: endId === undefined ? undefined : row.properties[endId] ?? null };
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || !this.canEdit || !(event.target instanceof Element)) {
      return;
    }

    // The panel row's ⋮⋮ drags the row; panel rows and lanes share their y.
    const handle = event.target.closest('[data-blok-database-timeline-table-row-handle]');

    if (handle !== null && this.canReorder) {
      const line = handle.closest('[data-blok-database-timeline-table-row]');

      this.drag = {
        kind: 'row',
        rowId: line?.getAttribute('data-row-id') ?? '',
        fromGroupKey: line?.getAttribute('data-group-key') ?? '',
        startX: event.clientX,
        startY: event.clientY,
        active: false,
        target: null,
      };
      this.listen();

      return;
    }

    const placeholder = event.target.closest('[data-blok-database-timeline-no-date-ghost]');
    const placeDay = placeholder?.getAttribute('data-day');
    const placeRow = placeholder?.closest('[data-row-id]')?.getAttribute('data-row-id');

    if (typeof placeDay === 'string' && typeof placeRow === 'string') {
      this.stopPlacing();
      this.placing = { rowId: placeRow, day: placeDay };
      document.addEventListener('pointerup', this.placeOnRelease);
      document.addEventListener('pointercancel', this.stopPlacing);

      return;
    }

    const barEl = event.target.closest('[data-blok-database-timeline-bar]');
    const rowId = barEl?.getAttribute('data-row-id');

    if (rowId === null || rowId === undefined) {
      return;
    }

    if (event.target.closest('[data-blok-database-timeline-link-handle]') !== null) {
      this.drag = { kind: 'link', rowId, startX: event.clientX, startY: event.clientY, active: false };
      this.listen();

      return;
    }

    const edge = event.target.closest('[data-blok-database-timeline-resize]')?.getAttribute('data-blok-database-timeline-resize');
    const grabDay = this.dayAt(event.clientX);
    const grabPx = this.canvasOffset(event.clientX);

    const mode = edge === 'start' || edge === 'end' ? edge : 'move';
    const selected = mode === 'move' && this.options.handlers?.writeDatesMany !== undefined ? this.options.handlers.selected?.() ?? [] : [];

    this.drag = {
      kind: 'bar',
      rowId,
      mode,
      grabDay,
      grabPx,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      overDay: grabDay,
      overPx: grabPx,
      carried: selected.includes(rowId) ? selected.filter((id) => id !== rowId && this.barValues(id) !== null) : [],
    };
    // notion-motion.md Round 48 A8: an edge press selects the bar at once; a moved bar only after the drop.
    if (this.drag.mode !== 'move') {
      if (this.zoom === 'hours') this.clearRange();
      this.options.handlers?.landRow?.(rowId);
      // A hovered edge's readout now belongs to the drag: leaving the edge mid-resize must not drop it.
      this.dropHeldReadout();
      this.readEdge(rowId, this.drag.mode);
    }
    this.listen();
  };

  private listen(): void {
    document.addEventListener('pointermove', this.onPointerMove);
    document.addEventListener('pointerup', this.onPointerUp);
    document.addEventListener('pointercancel', this.cancelDrag);
    // Window capture: an edge press picks the bar, and the pick's document-capture Escape would take the key first.
    window.addEventListener('keydown', this.onDragKeyDown, true);
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    const drag = this.drag;

    if (drag === null) {
      return;
    }

    if (!drag.active) {
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < DRAG_THRESHOLD) {
        return;
      }
      drag.active = true;
      this.root?.setAttribute('data-dragging', drag.kind === 'bar' ? drag.mode : drag.kind);
      this.partsOf(drag.rowId).forEach((el) => el.setAttribute('data-dragging', ''));
      if (drag.kind === 'bar') {
        drag.carried.forEach((id) => this.partsOf(id).forEach((el) => el.setAttribute('data-dragging', '')));
        const scroller = this.root?.querySelector<HTMLElement>('[data-blok-database-timeline-scroller]');
        const box = scroller?.getBoundingClientRect();

        drag.scroll = scroller === null || scroller === undefined || box === undefined ? undefined : { el: scroller, left: box.left, right: box.right, armed: false, running: false };
      }
      if (drag.kind === 'row') {
        drag.line = new DatabaseDropLine(this.root ?? undefined);
        drag.ghosts = this.rowGhosts(drag.rowId);
      }
    }

    if (drag.kind === 'bar') {
      const now = performance.now();
      const edge = drag.scroll === undefined ? undefined : this.edgeScrollStep(drag.scroll, now - (drag.movedAt ?? now), event.clientX);

      if (drag.scroll !== undefined && edge !== undefined) {
        drag.scroll = { ...drag.scroll, armed: edge.armed, running: edge.running };
      }
      if (drag.scroll !== undefined && edge !== undefined && edge.px !== 0) drag.scroll.el.scrollLeft += edge.px;
      drag.movedAt = now;
      drag.overDay = this.dayAt(event.clientX);
      drag.overPx = this.canvasOffset(event.clientX);
      this.previewBar(drag);
      drag.carried.forEach((id) => this.previewBar({ ...drag, rowId: id, active: false }));

      return;
    }
    if (drag.kind === 'link') {
      const target = this.linkTargetAt(event.clientX, event.clientY, drag.rowId);

      this.setLinkTarget(target);
      this.markLinkTargetDays(target);
      drag.preview = this.drawLinkPreview(drag.rowId, drag.preview, event.clientX, event.clientY, target);

      return;
    }

    drag.ghosts?.forEach(({ el, top }) => {
      el.style.setProperty('top', `${top + event.clientY - drag.startY}px`);
    });
    this.setRowTarget(this.rowTargetAt(drag, event.clientY));
  };

  /** Notion's header pill over the days of the bar a dependency would link to. */
  private markLinkTargetDays(target: HTMLElement | null): void {
    const row = target === null ? undefined : this.findRow(target.getAttribute('data-row-id') ?? '');
    const span = row === undefined ? null : this.spanOf(row);

    if (row === undefined || span === null || this.zoom === 'day') {
      this.clearRange();

      return;
    }
    this.showRange(span, this.zoom === 'hours' ? this.geometryOf(span, this.valuesOf(row)) : barGeometry(span, this.window.start, this.zoom), true, true);
  }

  /**
   * Notion: a curve from the source bar's end to the pointer while a dependency is drawn.
   * It is gray (database.css) until it is over another bar, where it snaps to that bar's start.
   */
  private drawLinkPreview(rowId: string, drawn: SVGSVGElement | undefined, x: number, y: number, target: HTMLElement | null): SVGSVGElement | undefined {
    const bar = this.rowsOf('[data-blok-database-timeline-bar]').find((el) => el.getAttribute('data-row-id') === rowId);

    if (bar === undefined) return drawn;
    const box = bar.getBoundingClientRect();
    const rtl = getComputedStyle(bar).direction === 'rtl';
    const dir = rtl ? -1 : 1;
    const x0 = rtl ? box.left : box.right;
    const y0 = box.top + box.height / 2;
    const targetBox = target?.getBoundingClientRect();
    const targetStart = rtl ? targetBox?.right : targetBox?.left;
    const x1 = targetStart ?? x;
    const y1 = targetBox === undefined ? y : targetBox.top + targetBox.height / 2;
    const bend = Math.max(24, Math.abs(x1 - x0) / 2) * dir;

    const svg = drawn ?? document.createElementNS('http://www.w3.org/2000/svg', 'svg');

    if (drawn === undefined) {
      const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'path');

      svg.setAttribute('data-blok-database-timeline-link-preview', '');
      svg.setAttribute('aria-hidden', 'true');
      arrow.setAttribute('data-arrow', '');
      svg.append(document.createElementNS('http://www.w3.org/2000/svg', 'path'), arrow);
      (this.root ?? document.body).appendChild(svg);
    }
    svg.firstElementChild?.setAttribute('d', `M ${x0} ${y0} C ${x0 + bend} ${y0}, ${x1 - bend} ${y1}, ${x1} ${y1}`);
    svg.lastElementChild?.setAttribute('d', `M ${x1 - LINK_ARROW * dir} ${y1 - LINK_ARROW} L ${x1} ${y1} L ${x1 - LINK_ARROW * dir} ${y1 + LINK_ARROW}`);
    if (svg.hasAttribute('data-target') !== (target !== null)) svg.toggleAttribute('data-target', target !== null);

    return svg;
  }

  /** Notion: copies of the dragged row's title row and bar, kept where they were and moved with the pointer. */
  private rowGhosts(rowId: string): Array<{ el: HTMLElement; top: number }> {
    if (this.root === null) return [];
    const of = (selector: string): HTMLElement | undefined => this.rowsOf(selector).find((el) => el.getAttribute('data-row-id') === rowId);
    const title = of('[data-blok-database-timeline-table-row]');
    const bar = of('[data-blok-database-timeline-bar]');

    return [title, bar].flatMap((source) => {
      if (source === undefined || this.root === null) return [];
      const box = source.getBoundingClientRect();
      const el = source.cloneNode(true) as HTMLElement;

      el.removeAttribute('data-dragging');
      // Keeps the look; without a row id no row or bar lookup finds it.
      el.removeAttribute('data-row-id');
      if (source === title) {
        el.removeAttribute('data-blok-database-timeline-table-row');
        el.setAttribute('data-blok-database-timeline-table-row-copy', '');
      }
      // Notion's title copy keeps its OPEN button; the bar copy drops its controls.
      el.querySelectorAll(source === title
        ? '[data-blok-database-timeline-table-row-gutter]'
        : 'button, [data-blok-database-timeline-link-handle], [data-blok-database-timeline-resize]').forEach((child) => child.remove());
      el.setAttribute('data-blok-database-timeline-row-ghost', '');
      el.setAttribute('aria-hidden', 'true');
      el.querySelectorAll('[id]').forEach((child) => child.removeAttribute('id'));
      el.inert = true;
      Object.assign(el.style, { position: 'fixed', left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, transform: 'none' });
      // A bar scrolled under the title panel stays hidden there, as the bar itself is.
      const view = source === bar ? source.closest('[data-blok-database-timeline-scroller]')?.getBoundingClientRect() : undefined;

      if (view !== undefined) {
        el.style.clipPath = `inset(0 ${Math.max(0, box.right - view.right)}px 0 ${Math.max(0, view.left - box.left)}px)`;
      }
      this.root.appendChild(el);

      return [{ el, top: box.top }];
    });
  }

  private partsOf(rowId: string): HTMLElement[] {
    return this.rowsOf('[data-blok-database-timeline-bar], [data-blok-database-timeline-row]')
      .filter((el) => el.getAttribute('data-row-id') === rowId);
  }

  /**
   * research/r14-notion-db1-db2.md db-timeline-bar-edge-autoscroll: near the scroller's side Notion scrolls the
   * chart while the pointer moves, for a move and a stretch, and not while it holds still. So each move
   * scrolls by the speed times the time since the last move, capped. As the shared auto-scroll
   * (database-auto-scroll.ts): the move that enters the zone does not scroll, and none starts past the edge,
   * so a drag that jumps past the side keeps the day it shows. Returns the px to scroll and the new zone state.
   */
  private edgeScrollStep(
    scroll: NonNullable<BarDrag['scroll']>, sinceLastMove: number, x: number
  ): { px: number; armed: boolean; running: boolean } {
    const elapsed = Math.min(sinceLastMove, EDGE_SCROLL_MAX_STEP_MS);
    const toEnd = scroll.right - x;
    const toStart = x - scroll.left;
    const distance = Math.min(toEnd, toStart);
    const sign = toEnd < toStart ? 1 : -1;

    if (distance < 0) {
      return { px: scroll.running && elapsed > 0 ? sign * listAutoScrollSpeed(0) * elapsed : 0, armed: scroll.armed, running: scroll.running };
    }
    if (listAutoScrollSpeed(distance) === 0) {
      return { px: 0, armed: false, running: false };
    }
    if (!scroll.armed) {
      return { px: 0, armed: true, running: false };
    }

    return { px: elapsed <= 0 ? 0 : sign * listAutoScrollSpeed(distance) * elapsed, armed: true, running: true };
  }


  /**
   * Writes the bar's would-be place on the bar itself while dragging. At
   * hours zoom a move is a ghost that follows the pointer and snaps only on
   * drop, and a resize snaps live with a readout of the dragged edge
   * (research/22 §9).
   */
  private previewBar(drag: BarDrag): void {
    const ghost = this.zoom === 'hours' && drag.mode === 'move';
    const values = ghost ? this.barValues(drag.rowId) : this.valuesAfter(drag);
    const span = values === null ? null : timelineSpan(values.start, values.end);
    const barEl = this.rowsOf('[data-blok-database-timeline-bar]').find((el) => el.getAttribute('data-row-id') === drag.rowId);

    if (span === null || values === null || barEl === undefined) {
      return;
    }

    const { offset, width } = this.geometryOf(span, values);

    barEl.style.insetInlineStart = `${ghost ? offset + drag.overPx - drag.grabPx : offset}px`;
    barEl.style.width = `${width}px`;
    if (!drag.active) {
      return;
    }
    // The pill spans whole days, whatever inset the bar has. Round 51 §4: an Hours edge drag has none.
    if (this.zoom !== 'day' && !(this.zoom === 'hours' && drag.mode !== 'move')) {
      this.showRange(span, this.zoom === 'hours' ? { offset, width } : barGeometry(span, this.window.start, this.zoom), false, true);
    }
    if (drag.mode !== 'move') {
      this.showDayReadout(barEl, drag.mode, span, values);
    }
  }

  /** notion-motion.md Timeline: a hovered bar marks its days in the header, at once. */
  private readonly onPointerOver = (event: PointerEvent): void => {
    const barEl = event.target instanceof Element ? event.target.closest('[data-blok-database-timeline-bar]') : null;
    const row = this.findRow(barEl?.getAttribute('data-row-id') ?? '');
    const span = row === undefined ? null : this.spanOf(row);

    // notion-motion.md Round 49 B10: Day zoom draws no header pill. Round 51 §4: nor does an Hours bar edge.
    if (this.zoom === 'hours' && this.drag === null && event.target instanceof Element && event.target.closest('[data-blok-database-timeline-resize]') !== null) {
      this.clearRange();

      return;
    }
    const edge = this.drag === null && event.target instanceof Element
      ? event.target.closest('[data-blok-database-timeline-resize]')?.getAttribute('data-blok-database-timeline-resize')
      : null;

    // r9-notion item 2: an edge under the pointer reads its day, as a pressed one does, until the pointer leaves it.
    if (row !== undefined && (edge === 'start' || edge === 'end')) {
      this.readEdge(row.id, edge);
      this.holdReadout(row.id, edge);
    }
    if (this.drag?.active === true || row === undefined || span === null || this.zoom === 'day') {
      return;
    }
    this.showRange(span, this.zoom === 'hours' ? this.geometryOf(span, this.valuesOf(row)) : barGeometry(span, this.window.start, this.zoom), true, true);
  };

  private readonly onPointerOut = (event: PointerEvent): void => {
    const barEl = event.target instanceof Element ? event.target.closest('[data-blok-database-timeline-bar]') : null;
    const into = event.relatedTarget instanceof Node && barEl?.contains(event.relatedTarget) === true;

    if (barEl !== null && !into && (this.root?.querySelector('[data-blok-database-timeline-range][data-hover]') ?? null) !== null) {
      this.clearDragMarks();
    }
  };

  /**
   * findings C15: a pill over the dragged range's day numbers; its first and last day in ink.
   * notion-motion.md Round 88 §1 #5, Round 89 §1 #1-#2: at Quarter, Year and 5 Years a bar's pill names its days instead.
   * Round 90 §1 #4, #6, Round 91 §1 #2: over a wide span the pill is span + 8 with the first day at the left and the last at the right.
   * A compact pill is at least span + 8 wide.
   */
  private showRange(span: EventSpan, { offset, width }: { offset: number; width: number }, hover = false, named = false): void {
    const header = this.root?.querySelector('[data-blok-database-timeline-header]');

    if (header === null || header === undefined) {
      return;
    }
    const pill = header.querySelector<HTMLElement>('[data-blok-database-timeline-range]') ?? document.createElement('div');
    const label = named && LABELLED_PILL.has(this.zoom);

    pill.setAttribute('data-blok-database-timeline-range', '');
    pill.setAttribute('aria-hidden', 'true');
    pill.toggleAttribute('data-hover', hover);
    pill.toggleAttribute('data-label', label);
    pill.removeAttribute('data-split');
    pill.textContent = label ? pillText(span, resolveLocale(this.options.locale)) : '';
    pill.style.insetInlineStart = `${offset}px`;
    pill.style.width = label ? '' : `${width}px`;
    pill.style.minWidth = '';
    if (!pill.isConnected) {
      header.prepend(pill);
    }
    const splitWidth = width + 2 * SPLIT_PILL_OVERHANG;

    // The compact width is read before min-width is set; a split needs the compact text to fit, so its two days cannot meet.
    if (label && span.end !== span.start && width >= SPLIT_PILL_MIN_SPAN && pill.getBoundingClientRect().width <= splitWidth) {
      const format = pillFormat(resolveLocale(this.options.locale));
      const ends = [span.start, span.end].map((day) => {
        const end = document.createElement('span');

        end.textContent = format.format(toLocalDate(day));

        return end;
      });

      pill.setAttribute('data-split', '');
      pill.replaceChildren(...ends);
      pill.style.width = `${splitWidth}px`;
    } else if (label) {
      pill.style.minWidth = `${splitWidth}px`;
    }
    header.querySelectorAll('[data-blok-database-timeline-units] > [data-day]').forEach((label) => {
      const day = label.getAttribute('data-day');

      label.toggleAttribute('data-range-edge', day === span.start || day === span.end);
    });
  }

  /** notion-motion.md Round 49 B9, Round 51 §4: a pressed edge is read before any move, at every zoom. */
  private readEdge(rowId: string, edge: 'start' | 'end'): void {
    const values = this.barValues(rowId);
    const span = values === null ? null : timelineSpan(values.start, values.end);
    const barEl = this.rowsOf('[data-blok-database-timeline-bar]').find((el) => el.getAttribute('data-row-id') === rowId);

    if (span !== null && values !== null && barEl !== undefined) {
      this.showDayReadout(barEl, edge, span, values);
    }
  }

  /** notion-motion.md Round 50 §2: the kept readout lives while the pointer stays on the edge; Escape and a press keep it. */
  private holdReadout(rowId: string, edge: 'start' | 'end'): void {
    this.dropHeldReadout();
    const handle = this.rowsOf('[data-blok-database-timeline-bar]')
      .find((el) => el.getAttribute('data-row-id') === rowId)
      ?.querySelector<HTMLElement>(`[data-blok-database-timeline-resize="${edge}"]`);
    const drop = (): void => {
      this.dropHeldReadout();
      this.root?.querySelectorAll('[data-blok-database-timeline-edge-readout]').forEach((el) => el.remove());
    };

    handle?.addEventListener('pointerleave', drop);
    this.dropHeldReadout = (): void => {
      handle?.removeEventListener('pointerleave', drop);
      this.dropHeldReadout = (): void => undefined;
    };
  }

  private dropHeldReadout = (): void => undefined;

  /**
   * findings C15: the moving edge's day in 12px ink just outside the bar. Round 49 B9, Round 51 §4: at Day and Hours zoom with its time.
   * Round 51 §2, Round 53 §4: an all-day edge at Day and Hours zoom reads its midnight.
   */
  private showDayReadout(barEl: HTMLElement, edge: 'start' | 'end', span: EventSpan, values: BarValues): void {
    const readout = barEl.querySelector<HTMLElement>('[data-blok-database-timeline-edge-readout]') ?? document.createElement('span');
    const timed = BY_TIME.has(this.zoom) ? timedEdges(values)?.[edge] : undefined;
    const part = timed ?? (BY_TIME.has(this.zoom) ? `${span[edge]}T00:00` : span[edge]);

    readout.setAttribute('data-blok-database-timeline-edge-readout', edge);
    readout.setAttribute('aria-hidden', 'true');
    readout.textContent = formatShortDatePart(part, resolveLocale(this.options.locale));
    if (!readout.isConnected) {
      barEl.appendChild(readout);
    }
  }

  private clearRange(): void {
    this.root?.querySelectorAll('[data-blok-database-timeline-range]').forEach((el) => el.remove());
    this.root?.querySelectorAll('[data-range-edge]').forEach((el) => el.removeAttribute('data-range-edge'));
  }

  private clearDragMarks(): void {
    // The dialog over the page sends the bar a pointerout; the target's days stay while it asks.
    if (this.dropHeldLink !== null) return;
    this.root?.querySelectorAll('[data-blok-database-timeline-range], [data-blok-database-timeline-edge-readout]').forEach((el) => el.remove());
    this.root?.querySelectorAll('[data-range-edge]').forEach((el) => el.removeAttribute('data-range-edge'));
  }

  private barValues(rowId: string): { start: DatabaseRow['properties'][string] | undefined; end: DatabaseRow['properties'][string] | undefined } | null {
    const row = this.findRow(rowId);
    const startId = this.options.startPropertyId;
    const endId = this.options.endPropertyId;

    if (row === undefined || startId === undefined) {
      return null;
    }

    return { start: row.properties[startId], end: endId === undefined ? undefined : row.properties[endId] ?? null };
  }

  private writeFor(drag: BarDrag): BarWrite {
    const values = this.barValues(drag.rowId);

    if (values === null) {
      return {};
    }

    const deltaDays = daysBetween(drag.grabDay, drag.overDay);
    const deltaMinutes = snapMinutes((drag.overPx - drag.grabPx) / (this.dayWidth / DAY_MINUTES));
    const span = timelineSpan(values.start, values.end);
    // A handle sticks out past the bar, so the pressed day may not be the edge's own day (notion-motion.md Round 91 §1 #1).
    const edgeDay = span === null || drag.mode === 'move' ? drag.overDay : addDays(span[drag.mode], deltaDays);

    // notion-motion.md Round 48 A9: Day zoom moves snap to 15 minutes. Round 49 B6: so does a timed bar's resize. Round 50 §3: an all-day one turns timed.
    if (this.zoom === 'day' && drag.mode === 'move') {
      return moveBarByMinutes(values, deltaMinutes);
    }
    if (!BY_TIME.has(this.zoom)) {
      return drag.mode === 'move' ? moveBar(values, deltaDays) : resizeBar(values, drag.mode, edgeDay);
    }

    return drag.mode === 'move'
      ? moveBar(values, deltaDays, deltaMinutes)
      : resizeBarByMinutes(values, drag.mode, deltaMinutes)
        ?? (this.zoom === 'day' ? resizeAllDayByMinutes(values, drag.mode, deltaMinutes) : resizeBar(values, drag.mode, edgeDay));
  }

  private valuesAfter(drag: BarDrag): BarValues | null {
    const values = this.barValues(drag.rowId);
    const write = this.writeFor(drag);

    if (values === null) {
      return null;
    }

    return { start: write.start ?? values.start, end: values.end === undefined ? undefined : write.end ?? values.end };
  }

  private rowTargetAt(drag: RowDrag, y: number): RowDrag['target'] {
    for (const line of this.rowsOf('[data-blok-database-timeline-row]')) {
      const box = line.getBoundingClientRect();

      if (line.getAttribute('data-row-id') !== drag.rowId && y >= box.top && y < box.bottom) {
        return { row: line, side: y < box.top + box.height / 2 ? 'before' : 'after' };
      }
    }

    return null;
  }

  private setRowTarget(target: RowDrag['target']): void {
    const drag = this.drag;

    if (drag?.kind !== 'row') {
      return;
    }
    drag.target?.row.removeAttribute('data-drop');
    drag.target = target;
    target?.row.setAttribute('data-drop', target.side);
    // Notion: a 4px line over the chart only, none over the title panel; the line draws its own notch.
    const chart = this.scroller?.getBoundingClientRect();

    if (target === null || chart === undefined) {
      drag.line?.hide();

      return;
    }
    const box = target.row.getBoundingClientRect();

    drag.line?.showHorizontal({ left: chart.left, width: chart.width, centerY: target.side === 'before' ? box.top : box.bottom, slot: target });
  }

  /** The other bar under the pointer while a link is drawn. */
  private linkTargetAt(x: number, y: number, fromRowId: string): HTMLElement | null {
    const bar = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-blok-database-timeline-bar]') ?? null;

    return bar === null || bar.getAttribute('data-row-id') === fromRowId || !(this.root?.contains(bar) ?? false) ? null : bar;
  }

  /** Notion keeps the drawn arrow, the target's fill and its header days while the "Dependencies" dialog is open. */
  private holdLink(fromRowId: string, target: HTMLElement, asking: void | Promise<void>): void {
    if (!(asking instanceof Promise)) return;
    this.dropHeldLink?.();
    this.setLinkTarget(target);
    this.markLinkTargetDays(target);
    const preview = this.drawLinkPreview(fromRowId, undefined, 0, 0, target);
    // The arrow is fixed to the window; the bars scroll with the page.
    const follow = (): void => {
      this.drawLinkPreview(fromRowId, preview, 0, 0, target);
    };
    const drop = (): void => {
      if (this.dropHeldLink !== drop) return;
      this.dropHeldLink = null;
      document.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
      preview?.remove();
      this.setLinkTarget(null);
      this.clearDragMarks();
    };

    this.dropHeldLink = drop;
    document.addEventListener('scroll', follow, { capture: true, passive: true });
    window.addEventListener('resize', follow);
    void asking.finally(drop);
  }

  private setLinkTarget(bar: HTMLElement | null): void {
    this.rowsOf('[data-blok-database-timeline-bar][data-link-target]').forEach((el) => el.removeAttribute('data-link-target'));
    bar?.setAttribute('data-link-target', '');
  }

  private readonly onPointerUp = (event: PointerEvent): void => {
    const drag = this.drag;

    this.endDrag();

    // notion-motion.md Round 49 B9: an edge let go with no move opens no peek, and its readout stays.
    if (drag?.kind === 'bar' && !drag.active && drag.mode !== 'move') {
      this.guardNextClick(true);
      this.readEdge(drag.rowId, drag.mode);
      this.holdReadout(drag.rowId, drag.mode);

      return;
    }
    if (drag === null || !drag.active) {
      return;
    }

    this.guardNextClick(true);

    if (drag.kind === 'link') {
      const target = this.linkTargetAt(event.clientX, event.clientY, drag.rowId);
      const to = target?.getAttribute('data-row-id');

      this.setLinkTarget(null);
      if (target !== null && typeof to === 'string') {
        this.holdLink(drag.rowId, target, this.options.handlers?.link?.(drag.rowId, to));
      }

      return;
    }

    restView(this.root);
    if (drag.kind === 'bar' && drag.carried.length > 0) {
      this.dropCarried(drag);

      return;
    }
    if (drag.kind === 'bar') {
      const write = this.writeFor(drag);
      const values = this.barValues(drag.rowId);
      const changed = values !== null
        && ((write.start !== undefined && write.start !== values.start) || (write.end !== undefined && write.end !== values.end));

      if (changed) {
        this.options.handlers?.writeDates(drag.rowId, write);
      }
      if (changed && drag.mode === 'move') {
        this.options.handlers?.landRow?.(drag.rowId);
      }
      // notion-motion.md Round 53 §2: nothing redraws an unchanged bar, so put it back by hand.
      if (!changed) {
        this.previewBar({ ...drag, mode: 'move', active: false, overDay: drag.grabDay, overPx: drag.grabPx });
      }

      return;
    }

    if (drag.target === null) {
      return;
    }

    const groupKey = drag.target.row.getAttribute('data-group-key') ?? '';
    const siblings = this.rowsOf('[data-blok-database-timeline-row]')
      .filter((line) => line.getAttribute('data-group-key') === groupKey && line.getAttribute('data-row-id') !== drag.rowId);
    const at = siblings.indexOf(drag.target.row) + (drag.target.side === 'after' ? 1 : 0);

    this.options.handlers?.moveRow({
      rowId: drag.rowId,
      afterRowId: siblings[at - 1]?.getAttribute('data-row-id') ?? null,
      beforeRowId: siblings[at]?.getAttribute('data-row-id') ?? null,
      groupKey,
      fromGroupKey: drag.fromGroupKey,
    });
  };

  /** Writes every carried bar with the pressed one, in chart order; puts them back when none changed. */
  private dropCarried(drag: BarDrag): void {
    const ids = new Set([drag.rowId, ...drag.carried]);
    const order = this.rowsOf('[data-blok-database-timeline-bar]').map((el) => el.getAttribute('data-row-id') ?? '').filter((id) => ids.has(id));
    const writes = order.flatMap((rowId) => {
      const write = this.writeFor({ ...drag, rowId });
      const values = this.barValues(rowId);
      const changed = values !== null && ((write.start !== undefined && write.start !== values.start) || (write.end !== undefined && write.end !== values.end));

      return changed ? [{ rowId, write }] : [];
    });

    if (writes.length === 0) {
      [drag.rowId, ...drag.carried].forEach((rowId) => this.previewBar({ ...drag, rowId, mode: 'move', active: false, overDay: drag.grabDay, overPx: drag.grabPx }));

      return;
    }
    this.options.handlers?.writeDatesMany?.(writes);
  }

  private readonly onDragKeyDown = (event: KeyboardEvent): void => {
    // The editor's undo would rewrite rows under the drag.
    if (isHistoryKey(event)) {
      event.preventDefault();
    }
    if (event.key === 'Escape') {
      this.cancelDrag();
    }
  };

  private readonly cancelDrag = (): void => {
    const drag = this.drag;
    const wasActive = drag?.active === true;

    this.endDrag();
    if (drag?.kind === 'bar' && wasActive) {
      const values = this.barValues(drag.rowId);
      const span = values === null ? null : timelineSpan(values.start, values.end);

      if (span !== null) {
        this.previewBar({ ...drag, mode: 'move', active: false, overDay: drag.grabDay, overPx: drag.grabPx });
      }
      drag.carried.forEach((rowId) => this.previewBar({ ...drag, rowId, mode: 'move', active: false, overDay: drag.grabDay, overPx: drag.grabPx }));
      const pressed = this.rowsOf('[data-blok-database-timeline-bar]').find((el) => el.getAttribute('data-row-id') === drag.rowId);

      if (pressed !== undefined) hideRingUntilBlur(pressed);
      restView(this.root);
    }
    this.guardNextClick(wasActive);
  };

  private endDrag(): void {
    const drag = this.drag;

    if (drag !== null) {
      this.partsOf(drag.rowId).forEach((el) => el.removeAttribute('data-dragging'));
      if (drag.kind === 'bar') drag.carried.forEach((id) => this.partsOf(id).forEach((el) => el.removeAttribute('data-dragging')));
      if (drag.kind === 'link') {
        this.setLinkTarget(null);
        drag.preview?.remove();
      }
      if (drag.kind === 'row') {
        drag.target?.row.removeAttribute('data-drop');
        drag.line?.destroy();
        drag.ghosts?.forEach((ghost) => ghost.el.remove());
      }
      this.clearDragMarks();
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

  /** notion-motion.md Round 33 §4: the line marks the time of day and moves a minute at a time. */
  /** The now-line's x on the canvas. */
  private nowOffset(now = Date.now()): number {
    const share = Math.min(Math.max((now - toLocalDate(this.options.today).getTime()) / (DAY_MINUTES * 60_000), 0), 1);

    return (daysBetween(this.window.start, this.options.today) + share) * this.dayWidth;
  }

  private placeNowLine(todayIndex: number): void {
    const now = Date.now();
    const at = `${this.nowOffset(now)}px`;

    if (this.nowLine !== null) this.nowLine.style.insetInlineStart = at;
    const text = this.nowLabel?.firstElementChild;

    if (this.nowLabel !== null && text instanceof HTMLElement) {
      this.nowLabel.style.insetInlineStart = at;
      text.textContent = formatClock(new Date(now), resolveLocale(this.options.locale), undefined);
      this.hideCoveredTicks();
    }
    clearTimeout(this.nowTimer);
    this.nowTimer = setTimeout(() => this.placeNowLine(todayIndex), 60_000 - (now % 60_000));
  }

  /** notion-motion.md Round 48 A2, A3: a body line on the 1st of every month in Quarter, Year and 5 Years. */
  private drawMonthLines(layer: HTMLElement): void {
    if (!ON_START_LINE.has(this.zoom)) return;
    const firsts = Array.from({ length: this.window.days }, (_, i) => i).filter((i) => addDays(this.window.start, i).endsWith('-01'));

    layer.append(...firsts.map((i) => {
      const line = document.createElement('div');

      line.setAttribute('data-blok-database-timeline-month-line', '');
      line.style.insetInlineStart = `${i * this.dayWidth}px`;

      return line;
    }));
  }

  /**
   * notion-motion.md Round 34 §5, Round 48 A4: a tick the now label or the today circle would overlap is not drawn. Notion's exact
   * rule is unread; a box overlap drops the ticks it dropped (34, 39 px off) and keeps the ones it kept (68+).
   * Needs layout, so it waits until the view is in the page.
   */
  private hideCoveredTicks(): void {
    const cover = this.nowLabel?.firstElementChild ?? this.todayDot;
    const row = this.root?.querySelector('[data-blok-database-timeline-units]');

    if (cover?.isConnected !== true || row === null || row === undefined) return;
    const ticks = [...row.querySelectorAll<HTMLElement>(':scope > [data-day]')];

    // A hidden tick has no box: show them all, then read every box in one layout.
    ticks.forEach((tick) => tick.toggleAttribute('hidden', false));
    const label = cover.getBoundingClientRect();
    const covered = ticks.map((tick) => {
      // Week and Bi-week hold the circle in today's own tick.
      if (tick.contains(cover)) return false;
      const box = tick.firstElementChild?.getBoundingClientRect();

      return box !== undefined && box.right > label.left && box.left < label.right;
    });

    ticks.forEach((tick, i) => tick.toggleAttribute('hidden', covered[i]));
  }

  /** The tool calls it when a row page opens in a peek. */
  rowPageOpened(): void {
    this.repaintOpen();
  }

  /** The tool calls it when the row's peek closes. */
  rowPageClosed(): void {
    this.repaintOpen();
  }

  private repaintOpen(): void {
    this.root?.querySelectorAll<HTMLElement>('[data-blok-database-timeline-table-row] [data-blok-database-table-open]').forEach((button) => {
      const rowId = button.closest('[data-row-id]')?.getAttribute('data-row-id');

      paintOpenButton(button, rowId !== null && rowId !== undefined && this.options.peek?.rowId() === rowId, this.options.view.openPagesIn ?? 'side', this.options.i18n);
    });
  }

  destroy(): void {
    clearTimeout(this.nowTimer);
    this.nowTimer = undefined;
    this.dropHeldLink?.();
    this.endDrag();
    this.stopPlacing();
    this.dropHeldReadout();
    this.noDatePanel?.close();
    this.titleEditor?.close();
    this.scroller?.removeEventListener('scroll', this.onScroll);
  }

  appendRow(): void {
    // The tool redraws the timeline after a row is added.
  }

  removeRow(wrapper: HTMLElement, rowId: string): void {
    wrapper.querySelectorAll('[data-blok-database-timeline-row], [data-blok-database-timeline-table-row]').forEach((el) => {
      if (el.getAttribute('data-row-id') === rowId) {
        el.remove();
      }
    });
  }

  updateRowTitle(wrapper: HTMLElement, rowId: string, title: string): void {
    const titles = [...wrapper.querySelectorAll('[data-blok-database-timeline-bar-title], [data-blok-database-timeline-table-title-text]')]
      .filter((el) => el.closest('[data-row-id]')?.getAttribute('data-row-id') === rowId);

    for (const titleEl of titles) {
      titleEl.textContent = title;
    }
  }
}
