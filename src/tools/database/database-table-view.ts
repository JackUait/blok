import type { I18n } from '../../../types';
import { DATA_ATTR, KEYBOARD_OWNER_SELECT_ALL } from '../../components/constants/data-attributes';
import type { DatabaseViewRenderer } from './database-view-renderer';
import type { DatabaseRow, DatabaseViewConfig, DateReminderOffset, LoadLimit, NumberDisplay, OpenPagesIn, PropertyDefinition, PropertyValue, SelectOption, CalculationFn } from './types';
import type { ViewChanges } from './database-model';
import { bindFileNameHint, renderCellValue, createOptionPill, openCellEditor } from './cells';
import { rowCellContext } from './reminders';
import type { CellContext, CellEditorHandle } from './cells';
import { isReadOnlyType, readPropertyValue } from './property-values';
import { editorLocale, formatDateText, resolveLocale } from './cells/date-format';
import type { DateDisplayChange } from './cells/date-format';
import { formatNumberValue } from './cells/number-format';
import { computeCalculation } from './database-calculations';
import type { CalculationResult } from './database-calculations';
import {
  resolveCalculations,
  resolveCountCaps,
  resolveFrozenColumnCount,
  resolveLoadLimit,
  resolveShowVerticalLines,
  resolveViewProperties,
  withCalculation,
  withCalculationCap,
  withPropertyOrder,
  withPropertySetting,
} from './view-settings';
import { DatabaseTableGrid, createTableState } from './database-table-grid';
import { SELECTION_BAR_SEGMENTS, bulkCloseClearsSelection, bulkStartValue, selectionPropertyButton, watchBulkCloseKey } from './database-selection-bar';
import { cellText } from './database-table-clipboard';
import type { CellChange, CellRef, TableState } from './database-table-grid';
import { fileChipIcon, rowPageGlyph, showsPageIcon } from './page-icon';

import { CALCULATION_LABEL_KEYS, calcHighlight, calcMenuAt, calculationItems, headerViewItems, loadLimitItems, openMenu, rowMenuFooter, rowMenuItems } from './database-table-menus';
import type { CountCap, OpenMenuOptions, RowFavorite } from './database-table-menus';
import type { PopoverItemParams } from '@/types/utils/popover/popover-item';
import { DatabaseTableColumnResize, MIN_COLUMN_WIDTH } from './database-table-resize';
import { DatabaseTableColumnDrag } from './database-table-column-drag';
import { swallowReleaseClick } from './drag-click-guard';
import { LassoBand } from './lasso-band';
import { watchLockedHeaderDrag } from './locked-header-drag';
import type { CardPageDrop } from './database-card-drag';
import { DatabaseTableFreezeDrag } from './database-table-freeze-drag';
import { DatabaseTableRowDrag } from './database-table-row-drag';
import type { TableRowDropResult } from './database-table-row-drag';
import { isMobileScreen } from '../../components/utils/browser';
import { onHover } from '../../components/utils/tooltip';
import { drawPictures, pictureOnFirstShow, picturesShown, watchPictures } from '../../components/utils/picture-when-shown';
import { prefersReducedMotion } from '../../components/utils/reduced-motion';
import { propertyHint } from './property-hint';
import { syncCommentBadge } from './database-comment-badge';
import { placeChildren } from './place-children';
import type { CommentBadges } from './database-comment-badge';
import { propertyTypeMeta } from './database-property-types';
import type { PopoverDesktop } from '../../components/utils/popover';
import { PopoverItemType } from '../../components/utils/popover/components/popover-item';
import { PopoverEvent } from '@/types/utils/popover/popover-event';
import { OPEN_BUTTON, editPointAnchor, editsAtPoint, pointerMenuPlacement } from './database-list-view';
import { menuFrom, pointerFrom, type MovePickerFrom } from './database-move-picker';
import { dbMenuWidthPx } from './database-menu-width';
import {
  IconPlayerPlay20,
  IconRowGrip20,
  IconPlus20,
  IconPeekSide20,
  IconTrash20,
  IconDotsHorizontal20,
  IconCopy20,
  IconWarning20,
  IconInfo20,
  IconDisclosure16,
  IconDotsHorizontal16,
  IconPlus16,
  IconWand16,
  IconFilter16,
  IconMoveDown16,
  IconCopy16,
  IconMessage16,
  IconPencilLine16,
} from '../../components/icons';

export { createTableState };
export type { TableState };

/** Observed Notion widths (research/07): title 280, other columns 200. Unverified as defaults. */
export const DEFAULT_TITLE_WIDTH = 280;
export const DEFAULT_COLUMN_WIDTH = 200;
/** The same on a phone. Drawn only, never saved. */
const PHONE_TITLE_WIDTH = 180;
const PHONE_COLUMN_WIDTH = 120;
export { MIN_COLUMN_WIDTH };

/** notion-motion.md Round 28 §1: Notion's title column shows OPEN from 102 and the icon pill at 100. 101 is unread. */
const OPEN_LABEL_MIN_WIDTH = 102;
/** The OPEN button's inset from the title cell's end (database.css). */
const OPEN_INSET = 4;
/** notion-motion.md Round 46 §A: the frozen block sticks this far in from the scroller's edge (x 300, scroller at 270). The scroller's clip-path in database.css uses the same 30px. */
const FROZEN_STICK_INSET = 30;
const preventDefault = (event: Event): void => event.preventDefault();
/** notion-motion.md Round 47 §B6: Notion's shadow comes on at 268, 29 after the stick (239). A fit to the measured numbers. */
const FROZEN_SHADOW_AFTER_STICK = 29;
/** notion-motion.md Round 65 §3: Notion's row element starts 8 left of its selection halo (531 vs 539). */
const ROW_HALO_INSET = 8;

/**
 * A narrow title column shows an icon-only OPEN (notion-motion.md Round 27 §2, Round 28 §1): below Notion's 102,
 * or where a long translated label would spill past the cell's start edge. The label stays in the DOM, hidden by
 * CSS, as the button's name. No layout (a hidden table) leaves it as it is.
 */
const fitOpen = (open: HTMLElement): void => {
  const room = open.parentElement?.getBoundingClientRect().width ?? 0;

  if (room === 0) return;
  if (room < OPEN_LABEL_MIN_WIDTH) {
    open.setAttribute('data-compact', '');

    return;
  }
  const { style } = open;
  const display = style.display;

  open.removeAttribute('data-compact');
  // Measured shown: row hover may not apply yet when the pointer arrives.
  style.display = 'inline-flex';
  const width = open.getBoundingClientRect().width;

  style.display = display;
  open.toggleAttribute('data-compact', width + OPEN_INSET > room);
};

/** The OPEN pill on a row's title: a peek glyph and an empty label, which the caller fills. */
export const createOpenButton = (): HTMLButtonElement => {
  const open = document.createElement('button');
  const icon = document.createElement('span');

  open.type = 'button';
  open.setAttribute('data-blok-database-table-open', '');
  // It is shown and hidden on hover, which is not an edit.
  open.setAttribute('data-blok-mutation-free', 'true');
  open.tabIndex = -1;
  icon.setAttribute('aria-hidden', 'true');
  icon.setAttribute('data-blok-database-table-open-icon', '');
  pictureOnFirstShow(icon, IconPeekSide20);
  open.append(icon, document.createElement('span'));

  return open;
};

/** The row shown in the side peek, if any, and how to close it. */
export interface RowPeek {
  rowId: () => string | null;
  close: () => void;
}

/** OPEN reads CLOSE while its row is in the side peek (notion-spec-2 §25.3, notion-motion.md Round 58 §5). Its hint says how the page opens. */
export const paintOpenButton = (button: HTMLElement, peeked: boolean, openPagesIn: OpenPagesIn, i18n: Pick<I18n, 't'>): void => {
  const label = button.lastElementChild;

  button.toggleAttribute('data-peeked', peeked);
  if (label !== null) label.textContent = i18n.t(peeked ? 'tools.database.close' : 'tools.database.tableOpen');
  onHover(button, i18n.t(peeked ? 'tools.database.closeSidePeek' : OPEN_BUTTON[openPagesIn].key), { placement: 'top' });
};

/** CLOSE closes the peek; OPEN opens the row. */
export const pressOpenButton = (button: Element, rowId: string, peek: RowPeek | undefined, open: (rowId: string) => void): void => {
  if (button.hasAttribute('data-peeked') && peek !== undefined) {
    peek.close();
  } else {
    open(rowId);
  }
};

export interface TableGroup {
  /** Group key; the model's no-value key for "No ⟨property⟩". */
  key: string;
  label: string;
  /** The option behind the group, for its pill. Absent on the no-value group. */
  option?: SelectOption;
  rows: DatabaseRow[];
}

/**
 * Everything the table asks of its host. The tool owns the document; the
 * table only reports what the user did.
 */
export interface TableHandlers {
  /** One cell's new value. Live editors (multi-select, date) call it while open. */
  commitCell: (rowId: string, propertyId: string, value: PropertyValue) => void;
  /** A date's Remind choice, null for None. Without it the date picker has no Remind row. */
  commitReminder?: (rowId: string, propertyId: string, reminder: DateReminderOffset | null) => void;
  /** The bulk date picker's Remind. `picked` false: the property default, for rows with none. Returns the rows it wrote. */
  commitBulkReminder?: (rowIds: string[], propertyId: string, reminder: DateReminderOffset | null, picked: boolean) => string[];
  /** An editor closed or a clear finished: the tool may redraw now. */
  editEnded: () => void;
  /** Adds a row to a group ('' or null when ungrouped), after `afterRowId` when given. Returns its id. */
  addRow: (groupKey: string | null, afterRowId?: string) => string | null;
  /** `byKey`: Delete or Backspace on selected rows, which shows the Trash toast. */
  /** `toast`: show "Moved to Trash" with Restore. */
  /** `picked`: the row pick before the caller cleared it, so undo can bring it back. */
  deleteRows: (rowIds: string[], toast?: boolean, picked?: string[]) => void;
  duplicateRow: (rowId: string) => void;
  /** Opens a row page, in `mode` when the row menu's "Open in" names one. */
  openRow: (rowId: string, mode?: OpenPagesIn) => void;
  copyRowLink: (rowId: string) => void;
  /** Whether "Move to" has anywhere to send a row. */
  canMoveRow?: () => boolean;
  /** "Move to": opens the picker, placed from `from`, moving with `anchor`. */
  openMoveTo?: (rowId: string, anchor: HTMLElement, from: MovePickerFrom, onEscape?: () => void) => void;
  /** The row menu's "Edit icon". Left out when unset. */
  editRowIcon?: (rowId: string) => void;
  updateView: (changes: ViewChanges) => void;
  /** The Load more row's ⋯. The tool leaves it out when the view cannot change. */
  setLoadLimit?: (limit: LoadLimit) => void;
  openPropertyMenu: (propertyId: string, anchor: HTMLElement) => void;
  addProperty: (anchor: HTMLElement, placement?: { propertyId: string; side: 'left' | 'right' }) => void;
  /** The header row's ⋯ after "+": Notion's "Show or hide properties". Left out when unset. */
  propertyVisibility?: (anchor: HTMLElement) => void;
  viewAction: (action: 'filter' | 'sort' | 'group', propertyId: string, anchor: HTMLElement) => void;
  moveRow: (result: TableRowDropResult) => void;
  /** A drop in a sorted view. Notion asks to remove the sort (D7); the tool decides. */
  sortedRowDrop: (result: TableRowDropResult) => void;
  bulkEdit: (rowIds: string[], anchor: HTMLElement) => void;
  /** A paste, fill or bulk edit: cell writes, then new rows. One undo step. `whenIdle`: redraw once the view is idle. */
  commitCells: (changes: CellChange[], newRows: Array<Record<string, PropertyValue>>, whenIdle?: boolean) => void;
  /** Runs many `commitCell` calls as one batch. It adds no undo step of its own. */
  batchCells?: (write: () => void) => void;
  editFilters: (anchor: HTMLElement) => void;
  /** Whether a search is on: an empty result then offers "Clear search". */
  searching?: () => boolean;
  clearSearch?: () => void;
  /** A group was folded or opened. The tool saves it in the view. */
  groupToggled?: (key: string, collapsed: boolean) => void;
  /** A group header's ⋯. `header` keeps its buttons shown while the menu is open. Without it no ⋯ is drawn. */
  groupMenu?: (groupKey: string, anchor: HTMLElement, header: HTMLElement) => void;
  /** A group header's +: a page at the end of that group. Without it no + is drawn. */
  addGroupPage?: (groupKey: string) => void;
  /** A group header's count: the view's group calculation menu. Without it the count is not a button. */
  groupCalculationMenu?: (anchor: HTMLElement, header: HTMLElement) => void;
  /** Redraw from the model, keeping the table state. */
  rerender: () => void;
  /** `manual`: a drop in a list sorted by name; the property's option Sort becomes Manual. */
  optionsChange?: (propertyId: string, options: SelectOption[], manual?: boolean) => void;
  /** A cell editor's "Edit property": open that column's property menu. */
  editProperty?: (propertyId: string) => void;
  /** A click on a formula cell opens "Edit formula" at the cell. */
  editFormula?: (propertyId: string, cell: HTMLElement) => void;
  /** A rollup cell's "Configure rollup" hover button. Without it the button is not shown. */
  configureRollup?: (propertyId: string, cell: HTMLElement) => void;
  /** The date picker's format rows. Returns undefined where the property may not change. Drawn on editEnded. */
  dateDisplayChanger?: (propertyId: string) => ((change: DateDisplayChange) => void) | undefined;
  /** Escape cleared selected rows: close the side peek. */
  rowsEscaped?: () => void;
}

/** Sub-items "Nested in toggle": what the table asks about each shown row. */
export interface TableNesting {
  info: (rowId: string) => { depth: number; hasChildren: boolean; expanded: boolean } | undefined;
  toggle: (rowId: string) => void;
  /** "+ New sub-item" under an open parent. */
  addSubItem?: (parentId: string) => void;
}

export interface DatabaseTableViewOptions {
  /**
   * Lock database: no column resize, reorder or freeze drag. Rows still drag (r14 db-locked-database-drags).
   * A header press-drag calls `lockedHeaderDrag` instead, which Notion answers by selecting the database block.
   */
  structureLocked?: boolean;
  lockedHeaderDrag?: () => void;
  /** Lets a row drag leave for the page around the database. */
  pageDrop?: CardPageDrop;
  /** Opens a row page without any write handler: what a read-only viewer gets. */
  openRow?: (rowId: string) => void;
  /** The row shown in the side peek, if any, and how to close it: its OPEN reads CLOSE (notion-spec-2 §25.3). */
  peek?: RowPeek;
  readOnly: boolean;
  i18n: I18n;
  view: DatabaseViewConfig;
  /** Localized schema, for names and option labels. */
  schema: PropertyDefinition[];
  /** Rows of an ungrouped table, in view order. */
  rows: DatabaseRow[];
  /** Groups of a grouped table, in order. Overrides `rows`. */
  groups?: TableGroup[];
  /** "Show aggregation": the number after each group's name, by group key. Without it no count is drawn. */
  groupAggregate?: (groupKey: string) => string;
  /** The count's hover hint: the calculation's name, as in notion-motion.md Round 12. */
  groupAggregateHint?: string;
  titlePropertyId: string;
  state?: TableState;
  handlers?: TableHandlers;
  locale?: string;
  /** What cells need from the host: relation titles, computed result types. */
  cellContext?: Partial<CellContext>;
  nesting?: TableNesting;
  /** The host's comments for a row or a cell. Works in read-only too. */
  comment?: (rowId: string, propertyId: string | undefined, anchor: HTMLElement) => void;
  /** The host's comment counts. Without it there are no badges. */
  commentBadges?: CommentBadges;
  /** The host's favorites. Without it the row menu has no Add to Favorites. */
  favorite?: (rowId: string) => RowFavorite | undefined;
  /** Where the selection bar goes: the view toolbar row, which it replaces (research/08). Else the table's top. */
  selectionBarSlot?: () => HTMLElement | null;
  /** AI Autofill run actions. The tool leaves it out when read-only, locked or without `config.ai.autofill`. */
  autofill?: TableAutofill;
  /** Shows a toast: "Copied property to clipboard". */
  notify?: (message: string) => void;
  /** A button property with an action that cannot run: its header shows a warning. */
  buttonError?: (property: PropertyDefinition) => boolean;
}

/** The cell "Autofill" button and the header sparkle of an autofill column (research/12 §2). */
export interface TableAutofill {
  filling: (rowId: string, propertyId: string) => boolean;
  run: (rowId: string, propertyId: string) => void;
  open: (propertyId: string, anchor: HTMLElement) => void;
}

interface Column {
  property: PropertyDefinition;
  width: number;
  wrap: boolean;
  /** Inline-start offset when frozen. */
  frozenAt?: number;
  /** The last frozen column: the darker line and the scroll shadow go after it. */
  frozenEdge?: boolean;
}

const resolveColumns = ({ view, schema }: DatabaseTableViewOptions): Column[] => {
  const byId = new Map(schema.map((p) => [p.id, p]));
  const visible = resolveViewProperties(view, schema).filter((p) => p.visible && byId.has(p.id));
  const frozen = resolveFrozenColumnCount(view);
  const [titleWidth, columnWidth] = isMobileScreen()
    ? [PHONE_TITLE_WIDTH, PHONE_COLUMN_WIDTH]
    : [DEFAULT_TITLE_WIDTH, DEFAULT_COLUMN_WIDTH];
  const sized = visible.map((setting) => {
    const property = byId.get(setting.id) as PropertyDefinition;

    const width = setting.width ?? (property.type === 'title' ? titleWidth : columnWidth);

    // An older, narrower saved width draws at the minimum; the saved value stays until the user resizes.
    return { property, wrap: setting.wrap, width: Math.max(MIN_COLUMN_WIDTH, width) };
  });

  return sized.map((column, index) => {
    const frozenAt = sized.slice(0, index).reduce((sum, c) => sum + c.width, 0);

    return index < frozen ? { ...column, frozenAt, frozenEdge: index === Math.min(frozen, sized.length) - 1 } : column;
  });
};

/** One line of a body: a row, or an open parent's "+ New sub-item". */
interface TableLine {
  key: string;
  row?: DatabaseRow;
  /** What the line shows beside the row's own data: its place in the sub-item tree. */
  nested: string;
  el: HTMLElement;
}

interface TableBody {
  el: HTMLElement;
  lines: Map<string, TableLine>;
  /** Everything under the rows: Load more, New page, the footer, the empty state. */
  tail: HTMLElement[];
}

const lineKey = (rowId: string): string => `row ${rowId}`;

/** The view settings that change only which rows show, their order, or what stands under them. */
const ROW_SETTINGS: ReadonlySet<string> = new Set(['name', 'position', 'sorts', 'filters', 'filterTree', 'rowOrder', 'loadLimit', 'calculations', 'collapsedGroups', 'colorRules']);

/**
 * Everything a table draws besides its rows and column widths. While it stays the same,
 * new rows can go into the table on the page.
 */
const frameOf = (options: DatabaseTableViewOptions): string => {
  const { view, schema, groups, cellContext, handlers } = options;
  const given = (from: DatabaseTableViewOptions | TableHandlers): string[] =>
    Object.entries(from).filter(([, value]) => value !== undefined).map(([key]) => key).sort();

  return JSON.stringify([
    given(options), handlers === undefined ? null : given(handlers), Object.keys(cellContext ?? {}).sort(),
    options.readOnly, options.structureLocked, options.titlePropertyId, options.locale, options.groupAggregateHint,
    Object.entries(view).filter(([key]) => !ROW_SETTINGS.has(key) && key !== 'properties'),
    resolveViewProperties(view, schema).map(({ width: _width, ...setting }) => setting),
    schema,
    schema.map((property) => cellContext?.valueProperty?.(property) ?? null),
    groups?.map(({ key, label, option }) => ({ key, label, option })),
    // A date can read "Today".
    new Date().toDateString(),
  ]);
};

/** notion-motion.md Round 11 "Footer labels": footer labels that differ from the menu item name. A percent takes its count's label. */
const FOOTER_LABEL_KEYS: Partial<Record<CalculationFn, string>> = {
  count: 'tools.database.calcCount',
  count_values: 'tools.database.calcFooterCountValues',
  unique: 'tools.database.calcFooterUnique',
  empty: 'tools.database.calcFooterEmpty',
  not_empty: 'tools.database.calcFooterNotEmpty',
  percent_empty: 'tools.database.calcFooterEmpty',
  percent_not_empty: 'tools.database.calcFooterNotEmpty',
  percent_checked: 'tools.database.calcChecked',
  percent_unchecked: 'tools.database.calcUnchecked',
  earliest_date: 'tools.database.calcFooterEarliest',
  latest_date: 'tools.database.calcFooterLatest',
  date_range: 'tools.database.calcRange',
};

/** A footer cell's content: "Calculate" when no function is set, else its label and result. The timeline's table panel shares it. */
export const fillCalculationCell = (cell: HTMLElement, { fn, property, shown, rows, i18n, locale, capCounts = false, editable = true }: {
  fn: CalculationFn | undefined;
  property: PropertyDefinition;
  /** `property` as its result type (formula, rollup). */
  shown: PropertyDefinition;
  rows: DatabaseRow[];
  i18n: Pick<I18n, 't'>;
  locale: string | undefined;
  /** "Show large counts as 99+". */
  capCounts?: boolean;
  /** notion-motion.md Round 11: a read-only footer has no "Calculate". */
  editable?: boolean;
}): void => {
  // research/08: a button column has no Calculate.
  if (property.type === 'button') {
    return;
  }
  if (fn === undefined && !editable) {
    return;
  }
  // research/21 §1d: the hover fills this box, not the cell.
  const box = document.createElement('span');

  box.setAttribute('data-blok-database-table-calc-box', '');
  cell.appendChild(box);
  if (fn === undefined) {
    const placeholder = document.createElement('span');

    cell.setAttribute('data-empty', '');
    placeholder.setAttribute('data-blok-database-table-calc-placeholder', '');
    placeholder.textContent = i18n.t('tools.database.tableCalculate');
    box.appendChild(placeholder);

    return;
  }

  const label = document.createElement('span');
  const value = document.createElement('span');

  label.setAttribute('data-blok-database-table-calc-label', '');
  label.textContent = i18n.t(FOOTER_LABEL_KEYS[fn] ?? CALCULATION_LABEL_KEYS[fn]);
  value.setAttribute('data-blok-database-table-calc-value', '');
  value.textContent = calculationText(fn, rows, property, shown, locale, capCounts);
  box.append(label, value);
};

/** One calculation over `rows`, formatted as the footer shows it. The board's group calculation shares it. */
export const calculationText = (
  fn: CalculationFn,
  rows: DatabaseRow[],
  property: PropertyDefinition,
  shown: PropertyDefinition,
  locale: string | undefined,
  capCounts = false
): string => formatCalculation(computeCalculation(fn, rows.map((row) => readPropertyValue(row, property)), shown), locale, {
  ...(NUMBER_RESULT_FNS.has(fn) && shown.type === 'number' ? { number: shown.number ?? {} } : {}),
  capCounts: capCounts && COUNT_RESULT_FNS.has(fn),
});

/** Functions whose result is a value of the column, shown in its number format. Unverified against Notion. */
const NUMBER_RESULT_FNS: ReadonlySet<CalculationFn> = new Set<CalculationFn>(['sum', 'average', 'median', 'min', 'max', 'range']);

/** Functions whose result is a count, which "Show large counts as 99+" caps. */
const COUNT_RESULT_FNS: ReadonlySet<CalculationFn> = new Set<CalculationFn>(['count', 'count_values', 'unique', 'empty', 'not_empty', 'checked', 'unchecked']);

const MAX_SHOWN_COUNT = 99;
/** Matches the leaving bar's fade in database.css. */
const SELECTION_BAR_FADE_MS = 200;

/** Cells whose value is a link: a click on it follows it, and a hover shows the action pill. */
const LINK_TYPES: ReadonlySet<string> = new Set(['url', 'email', 'phone']);
/** notion-spec-2 §18.2, §19.6, §19.20, §20.11: filled cells whose hover shows Comment + Copy. */
const COPY_PILL_TYPES: ReadonlySet<string> = new Set([...LINK_TYPES, 'text', 'number', 'formula', 'date', 'place']);
/** notion-spec-2 §18.2: filled cells whose hover shows Comment alone. */
const COMMENT_ONLY_TYPES: ReadonlySet<string> = new Set(['select', 'multiSelect', 'status', 'person', 'files', 'relation']);
/** notion-spec-2 §18.2, §20.1: cells whose hover shows Copy alone. */
const COPY_ONLY_TYPES: ReadonlySet<string> = new Set(['uniqueId', 'createdTime', 'lastEditedTime']);

/** notion-spec-2 §18.3, §20.1: a click on these selects the whole row. */
const ROW_SELECT_TYPES: ReadonlySet<string> = new Set(['uniqueId', 'createdTime', 'createdBy', 'lastEditedTime', 'lastEditedBy']);

type CellAction = [action: string, key: string, icon: string];

const tableIds = { next: 0 };

/** A DOM id from row and property ids, which may hold any character. */
const idPart = (value: string): string => value.replace(/[^A-Za-z0-9_-]/g, (ch) => `_${ch.charCodeAt(0).toString(16)}`);

const CALC_NUMBER = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, useGrouping: false });
/** notion-motion.md Round 11: "33.333%". */
const CALC_PERCENT = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3, useGrouping: false });

export const formatCalculation = (
  result: CalculationResult,
  locale: string | undefined,
  options: { number?: NumberDisplay; capCounts?: boolean } = {}
): string => {
  switch (result.kind) {
    case 'number':
      if (options.capCounts === true && result.value > MAX_SHOWN_COUNT) {
        return `${MAX_SHOWN_COUNT}+`;
      }

      return options.number === undefined ? CALC_NUMBER.format(result.value) : formatNumberValue(result.value, options.number, resolveLocale(locale));
    case 'percent':
      return `${CALC_PERCENT.format(result.value)}%`;
    case 'date':
      return formatDateText(result.value, resolveLocale(locale)) ?? result.value;
    case 'dateRange': {
      const span = Date.parse(result.end) - Date.parse(result.start);
      const days = Math.round(span / 86_400_000);
      // Notion shows "8 days", and "0 minutes" for one item (research/22 §5).
      // Spans under a day in hours or minutes are unmeasured; minutes it is.
      const [value, unit] = days >= 1 ? [days, 'day'] : [Math.round(span / 60_000), 'minute'];

      return new Intl.NumberFormat(resolveLocale(locale), { style: 'unit', unit, unitDisplay: 'long' }).format(value);
    }
    case 'none':
      return '';
  }
};

/**
 * The Notion table view. Builds the grid DOM and wires its gestures; the cell
 * keyboard model lives in DatabaseTableGrid. The root keeps
 * `data-blok-database-table` and each row `data-row-id`: the tool finds both.
 */
export class DatabaseTableView implements DatabaseViewRenderer {
  private options: DatabaseTableViewOptions;
  private readonly state: TableState;
  private readonly columns: Column[];
  private readonly rowMap = new Map<string, DatabaseRow>();
  /** The rows on the page, by group key. */
  private readonly bodies = new Map<string, TableBody>();
  /** Rows whose cells were filled again since they were drawn: they may differ from the row they were drawn from. */
  private readonly refilled = new Set<string>();
  private grid: DatabaseTableGrid | null = null;
  private resize: DatabaseTableColumnResize | null = null;
  private columnDrag: DatabaseTableColumnDrag | null = null;
  private freezeDrag: DatabaseTableFreezeDrag | null = null;
  private rowDrag: DatabaseTableRowDrag | null = null;
  private root: HTMLDivElement | null = null;
  private gridEl: HTMLDivElement | null = null;
  /** Reads the scroller's text-column padding, which sets where the frozen block sticks. */
  private scrollerObserver: ResizeObserver | null = null;
  /** The scrollLeft at which the frozen block sticks. */
  private stickAt = 0;
  /** A pointer is down in the grid. */
  private pressing = false;
  private bar: HTMLElement | null = null;
  /** This render follows a row drop: the bar shows without its entrance (notion-motion.md Round 40 §1). */
  private afterDrop = false;
  /** The bar fading out after the selection cleared, and the timer that removes it. */
  private leavingBar: { el: HTMLElement; timer: number } | null = null;
  /** Unique per table, so two tables on a page never share a cell id. */
  private readonly idPrefix = `blok-database-table-${++tableIds.next}`;
  /** The menu this table opened. Its anchor dies with a redraw, so the menu must too. */
  private menu: PopoverDesktop | null = null;
  /** A menu opened from the selection bar: a redraw would close it and replace the bar. */
  private barMenu: PopoverDesktop | null = null;

  constructor(options: DatabaseTableViewOptions) {
    this.options = options;
    this.state = options.state ?? createTableState();
    this.columns = resolveColumns(options);
    for (const row of this.allRows()) {
      this.rowMap.set(row.id, row);
    }
  }

  /** The row checkbox clicked last: a shift-click selects from it. */
  private lastToggledRowId: string | null = null;

  private get handlers(): TableHandlers | undefined {
    return this.options.handlers;
  }

  private get editable(): boolean {
    return !this.options.readOnly && this.handlers !== undefined;
  }

  private t(key: string, vars?: Record<string, string | number>): string {
    return this.options.i18n.t(key, vars);
  }

  private grouped(): boolean {
    return this.options.groups !== undefined && this.options.groups.length > 0;
  }

  private allRows(): DatabaseRow[] {
    return this.options.groups !== undefined ? this.options.groups.flatMap((group) => group.rows) : this.options.rows;
  }

  // ─── Renderer contract ───

  createView(): HTMLDivElement {
    const root = document.createElement('div');

    root.setAttribute('data-blok-database-table', '');
    this.root = root;
    watchPictures(root, '[data-blok-database-table-row]');
    this.noHover?.addEventListener?.('change', this.drawOpens);

    const scroller = document.createElement('div');

    scroller.setAttribute('data-blok-database-table-scroller', '');
    // `data-scrolled` clips the strip before the stuck block; `data-frozen-shadow` shows its shadow (database.css). RTL scrolls negative.
    const frozen = this.columns.some((column) => column.frozenAt !== undefined);
    const markStuck = (): void => {
      const offset = Math.abs(scroller.scrollLeft);

      scroller.toggleAttribute('data-scrolled', frozen && offset !== 0 && offset >= this.stickAt);
      scroller.toggleAttribute('data-frozen-shadow', frozen && offset !== 0 && offset >= this.stickAt + FROZEN_SHADOW_AFTER_STICK);
    };

    scroller.addEventListener('scroll', markStuck, { passive: true });
    // Sticky insets count from the padded edge (the text column), so the frozen cells subtract the padding.
    this.scrollerObserver?.disconnect();
    this.scrollerObserver = frozen && typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
        const pad = parseFloat(getComputedStyle(scroller).paddingInlineStart) || 0;

        this.stickAt = Math.max(0, pad - FROZEN_STICK_INSET);
        scroller.style.setProperty('--_blok-database-frozen-shift', `${-this.stickAt}px`);
        markStuck();
      })
      : null;
    this.scrollerObserver?.observe(scroller);

    const gridEl = document.createElement('div');

    gridEl.setAttribute('role', 'grid');
    gridEl.setAttribute('data-blok-database-table-grid', '');
    // Cmd+A here goes to Blok's block selection (blockSelection.ts).
    gridEl.setAttribute(DATA_ATTR.keyboardOwner, KEYBOARD_OWNER_SELECT_ALL);
    gridEl.setAttribute('aria-label', this.t('tools.database.tableLabel'));
    this.countRows(gridEl);
    gridEl.setAttribute('aria-colcount', String(this.columns.length));
    gridEl.setAttribute('aria-multiselectable', 'true');
    gridEl.setAttribute('data-vertical-lines', String(resolveShowVerticalLines(this.options.view)));
    if (this.options.readOnly) {
      gridEl.setAttribute('aria-readonly', 'true');
    }
    gridEl.tabIndex = 0;
    this.gridEl = gridEl;

    // Notion repeats the header row under each group (research/shots-08/59-table-grouped.png).
    // With no group drawn, one header stays so properties, resize and "+" remain reachable.
    if (!this.grouped()) {
      gridEl.appendChild(this.createHeader());
    }
    if (this.options.groups !== undefined) {
      for (const group of this.options.groups) {
        gridEl.appendChild(this.createGroup(group));
      }
    } else {
      gridEl.appendChild(this.createBody(this.options.rows, ''));
    }

    scroller.appendChild(gridEl);
    root.appendChild(scroller);

    this.grid = new DatabaseTableGrid({
      root: gridEl,
      readOnly: this.options.readOnly || this.handlers === undefined,
      i18n: this.options.i18n,
      state: this.state,
      columns: this.columns.map((c) => c.property),
      rows: this.rowMap,
      titlePropertyId: this.options.titlePropertyId,
      ...(this.options.cellContext !== undefined ? { cellContext: this.options.cellContext } : {}),
      callbacks: {
        commitCell: (rowId, propertyId, value) => this.handlers?.commitCell(rowId, propertyId, value),
        ...(this.handlers?.commitReminder !== undefined
          ? { commitReminder: (rowId: string, propertyId: string, reminder: DateReminderOffset | null) => this.handlers?.commitReminder?.(rowId, propertyId, reminder) }
          : {}),
        editEnded: () => this.handlers?.editEnded(),
        deleteRows: (...args) => this.handlers?.deleteRows(...args),
        duplicateRows: (rowIds) => this.batch(() => rowIds.forEach((rowId) => this.handlers?.duplicateRow(rowId))),
        selectionChanged: () => this.syncSelectionChrome(),
        commitCells: (changes, newRows) => this.handlers?.commitCells(changes, newRows),
        batchCells: (write) => this.batch(write),
        bulkEdit: (rowIds) => this.openBulkPicker(rowIds),
        rowCommand: (rowId, command) => this.rowCommand(rowId, command),
        rowsEscaped: () => this.handlers?.rowsEscaped?.(),
        ...(this.handlers?.optionsChange !== undefined
          ? { optionsChange: (propertyId: string, next: SelectOption[], manual?: boolean) => (manual === true ? this.handlers?.optionsChange?.(propertyId, next, true) : this.handlers?.optionsChange?.(propertyId, next)) }
          : {}),
        ...(this.handlers?.editProperty !== undefined
          ? { editProperty: (propertyId: string) => this.handlers?.editProperty?.(propertyId) }
          : {}),
        ...(this.handlers?.editFormula !== undefined
          ? { editFormula: (propertyId: string, cell: HTMLElement) => this.handlers?.editFormula?.(propertyId, cell) }
          : {}),
        dateDisplayChanger: (propertyId: string) => this.handlers?.dateDisplayChanger?.(propertyId),
      },
    });
    gridEl.addEventListener('click', this.handleNestingClick, true);
    gridEl.addEventListener('click', this.handleClick);
    // Rows stop their own right-click; the owner only turns core's block menu off elsewhere in the grid.
    if (this.options.comment !== undefined) gridEl.setAttribute(DATA_ATTR.contextMenuOwner, '');
    gridEl.addEventListener('contextmenu', this.handleContextMenu);
    // Bubble on the grid runs before the popover registry's document listener,
    // whose outside press closes the open editor and asks for a redraw.
    gridEl.addEventListener('pointerdown', this.handlePress);
    gridEl.addEventListener('blok-database-table-repaint', this.handleRepaint);
    gridEl.addEventListener('pointerover', this.handleOver);
    gridEl.addEventListener('pointerleave', () => {
      this.overRow = null;
    });

    if (this.editable) {
      gridEl.addEventListener('pointerdown', this.handleLassoPress);
    }
    if (this.editable && this.options.structureLocked === true) {
      gridEl.addEventListener('pointerdown', this.handleLockedHeaderPress);
    }
    this.freezeDrag?.destroy();
    this.freezeDrag = null;
    if (this.editable && this.options.structureLocked !== true) {
      this.resize = new DatabaseTableColumnResize({
        grid: gridEl,
        state: this.state,
        onCommit: (propertyId, width) => this.commitWidth(propertyId, width),
        measure: (propertyId) => this.measureContent(propertyId),
      });
      this.freezeDrag = new DatabaseTableFreezeDrag({
        grid: gridEl,
        state: this.state,
        frozen: () => resolveFrozenColumnCount(this.options.view),
        onCommit: (count) => this.handlers?.updateView({ frozenColumnCount: count }),
        t: (key, vars) => this.t(key, vars),
      });
      this.columnDrag = new DatabaseTableColumnDrag({
        grid: gridEl,
        state: this.state,
        frozen: () => resolveFrozenColumnCount(this.options.view),
        onDrop: (propertyId, beforeId) => this.handlers?.updateView({
          properties: withPropertyOrder(this.options.view, this.options.schema, propertyId, beforeId),
        }),
      });
    }
    if (this.editable) {
      const { pageDrop } = this.options;

      this.rowDrag = new DatabaseTableRowDrag({
        grid: gridEl,
        state: this.state,
        // Notion selects the pressed row at once; a row already in a selection keeps it.
        onPress: (rowId) => {
          const selection = this.state.selection;

          if (selection?.kind !== 'rows' || !selection.rowIds.includes(rowId)) this.grid?.selectRows([rowId]);
        },
        onCancel: () => this.grid?.selectRows([]),
        ...(pageDrop === undefined ? {} : {
          pageDrop: {
            ...pageDrop,
            onDrop: (rowId, slot) => {
              this.grid?.selectRows([]);
              pageDrop.onDrop(rowId, slot);
            },
          },
        }),
        onDrop: (result) => {
          if (this.options.view.sorts.length > 0) {
            this.handlers?.sortedRowDrop(result);
          } else {
            // Only here: a sorted drop asks first, so no redraw may follow.
            this.state.droppedRowId = result.rowId;
            this.handlers?.moveRow(result);
          }
        },
      });
    }

    this.frame = frameOf(this.options);
    this.showDrawn(root, gridEl);

    return root;
  }

  /** The last steps of a draw, whole or in place. */
  private showDrawn(root: HTMLElement, gridEl: HTMLElement): void {
    // The grid paints once it is in the page; a pending edit needs a placed anchor.
    queueMicrotask(() => {
      if (root.isConnected) {
        this.grid?.restore();
      }
    });
    this.markDropped(gridEl);
    this.grid?.paint();
    this.afterDrop = false;
  }

  private countRows(gridEl: HTMLElement): void {
    gridEl.setAttribute('aria-rowcount', String(this.allRows().length + Math.max(1, this.options.groups?.length ?? 0)));
  }

  /** Many row writes at once: the tool then reads the rows and redraws one time. */
  private batch(write: () => void): void {
    if (this.handlers?.batchCells === undefined) write();
    else this.handlers.batchCells(write);
  }

  /** What the table on the page was drawn with, besides its rows. */
  private frame = '';

  /** Draws only what changed: new, moved, edited and gone rows, and column widths. A row stays the same object while nothing it shows changed. */
  update(options: DatabaseTableViewOptions): boolean {
    const { root, gridEl } = this;
    const sections = new Map([...gridEl?.querySelectorAll<HTMLElement>(':scope > [data-blok-database-table-group]') ?? []].map((el) => [el.getAttribute('data-group-key') ?? '', el]));

    if (root === null || gridEl === null || this.interacting || this.frame !== frameOf(options)) return false;
    if (options.groups?.some(({ key }) => sections.get(key)?.hasAttribute('data-collapsed') !== this.state.collapsed.has(key)) === true) return false;

    this.menu?.destroy();
    this.menu = null;
    this.options = options;
    // A focused cell that leaves with its row clears these: showDrawn puts the focus back from them.
    const { focused, focusedCell } = this.state;

    this.rowMap.clear();
    this.allRows().forEach((row) => this.rowMap.set(row.id, row));
    this.fitColumns(resolveColumns(options));
    if (this.state.droppedRowId !== undefined) this.refilled.add(this.state.droppedRowId);
    for (const { key, rows } of options.groups ?? [{ key: '', rows: options.rows }]) {
      const body = this.bodies.get(key);
      const count = sections.get(key)?.querySelector(':scope > [data-blok-database-table-group-header] > [data-blok-database-table-group-count]');
      const total = options.groupAggregate?.(key);

      if (count !== null && count !== undefined && total !== undefined && count.textContent !== total) count.textContent = total;
      if (body !== undefined) {
        this.drawLines(body, rows, key);
        this.drawTail(body, rows, key);
      }
    }
    this.refilled.clear();
    Object.assign(this.state, { focused, focusedCell });
    this.countRows(gridEl);
    this.showDrawn(root, gridEl);

    return true;
  }

  /** New widths go on the cells that stay; the rest are built with them. */
  private fitColumns(columns: Column[]): void {
    const changed = columns.filter((column, index) => column.width !== this.columns[index].width || column.frozenAt !== this.columns[index].frozenAt);

    this.columns.splice(0, this.columns.length, ...columns);
    if (changed.length === 0) return;
    this.anchorOpen = null;
    this.overRow = null;
    const byId = new Map(changed.map((column) => [column.property.id, column]));

    this.gridEl?.querySelectorAll<HTMLElement>(':is([role="columnheader"], [role="gridcell"], [data-blok-database-table-calc])[data-property-id]').forEach((cell) => {
      const column = byId.get(cell.getAttribute('data-property-id') ?? '');

      if (column !== undefined) this.sizeCell(cell, column);
    });
  }

  /** notion-motion.md Round 40 §1: the dropped row's tint fades in (database.css, while data-landed is on). */
  private markDropped(gridEl: HTMLElement): void {
    const rowId = this.state.droppedRowId;

    this.state.droppedRowId = undefined;
    if (rowId === undefined) return;
    this.afterDrop = true;
    const rowEl = gridEl.querySelector<HTMLElement>(`[data-blok-database-table-row][data-row-id="${CSS.escape(rowId)}"]`);

    if (rowEl === null) return;
    rowEl.setAttribute('data-landed', '');
    // Off when the fade ends, so a later select runs the usual transition. Cells bubble their own animationend.
    const landed = (event: Event): void => {
      if (event.target !== rowEl) return;
      rowEl.removeAttribute('data-landed');
      rowEl.removeEventListener('animationend', landed);
    };

    rowEl.addEventListener('animationend', landed);
  }

  /**
   * notion-motion.md Round 63 §1 and Round 65 §2: undo or redo makes these rows
   * the selection; none drops a row selection, and a cell selection stays. The
   * halo's 200ms transition is the fade, so the rows a redraw just made get their style first.
   */
  pickAfterUndo(rowIds: string[]): void {
    const current = this.state.selection;

    if (this.grid === null || (rowIds.length === 0 && current?.kind !== 'rows')) return;
    const changing = new Set([...rowIds, ...(current?.kind === 'rows' ? current.rowIds : [])]);

    this.root?.querySelectorAll<HTMLElement>('[data-blok-database-table-row]').forEach((rowEl) => {
      if (changing.has(rowEl.getAttribute('data-row-id') ?? '')) getComputedStyle(rowEl, '::after').getPropertyValue('opacity');
    });
    this.grid.selectRows(rowIds);
  }

  /** The rows the grid shows, top to bottom: a collapsed group's rows are not mounted. */
  shownRowIds(): string[] {
    return [...this.root?.querySelectorAll<HTMLElement>('[data-blok-database-table-row]') ?? []]
      .map((rowEl) => rowEl.getAttribute('data-row-id') ?? '');
  }

  /** The row picked alone, or null when no row or several are. */
  pickedRow(): string | null {
    const selection = this.state.selection;

    return selection?.kind === 'rows' && selection.rowIds.length === 1 ? selection.rowIds[0] : null;
  }

  /**
   * Picks one row, or none, as a click on its checkbox does, and scrolls it into view.
   * @param rowId - the row, or null to drop the pick
   */
  pickRow(rowId: string | null): void {
    this.grid?.pickByArrow(rowId === null ? [] : [rowId]);
    if (rowId !== null) {
      this.root?.querySelector(`[data-blok-database-table-row][data-row-id="${CSS.escape(rowId)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  /** Select a cell and open its editor, as a click on it does. */
  openCellEditor(ref: CellRef): void {
    this.grid?.clickCell(ref, false);
  }

  /** The selected rows; none for a cell selection. */
  pickedRows(): string[] {
    const current = this.state.selection;

    return current?.kind === 'rows' ? [...current.rowIds] : [];
  }

  appendRow(container: HTMLElement, row: DatabaseRow): void {
    const body = container.querySelector<HTMLElement>('[data-blok-database-table-body]') ?? container;

    this.rowMap.set(row.id, row);
    body.appendChild(this.createRow(row, ''));
  }

  removeRow(wrapper: HTMLElement, rowId: string): void {
    this.findRow(wrapper, rowId)?.remove();
    this.rowMap.delete(rowId);
  }

  updateRowTitle(wrapper: HTMLElement, rowId: string, title: string): void {
    const row = this.rowMap.get(rowId);

    if (row !== undefined) {
      this.rowMap.set(rowId, { ...row, properties: { ...row.properties, [this.options.titlePropertyId]: title } });
    }
    const cell = this.findRow(wrapper, rowId)?.querySelector<HTMLElement>(`[role="gridcell"][data-property-id="${CSS.escape(this.options.titlePropertyId)}"]`);

    if (cell !== null && cell !== undefined) {
      this.refilled.add(rowId);
      this.fillCell(cell, rowId);
    }
  }

  /** notion-spec-2 §25.3: OPEN reads CLOSE, with the hint "Close side peek" above it (62-close-hover.png), while its row is in the side peek. */
  private paintOpen(button: HTMLElement, rowId: string): void {
    paintOpenButton(button, this.options.peek?.rowId() === rowId, this.options.view.openPagesIn ?? 'side', this.options.i18n);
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
    this.root?.querySelectorAll<HTMLElement>('[data-blok-database-table-open]').forEach((button) => {
      const rowId = button.closest('[data-row-id]')?.getAttribute('data-row-id');

      if (typeof rowId === 'string') this.paintOpen(button, rowId);
    });
    // OPEN and CLOSE differ in width; only the buttons on screen now need a new fit.
    [this.overRow, this.gridEl?.querySelector('[data-blok-database-table-cell-anchor]')].forEach((holder) => {
      const open = holder?.querySelector<HTMLElement>('[data-blok-database-table-open]');

      if (open !== null && open !== undefined) fitOpen(open);
    });
  }

  /** The row the pointer is over: moving between its cells fires pointerover again. */
  private overRow: Element | null = null;

  /** The selected title cell's OPEN, last fitted. */
  private anchorOpen: HTMLElement | null = null;

  /** Without hover, OPEN shows on every row (database.css). */
  private readonly noHover = typeof window.matchMedia === 'function' ? window.matchMedia('(hover: none)') : null;

  private readonly drawOpens = (): void => {
    if (this.noHover?.matches === true) this.root?.querySelectorAll('[data-blok-database-table-open]').forEach(drawPictures);
  };

  /** OPEN shows on row hover: fit it to its title cell as the pointer comes into the row. */
  private readonly handleOver = (event: PointerEvent): void => {
    const row = event.target instanceof Element ? event.target.closest('[data-blok-database-table-row]') : null;

    if (row === this.overRow) return;
    this.overRow = row;
    const open = row?.querySelector<HTMLElement>('[data-blok-database-table-open]');

    if (open !== null && open !== undefined) fitOpen(open);
  };

  /** CLOSE on the peeked row closes the peek; OPEN opens the row. */
  private pressOpen(button: Element, rowId: string, open: (rowId: string) => void): void {
    pressOpenButton(button, rowId, this.options.peek, open);
  }

  destroy(): void {
    const bulkEditor = this.bulkEditor;

    // Its close must not ask for a redraw: this view is going.
    this.bulkGeneration++;
    this.bulkEditor = null;
    this.bulkEditing = false;
    bulkEditor?.cancel();
    this.menu?.destroy();
    this.menu = null;
    this.grid?.destroy();
    this.noHover?.removeEventListener?.('change', this.drawOpens);
    this.scrollerObserver?.disconnect();
    this.scrollerObserver = null;
    this.resize?.destroy();
    this.columnDrag?.destroy();
    this.freezeDrag?.destroy();
    this.rowDrag?.destroy();
    this.endRowLasso();
    this.handleRelease();
    this.removeSelectionBar();
  }

  /**
   * True while an editor, a resize, a drag or a press runs. A redraw during a
   * press replaces the pressed cell, and its click never arrives.
   */
  get interacting(): boolean {
    return this.state.editing || this.state.busy || this.pressing || this.bulkEditing
      || (this.menu !== null && this.menu === this.barMenu);
  }

  /** A row lasso: where it began, its band once drawn, and the rows it picked last. */
  private rowLasso: { x: number; y: number; band: LassoBand | null; picked: string } | null = null;

  /**
   * r6-notion-b item 15: a group header does not drag; a press on it (its buttons aside) starts the row lasso.
   * So does a press on the strip past the last column. A finger there scrolls the page.
   */
  private readonly handleLassoPress = (event: PointerEvent): void => {
    const target = event.target instanceof Element ? event.target : null;

    if (target?.closest('[data-blok-database-table-group-header], [data-blok-database-table-row] > [data-blok-database-table-filler]') == null || target.closest('button, a, input, [role="button"]') !== null
      || event.pointerType === 'touch' || event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    this.endRowLasso();
    this.rowLasso = { x: event.clientX, y: event.clientY, band: null, picked: '' };
    window.getSelection()?.removeAllRanges();
    document.addEventListener('selectstart', preventDefault);
    document.addEventListener('pointermove', this.moveRowLasso);
    document.addEventListener('pointerup', this.endRowLasso);
    document.addEventListener('pointercancel', this.endRowLasso);
  };

  private readonly moveRowLasso = (event: PointerEvent): void => {
    const lasso = this.rowLasso;

    if (lasso === null || this.root === null) return;
    lasso.band ??= new LassoBand(this.root, lasso.x, lasso.y);
    const band = lasso.band.to(event.clientX, event.clientY);
    const touched = [...this.root.querySelectorAll<HTMLElement>('[data-blok-database-table-row]')].filter((rowEl) => {
      const r = rowEl.getBoundingClientRect();

      return r.right > band.left && r.left < band.right && r.bottom > band.top && r.top < band.bottom;
    }).map((rowEl) => rowEl.getAttribute('data-row-id') ?? '');
    const key = touched.join(' ');

    if (key !== lasso.picked) {
      lasso.picked = key;
      this.grid?.selectRows(touched);
    }
  };

  private readonly endRowLasso = (event?: Event): void => {
    // The release would click the strip, and that picks its one row.
    if (event?.type === 'pointerup' && this.rowLasso?.band != null) swallowReleaseClick();
    this.rowLasso?.band?.remove();
    this.rowLasso = null;
    document.removeEventListener('selectstart', preventDefault);
    document.removeEventListener('pointermove', this.moveRowLasso);
    document.removeEventListener('pointerup', this.endRowLasso);
    document.removeEventListener('pointercancel', this.endRowLasso);
  };

  private readonly handlePress = (): void => {
    this.pressing = true;
    window.addEventListener('pointerup', this.handleRelease, true);
    window.addEventListener('pointercancel', this.handleRelease, true);
  };

  private readonly handleRelease = (): void => {
    this.pressing = false;
    window.removeEventListener('pointerup', this.handleRelease, true);
    window.removeEventListener('pointercancel', this.handleRelease, true);
  };

  private findRow(wrapper: HTMLElement, rowId: string): HTMLElement | null {
    return [...wrapper.querySelectorAll<HTMLElement>('[data-blok-database-table-row]')]
      .find((el) => el.getAttribute('data-row-id') === rowId) ?? null;
  }

  // ─── Header ───

  private createHeader(): HTMLElement {
    const header = document.createElement('div');

    header.setAttribute('role', 'row');
    header.setAttribute('data-blok-database-table-header', '');
    // Rows carry no index; one index per group header would repeat it.
    if (!this.grouped()) {
      header.setAttribute('aria-rowindex', '1');
    }

    if (this.editable) {
      const gutter = this.createGutter();
      const all = this.createCheckbox('data-blok-database-table-select-all', this.t('tools.database.tableSelectAll'));

      gutter.appendChild(all);
      header.appendChild(gutter);
    }

    this.columns.forEach((column, index) => {
      header.appendChild(this.createHeaderCell(column, index));
    });

    if (this.editable) {
      const add = document.createElement('button');

      add.type = 'button';
      add.setAttribute('data-blok-database-table-add-property', '');
      add.innerHTML = IconPlus16;
      // Notion labels the "+" while the title is the only property.
      if (this.options.schema.every((property) => property.type === 'title')) {
        add.setAttribute('data-labelled', '');
        add.append(this.t('tools.database.tableAddProperty'));
      } else {
        add.setAttribute('aria-label', this.t('tools.database.tableAddProperty'));
      }
      header.appendChild(add);
      if (!add.hasAttribute('data-labelled') && this.handlers?.propertyVisibility !== undefined) {
        header.appendChild(this.createPropertyVisibilityButton());
      }
    }
    header.appendChild(this.createFiller());

    return header;
  }

  /** notion-motion.md Round 41 Part A: a 28px ⋯ right after "+", in the "+"'s ink. */
  private createPropertyVisibilityButton(): HTMLButtonElement {
    const more = document.createElement('button');
    const label = this.t('tools.database.tableShowHideProperties');

    more.type = 'button';
    more.setAttribute('data-blok-database-table-property-visibility', '');
    more.setAttribute('aria-label', label);
    more.innerHTML = IconDotsHorizontal20;
    onHover(more, label, { placement: 'top' });

    return more;
  }

  private createHeaderCell(column: Column, index: number): HTMLElement {
    const { property } = column;
    const cell = document.createElement('div');

    cell.setAttribute('role', 'columnheader');
    cell.setAttribute('data-blok-database-table-column-header', '');
    cell.setAttribute('data-property-id', property.id);
    cell.setAttribute('aria-colindex', String(index + 1));
    this.sizeCell(cell, column);

    const button = document.createElement('div');

    button.setAttribute('data-blok-database-table-column-button', '');
    if (this.editable) {
      button.setAttribute('role', 'button');
      button.tabIndex = -1;
    }
    const icon = document.createElement('span');

    icon.setAttribute('data-blok-database-table-column-icon', '');
    icon.setAttribute('data-type', property.type);
    icon.setAttribute('aria-hidden', 'true');
    if (property.icon !== undefined && property.icon !== '') {
      icon.textContent = property.icon;
    } else {
      icon.innerHTML = propertyTypeMeta(property.type).icon;
    }

    const name = document.createElement('span');

    name.setAttribute('data-blok-database-table-column-name', '');
    name.textContent = property.name;
    button.append(icon, name);
    cell.appendChild(button);
    // research/33 §1: a header without a description has no hint.
    if (property.description !== undefined && property.description !== '') {
      const info = document.createElement('span');

      // research/30 X2: an (i) after the name.
      info.setAttribute('data-blok-database-table-column-icon', '');
      info.setAttribute('data-blok-database-table-column-description', '');
      // Hidden so the description stays out of the header's accessible name.
      info.setAttribute('aria-hidden', 'true');
      info.innerHTML = IconInfo20;
      button.appendChild(info);
      cell.setAttribute('aria-description', property.description);
      // research/31 §1: the whole cell carries one hint, left edges aligned, 6px above.
      onHover(cell, propertyHint(property.name, property.description), { placement: 'top', align: 'start', bare: true });
    }
    if (property.type === 'button' && this.options.buttonError?.(property) === true) {
      const warning = document.createElement('span');
      const label = this.t('tools.database.buttonError');

      // Takes the type icon's size and ink from its attribute: no rule of its own.
      warning.setAttribute('data-blok-database-table-column-icon', '');
      warning.setAttribute('data-blok-database-button-error', '');
      warning.setAttribute('role', 'img');
      warning.setAttribute('aria-label', label);
      warning.innerHTML = IconWarning20;
      button.appendChild(warning);
      onHover(warning, label, { placement: 'top' });
    }
    if (this.options.autofill !== undefined && property.autofill !== undefined) {
      const sparkle = document.createElement('button');

      sparkle.type = 'button';
      sparkle.tabIndex = -1;
      sparkle.setAttribute('data-blok-database-table-autofill-open', '');
      sparkle.setAttribute('aria-label', this.t('tools.database.aiAutofillProperty', { name: property.name }));
      sparkle.innerHTML = IconWand16;
      // Beside the header button, not in it: a button in a button, and its label would join the header's name.
      cell.appendChild(sparkle);
    }

    if (this.editable && this.options.structureLocked !== true) {
      const handle = document.createElement('div');

      handle.setAttribute('data-blok-database-table-resize', '');
      handle.setAttribute('aria-hidden', 'true');
      cell.appendChild(handle);
    }

    return cell;
  }

  private sizeCell(cell: HTMLElement, column: Column): void {
    const { style } = cell;

    style.width = `${column.width}px`;
    if (column.frozenAt !== undefined) {
      cell.setAttribute('data-frozen', '');
      style.insetInlineStart = `calc(${column.frozenAt}px + var(--_blok-database-frozen-shift, 0px))`;
    }
    // A blank cell is not sticky: its line and shadow would scroll away.
    if (column.frozenEdge === true && !cell.hasAttribute('data-blok-database-table-blank-cell')) cell.setAttribute('data-frozen-edge', '');
  }

  private createFiller(): HTMLElement {
    const filler = document.createElement('div');

    filler.setAttribute('data-blok-database-table-filler', '');
    filler.setAttribute('aria-hidden', 'true');

    return filler;
  }

  private createGutter(): HTMLElement {
    const gutter = document.createElement('div');

    gutter.setAttribute('data-blok-database-table-gutter', '');

    return gutter;
  }

  private createCheckbox(attribute: string, label: string): HTMLElement {
    const box = document.createElement('span');

    box.setAttribute(attribute, '');
    box.setAttribute('role', 'checkbox');
    box.setAttribute('aria-checked', 'false');
    box.setAttribute('aria-label', label);
    box.tabIndex = -1;

    return box;
  }

  // ─── Body ───

  private visibleCount(groupKey: string, total: number): number {
    return Math.min(total, this.state.loaded.get(groupKey) ?? resolveLoadLimit(this.options.view));
  }

  private createBody(rows: DatabaseRow[], groupKey: string): DocumentFragment {
    const fragment = document.createDocumentFragment();
    const el = document.createElement('div');

    el.setAttribute('role', 'rowgroup');
    el.setAttribute('data-blok-database-table-body', '');
    const body: TableBody = { el, lines: new Map(), tail: this.createTail(rows, groupKey) };

    this.bodies.set(groupKey, body);
    this.drawLines(body, rows, groupKey);
    fragment.append(el, ...body.tail);

    return fragment;
  }

  /** Puts the shown rows in the body. A line that shows the same thing keeps its element. */
  private drawLines(body: TableBody, rows: DatabaseRow[], groupKey: string): void {
    const drawn = body.lines;
    const lines: TableLine[] = [];
    const add = (key: string, nested: string, create: () => HTMLElement, row?: DatabaseRow): void => {
      const known = drawn.get(key);
      const kept = known !== undefined && known.row === row && known.nested === nested && (row === undefined || !this.refilled.has(row.id));

      lines.push(kept ? known : { key, nested, el: create(), ...(row !== undefined ? { row } : {}) });
    };
    // Open parents waiting for their "+ New sub-item" line, deepest last.
    const open: Array<{ id: string; depth: number }> = [];
    const closeTo = (depth: number): void => {
      while (open.length > 0 && open[open.length - 1].depth >= depth) {
        const parent = open.pop();

        if (parent !== undefined) add(`add ${parent.id}`, String(parent.depth), () => this.createAddSubItem(parent.id, parent.depth + 1));
      }
    };

    for (const row of rows.slice(0, this.visibleCount(groupKey, rows.length))) {
      const info = this.options.nesting?.info(row.id);

      closeTo(info?.depth ?? 0);
      add(lineKey(row.id), info === undefined ? '' : `${info.depth} ${String(info.hasChildren)} ${String(info.expanded)}`, () => this.createRow(row, groupKey), row);
      if (info?.expanded === true && this.editable && this.options.nesting?.addSubItem !== undefined) {
        open.push({ id: row.id, depth: info.depth });
      }
    }
    closeTo(0);
    placeChildren(body.el, lines.map(({ el }) => el));
    Object.assign(body, { lines: new Map(lines.map((line) => [line.key, line])) });
  }

  private createTail(rows: DatabaseRow[], groupKey: string): HTMLElement[] {
    const footer = (): HTMLElement[] => (this.hasShownCalculation() ? [this.createFooter(rows)] : []);

    if (rows.length === 0 && this.options.groups === undefined && (this.options.view.filters.length > 0 || this.handlers?.searching?.() === true)) {
      return [this.createEmptyState()];
    }
    if (rows.length === 0 && this.options.groups === undefined) {
      return [
        ...(this.editable ? [this.createBlankLine(this.createAddRow(groupKey))] : []),
        this.createBlankLine(null),
        this.createBlankLine(null),
        ...footer(),
      ];
    }

    return [
      ...(this.visibleCount(groupKey, rows.length) < rows.length ? [this.createLoadMore(groupKey)] : []),
      ...(this.editable ? [this.createAddRow(groupKey)] : []),
      // notion-motion.md Round 10: no footer row until a shown column is calculated; the header menu sets the first one.
      ...footer(),
    ];
  }

  private drawTail(body: TableBody, rows: DatabaseRow[], groupKey: string): void {
    const tail = this.createTail(rows, groupKey);

    if (tail.length === body.tail.length && tail.every((el, index) => el.isEqualNode(body.tail[index]))) return;
    body.tail.forEach((el) => el.remove());
    body.el.after(...tail);
    Object.assign(body, { tail });
  }

  /**
   * notion-motion.md Round 29 §1: a full-width row, the ↓ and "Load more", then a ⋯ for the load limit.
   * The ⋯ sits beside the button, not in it, so a click on it loads nothing.
   */
  private createLoadMore(groupKey: string): HTMLElement {
    const line = document.createElement('div');
    const more = document.createElement('button');
    const icon = document.createElement('span');

    line.setAttribute('data-blok-database-table-load-more-row', '');
    more.type = 'button';
    more.setAttribute('data-blok-database-table-load-more', '');
    more.setAttribute('data-group-key', groupKey);
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = IconMoveDown16;
    more.append(icon, this.t('tools.database.tableLoadMore'));
    line.appendChild(more);
    if (this.handlers?.setLoadLimit !== undefined && !this.options.readOnly) {
      const dots = document.createElement('button');

      dots.type = 'button';
      dots.setAttribute('data-blok-database-table-load-limit-menu', '');
      dots.setAttribute('aria-label', this.t('tools.database.settingsLoadLimit'));
      dots.setAttribute('aria-haspopup', 'menu');
      dots.innerHTML = IconDotsHorizontal16;
      line.appendChild(dots);
    }

    return line;
  }

  private openLoadLimitMenu(anchor: HTMLElement): void {
    const setLoadLimit = this.handlers?.setLoadLimit;

    if (setLoadLimit === undefined) {
      return;
    }
    // notion-motion.md Round 30 §3: 8px below the ⋯, right edges aligned.
    openMenu(anchor, loadLimitItems(this.options.i18n, resolveLoadLimit(this.options.view), setLoadLimit), { i18n: this.options.i18n, kind: 'calc', offset: 8, alignEnd: true, width: dbMenuWidthPx('db-table-load-limit', this.options.i18n) });
  }

  private hasShownCalculation(): boolean {
    const calculations = resolveCalculations(this.options.view, this.shownSchema());

    return this.columns.some((column) => calculations.has(column.property.id));
  }

  private createAddRow(groupKey: string): HTMLElement {
    const add = document.createElement('button');

    add.type = 'button';
    add.setAttribute('data-blok-database-table-add-row', '');
    add.setAttribute('data-group-key', groupKey);
    const icon = document.createElement('span');

    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = IconPlus16;
    add.append(icon, this.t('tools.database.tableNewPage'));

    return add;
  }

  /**
   * One line of Notion's empty grid: column-sized blank cells with the grid
   * lines. Not a row, so the keyboard, selection and row count skip it.
   */
  private createBlankLine(content: HTMLElement | null): HTMLElement {
    const line = document.createElement('div');

    line.setAttribute('data-blok-database-table-blank-row', '');
    if (content === null) {
      line.setAttribute('aria-hidden', 'true');
    }
    this.columns.forEach((column, index) => {
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-database-table-blank-cell', '');
      this.sizeCell(cell, column);
      if (index === 0 && content !== null) {
        cell.appendChild(content);
      } else if (content !== null) {
        cell.setAttribute('aria-hidden', 'true');
      }
      line.appendChild(cell);
    });
    line.appendChild(this.createFiller());

    return line;
  }

  private createAddSubItem(parentId: string, depth: number): HTMLElement {
    const line = document.createElement('div');
    const add = document.createElement('button');
    const icon = document.createElement('span');

    const cell = document.createElement('div');

    // A row of the grid's rowgroup, so the grid's children stay rows; the
    // grid's own keyboard reads only data-blok-database-table-row.
    line.setAttribute('role', 'row');
    line.setAttribute('data-blok-database-add-subitem', '');
    line.setAttribute('data-parent-id', parentId);
    line.style.setProperty('--blok-database-subitem-depth', String(depth));
    cell.setAttribute('role', 'gridcell');
    add.type = 'button';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = IconPlus16;
    add.append(icon, this.t('tools.database.subItemsNew'));
    cell.appendChild(add);
    line.appendChild(cell);

    return line;
  }

  private createEmptyState(): HTMLElement {
    const empty = document.createElement('div');

    empty.setAttribute('data-blok-database-table-empty', '');
    const edit = document.createElement('button');
    const searching = this.handlers?.searching?.() === true;

    edit.type = 'button';
    edit.setAttribute(searching ? 'data-blok-database-table-clear-search' : 'data-blok-database-table-edit-filters', '');
    if (searching) {
      edit.textContent = this.t('tools.database.searchClear');
    } else {
      edit.innerHTML = IconFilter16;
      edit.append(this.t('tools.database.tableEditFilters'));
    }
    empty.appendChild(edit);
    if (this.editable) {
      empty.appendChild(this.createAddRow(''));
    }

    return empty;
  }

  private createRow(row: DatabaseRow, groupKey: string): HTMLElement {
    const rowEl = document.createElement('div');

    rowEl.setAttribute('role', 'row');
    rowEl.setAttribute('data-blok-database-table-row', '');
    rowEl.setAttribute(DATA_ATTR.ownControls, '');
    rowEl.setAttribute('data-row-id', row.id);
    rowEl.setAttribute('data-group-key', groupKey);
    rowEl.setAttribute('aria-selected', 'false');
    const nested = this.options.nesting?.info(row.id);

    if (nested !== undefined) {
      rowEl.setAttribute('data-subitem-depth', String(nested.depth));
      rowEl.style.setProperty('--blok-database-subitem-depth', String(nested.depth));
    }

    if (this.editable) {
      const gutter = this.createGutter();
      const add = document.createElement('button');

      add.type = 'button';
      add.setAttribute('data-blok-database-table-row-add', '');
      add.setAttribute('aria-label', this.t('tools.database.tableAddBelow'));
      add.tabIndex = -1;
      pictureOnFirstShow(add, IconPlus20);

      const handle = document.createElement('button');

      handle.type = 'button';
      handle.setAttribute('data-blok-database-table-row-handle', '');
      handle.setAttribute('aria-label', this.t('tools.database.tableDragHandle'));
      handle.tabIndex = -1;
      pictureOnFirstShow(handle, IconRowGrip20);

      gutter.append(add, handle, this.createCheckbox('data-blok-database-table-row-checkbox', this.t('tools.database.tableSelectRow')));
      rowEl.appendChild(gutter);
    }

    this.columns.forEach((column, index) => {
      const cell = document.createElement('div');

      cell.setAttribute('role', 'gridcell');
      cell.id = `${this.idPrefix}-${idPart(row.id)}-${idPart(column.property.id)}`;
      cell.setAttribute('data-blok-database-table-cell', '');
      cell.setAttribute('data-property-id', column.property.id);
      cell.setAttribute('data-type', column.property.type);
      cell.setAttribute('aria-colindex', String(index + 1));
      cell.setAttribute('aria-selected', 'false');
      cell.tabIndex = -1;
      if (column.wrap) {
        cell.setAttribute('data-wrap', '');
      }
      this.sizeCell(cell, column);
      rowEl.appendChild(cell);
      this.fillCell(cell, row.id);
    });
    rowEl.appendChild(this.createFiller());

    return rowEl;
  }

  private fillCell(cell: HTMLElement, rowId: string): void {
    const propertyId = cell.getAttribute('data-property-id') ?? '';
    const column = this.columns.find((c) => c.property.id === propertyId);
    const row = this.rowMap.get(rowId);

    if (column === undefined || row === undefined) {
      return;
    }
    const value = renderCellValue(column.property, readPropertyValue(row, column.property), {
      ...this.options.cellContext,
      i18n: this.options.i18n,
      readOnly: this.options.readOnly,
      followLinks: true,
      shortUrls: true,
      ...rowCellContext(row, column.property.id),
      ...(this.options.locale !== undefined ? { locale: this.options.locale } : {}),
    });

    const fillHandle = cell.querySelector('[data-blok-database-table-fill-handle]');

    cell.replaceChildren(value);
    value.querySelectorAll<HTMLElement>('[data-blok-database-option-pill]').forEach((pill) => {
      onHover(pill, pill.textContent, { placement: 'top' });
    });
    if (column.property.type === 'files') {
      value.querySelectorAll<HTMLElement>('[data-blok-database-file-chip]').forEach((chip) => {
        chip.prepend(fileChipIcon());
        const link = chip.querySelector<HTMLAnchorElement>('[data-blok-database-cell-link]');

        if (link !== null) {
          // Owned: core shows no link card and opens nothing on a plain click; Cmd/Ctrl-click follows target=_blank.
          link.setAttribute(DATA_ATTR.linkOwner, '');
        }
        bindFileNameHint(chip);
      });
    }

    const icon = column.property.type === 'title' && showsPageIcon(this.options.view)
      ? rowPageGlyph(row, this.options.cellContext?.rowHasBody?.(row.id) === true, true)
      : null;

    if (icon !== null) {
      cell.insertBefore(icon, value);
    }
    const nested = column.property.type === 'title' ? this.options.nesting?.info(rowId) : undefined;

    if (nested !== undefined) {
      cell.insertBefore(this.createSubItemToggle(nested), cell.firstChild);
    }
    if (column.property.type === 'title' && this.options.commentBadges !== undefined) {
      syncCommentBadge(value, rowId, this.options.commentBadges, this.options.i18n, { tabIndex: -1 });
    }

    if (column.property.type === 'title' && (this.handlers !== undefined || this.options.openRow !== undefined)) {
      const open = createOpenButton();

      // The grid points the selected cell's aria-describedby here; a repaint must keep the id.
      open.id = `${cell.id}-open`;
      this.paintOpen(open, rowId);
      cell.appendChild(open);
      if (this.noHover?.matches === true) drawPictures(open);
    }
    const run = this.createAutofillButton(cell, column.property, rowId, value);
    // A checkbox never carries data-empty, so unchecked counts as unfilled here.
    const filled = cell.contains(value) && !value.hasAttribute('data-empty')
      && (column.property.type !== 'checkbox' || readPropertyValue(row, column.property) === true);

    // A title cell's corner belongs to OPEN, so its Autofill stays alone.
    if (run !== null && filled && column.property.type !== 'title') {
      cell.appendChild(this.createCellActions(this.hoverActions('text'), run));
    } else if (run !== null) {
      cell.appendChild(run);
    } else if (filled && !value.hasAttribute('data-formula-error')) {
      const entries = this.hoverActions(column.property.type);

      if (entries.length > 0) cell.appendChild(this.createCellActions(entries));
    }
    if (fillHandle !== null) cell.appendChild(fillHandle);
    if (picturesShown(cell.parentElement)) drawPictures(cell);
  }

  /** research/16 §4, notion-spec-2 §18.2: the buttons a filled cell's hover box holds, by type. */
  private hoverActions(type: string): CellAction[] {
    const comment: CellAction[] = this.options.comment === undefined ? [] : [['comment', 'tools.database.tableComment', IconMessage16]];
    const copy: CellAction[] = [['copy', 'tools.database.cellCopy', IconCopy16]];

    if (COPY_PILL_TYPES.has(type)) return [...comment, ...copy];
    if (COMMENT_ONLY_TYPES.has(type)) return comment;
    if (COPY_ONLY_TYPES.has(type)) return copy;
    if (type !== 'rollup') return [];
    const configure: CellAction[] = this.options.readOnly || this.handlers?.configureRollup === undefined
      ? []
      : [['configure', 'tools.database.rollupConfigure', IconPencilLine16]];

    return [...configure, ...copy];
  }

  /** research/12 §2: a filled autofill cell puts its Autofill button first. */
  private createCellActions(entries: CellAction[], autofill?: HTMLElement): HTMLElement {
    const pill = document.createElement('span');

    pill.setAttribute('data-blok-database-table-cell-actions', autofill === undefined ? '' : 'autofill');
    if (autofill !== undefined) pill.appendChild(autofill);
    for (const [action, key, icon] of entries) {
      const button = document.createElement('button');

      button.type = 'button';
      button.tabIndex = -1;
      button.setAttribute('data-blok-database-table-cell-action', action);
      button.setAttribute('aria-label', this.t(key));
      pictureOnFirstShow(button, icon);
      onHover(button, this.t(key), { placement: 'top' });
      pill.appendChild(button);
    }

    return pill;
  }

  /** A link click follows the link; a pill button acts. Either way the cell neither selects nor edits. */
  private clickCellAction(target: Element): boolean {
    const cellEl = target.closest<HTMLElement>('[role="gridcell"]');
    const rowId = cellEl?.closest('[data-row-id]')?.getAttribute('data-row-id');

    if (cellEl === null || cellEl === undefined || rowId === null || rowId === undefined) {
      return false;
    }
    const propertyId = cellEl.getAttribute('data-property-id') ?? '';
    const action = target.closest('[data-blok-database-table-cell-action]')?.getAttribute('data-blok-database-table-cell-action');

    if (action === 'comment') {
      this.options.comment?.(rowId, propertyId, cellEl);
    } else if (action === 'copy') {
      this.copyCellValue(rowId, propertyId);
    } else if (action === 'configure') {
      this.handlers?.configureRollup?.(propertyId, cellEl);
    }

    return action !== undefined
      || (LINK_TYPES.has(cellEl.getAttribute('data-type') ?? '') && target.closest('a[data-blok-database-cell-link]') !== null);
  }

  private copyCellValue(rowId: string, propertyId: string): void {
    const property = this.columns.find((column) => column.property.id === propertyId)?.property;
    const row = this.rowMap.get(rowId);
    const text = property === undefined || row === undefined ? '' : cellText(property, readPropertyValue(row, property), this.options.cellContext);

    if (text === '') return;
    void navigator.clipboard?.writeText(text).then(
      () => this.options.notify?.(this.t('tools.database.cellCopied')),
      () => undefined
    );
  }

  /** Swaps in Thinking… while a run is in flight; otherwise returns the cell's Autofill button, not yet placed. */
  private createAutofillButton(cell: HTMLElement, property: PropertyDefinition, rowId: string, value: HTMLElement): HTMLElement | null {
    const autofill = this.options.autofill;

    if (autofill === undefined || property.autofill === undefined) return null;
    if (autofill.filling(rowId, property.id)) {
      const thinking = document.createElement('span');

      thinking.setAttribute('data-blok-database-table-autofill-thinking', '');
      thinking.textContent = this.t('tools.database.aiAutofillThinking');
      value.replaceWith(thinking);

      return null;
    }
    const run = document.createElement('button');

    run.type = 'button';
    run.tabIndex = -1;
    run.setAttribute('data-blok-database-table-autofill', '');
    run.id = `${cell.id}-autofill`;
    run.setAttribute('aria-label', this.t('tools.database.aiAutofillCell'));
    pictureOnFirstShow(run, IconWand16);
    onHover(run, this.t('tools.database.aiAutofillCell'), { placement: 'top' });

    return run;
  }

  private createSubItemToggle(nested: { hasChildren: boolean; expanded: boolean }): HTMLElement {
    const toggle = document.createElement('button');

    toggle.type = 'button';
    toggle.tabIndex = -1;
    toggle.setAttribute('data-blok-database-subitem-toggle', '');
    toggle.setAttribute('aria-expanded', String(nested.expanded));
    toggle.setAttribute('aria-label', this.t(nested.expanded ? 'tools.database.subItemsCollapse' : 'tools.database.subItemsExpand'));
    toggle.toggleAttribute('data-empty', !nested.hasChildren);
    toggle.innerHTML = IconDisclosure16;

    return toggle;
  }

  /** Capture: a toggle or "+ New sub-item" press must not select or edit the cell under it. */
  private readonly handleNestingClick = (event: MouseEvent): void => {
    const target = event.target instanceof Element ? event.target : null;
    const toggle = target?.closest('[data-blok-database-subitem-toggle]') ?? null;
    const add = target?.closest('[data-blok-database-add-subitem]') ?? null;
    const nesting = this.options.nesting;

    if (nesting === undefined || (toggle === null && add === null)) return;
    event.stopPropagation();
    event.preventDefault();
    const rowId = toggle?.closest('[data-row-id]')?.getAttribute('data-row-id');
    const parentId = add?.getAttribute('data-parent-id');

    if (typeof rowId === 'string') {
      nesting.toggle(rowId);
    } else if (typeof parentId === 'string') {
      nesting.addSubItem?.(parentId);
    }
  };

  private readonly handleRepaint = (event: Event): void => {
    const cell = event.target;
    const rowId = cell instanceof HTMLElement ? cell.closest('[data-row-id]')?.getAttribute('data-row-id') : null;

    if (!(cell instanceof HTMLElement) || typeof rowId !== 'string') return;
    this.refilled.add(rowId);
    const update = event instanceof CustomEvent ? (event.detail as { propertyId?: unknown; value?: PropertyValue } | null) : null;
    const row = this.rowMap.get(rowId);

    // Only the one property: the row may hold computed values the store lacks.
    if (row !== undefined && typeof update?.propertyId === 'string' && update.value !== undefined) {
      this.rowMap.set(rowId, { ...row, properties: { ...row.properties, [update.propertyId]: update.value } });
    }
    this.fillCell(cell, rowId);
  };

  private readonly handleLockedHeaderPress = (event: PointerEvent): void => {
    const header = event.target instanceof Element ? event.target.closest('[data-blok-database-table-column-header]') : null;

    if (header !== null && event.button === 0 && this.root !== null) {
      watchLockedHeaderDrag(event, this.root, () => this.options.lockedHeaderDrag?.());
    }
  };

  // ─── Groups ───

  private createGroup(group: TableGroup): HTMLElement {
    const section = document.createElement('div');
    const collapsed = this.state.collapsed.has(group.key);

    section.setAttribute('data-blok-database-table-group', '');
    section.setAttribute('data-group-key', group.key);
    section.toggleAttribute('data-collapsed', collapsed);

    const header = document.createElement('div');

    header.setAttribute('data-blok-database-table-group-header', '');
    const caret = document.createElement('button');

    caret.type = 'button';
    caret.setAttribute('data-blok-database-table-group-toggle', '');
    caret.setAttribute('aria-expanded', String(!collapsed));
    caret.setAttribute('aria-label', this.t(collapsed ? 'tools.database.tableExpandGroup' : 'tools.database.tableCollapseGroup'));
    caret.innerHTML = IconPlayerPlay20;

    const label = document.createElement('span');

    label.setAttribute('data-blok-database-table-group-label', '');
    if (group.option !== undefined) {
      label.appendChild(createOptionPill(group.option));
    } else {
      label.textContent = group.label;
    }
    header.append(caret, label);
    if (this.options.groupAggregate !== undefined) {
      header.appendChild(this.createGroupCount(this.options.groupAggregate(group.key)));
    }
    if (!this.options.readOnly && this.handlers?.groupMenu !== undefined && this.handlers.addGroupPage !== undefined) {
      header.appendChild(this.createGroupActions());
    }
    section.appendChild(header);

    const content = document.createElement('div');

    content.setAttribute('data-blok-database-table-group-content', '');
    // Rows mount and unmount at once (research/08); only the caret turns.
    if (!collapsed) {
      content.appendChild(this.createGroupContent(group));
    }
    section.appendChild(content);

    return section;
  }

  /** Read-only cannot change the calculation, so there the number is not a button, as on the board. */
  private createGroupCount(text: string): HTMLElement {
    const clickable = !this.options.readOnly && this.handlers?.groupCalculationMenu !== undefined;
    const count = document.createElement(clickable ? 'button' : 'span');

    if (count instanceof HTMLButtonElement) {
      count.type = 'button';
      count.setAttribute('aria-haspopup', 'menu');
    }
    count.setAttribute('data-blok-database-table-group-count', '');
    count.textContent = text;
    if (this.options.groupAggregateHint !== undefined) {
      onHover(count, this.options.groupAggregateHint, { placement: 'top' });
    }

    return count;
  }

  /** notion-motion.md Round 10: ⋯ then +, 24px each, shown while the header is hovered (database.css). */
  private createGroupActions(): HTMLElement {
    const actions = document.createElement('span');
    const more = document.createElement('button');
    const add = document.createElement('button');

    actions.setAttribute('data-blok-database-table-group-actions', '');
    more.type = 'button';
    more.setAttribute('data-blok-database-table-group-menu', '');
    more.setAttribute('aria-label', this.t('tools.database.groupMenuLabel'));
    more.setAttribute('aria-haspopup', 'menu');
    more.innerHTML = IconDotsHorizontal16;
    add.type = 'button';
    add.setAttribute('data-blok-database-table-group-add', '');
    add.setAttribute('aria-label', this.t('tools.database.newPage'));
    add.innerHTML = IconPlus16;
    actions.append(more, add);

    return actions;
  }

  private createGroupContent(group: TableGroup): DocumentFragment {
    const fragment = this.createBody(group.rows, group.key);

    fragment.prepend(this.createHeader());

    return fragment;
  }

  private toggleGroup(section: HTMLElement): void {
    const key = section.getAttribute('data-group-key') ?? '';
    const group = this.options.groups?.find((g) => g.key === key);
    const content = section.querySelector<HTMLElement>('[data-blok-database-table-group-content]');
    const caret = section.querySelector<HTMLElement>('[data-blok-database-table-group-toggle]');

    if (group === undefined || content === null) {
      return;
    }
    const collapse = !this.state.collapsed.has(key);

    if (collapse) {
      this.state.collapsed.add(key);
      this.bodies.delete(key);
      content.replaceChildren();
    } else {
      this.state.collapsed.delete(key);
      content.replaceChildren(this.createGroupContent(group));
    }
    section.toggleAttribute('data-collapsed', collapse);
    caret?.setAttribute('aria-expanded', String(!collapse));
    caret?.setAttribute('aria-label', this.t(collapse ? 'tools.database.tableExpandGroup' : 'tools.database.tableCollapseGroup'));
    this.grid?.paint();
    this.handlers?.groupToggled?.(key, collapse);
  }

  /** A formula or rollup as its result type, for calculations; any other property as is. */
  private shown(property: PropertyDefinition): PropertyDefinition {
    return this.options.cellContext?.valueProperty?.(property) ?? property;
  }

  private shownSchema(): PropertyDefinition[] {
    return this.options.schema.map((property) => this.shown(property));
  }

  // ─── Footer ───

  private createFooter(rows: DatabaseRow[]): HTMLElement {
    const footer = document.createElement('div');
    const calculations = resolveCalculations(this.options.view, this.shownSchema());
    const caps = resolveCountCaps(this.options.view);

    footer.setAttribute('data-blok-database-table-footer', '');
    if (this.editable) {
      footer.appendChild(this.createGutter());
    }
    for (const column of this.columns) {
      const fn = calculations.get(column.property.id);
      const cell = document.createElement(this.editable && column.property.type !== 'button' ? 'button' : 'div');

      cell.setAttribute('data-blok-database-table-calc', '');
      cell.setAttribute('data-property-id', column.property.id);
      cell.setAttribute('data-type', column.property.type);
      if (cell instanceof HTMLButtonElement) {
        cell.type = 'button';
      }
      this.sizeCell(cell, column);

      fillCalculationCell(cell, {
        fn, property: column.property, shown: this.shown(column.property), rows, i18n: this.options.i18n, locale: this.options.locale, capCounts: caps.has(column.property.id), editable: this.editable,
      });
      footer.appendChild(cell);
    }
    footer.appendChild(this.createFiller());

    return footer;
  }

  /** A group's box acts on its own rows, as it shows them; the ungrouped header on the whole table. */
  private toggleSelectAll(box: Element): void {
    const group = box.closest('[data-blok-database-table-group]');

    if (group === null) {
      this.grid?.toggleAll();

      return;
    }
    const ids = [...group.querySelectorAll('[data-blok-database-table-row]')].map((rowEl) => rowEl.getAttribute('data-row-id') ?? '');
    const current = this.state.selection?.kind === 'rows' ? this.state.selection.rowIds : [];
    const all = ids.every((id) => current.includes(id));

    this.grid?.selectRows(all ? current.filter((id) => !ids.includes(id)) : [...current, ...ids.filter((id) => !current.includes(id))]);
  }

  // ─── Selection chrome ───

  private syncSelectionChrome(): void {
    const gridEl = this.gridEl;
    const root = this.root;

    if (gridEl === null || root === null) {
      return;
    }
    const anchorOpen = gridEl.querySelector<HTMLElement>('[data-blok-database-table-cell-anchor] > [data-blok-database-table-open]');

    // Paint runs on every selection change: measure only when the anchor's OPEN is a new one.
    if (anchorOpen !== null && anchorOpen !== this.anchorOpen) fitOpen(anchorOpen);
    this.anchorOpen = anchorOpen;
    const selection = this.state.selection;
    const rowIds = selection?.kind === 'rows' ? selection.rowIds : [];
    const picked = new Set(rowIds);

    // Each group's box counts its own rows (r9-audit-db); without groups, the whole table's.
    gridEl.querySelectorAll('[data-blok-database-table-select-all]').forEach((all) => {
      const scope = all.closest('[data-blok-database-table-group]') ?? gridEl;
      const rows = [...scope.querySelectorAll('[data-blok-database-table-row]')];
      const count = rows.filter((rowEl) => picked.has(rowEl.getAttribute('data-row-id') ?? '')).length;
      const state = count >= rows.length ? 'true' : 'mixed';
      const next = count === 0 ? 'false' : state;

      if (all.getAttribute('aria-checked') !== next) all.setAttribute('aria-checked', next);
    });

    if (rowIds.length === 0) {
      this.removeSelectionBar(true);

      return;
    }
    if (this.bar === null) {
      this.dropLeavingBar();
      const slot = this.options.selectionBarSlot?.() ?? null;

      this.bar = this.createSelectionBar();
      this.bar.toggleAttribute('data-still', this.afterDrop);
      if (slot === null) {
        root.insertBefore(this.bar, root.firstChild);
      } else {
        slot.appendChild(this.bar);
        slot.setAttribute('data-blok-database-selecting', 'table');
      }
    }
    const count = this.bar.querySelector('[data-blok-database-table-selection-count]');

    if (count !== null) {
      count.textContent = this.t('tools.database.tableSelectedCount', { count: rowIds.length });
    }
  }

  /**
   * The bar can live outside the table root, so it never leaves with it.
   * `fade`: notion-motion.md Round 16 §2, the property buttons drop at once and the
   * rest fades out in place. It loses the bar attribute, so nothing counts it as a bar.
   */
  private removeSelectionBar(fade = false): void {
    const bar = this.bar;

    this.bar = null;
    this.dropLeavingBar();
    if (bar === null) {
      return;
    }
    bar.parentElement?.removeAttribute('data-blok-database-selecting');
    if (!fade || prefersReducedMotion() || !bar.isConnected) {
      bar.remove();

      return;
    }
    bar.querySelectorAll('[data-blok-database-table-selection-property]').forEach((button) => button.remove());
    bar.removeAttribute('data-blok-database-table-selection-bar');
    bar.setAttribute('data-blok-database-table-selection-bar-leaving', '');
    bar.setAttribute('aria-hidden', 'true');
    bar.inert = true;
    this.leavingBar = { el: bar, timer: window.setTimeout(() => this.dropLeavingBar(), SELECTION_BAR_FADE_MS) };
  }

  private dropLeavingBar(): void {
    if (this.leavingBar === null) {
      return;
    }
    window.clearTimeout(this.leavingBar.timer);
    this.leavingBar.el.remove();
    this.leavingBar = null;
  }

  private createSelectionBar(): HTMLElement {
    const bar = document.createElement('div');

    bar.setAttribute('data-blok-database-table-selection-bar', '');
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', this.t('tools.database.tableSelectionActions'));
    const count = document.createElement('span');

    count.setAttribute('data-blok-database-table-selection-count', '');
    count.setAttribute('aria-live', 'polite');

    const propertyButtons = this.bulkProperties().slice(0, SELECTION_BAR_SEGMENTS).map(selectionPropertyButton);
    const trash = document.createElement('button');

    trash.type = 'button';
    trash.setAttribute('data-blok-database-table-selection-delete', '');
    trash.setAttribute('aria-label', this.t('tools.database.tableMoveToTrash'));
    trash.innerHTML = IconTrash20;

    const more = document.createElement('button');

    more.type = 'button';
    more.setAttribute('data-blok-database-table-selection-more', '');
    more.setAttribute('aria-label', this.t('tools.database.tableMoreActions'));
    more.innerHTML = IconDotsHorizontal16;

    bar.append(count, ...propertyButtons, trash, more);
    // A press here closes an open bulk picker; its redraw must wait for the click.
    bar.addEventListener('pointerdown', this.handlePress);
    bar.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const rowIds = this.grid?.selectedRowIds() ?? [];
      const propertyButton = target?.closest<HTMLElement>('[data-blok-database-table-selection-property]');

      if (propertyButton !== null && propertyButton !== undefined) {
        this.openBulkEditor(rowIds, propertyButton.getAttribute('data-property-id') ?? '', propertyButton);
      } else if (target?.closest('[data-blok-database-table-selection-delete]') != null) {
        const picked = this.pickedRows();

        this.state.selection = null;
        this.handlers?.deleteRows(rowIds, false, picked);
        this.grid?.paint();
      } else if (target?.closest('[data-blok-database-table-selection-more]') != null) {
        this.openSelectionMenu(rowIds, more);
      }
    });

    return bar;
  }

  // ─── Bulk edit ───

  /** Visible properties a bulk edit can write: no title, nothing computed. */
  private bulkProperties(): PropertyDefinition[] {
    return this.columns.map((c) => c.property).filter((property) => property.type !== 'title' && !isReadOnlyType(property.type));
  }

  private bulkEditor: CellEditorHandle | null = null;
  private bulkEditing = false;
  /** Bumped per bulk picker: a replaced or torn-down picker's close changes nothing. */
  private bulkGeneration = 0;

  /** One property's cell editor, anchored on its bar button; the value lands on every selected row. */
  private openBulkEditor(rowIds: string[], propertyId: string, anchor: HTMLElement): void {
    const property = this.columns.find((c) => c.property.id === propertyId)?.property;
    const handlers = this.handlers;

    if (property === undefined || handlers === undefined || rowIds.length === 0) {
      return;
    }
    const generation = ++this.bulkGeneration;

    // The table redraws only once the picker closes: a redraw would take its bar button away.
    this.bulkEditing = true;
    this.bulkEditor?.close();
    const written = { any: false };
    const closeKey = watchBulkCloseKey();
    const before = rowIds.map((rowId) => this.rowMap.get(rowId));
    const showDraft = (text: string): void => {
      rowIds.forEach((rowId) => {
        const row = this.rowMap.get(rowId);

        if (row !== undefined) this.rowMap.set(rowId, { ...row, properties: { ...row.properties, [propertyId]: text } });
      });
      repaint();
    };
    const repaint = (): void => rowIds.forEach((rowId) => this.root
      ?.querySelector(`[data-blok-database-table-row][data-row-id="${CSS.escape(rowId)}"] [role="gridcell"][data-property-id="${CSS.escape(propertyId)}"]`)
      ?.dispatchEvent(new CustomEvent('blok-database-table-repaint', { bubbles: true })));
    const changeDisplay = property.type === 'date' ? handlers.dateDisplayChanger?.(propertyId) : undefined;
    const handle = openCellEditor(property, bulkStartValue(property, rowIds.map((rowId) => this.rowMap.get(rowId))), anchor, {
      ...this.options.cellContext,
      i18n: this.options.i18n,
      readOnly: false,
      options: property.config?.options ?? [],
      ...(this.options.locale !== undefined ? { locale: this.options.locale } : {}),
      ...(handlers.optionsChange !== undefined
        ? { onOptionsChange: (next: SelectOption[], manual?: boolean) => (manual === true ? handlers.optionsChange?.(propertyId, next, true) : handlers.optionsChange?.(propertyId, next)) }
        : {}),
      ...(handlers.editProperty !== undefined ? { onEditProperty: () => handlers.editProperty?.(propertyId) } : {}),
      ...(property.type === 'date' ? { bulk: true } : {}),
      ...(changeDisplay !== undefined
        ? { onDateDisplayChange: (change: DateDisplayChange) => {
          written.any = true;
          changeDisplay(change);
        } }
        : {}),
      ...(property.type === 'date' && handlers.commitBulkReminder !== undefined
        ? { onReminderChange: (next: DateReminderOffset | null, picked: boolean) => {
          (handlers.commitBulkReminder?.(rowIds, propertyId, next, picked) ?? []).forEach((rowId) => {
            const row = this.rowMap.get(rowId);
            const { [propertyId]: _old, ...others } = row?.reminders ?? {};

            if (row !== undefined) this.rowMap.set(rowId, { ...row, reminders: next === null ? others : { ...others, [propertyId]: { remind: next } } });
          });
          repaint();
        } }
        : {}),
      // research/31 §4b: the cells show each key; the write waits for the close, so it is one undo step.
      ...(property.type === 'text' ? { onDraft: showDraft } : {}),
      onCommit: (value) => {
        written.any = true;
        rowIds.forEach((rowId) => {
          const row = this.rowMap.get(rowId);

          if (row !== undefined) this.rowMap.set(rowId, { ...row, properties: { ...row.properties, [propertyId]: value } });
        });
        handlers.commitCells(rowIds.map((rowId) => ({ rowId, propertyId, value })), [], true);
        repaint();
      },
      onClose: () => {
        closeKey.stop();
        if (generation !== this.bulkGeneration) return;
        if (!written.any && property.type === 'text') {
          before.forEach((row) => { if (row !== undefined) this.rowMap.set(row.id, row); });
          repaint();
        }
        this.bulkEditing = false;
        this.bulkEditor = null;
        if (bulkCloseClearsSelection(property.type, closeKey.key(), written.any)) {
          this.state.selection = null;
          this.grid?.paint();
        }
        if (written.any) handlers.editEnded();
      },
    });

    this.bulkEditor = handle.isOpen ? handle : null;
    if (!handle.isOpen) {
      closeKey.stop();
      // No picker opened (no people source, a type this client lacks): nothing will call onClose.
      if (generation === this.bulkGeneration) this.bulkEditing = false;
    }
  }

  /** Cmd/Ctrl+/: the properties to edit on every selected row. */
  private openBulkPicker(rowIds: string[]): void {
    const anchor = this.bar ?? this.gridEl;

    if (anchor === null || rowIds.length === 0) {
      return;
    }
    this.showMenu(anchor, this.bulkProperties().map((property) => ({
      name: `database-bulk-edit-${property.id}`,
      title: property.name,
      icon: propertyTypeMeta(property.type).icon,
      closeOnActivate: true,
      onActivate: () => {
        const button = this.bar?.querySelector<HTMLElement>(`[data-blok-database-table-selection-property][data-property-id="${property.id}"]`);

        this.openBulkEditor(rowIds, property.id, button ?? anchor);
      },
    })), { searchable: true, width: dbMenuWidthPx('db-selection-bulk-edit', this.options.i18n) });
    this.barMenu = this.menu;
  }

  /** The bar's "…": Duplicate and Move to Trash. */
  private openSelectionMenu(rowIds: string[], anchor: HTMLElement): void {
    const handlers = this.handlers;

    if (handlers === undefined) {
      return;
    }
    // The properties past the bar's segments are edited from here.
    const rest = this.bulkProperties().slice(SELECTION_BAR_SEGMENTS).map((property): PopoverItemParams => ({
      name: `database-table-selection-edit-${property.id}`,
      title: property.name,
      icon: propertyTypeMeta(property.type).icon,
      closeOnActivate: true,
      onActivate: () => this.openBulkEditor(rowIds, property.id, anchor),
    }));

    this.showMenu(anchor, [
      ...rest,
      ...(rest.length > 0 ? [{ type: PopoverItemType.Separator } as const] : []),
      {
        name: 'database-table-selection-duplicate',
        title: this.t('tools.database.tableDuplicate'),
        icon: IconCopy20,
        closeOnActivate: true,
        onActivate: () => this.batch(() => rowIds.forEach((rowId) => handlers.duplicateRow(rowId))),
      },
      {
        name: 'database-table-selection-delete',
        title: this.t('tools.database.tableMoveToTrash'),
        icon: IconTrash20,
        closeOnActivate: true,
        onActivate: () => {
          const picked = this.pickedRows();

          this.state.selection = null;
          handlers.deleteRows(rowIds, false, picked);
          this.grid?.paint();
        },
      },
    ], { width: dbMenuWidthPx('db-selection-more', this.options.i18n) });
    this.barMenu = this.menu;
  }

  // ─── Clicks ───

  /**
   * research/23 §157: a right-click on a row opens its ⋮⋮ menu, at the pointer (notion-motion.md Round 59 §4).
   * Read-only has no handlers: the event goes on to the tool's own row menu.
   */
  private readonly handleContextMenu = (event: MouseEvent): void => {
    const target = event.target instanceof Element ? event.target : null;
    const rowId = target?.closest('[data-blok-database-table-row]')?.getAttribute('data-row-id');

    // A field being edited keeps the native menu, for copy and paste.
    if (target === null || target.closest('input, textarea, [contenteditable="true"]') !== null) return;
    if (rowId === null || rowId === undefined || this.handlers === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    const cell = target.closest<HTMLElement>('[role="gridcell"][data-property-id]');
    const propertyId = cell?.getAttribute('data-property-id');

    this.openRowMenu(null, rowId, { clientX: event.clientX, clientY: event.clientY }, propertyId === null || propertyId === undefined ? undefined : { rowId, propertyId });
  };

  private readonly handleClick = (event: MouseEvent): void => {
    const target = event.target instanceof Element ? event.target : null;
    const handlers = this.handlers;

    if (target === null) {
      return;
    }
    if (this.clickCellAction(target)) {
      return;
    }
    const closest = (selector: string): HTMLElement | null => target.closest<HTMLElement>(selector);
    const rowEl = closest('[data-blok-database-table-row]');
    const rowId = rowEl?.getAttribute('data-row-id') ?? null;
    const groupKey = (closest('[data-group-key]')?.getAttribute('data-group-key') ?? '');

    if (closest('[data-blok-database-table-group-toggle]') !== null) {
      const section = closest('[data-blok-database-table-group]');

      if (section !== null) {
        this.toggleGroup(section);
      }

      return;
    }
    const loadLimitMenu = closest('[data-blok-database-table-load-limit-menu]');

    if (loadLimitMenu !== null) {
      this.openLoadLimitMenu(loadLimitMenu);

      return;
    }
    if (closest('[data-blok-database-table-load-more]') !== null) {
      const total = this.options.groups?.find((g) => g.key === groupKey)?.rows.length ?? this.options.rows.length;

      this.state.loaded.set(groupKey, this.visibleCount(groupKey, total) + resolveLoadLimit(this.options.view));
      handlers?.rerender();

      return;
    }
    if (handlers === undefined) {
      if (this.options.readOnly) {
        this.clickReadOnlyCell(target, event);
      }

      return;
    }
    if (closest('[data-blok-database-table-clear-search]') !== null) {
      handlers.clearSearch?.();

      return;
    }
    if (closest('[data-blok-database-table-edit-filters]') !== null) {
      handlers.editFilters(closest('[data-blok-database-table-edit-filters]') as HTMLElement);

      return;
    }
    if (this.options.readOnly) {
      this.clickReadOnlyCell(target, event);

      return;
    }
    this.clickEditable(target, event, rowId, groupKey);
  };

  private clickReadOnlyCell(target: Element, event: MouseEvent): void {
    const cellEl = target.closest<HTMLElement>('[role="gridcell"]');
    const rowId = cellEl?.closest('[data-row-id]')?.getAttribute('data-row-id');
    const propertyId = cellEl?.getAttribute('data-property-id');

    const openButton = target.closest('[data-blok-database-table-open]');

    if (openButton !== null && typeof rowId === 'string') {
      this.pressOpen(openButton, rowId, (id) => (this.handlers?.openRow ?? this.options.openRow)?.(id));

      return;
    }
    if (typeof rowId === 'string' && typeof propertyId === 'string') {
      this.grid?.clickCell({ rowId, propertyId }, event.shiftKey);
    }
  }

  private clickEditable(target: Element, event: MouseEvent, rowId: string | null, groupKey: string): void {
    const handlers = this.handlers;
    const closest = (selector: string): HTMLElement | null => target.closest<HTMLElement>(selector);

    if (handlers === undefined) {
      return;
    }
    if (closest('[data-blok-database-table-add-row]') !== null) {
      this.addRow(groupKey);

      return;
    }
    const groupMenu = closest('[data-blok-database-table-group-menu]');
    const groupHeader = closest('[data-blok-database-table-group-header]');

    if (groupMenu !== null && groupHeader !== null) {
      handlers.groupMenu?.(groupKey, groupMenu, groupHeader);

      return;
    }
    const groupCount = closest('button[data-blok-database-table-group-count]');

    if (groupCount !== null && groupHeader !== null) {
      handlers.groupCalculationMenu?.(groupCount, groupHeader);

      return;
    }
    if (closest('[data-blok-database-table-group-add]') !== null) {
      handlers.addGroupPage?.(groupKey);

      return;
    }
    const visibility = closest('[data-blok-database-table-property-visibility]');

    if (visibility !== null) {
      handlers.propertyVisibility?.(visibility);

      return;
    }
    if (closest('[data-blok-database-table-add-property]') !== null) {
      handlers.addProperty(closest('[data-blok-database-table-add-property]') as HTMLElement);

      return;
    }
    const selectAll = closest('[data-blok-database-table-select-all]');

    if (selectAll !== null) {
      this.toggleSelectAll(selectAll);

      return;
    }
    const calc = closest('button[data-blok-database-table-calc]');

    if (calc !== null) {
      this.openCalculationMenu(calc);

      return;
    }
    const sparkle = closest('[data-blok-database-table-autofill-open]');

    if (sparkle !== null) {
      this.options.autofill?.open(closest('[data-blok-database-table-column-header]')?.getAttribute('data-property-id') ?? '', sparkle);

      return;
    }
    const header = closest('[data-blok-database-table-column-header]');

    if (header !== null) {
      if (closest('[data-blok-database-table-resize]') === null && !this.state.busy) {
        handlers.openPropertyMenu(header.getAttribute('data-property-id') ?? '', header);
      }

      return;
    }
    if (rowId === null) {
      return;
    }
    if (closest('[data-blok-database-table-row-checkbox]') !== null) {
      if (event.shiftKey && this.lastToggledRowId !== null) {
        this.grid?.selectRowRange(this.lastToggledRowId, rowId);
      } else {
        this.grid?.toggleRow(rowId);
      }
      this.lastToggledRowId = rowId;

      return;
    }
    if (closest('[data-blok-database-table-row-add]') !== null) {
      this.addRow(groupKey, rowId);

      return;
    }
    if (closest('[data-blok-database-table-row-handle]') !== null) {
      this.openRowMenu(closest('[data-blok-database-table-row-handle]'), rowId);

      return;
    }
    if (closest('[data-blok-database-table-open]') !== null) {
      this.pressOpen(closest('[data-blok-database-table-open]') as HTMLElement, rowId, (id) => handlers.openRow(id));

      return;
    }
    const run = closest('[data-blok-database-table-autofill]');

    if (run !== null) {
      this.options.autofill?.run(rowId, closest('[role="gridcell"]')?.getAttribute('data-property-id') ?? '');

      return;
    }
    // highlight-lab db-cell-click-empty: a click on the row's empty end selects the row, as in Notion.
    if (closest('[data-blok-database-table-filler]') !== null) {
      this.grid?.selectRows([rowId]);

      return;
    }
    const cellEl = closest('[role="gridcell"]');
    const propertyId = cellEl?.getAttribute('data-property-id');

    // notion-motion.md Round 30 §4: Shift+click selects the row; Shift+Arrow still extends a range.
    if (cellEl !== null && (event.shiftKey || ROW_SELECT_TYPES.has(cellEl.getAttribute('data-type') ?? ''))) {
      this.grid?.selectRows([rowId]);

      return;
    }
    // notion-spec-2 §18.3, §20.11: a click opens the setup menu. Whether Notion also selects the cell is unmeasured.
    if (cellEl !== null && typeof propertyId === 'string' && cellEl.getAttribute('data-type') === 'rollup' && !event.shiftKey && handlers?.configureRollup !== undefined) {
      this.grid?.clickCell({ rowId, propertyId }, false);
      handlers.configureRollup(propertyId, cellEl);

      return;
    }
    if (typeof propertyId === 'string') {
      this.grid?.clickCell({ rowId, propertyId }, event.shiftKey);
    }
  }

  private addRow(groupKey: string, afterRowId?: string): void {
    const handlers = this.handlers;

    if (handlers === undefined) {
      return;
    }
    const key = this.options.groups === undefined ? null : groupKey;
    const newId = afterRowId === undefined ? handlers.addRow(key) : handlers.addRow(key, afterRowId);

    if (newId !== null) {
      this.state.freshRowId = newId;
      this.state.pendingEdit = { rowId: newId, propertyId: this.options.titlePropertyId };
      this.state.selection = null;
    }
  }

  private showMenu(anchor: HTMLElement, items: PopoverItemParams[], options: Omit<OpenMenuOptions, 'onClose'> = {}): void {
    this.menu?.destroy();
    const menu = openMenu(anchor, items, {
      i18n: this.options.i18n,
      ...options,
      onClose: () => {
        if (this.menu === menu) {
          this.menu = null;
        }
      },
    });

    this.menu = menu;
  }

  private openCalculationMenu(cell: HTMLElement): void {
    const propertyId = cell.getAttribute('data-property-id') ?? '';
    const property = this.columns.find((c) => c.property.id === propertyId)?.property;

    if (property === undefined) {
      return;
    }
    const current = resolveCalculations(this.options.view, this.shownSchema()).get(propertyId);

    this.showMenu(cell, calculationItems(this.shown(property), current, this.options.i18n, (fn: CalculationFn | null) => {
      this.handlers?.updateView({ calculations: withCalculation(this.options.view, propertyId, fn) });
    }, this.countCap(propertyId)), { kind: 'calc', at: calcMenuAt(cell), highlight: calcHighlight(this.shown(property), current), width: dbMenuWidthPx('database-calc-menu', this.options.i18n) });
  }

  private countCap(propertyId: string): CountCap {
    return {
      capCounts: resolveCountCaps(this.options.view).has(propertyId),
      onCapCounts: (cap) => this.handlers?.updateView({ calculations: withCalculationCap(this.options.view, propertyId, cap) }),
    };
  }

  /** ⌘⇧M and ⌘⇧P on one selected row: what the row menu's Comment and Move to do. */
  private rowCommand(rowId: string, command: 'comment' | 'moveTo'): boolean {
    const handlers = this.handlers;
    const anchor = this.root?.querySelector<HTMLElement>(`[data-blok-database-table-row][data-row-id="${CSS.escape(rowId)}"]`);
    const comment = this.options.comment;

    if (anchor === null || anchor === undefined || handlers === undefined) return false;
    if (command === 'comment') {
      if (comment === undefined) return false;
      comment(rowId, undefined, anchor);

      return true;
    }
    if (handlers.openMoveTo === undefined || this.options.readOnly || handlers.canMoveRow?.() !== true) return false;
    // Blok's row box is Notion's halo box. Notion drops the selection on Escape (Round 65 §3).
    handlers.openMoveTo(rowId, anchor, { under: anchor, shift: -ROW_HALO_INSET }, () => this.grid?.selectRows([]));

    return true;
  }

  private selectCell(ref: CellRef): void {
    this.state.selection = { kind: 'cell', anchor: ref, focus: ref };
    this.grid?.paint();
  }

  /** From the ⋮⋮ `handle`, or at the `pointer` of a right-click on `clicked`. */
  private openRowMenu(handle: HTMLElement | null, rowId: string, pointer?: Pick<MouseEvent, 'clientX' | 'clientY'>, clicked?: CellRef): void {
    const handlers = this.handlers;

    if (handlers === undefined) {
      return;
    }
    this.grid?.selectRows([rowId]);
    // After the pick: the point lives in the row, so it must be the row as painted now.
    const rowEl = pointer === undefined ? null : this.root?.querySelector<HTMLElement>(`[data-blok-database-table-row][data-row-id="${CSS.escape(rowId)}"]`) ?? null;
    const placement = rowEl === null || pointer === undefined ? undefined : pointerMenuPlacement(rowEl, pointer);
    const anchor = placement?.anchor ?? handle ?? rowEl;
    // The point is gone once the menu closes; the composer sits on the row, as a card's does.
    const commentAnchor = rowEl ?? anchor;

    if (anchor === null || commentAnchor === null) return;
    const favorite = this.options.favorite?.(rowId);
    // notion-motion.md Round 64 §3: Move to opens at a right-click's point, read now while the row is where it was clicked.
    const spot = rowEl === null || pointer === undefined ? undefined : pointerFrom(rowEl, pointer);

    this.showMenu(anchor, rowMenuItems({
      i18n: this.options.i18n,
      ...(favorite !== undefined ? { favorite } : {}),
      properties: this.columns.map((c) => c.property).filter((p) => p.type !== 'title'),
      ...(handlers.editRowIcon !== undefined ? { onEditIcon: () => handlers.editRowIcon?.(rowId) } : {}),
      onEditProperty: (propertyId) => {
        const ref = { rowId, propertyId };
        const type = this.columns.find((c) => c.property.id === propertyId)?.property.type;

        // notion-motion.md Round 70 §2: a right-click's Checkbox flips with the row still selected and the clicked cell focused.
        if (type === 'checkbox' && clicked !== undefined) {
          this.grid?.openEditor(ref);
          this.grid?.selectRows([rowId]);
          this.grid?.focusCell(clicked);

          return;
        }
        this.selectCell(ref);
        // notion-motion.md Round 68 §4: from a right-click, a measured type opens at the click point, not over the cell.
        this.grid?.openEditor(ref, undefined, rowEl !== null && pointer !== undefined && editsAtPoint('table', type) ? editPointAnchor(rowEl, pointer) : undefined);
      },
      onOpenIn: (mode) => handlers.openRow(rowId, mode),
      onCopyLink: () => handlers.copyRowLink(rowId),
      onDuplicate: () => handlers.duplicateRow(rowId),
      // notion-motion.md Round 65 §3: from the ⋮⋮ the picker hangs under the handle.
      // Round 66 §4: from a right-click, Escape leaves the Name cell selected; Round 67 §4: and focused. The ⋮⋮ case is unmeasured.
      ...(handlers.openMoveTo !== undefined && handlers.canMoveRow?.() === true ? { onMoveTo: (menu: DOMRect | undefined) => handlers.openMoveTo?.(
        rowId,
        commentAnchor,
        spot ?? (handle === null ? menuFrom(menu, commentAnchor) : { under: handle }),
        pointer === undefined ? undefined : () => {
          const name = { rowId, propertyId: this.options.titlePropertyId };

          this.selectCell(name);
          this.grid?.focusCell(name, { holdEscape: true });
        },
      ) } : {}),
      ...rowMenuFooter({
        row: this.allRows().find((row) => row.id === rowId),
        titlePropertyId: this.options.titlePropertyId,
        // "Today at {time}" is in the editor's language, so its time is too.
        locale: this.options.locale ?? editorLocale(this.options.i18n),
        ...(this.options.cellContext?.people !== undefined ? { people: this.options.cellContext.people } : {}),
        ...(this.options.cellContext?.now !== undefined ? { now: this.options.cellContext.now } : {}),
        ...(this.options.cellContext?.hourCycle !== undefined ? { hourCycle: this.options.cellContext.hourCycle } : {}),
        i18n: this.options.i18n,
      }),
      ...(this.options.comment !== undefined ? { onComment: () => this.options.comment?.(rowId, undefined, commentAnchor) } : {}),
      // research/36 §6: Notion's row handle › Move to Trash shows the toast.
      onDelete: () => {
        const picked = this.pickedRows();

        this.state.selection = null;
        handlers.deleteRows([rowId], true, picked);
      },
    }), {
      searchable: true,
      searchPlaceholder: this.t('tools.database.searchActions'),
      ...(placement === undefined ? { kind: 'row' } : { kind: 'card', coverFlipOffset: placement.coverFlipOffset }),
      width: dbMenuWidthPx('database-row-menu', this.options.i18n),
    });
    if (placement !== undefined) {
      this.menu?.on(PopoverEvent.Closed, () => placement.anchor.remove());
    }
    // Round 70 §2: Notion focuses the right-clicked cell once the menu closes, Escape too. A row that opened
    // a peek, an editor or a picker keeps that focus. After the close, when its focus has settled.
    if (clicked !== undefined) {
      this.menu?.on(PopoverEvent.Closed, () => setTimeout(() => {
        if (document.activeElement === null || document.activeElement === document.body) this.grid?.focusCell(clicked);
      }, 0));
    }
  }

  // ─── Columns ───

  private commitWidth(propertyId: string, width: number): void {
    this.handlers?.updateView({ properties: withPropertySetting(this.options.view, this.options.schema, propertyId, { width }) });
  }

  /**
   * The view-level rows of a column header menu. The property menu shows
   * these after its own rows; until it exists the tool opens them alone.
   */
  headerItems(propertyId: string, anchor: HTMLElement, startCursor = (name: string): void => { this.menu?.startCursorOn(name); }): PopoverItemParams[] {
    const index = this.columns.findIndex((c) => c.property.id === propertyId);
    const column = this.columns[index];
    const handlers = this.handlers;

    if (column === undefined || handlers === undefined) {
      return [];
    }
    const { view, schema } = this.options;
    const frozen = resolveFrozenColumnCount(view);

    return headerViewItems({
      i18n: this.options.i18n,
      property: this.shown(column.property),
      frozenHere: frozen === index + 1,
      wrapped: column.wrap,
      showPageIcon: showsPageIcon(view),
      calculation: resolveCalculations(view, this.shownSchema()).get(propertyId),
      countCap: this.countCap(propertyId),
      startCursor,
      onFilter: () => handlers.viewAction('filter', propertyId, anchor),
      onSort: () => handlers.viewAction('sort', propertyId, anchor),
      onGroup: () => handlers.viewAction('group', propertyId, anchor),
      onCalculate: (fn) => handlers.updateView({ calculations: withCalculation(view, propertyId, fn) }),
      onFreeze: () => handlers.updateView({ frozenColumnCount: index + 1 }),
      onUnfreeze: () => handlers.updateView({ frozenColumnCount: 0 }),
      onHide: () => handlers.updateView({ properties: withPropertySetting(view, schema, propertyId, { visible: false }) }),
      onWrap: (wrap) => handlers.updateView({ properties: withPropertySetting(view, schema, propertyId, { wrap }) }),
      onShowPageIcon: (showPageIcon) => handlers.updateView({ showPageIcon }),
      onInsert: (side) => handlers.addProperty(anchor, { propertyId, side }),
    });
  }

  openHeaderMenu(propertyId: string, anchor: HTMLElement): void {
    const items = this.headerItems(propertyId, anchor);

    if (items.length > 0) {
      this.showMenu(anchor, items, { kind: 'header', width: dbMenuWidthPx('database-column-menu', this.options.i18n) });
    }
  }

  /** Widest content of a column, for a double-click auto-fit. */
  private measureContent(propertyId: string): number {
    const gridEl = this.gridEl;

    if (gridEl === null) {
      return DEFAULT_COLUMN_WIDTH;
    }
    const escaped = CSS.escape(propertyId);
    const cells = [
      ...gridEl.querySelectorAll<HTMLElement>(`[data-blok-database-table-column-header][data-property-id="${escaped}"] [data-blok-database-table-column-button]`),
      ...gridEl.querySelectorAll<HTMLElement>(`[role="gridcell"][data-property-id="${escaped}"] > [data-blok-database-cell]`),
    ];
    // The header button fills its column, so its current width is never less
    // than the column. Its max-content width is what the content needs.
    // Every width is written before the first one is read: one layout, not one per row.
    const widths = cells.map((el) => el.style.width);

    cells.forEach(({ style }) => style.setProperty('width', 'max-content'));
    const measured = cells.map((el) => el.getBoundingClientRect().width);

    cells.forEach(({ style }, index) => style.setProperty('width', widths[index]));
    // The AI Autofill sparkle sits beside the header button, not in it.
    const besideWidth = (el: HTMLElement): number => {
      const sparkle = el.parentElement?.querySelector<HTMLElement>(':scope > [data-blok-database-table-autofill-open]');

      return sparkle === null || sparkle === undefined
        ? 0
        : sparkle.getBoundingClientRect().width + (parseFloat(getComputedStyle(sparkle).marginInlineEnd) || 0);
    };
    // Cell padding is 8px a side.
    const widest = Math.max(0, ...cells.map((el, index) => measured[index] + besideWidth(el))) + 16;

    return Math.max(MIN_COLUMN_WIDTH, Math.ceil(widest));
  }
}
