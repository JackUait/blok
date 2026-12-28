import type { I18n } from '../../../types';
import { openCellEditor } from './cells';
import type { CellContext, CellEditorHandle } from './cells';
import type { DatabaseRow, DateReminderOffset, PropertyDefinition, PropertyValue, SelectOption } from './types';
import type { DateDisplayChange } from './cells/date-format';
import { CELLS_MIME, cellText, gridToClipboard, parseClipboard, parseTypedCells, typedCells, typedValue, valueFromText } from './database-table-clipboard';
import { isReadOnlyType, readPropertyValue } from './property-values';
import { isPlaceValue, placeText } from './tier3-values';
import { prefersReducedMotion } from '../../components/utils/reduced-motion';
import { drawPictures } from '../../components/utils/picture-when-shown';
import { isEscapeConsumed } from '../../components/utils/consumed-escape';
import { isModKey, modAriaKeys } from '../../components/utils/mod-key';

/** One cell write of a paste or fill. */
export interface CellChange {
  rowId: string;
  propertyId: string;
  value: PropertyValue;
}

export interface CellRef {
  rowId: string;
  propertyId: string;
}

/** A cell (with an optional range to `focus`) or a set of whole rows. */
export type TableSelection =
  | { kind: 'cell'; anchor: CellRef; focus: CellRef }
  | { kind: 'rows'; rowIds: string[] };

/**
 * What a table keeps across redraws. The tool owns one per view; every redraw
 * hands it to the new table, so a selection, an expanded load limit or a
 * collapsed group survives a peer edit or a commit. Never saved.
 */
export interface TableState {
  selection: TableSelection | null;
  /** A cell editor is open. The tool defers redraws while it is. */
  editing: boolean;
  /** A resize, column move or row drag is running. Also defers redraws. */
  busy: boolean;
  /** Rows shown per group key ('' when ungrouped), past the view's load limit. */
  loaded: Map<string, number>;
  collapsed: Set<string>;
  /** Open this cell's editor once the next render is in the page. */
  pendingEdit?: CellRef;
  /** Row made by "+ New page" and still untouched: Escape on it deletes it. */
  freshRowId?: string;
  /** The grid had focus, so the redraw gives it back. */
  focused: boolean;
  /** The cell that had focus itself, not the grid: the redraw focuses it again. */
  focusedCell?: CellRef;
  /** Row a drag just dropped. The redraw it asks for reads and clears it. */
  droppedRowId?: string;
  /** The row a Tab out of a changed Text editor left, and the selection it left. ArrowDown on the page picks up from it. */
  arrowRow?: { rowId: string; selection: TableSelection | null };
  /** The selection an arrow from a block picked (RULES C8). Delete with focus on the page acts only while it is still this one. */
  blockArrowPick?: TableSelection;
  /** The block a paste just selected, for the redraw it asks for: the rows it covered, every row there was, and its full height. */
  pasted?: { selection: Extract<TableSelection, { kind: 'cell' }>; covered: string[]; before: Set<string>; height: number };
}

export const createTableState = (): TableState => ({
  selection: null,
  editing: false,
  busy: false,
  loaded: new Map(),
  collapsed: new Set(),
  focused: false,
});

export interface GridCallbacks {
  commitCell: (rowId: string, propertyId: string, value: PropertyValue) => void;
  /** A date's Remind choice. Without it the date picker has no Remind row. */
  commitReminder?: (rowId: string, propertyId: string, reminder: DateReminderOffset | null) => void;
  editEnded: () => void;
  /** `byKey`: Delete or Backspace on selected rows, which shows the Trash toast. */
  /** `toast`: show "Moved to Trash" with Restore. */
  deleteRows: (rowIds: string[], toast?: boolean) => void;
  duplicateRows: (rowIds: string[]) => void;
  optionsChange?: (propertyId: string, options: SelectOption[], manual?: boolean) => void;
  /** A cell editor's "Edit property" footer. */
  editProperty?: (propertyId: string) => void;
  /** A click on a formula cell: Notion opens "Edit formula" (notion-spec-2 §18.3). */
  editFormula?: (propertyId: string, cell: HTMLElement) => void;
  /** The date picker's format rows write the property. Undefined (or none returned): the user may not edit it, no rows. */
  dateDisplayChanger?: (propertyId: string) => ((change: DateDisplayChange) => void) | undefined;
  /** Selection changed: the view repaints checkboxes and the selection bar. */
  selectionChanged: () => void;
  /** A paste or fill: cell writes, then new rows (property values by id). One undo step. */
  commitCells?: (changes: CellChange[], newRows: Array<Record<string, PropertyValue>>) => void;
  /** Runs many `commitCell` calls as one batch. It adds no undo step of its own. */
  batchCells?: (write: () => void) => void;
  /** Cmd/Ctrl+/ on selected rows: edit them all at once. */
  bulkEdit?: (rowIds: string[]) => void;
  /** Cmd/Ctrl+Shift+M or P on one selected row: its Comment or Move to. True when it acted. */
  rowCommand?: (rowId: string, command: 'comment' | 'moveTo') => boolean;
  /** Escape cleared selected rows. Notion's side peek closes on that same press. */
  rowsEscaped?: () => void;
}

export interface GridOptions {
  root: HTMLElement;
  readOnly: boolean;
  i18n: Pick<I18n, 't'>;
  state: TableState;
  columns: PropertyDefinition[];
  rows: Map<string, DatabaseRow>;
  titlePropertyId: string;
  callbacks: GridCallbacks;
  /** Host extras for the cell editors, such as the rows a relation can pick. */
  cellContext?: Partial<CellContext>;
}

/** The value a cleared cell takes, per type. Undefined: the cell cannot be cleared. */
export const emptyValueOf = (property: PropertyDefinition): PropertyValue | undefined => {
  switch (property.type) {
    case 'title':
    case 'text':
    case 'url':
    case 'email':
    case 'phone':
      return '';
    case 'multiSelect':
    case 'person':
    case 'files':
    case 'relation':
      return [];
    case 'checkbox':
      return false;
    case 'number':
    case 'select':
    case 'status':
    case 'date':
    case 'richText':
    case 'place':
    case 'verification':
      return null;
    case 'uniqueId':
    case 'createdTime':
    case 'lastEditedTime':
    case 'createdBy':
    case 'lastEditedBy':
    case 'formula':
    case 'rollup':
    case 'button':
      return undefined;
    default:
      // A type from a newer client: its empty shape is unknown.
      return undefined;
  }
};

/** A cell's own button: the title's OPEN or an AI Autofill. Hover-only, so Mod+Enter presses it. */
const CELL_BUTTON = '[data-blok-database-table-open], [data-blok-database-table-autofill]';

/** How far a press moves before it is a drag, not a click that opens the editor. Notion's is 7px. */
const DRAG_SLOP = 7;

/** A press here belongs to a control, a handle or a text field, not to a range drag. */
const RANGE_START_BLOCKERS = 'button, a, input, textarea, select, [contenteditable]:not([contenteditable="false"]), [data-blok-database-table-fill-handle]';

/** Eats the click a drag's release sends, so it does not open the cell under the pointer. */
const swallow = (event: Event): void => {
  event.stopPropagation();
  event.preventDefault();
};

interface CellBounds { r0: number; r1: number; c0: number; c1: number }

/** Paint marks: one string per marked element, so a repaint compares it with the last one. */
const ROW_MARK = '#';
const ANCHOR_MARK = '@';
const CELL_MARK = '+';

const sameRef = (a: CellRef, b: CellRef): boolean => a.rowId === b.rowId && a.propertyId === b.propertyId;

const preventDefault = (event: Event): void => {
  event.preventDefault();
};

const isPrintableKey = (event: KeyboardEvent): boolean =>
  event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey && !event.isComposing;

/**
 * The table's cell keyboard model and selection, as measured in Notion
 * (research/08 "Cell keyboard model"). It works on the rendered DOM: rows are
 * the `[data-blok-database-table-row]` elements in order, columns the
 * `[role=gridcell]` order inside a row.
 */
export class DatabaseTableGrid {
  private readonly root: HTMLElement;
  private readonly readOnly: boolean;
  private readonly i18n: Pick<I18n, 't'>;
  private readonly state: TableState;
  private readonly columns: PropertyDefinition[];
  private readonly rows: Map<string, DatabaseRow>;
  private readonly titlePropertyId: string;
  private readonly callbacks: GridCallbacks;
  private readonly cellContext: Partial<CellContext>;
  private editor: CellEditorHandle | null = null;
  private destroyed = false;
  /** The selection a held Escape keeps. Any new selection object ends the hold. */
  private escapeHold: TableSelection | null = null;

  /** The key being handled while an editor closes: tells Enter and Escape from an outside press. */
  private keyInFlight: string | null = null;
  /** The caret sat at offset 0 when keyInFlight was pressed. */
  private caretAtStartInFlight = false;
  private editorOpenedEmpty = false;
  /** The new row whose title was just committed; commit clears freshRowId before the editor closes. */
  private committedFreshRowId: string | undefined;
  /** While many cells are written: each row's element, so no cell looks through all rows. */
  private batchRowEls: Map<string, HTMLElement> | null = null;

  constructor(options: GridOptions) {
    this.root = options.root;
    this.readOnly = options.readOnly;
    this.i18n = options.i18n;
    this.state = options.state;
    this.columns = options.columns;
    this.rows = options.rows;
    this.titlePropertyId = options.titlePropertyId;
    this.callbacks = options.callbacks;
    this.cellContext = options.cellContext ?? {};

    this.root.addEventListener('keydown', this.handleKeydown);
    this.root.addEventListener('copy', this.handleCopy);
    this.root.addEventListener('paste', this.handlePaste);
    this.root.addEventListener('pointerdown', this.handleFillStart);
    this.root.addEventListener('pointerdown', this.handleRangeStart);
    this.root.addEventListener('focusin', this.handleFocus);
    this.root.addEventListener('focusout', this.handleFocus);
    // Bubble phase: Blok's capture pass closes a popover or leaves navigation mode first.
    document.addEventListener('keydown', this.handleBodyEscape);
    document.addEventListener('keydown', this.handleBodyArrow);
    document.addEventListener('keydown', this.handleBodyDelete);
  }

  destroy(): void {
    this.destroyed = true;
    this.escapeHold = null;
    this.root.removeEventListener('keydown', this.handleKeydown);
    this.root.removeEventListener('copy', this.handleCopy);
    this.root.removeEventListener('paste', this.handlePaste);
    this.root.removeEventListener('pointerdown', this.handleFillStart);
    this.stopFill();
    this.root.removeEventListener('pointerdown', this.handleRangeStart);
    this.stopRangeDrag();
    this.root.removeEventListener('focusin', this.handleFocus);
    this.root.removeEventListener('focusout', this.handleFocus);
    window.removeEventListener('keydown', this.recordKey, true);
    document.removeEventListener('keydown', this.handleBodyEscape);
    document.removeEventListener('keydown', this.handleBodyArrow);
    document.removeEventListener('keydown', this.handleBodyDelete);
    this.editor?.close();
  }

  /** Paint the stored selection and run a pending edit. Call once the grid is in the page. */
  restore(): void {
    this.fitPasted();
    this.dropMissing();
    this.paint();

    const pending = this.state.pendingEdit;

    this.state.pendingEdit = undefined;
    if (pending !== undefined && this.cellEl(pending) !== null) {
      this.state.selection = { kind: 'cell', anchor: pending, focus: pending };
      this.paint();
      this.openEditor(pending);

      return;
    }
    if (this.state.focused && this.state.selection !== null) {
      const cell = this.state.focusedCell === undefined ? null : this.cellEl(this.state.focusedCell);

      (cell ?? this.root).focus({ preventScroll: true });
    }
  }

  /**
   * Focuses a cell and keeps the selection; a redraw that already replaced this grid focuses it in the new one.
   * `holdEscape`: the next Escape leaves the selection as it is (notion-motion.md Round 67 §4, after the Move to picker).
   */
  focusCell(ref: CellRef, options: { holdEscape?: boolean } = {}): void {
    this.state.focused = true;
    this.state.focusedCell = ref;
    this.cellEl(ref)?.focus({ preventScroll: true });
    this.escapeHold = options.holdEscape === true ? this.state.selection : null;
  }

  get isEditing(): boolean {
    return this.editor?.isOpen === true;
  }

  /** A click on a cell: select it and open its editor at once. Shift extends the range. */
  clickCell(ref: CellRef, extend: boolean): void {
    const selection = this.state.selection;

    if (extend && selection?.kind === 'cell') {
      this.state.selection = { ...selection, focus: ref };
      this.paint();
      this.root.focus({ preventScroll: true });

      return;
    }
    this.state.selection = { kind: 'cell', anchor: ref, focus: ref };
    this.paint();
    if (this.readOnly) {
      this.root.focus({ preventScroll: true });

      return;
    }
    const cell = this.cellEl(ref);

    if (this.columns.find((p) => p.id === ref.propertyId)?.type === 'formula' && cell !== null && this.callbacks.editFormula !== undefined) {
      this.callbacks.editFormula(ref.propertyId, cell);

      return;
    }
    this.openEditor(ref);
  }

  /** Open a cell's editor; `initialText` replaces its value. */
  /** `point`: a zero-size anchor the editor opens at instead of over the cell; removed when it closes. */
  openEditor(ref: CellRef, initialText?: string, point?: HTMLElement): void {
    const property = this.columns.find((p) => p.id === ref.propertyId);
    const anchor = point ?? this.cellEl(ref);
    const row = this.rows.get(ref.rowId);

    // notion-spec-2 §19.6: an ID cell, like every value no one types, opens nothing.
    if (this.readOnly || property === undefined || anchor === null || row === undefined || isReadOnlyType(property.type)) {
      point?.remove();

      return;
    }
    this.editor?.close();
    this.state.editing = true;
    // Registered before the editor's own window listener, so it runs first.
    window.addEventListener('keydown', this.recordKey, true);

    const reminder = row.reminders?.[property.id]?.remind;
    const shown = initialText ?? readPropertyValue(row, property);

    this.editorOpenedEmpty = shown === undefined || shown === null || shown === '';
    const closed = { done: false, committed: false };
    const onDateDisplayChange = property.type === 'date' ? this.callbacks.dateDisplayChanger?.(property.id) : undefined;
    const handle = openCellEditor(property, readPropertyValue(row, property), anchor, {
      ...this.cellContext,
      i18n: this.i18n,
      readOnly: false,
      ...(point === undefined ? { coverCell: true } : { atPoint: true }),
      tabCloses: true,
      options: property.config?.options ?? [],
      ...(reminder !== undefined ? { reminder } : {}),
      ...(property.type === 'date' && this.callbacks.commitReminder !== undefined
        ? { onReminderChange: (next: DateReminderOffset | null) => this.commitReminder(ref, next) }
        : {}),
      ...(initialText !== undefined ? { initialText } : {}),
      ...(onDateDisplayChange !== undefined ? { onDateDisplayChange } : {}),
      ...(this.callbacks.optionsChange !== undefined
        ? { onOptionsChange: (next: SelectOption[], manual?: boolean) => (manual === true ? this.callbacks.optionsChange?.(ref.propertyId, next, true) : this.callbacks.optionsChange?.(ref.propertyId, next)) }
        : {}),
      ...(this.callbacks.editProperty !== undefined ? { onEditProperty: () => this.callbacks.editProperty?.(ref.propertyId) } : {}),
      onCommit: (value) => {
        closed.committed = true;
        this.commit(ref, value);
      },
      onClose: () => {
        closed.done = true;
        point?.remove();
        this.editorClosed(ref, closed.committed);
      },
    });

    this.editor = handle.isOpen ? handle : null;
    // No editor opened and none closed (no people source, a type this client lacks): nothing will call onClose.
    if (!handle.isOpen && !closed.done) {
      point?.remove();
      this.state.editing = false;
      window.removeEventListener('keydown', this.recordKey, true);
    }
  }

  private commit(ref: CellRef, value: PropertyValue): void {
    const row = this.rows.get(ref.rowId);

    if (row !== undefined) {
      // A relation shows its computed list; repaint from the new value until the next redraw.
      const computed = row.computed !== undefined && Object.hasOwn(row.computed, ref.propertyId)
        ? { computed: { ...row.computed, [ref.propertyId]: value } }
        : {};

      this.rows.set(ref.rowId, { ...row, properties: { ...row.properties, [ref.propertyId]: value }, ...computed });
    }
    if (ref.rowId === this.state.freshRowId) {
      this.committedFreshRowId = ref.rowId;
      this.state.freshRowId = undefined;
    }
    this.callbacks.commitCell(ref.rowId, ref.propertyId, value);
    this.repaintCell(ref);
  }

  private commitReminder(ref: CellRef, next: DateReminderOffset | null): void {
    const row = this.rows.get(ref.rowId);

    if (row !== undefined) {
      const { [ref.propertyId]: _old, ...others } = row.reminders ?? {};
      const reminders = next === null ? others : { ...others, [ref.propertyId]: { remind: next } };

      this.rows.set(ref.rowId, { ...row, reminders });
    }
    this.callbacks.commitReminder?.(ref.rowId, ref.propertyId, next);
    this.repaintCell(ref);
  }

  private editorClosed(ref: CellRef, committed: boolean): void {
    const key = this.keyInFlight;
    const caretAtStart = this.caretAtStartInFlight;
    const openedEmpty = this.editorOpenedEmpty;

    this.editor = null;
    this.state.editing = false;
    window.removeEventListener('keydown', this.recordKey, true);
    if (this.destroyed) {
      return;
    }

    if (key === 'Escape' && ref.rowId === this.state.freshRowId && this.isBlankRow(ref.rowId)) {
      // notion-motion.md Round 11: the Name cell of the row above is selected, so a second Escape selects that row.
      const above = this.rowAbove(ref.rowId);
      const target = above === undefined ? null : { rowId: above, propertyId: this.titlePropertyId };

      this.state.freshRowId = undefined;
      this.state.selection = target === null ? null : { kind: 'cell', anchor: target, focus: target };
      this.paint();
      if (target !== null) {
        // The delete redraws the table; restore() moves focus to the new grid only when this is set.
        this.root.focus({ preventScroll: true });
        this.state.focused = true;
      }
      this.callbacks.deleteRows([ref.rowId]);
      this.callbacks.editEnded();

      return;
    }

    // Notion: Enter on a new row's title commits and stays; elsewhere it moves down.
    const fresh = ref.rowId === this.state.freshRowId || ref.rowId === this.committedFreshRowId;

    this.committedFreshRowId = undefined;
    // notion-spec-2 §19.4: Tab moves to the cell on the right. Round 29 §3: Shift+Tab (Number) to the left.
    const tabStep: Record<string, number> = { Tab: 1, 'Shift+Tab': -1 };
    const step = key === null ? undefined : tabStep[key];
    const down = key === 'Enter' && !fresh ? this.offset(ref, 1, 0) : ref;
    const target = step === undefined ? down : this.offset(ref, 0, step);
    // notion-motion.md Round 57 §1, Text editors only: Tab after a change and Shift+Tab leave no cell selected.
    // Round 74/75: Shift+Tab with the caret at 0, or out of a field that opened empty, selects the left cell, changed or not.
    const text = this.columns.find((p) => p.id === ref.propertyId)?.type === 'text';
    const deselect = text && ((key === 'Shift+Tab' && !caretAtStart && !openedEmpty) || (key === 'Tab' && committed));

    this.state.selection = deselect ? null : { kind: 'cell', anchor: target, focus: target };
    this.state.arrowRow = deselect && key === 'Tab' ? { rowId: ref.rowId, selection: null } : undefined;
    this.paint();
    if (deselect) {
      // Notion's focus after this Tab is unmeasured; with no cell selected the grid lets it go, like Enter in Notion.
      if (document.activeElement instanceof HTMLElement && this.root.contains(document.activeElement)) {
        document.activeElement.blur();
      }
    } else if (key === 'Enter' || key === 'Escape' || step !== undefined || this.root.contains(document.activeElement) || document.activeElement === document.body) {
      this.root.focus({ preventScroll: true });
      if (!sameRef(target, ref)) {
        this.reveal(this.cellEl(target));
      }
    }
    this.callbacks.editEnded();
  }

  /** The row drawn just above, in the same group. Notion's grouped case is unmeasured, so a group's first row has none. */
  private rowAbove(rowId: string): string | undefined {
    const rows = [...this.root.querySelectorAll<HTMLElement>('[data-blok-database-table-row]')];
    const index = rows.findIndex((row) => row.getAttribute('data-row-id') === rowId);
    const above = index > 0 ? rows[index - 1] : undefined;

    if (above === undefined || above.getAttribute('data-group-key') !== rows[index].getAttribute('data-group-key')) {
      return undefined;
    }

    return above.getAttribute('data-row-id') ?? undefined;
  }

  private isBlankRow(rowId: string): boolean {
    const title = this.rows.get(rowId)?.properties[this.titlePropertyId];

    return title === undefined || title === null || title === '';
  }

  private readonly recordKey = (event: KeyboardEvent): void => {
    const field = event.target;

    this.keyInFlight = event.key === 'Tab' && event.shiftKey ? 'Shift+Tab' : event.key;
    this.caretAtStartInFlight = (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && field.selectionStart === 0 && field.selectionEnd === 0;
    setTimeout(() => {
      this.keyInFlight = null;
    }, 0);
  };

  private readonly handleFocus = (): void => {
    const active = document.activeElement;
    const cell = active instanceof HTMLElement && active.getAttribute('role') === 'gridcell' ? active : null;
    const rowId = cell?.closest('[data-blok-database-table-row]')?.getAttribute('data-row-id');
    const propertyId = cell?.getAttribute('data-property-id');

    this.state.focused = this.root.contains(active);
    this.state.focusedCell = rowId === null || rowId === undefined || propertyId === null || propertyId === undefined ? undefined : { rowId, propertyId };
    if (!this.state.focused) this.escapeHold = null;
  };

  // ─── Geometry ───

  private rowIds(): string[] {
    return [...this.root.querySelectorAll<HTMLElement>('[data-blok-database-table-row]')]
      .map((el) => el.getAttribute('data-row-id') ?? '');
  }

  private columnIds(): string[] {
    return this.columns.map((p) => p.id);
  }

  private indexOf(ref: CellRef): { r: number; c: number } {
    return { r: this.rowIds().indexOf(ref.rowId), c: this.columnIds().indexOf(ref.propertyId) };
  }

  /** The cell `dr` rows and `dc` columns away, clamped to the grid. */
  private offset(ref: CellRef, dr: number, dc: number): CellRef {
    const rows = this.rowIds();
    const cols = this.columnIds();
    const { r, c } = this.indexOf(ref);
    const nr = Math.min(Math.max(r + dr, 0), rows.length - 1);
    const nc = Math.min(Math.max(c + dc, 0), cols.length - 1);

    return { rowId: rows[nr] ?? ref.rowId, propertyId: cols[nc] ?? ref.propertyId };
  }

  private rowEl(rowId: string): HTMLElement | undefined {
    const known = this.batchRowEls?.get(rowId);

    if (known?.isConnected === true) return known;

    return [...this.root.querySelectorAll<HTMLElement>('[data-blok-database-table-row]')]
      .find((el) => el.getAttribute('data-row-id') === rowId);
  }

  private cellEl(ref: CellRef): HTMLElement | null {
    const rowEl = this.rowEl(ref.rowId);

    return [...(rowEl?.querySelectorAll<HTMLElement>('[role="gridcell"]') ?? [])]
      .find((el) => el.getAttribute('data-property-id') === ref.propertyId) ?? null;
  }

  /** Keys move focus with `preventScroll`, so the cell they go to is brought into view by hand. */
  private reveal(cell: HTMLElement | null): void {
    cell?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  /** Cells inside the selection rectangle. */
  private rangeRefs(): CellRef[] {
    const selection = this.state.selection;

    if (selection?.kind !== 'cell') {
      return [];
    }
    const rows = this.rowIds();
    const cols = this.columnIds();
    const a = this.indexOf(selection.anchor);
    const f = this.indexOf(selection.focus);
    const rowSpan = rows.slice(Math.min(a.r, f.r), Math.max(a.r, f.r) + 1);
    const colSpan = cols.slice(Math.min(a.c, f.c), Math.max(a.c, f.c) + 1);

    return rowSpan.flatMap((rowId) => colSpan.map((propertyId) => ({ rowId, propertyId })));
  }

  /** Row ids the selection covers, whole rows or the rows of a cell range, top to bottom. */
  selectedRowIds(): string[] {
    const selection = this.state.selection;

    if (selection === null) {
      return [];
    }
    if (selection.kind === 'rows') {
      const picked = new Set(selection.rowIds);

      return this.rowIds().filter((id) => picked.has(id));
    }

    return [...new Set(this.rangeRefs().map((ref) => ref.rowId))];
  }

  /** A selection pointing at rows or columns the new render lacks is dropped. */
  private dropMissing(): void {
    const selection = this.state.selection;
    const rows = new Set(this.rowIds());
    const cols = new Set(this.columnIds());
    const known = (ref: CellRef): boolean => rows.has(ref.rowId) && cols.has(ref.propertyId);

    if (selection?.kind === 'cell' && (!known(selection.anchor) || !known(selection.focus))) {
      this.state.selection = null;
    }
    if (selection?.kind === 'rows') {
      const kept = selection.rowIds.filter((id) => rows.has(id));

      this.state.selection = kept.length > 0 ? { kind: 'rows', rowIds: kept } : null;
    }
  }

  // ─── Row selection ───

  toggleRow(rowId: string): void {
    const current = this.state.selection?.kind === 'rows' ? this.state.selection.rowIds : [];
    const next = current.includes(rowId) ? current.filter((id) => id !== rowId) : [...current, rowId];

    this.state.selection = next.length > 0 ? { kind: 'rows', rowIds: next } : null;
    this.paint();
  }

  /** Shift-click: every row from `fromId` to `toId`, added to the rows already selected. */
  selectRowRange(fromId: string, toId: string): void {
    const rows = this.rowIds();
    const a = rows.indexOf(fromId);
    const b = rows.indexOf(toId);
    const current = this.state.selection?.kind === 'rows' ? this.state.selection.rowIds : [];

    if (a === -1 || b === -1) {
      this.toggleRow(toId);

      return;
    }
    const span = rows.slice(Math.min(a, b), Math.max(a, b) + 1);

    this.selectRows(rows.filter((id) => current.includes(id) || span.includes(id)));
  }

  selectRows(rowIds: string[]): void {
    this.state.selection = rowIds.length > 0 ? { kind: 'rows', rowIds } : null;
    this.paint();
  }

  /** As selectRows, for an arrow from a block (RULES C8): Delete or Backspace on the page then trashes these rows. */
  pickByArrow(rowIds: string[]): void {
    this.selectRows(rowIds);
    this.state.blockArrowPick = this.state.selection ?? undefined;
  }

  /** Header checkbox: all rows, or none when all are already selected. */
  toggleAll(): void {
    const all = this.rowIds();
    const selected = this.state.selection?.kind === 'rows' ? this.state.selection.rowIds : [];

    this.selectRows(selected.length === all.length ? [] : all);
  }

  // ─── Painting ───

  /** The rows and cells the last paint marked. Every other one keeps the look it was built with. */
  private painted = new Map<HTMLElement, string>();

  paint(): void {
    const selection = this.state.selection;
    const cells = selection?.kind === 'cell' ? selection : null;
    const all = [...this.root.querySelectorAll<HTMLElement>('[data-blok-database-table-row]')];
    const spans = cells === null ? null : this.bounds();
    const count = spans === null ? 0 : (spans.r1 - spans.r0 + 1) * (spans.c1 - spans.c0 + 1);
    // A range of several cells gets Notion's 1px box: each cell on its edge draws its own sides.
    const bounds = count > 1 ? spans : null;

    // Notion's hovered row shows only its checkbox while a range of several cells exists; CSS hides + and grip.
    this.root.toggleAttribute('data-cell-range', count > 1);
    const marks = selection?.kind === 'rows'
      ? this.rowMarks(all, new Set(selection.rowIds))
      : this.cellMarks(all, spans, bounds, cells?.anchor ?? null);

    this.painted.forEach((_mark, el) => {
      if (!marks.has(el)) this.mark(el, null);
    });
    marks.forEach((mark, el) => {
      if (this.painted.get(el) !== mark) this.mark(el, mark);
      // The anchor's own button can come and go with a repaint of the cell.
      if (mark.startsWith(ANCHOR_MARK)) this.paintCellButton(el, count === 1);
    });
    this.painted = marks;

    this.paintFillHandle();
    const anchorEl = cells === null ? null : this.cellEl(cells.anchor);

    if (anchorEl?.id !== undefined && anchorEl.id !== '') {
      this.root.setAttribute('aria-activedescendant', anchorEl.id);
    } else {
      this.root.removeAttribute('aria-activedescendant');
    }
    this.callbacks.selectionChanged();
  }

  private rowMarks(all: HTMLElement[], picked: ReadonlySet<string>): Map<HTMLElement, string> {
    return new Map(all.filter((el) => picked.has(el.getAttribute('data-row-id') ?? '')).map((el) => [el, ROW_MARK]));
  }

  /** The range's cells and the anchor. One row can show in several groups, so every element of it is marked. */
  private cellMarks(all: HTMLElement[], spans: CellBounds | null, bounds: CellBounds | null, anchor: CellRef | null): Map<HTMLElement, string> {
    const marks = new Map<HTMLElement, string>();

    if (anchor === null) return marks;
    const ids = all.map((el) => el.getAttribute('data-row-id') ?? '');
    const rowIndex = new Map(ids.map((id, index) => [id, index]));
    const colIndex = new Map(this.columnIds().map((id, index) => [id, index]));
    const inRange = new Set(spans === null ? [] : ids.slice(spans.r0, spans.r1 + 1));

    all.forEach((rowEl, index) => {
      const rowId = ids[index];

      if (!inRange.has(rowId) && rowId !== anchor.rowId) return;
      for (const cellEl of rowEl.querySelectorAll<HTMLElement>('[role="gridcell"]')) {
        const propertyId = cellEl.getAttribute('data-property-id') ?? '';
        const c = colIndex.get(propertyId) ?? -1;
        const selected = spans !== null && inRange.has(rowId) && c >= spans.c0 && c <= spans.c1;
        const isAnchor = rowId === anchor.rowId && propertyId === anchor.propertyId;

        if (selected || isAnchor) {
          marks.set(cellEl, `${isAnchor ? ANCHOR_MARK : ''}${selected ? CELL_MARK : ''}${this.rangeEdges(selected ? bounds : null, rowIndex.get(rowId) ?? -1, c)}`);
        }
      }
    });

    return marks;
  }

  /** Writes one row's or cell's selection look; null is the look it was built with. */
  private mark(el: HTMLElement, mark: string | null): void {
    if (el.hasAttribute('data-blok-database-table-row')) {
      const picked = String(mark !== null);

      el.setAttribute('aria-selected', picked);
      el.querySelector('[data-blok-database-table-row-checkbox]')?.setAttribute('aria-checked', picked);

      return;
    }
    const isAnchor = mark?.startsWith(ANCHOR_MARK) === true;
    const edges = mark === null ? '' : mark.slice(mark.lastIndexOf(CELL_MARK) + 1).trim();
    const edgeAttribute = 'data-blok-database-table-range-edge';

    el.setAttribute('aria-selected', String(mark?.includes(CELL_MARK) === true));
    el.toggleAttribute('data-blok-database-table-cell-anchor', isAnchor);
    if (edges === '' || !mark?.includes(CELL_MARK)) el.removeAttribute(edgeAttribute);
    else el.setAttribute(edgeAttribute, edges);
    el.setAttribute('tabindex', isAnchor ? '0' : '-1');
    if (!isAnchor) this.paintCellButton(el, false);
    // The selected cell shows its buttons with no pointer over the row.
    if (isAnchor && el.parentElement !== null) drawPictures(el.parentElement);
  }

  /** Which sides of the range box this cell draws: top, bottom, start, end. */
  private rangeEdges(bounds: CellBounds | null, r: number, c: number): string {
    return bounds === null
      ? ''
      : [r === bounds.r0 ? 'top' : '', r === bounds.r1 ? 'bottom' : '', c === bounds.c0 ? 'start' : '', c === bounds.c1 ? 'end' : ''].filter(Boolean).join(' ');
  }

  private paintCellButton(cellEl: HTMLElement, selected: boolean): void {
    const button = selected ? cellEl.querySelector<HTMLElement>(CELL_BUTTON) : null;

    if (button === null || button.id === '') {
      cellEl.removeAttribute('aria-describedby');
      cellEl.removeAttribute('aria-keyshortcuts');

      return;
    }
    cellEl.setAttribute('aria-describedby', button.id);
    cellEl.setAttribute('aria-keyshortcuts', modAriaKeys('Enter'));
  }

  private repaintCell(ref: CellRef): void {
    const cellEl = this.cellEl(ref);

    cellEl?.dispatchEvent(new CustomEvent('blok-database-table-repaint', { bubbles: true }));
  }

  // ─── Clipboard and fill ───

  /** The selection's bounds as row and column indexes, or null without a cell selection. */
  private bounds(): CellBounds | null {
    const selection = this.state.selection;

    if (selection?.kind !== 'cell') {
      return null;
    }
    const a = this.indexOf(selection.anchor);
    const f = this.indexOf(selection.focus);

    if (a.r === -1 || f.r === -1 || a.c === -1 || f.c === -1) {
      return null;
    }

    return { r0: Math.min(a.r, f.r), r1: Math.max(a.r, f.r), c0: Math.min(a.c, f.c), c1: Math.max(a.c, f.c) };
  }

  private valueAt(rowId: string, property: PropertyDefinition): PropertyValue | undefined {
    const row = this.rows.get(rowId);

    return row === undefined ? undefined : readPropertyValue(row, property);
  }

  private readonly handleCopy = (event: ClipboardEvent): void => {
    const selection = this.state.selection;

    if (selection === null || this.isEditing || event.clipboardData === null) {
      return;
    }
    const rowIds = this.rowIds();
    const bounds = this.bounds();
    const rows = selection.kind === 'rows' ? rowIds.filter((id) => selection.rowIds.includes(id)) : rowIds.slice(bounds?.r0 ?? 0, (bounds?.r1 ?? -1) + 1);
    const columns = selection.kind === 'rows' ? this.columns : this.columns.slice(bounds?.c0 ?? 0, (bounds?.c1 ?? -1) + 1);
    const cells = rows.map((rowId) => columns.map((property) => ({ property, value: this.valueAt(rowId, property) })));
    const { text, html } = gridToClipboard(cells.map((line) => line.map(({ property, value }) => cellText(property, value, this.cellContext))));

    event.preventDefault();
    event.stopPropagation();
    event.clipboardData.setData('text/plain', text);
    event.clipboardData.setData('text/html', html);
    event.clipboardData.setData(CELLS_MIME, typedCells(cells));
  };

  /**
   * Paste into cells from the selection's top-left; one value fills a whole
   * selected range; lines past the last row become new rows. With no cell
   * selected, a pasted table whose header names match properties becomes new
   * rows, column by name. Core's Paste module skips an event already handled.
   */
  private readonly handlePaste = (event: ClipboardEvent): void => {
    if (this.readOnly || this.isEditing || event.clipboardData === null || this.callbacks.commitCells === undefined) {
      return;
    }
    const grid = parseClipboard({ html: event.clipboardData.getData('text/html'), text: event.clipboardData.getData('text/plain') });

    if (grid.length === 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const bounds = this.bounds();

    if (bounds === null) {
      this.pasteAsRows(grid);

      return;
    }
    const rowIds = this.rowIds();
    const changes: CellChange[] = [];
    const newRows: Array<Record<string, PropertyValue>> = [];
    const single = grid.length === 1 && grid[0].length === 1;
    const typed = parseTypedCells(event.clipboardData.getData(CELLS_MIME), grid);
    const height = single ? bounds.r1 - bounds.r0 + 1 : grid.length;
    const width = single ? bounds.c1 - bounds.c0 + 1 : Math.max(...grid.map((line) => line.length));

    const cellValue = (i: number, j: number, rowId: string | undefined): [string, PropertyValue] | null => {
      const property = this.columns[bounds.c0 + j];
      const text = single ? grid[0][0] : grid[i][j];

      if (property === undefined || text === undefined || isReadOnlyType(property.type)) {
        return null;
      }
      const cell = single ? typed?.[0][0] : typed?.[i][j];
      const kept = cell === undefined ? undefined : typedValue(property, cell, this.cellContext);

      if (kept !== undefined) {
        return [property.id, kept];
      }
      const current = rowId === undefined ? undefined : this.valueAt(rowId, property);

      // Text carries no name or point: the place's own name or address keeps it whole.
      if (property.type === 'place' && isPlaceValue(current) && text.trim() !== ''
        && (text.trim() === placeText(current) || text.trim() === current.address?.trim())) {
        return null;
      }
      const value = valueFromText(property, text, this.cellContext);

      return value === undefined ? null : [property.id, value];
    };

    Array.from({ length: height }, (_, i) => i).forEach((i) => {
      const rowId = rowIds[bounds.r0 + i];
      const values = Array.from({ length: width }, (_, j) => cellValue(i, j, rowId)).filter((entry): entry is [string, PropertyValue] => entry !== null);

      if (rowId !== undefined) {
        values.forEach(([propertyId, value]) => changes.push({ rowId, propertyId, value }));
      } else if (values.length > 0) {
        newRows.push(Object.fromEntries(values));
      }
    });
    if (!single) {
      this.selectPasted(bounds, rowIds, height, width);
    }
    this.callbacks.commitCells(changes, newRows);
  };

  private selectPasted(bounds: { r0: number; c0: number }, rowIds: string[], height: number, width: number): void {
    const columns = this.columnIds();
    const last = columns[Math.min(bounds.c0 + width, columns.length) - 1];
    const covered = rowIds.slice(bounds.r0, bounds.r0 + height);

    this.state.selection = {
      kind: 'cell',
      anchor: { rowId: covered[0], propertyId: columns[bounds.c0] },
      focus: { rowId: covered[covered.length - 1], propertyId: last },
    };
    this.state.pasted = { selection: this.state.selection, covered, before: new Set(rowIds), height };
    this.paint();
  }

  /**
   * The redraw after a paste can add its new rows or sort the table again. The
   * selection takes in the new rows, and ends before a row nobody pasted into.
   */
  private fitPasted(): void {
    const pasted = this.state.pasted;

    this.state.pasted = undefined;
    if (pasted === undefined || pasted.selection !== this.state.selection) return;
    const { anchor, focus } = pasted.selection;
    const rows = this.rowIds();
    const start = rows.indexOf(anchor.rowId);

    if (start === -1) return;
    const block = rows.slice(start, start + pasted.height);
    const end = block.findIndex((id, i) => (i < pasted.covered.length ? id !== pasted.covered[i] : pasted.before.has(id)));
    const rowId = block[(end === -1 ? block.length : end) - 1];

    this.state.selection = { kind: 'cell', anchor, focus: { rowId, propertyId: focus.propertyId } };
  }

  private pasteAsRows(grid: string[][]): void {
    const [header, ...lines] = grid;
    const byName = new Map(this.columns.map((property) => [property.name.trim().toLowerCase(), property]));
    const mapped = header.map((name) => byName.get(name.trim().toLowerCase()));

    if (!mapped.some((property) => property !== undefined)) {
      return;
    }
    const newRows = lines.map((line) => Object.fromEntries(mapped.flatMap((property, index) => {
      const value = property === undefined || isReadOnlyType(property.type) ? undefined : valueFromText(property, line[index] ?? '', this.cellContext);

      return property === undefined || value === undefined ? [] : [[property.id, value]];
    }))).filter((values) => Object.keys(values).length > 0);

    this.callbacks.commitCells?.([], newRows);
  }

  /**
   * Cmd/Ctrl+D fills a multi-row range down from its top row; Cmd/Ctrl+R
   * fills a multi-column range right from its first column. A single cell
   * keeps the browser's own key (Ctrl+R reloads).
   */
  private fillKey(event: KeyboardEvent): boolean {
    const key = event.key.toLowerCase();
    const bounds = this.bounds();

    if ((key !== 'd' && key !== 'r') || bounds === null) {
      return false;
    }
    if ((key === 'd' && bounds.r1 === bounds.r0) || (key === 'r' && bounds.c1 === bounds.c0)) {
      return false;
    }
    event.preventDefault();
    this.fill(key === 'd' ? 'down' : 'right', bounds);

    return true;
  }

  private fill(direction: 'down' | 'up' | 'right', bounds: { r0: number; r1: number; c0: number; c1: number }): void {
    const rowIds = this.rowIds();
    const changes: CellChange[] = [];
    const columns = this.columns.slice(bounds.c0, bounds.c1 + 1);
    const rows = rowIds.slice(bounds.r0, bounds.r1 + 1);

    if (direction === 'right') {
      for (const rowId of rows) {
        const [source, ...targets] = columns;
        const value = this.valueAt(rowId, source);

        targets.forEach((property) => {
          const next = property.type === source.type ? value : valueFromText(property, cellText(source, value, this.cellContext), this.cellContext);

          if (next !== undefined && !isReadOnlyType(property.type)) {
            changes.push({ rowId, propertyId: property.id, value: next });
          }
        });
      }
    } else {
      const ordered = direction === 'down' ? rows : [...rows].reverse();
      const [source, ...targets] = ordered;

      columns.filter((property) => !isReadOnlyType(property.type)).forEach((property) => {
        const value = this.valueAt(source, property) ?? null;

        targets.forEach((rowId) => changes.push({ rowId, propertyId: property.id, value }));
      });
    }
    if (changes.length > 0) {
      this.callbacks.commitCells?.(changes, []);
    }
  }

  /** The fill handle: a small circle on the moving cell's corner, for a one-row range only (notion-motion.md Round 30 §4). */
  private paintFillHandle(): void {
    this.root.querySelectorAll('[data-blok-database-table-fill-handle]').forEach((el) => el.remove());
    const bounds = this.bounds();
    const selection = this.state.selection;

    if (bounds === null || bounds.r0 !== bounds.r1 || selection?.kind !== 'cell' || this.readOnly || this.callbacks.commitCells === undefined) {
      return;
    }
    const cellEl = this.cellEl(selection.focus);
    const handle = document.createElement('span');

    handle.setAttribute('data-blok-database-table-fill-handle', '');
    handle.setAttribute('aria-hidden', 'true');
    if (this.fillDrag !== null) {
      handle.setAttribute('data-active', '');
    }
    cellEl?.appendChild(handle);
  }

  private fillDrag: { start: { r0: number; r1: number; c0: number; c1: number }; reach: number } | null = null;

  private readonly handleFillStart = (event: PointerEvent): void => {
    const bounds = this.bounds();

    if (!(event.target instanceof Element) || event.target.closest('[data-blok-database-table-fill-handle]') === null || bounds === null) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.target.closest('[data-blok-database-table-fill-handle]')?.setAttribute('data-active', '');
    this.fillDrag = { start: bounds, reach: bounds.r1 };
    document.addEventListener('pointermove', this.handleFillMove);
    document.addEventListener('pointerup', this.handleFillEnd);
    document.addEventListener('pointercancel', this.handleFillCancel);
  };

  /** Ends a fill drag without filling, and puts back the selection it started from. */
  private readonly handleFillCancel = (): void => {
    const drag = this.fillDrag;

    this.stopFill();
    if (drag === null) {
      return;
    }
    const rows = this.rowIds();
    const cols = this.columnIds();

    this.state.selection = {
      kind: 'cell',
      anchor: { rowId: rows[drag.start.r0], propertyId: cols[drag.start.c0] },
      focus: { rowId: rows[drag.start.r1], propertyId: cols[drag.start.c1] },
    };
    this.paint();
  };

  private readonly handleFillMove = (event: PointerEvent): void => {
    const drag = this.fillDrag;
    const rowEl = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-blok-database-table-row]');
    const rowId = rowEl?.getAttribute('data-row-id');
    const selection = this.state.selection;

    if (drag === null || typeof rowId !== 'string' || selection?.kind !== 'cell') {
      return;
    }
    const reach = this.rowIds().indexOf(rowId);

    if (reach === -1 || reach === drag.reach) {
      return;
    }
    drag.reach = reach;
    const rows = this.rowIds();
    const top = Math.min(drag.start.r0, reach);
    const bottom = Math.max(drag.start.r1, reach);
    const cols = this.columnIds();

    this.state.selection = {
      kind: 'cell',
      anchor: { rowId: rows[top], propertyId: cols[drag.start.c0] },
      focus: { rowId: rows[bottom], propertyId: cols[drag.start.c1] },
    };
    this.paint();
  };

  private readonly handleFillEnd = (): void => {
    const drag = this.fillDrag;

    this.stopFill();
    if (drag === null || drag.reach === drag.start.r1) {
      return;
    }
    const down = drag.reach > drag.start.r1;

    this.fill(down ? 'down' : 'up', {
      ...drag.start,
      r0: down ? drag.start.r0 : drag.reach,
      r1: down ? drag.reach : drag.start.r1,
    });
  };

  private stopFill(): void {
    this.fillDrag = null;
    this.root.querySelector('[data-blok-database-table-fill-handle][data-active]')?.removeAttribute('data-active');
    document.removeEventListener('pointermove', this.handleFillMove);
    document.removeEventListener('pointerup', this.handleFillEnd);
    document.removeEventListener('pointercancel', this.handleFillCancel);
  }

  /**
   * A press on a cell. It becomes a range drag once the pointer reaches another cell, or moves
   * DRAG_SLOP px inside the first one: Notion then selects that cell and opens no editor.
   */
  private rangeDrag: { anchor: CellRef; focus: CellRef; dragging: boolean; x: number; y: number } | null = null;

  private readonly handleRangeStart = (event: PointerEvent): void => {
    const target = event.target instanceof Element ? event.target : null;
    const ref = this.cellRefOf(target);

    if (target === null || ref === null || event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey
      || this.state.busy || target.closest(RANGE_START_BLOCKERS) !== null) {
      return;
    }
    this.stopRangeDrag();
    this.rangeDrag = { anchor: ref, focus: ref, dragging: false, x: event.clientX, y: event.clientY };
    document.addEventListener('pointermove', this.handleRangeMove);
    document.addEventListener('pointerup', this.handleRangeEnd);
    document.addEventListener('pointercancel', this.handleRangeCancel);
  };

  private readonly handleRangeMove = (event: PointerEvent): void => {
    const drag = this.rangeDrag;

    // The button came up where no pointerup reached the document.
    if (drag !== null && (event.buttons & 1) === 0) {
      this.handleRangeEnd();

      return;
    }
    const ref = this.cellRefOf(document.elementFromPoint(event.clientX, event.clientY));

    if (drag === null || ref === null) {
      return;
    }
    const moved = Math.hypot(event.clientX - drag.x, event.clientY - drag.y) >= DRAG_SLOP;

    if (sameRef(ref, drag.focus) && (drag.dragging || !moved)) {
      return;
    }
    if (!drag.dragging) {
      drag.dragging = true;
      document.addEventListener('selectstart', preventDefault);
      window.getSelection()?.removeAllRanges();
    }
    drag.focus = ref;
    this.state.selection = { kind: 'cell', anchor: drag.anchor, focus: ref };
    this.paint();
    this.root.focus({ preventScroll: true });
  };

  private readonly handleRangeEnd = (): void => {
    const dragged = this.rangeDrag?.dragging === true;

    this.stopRangeDrag();
    if (dragged) {
      document.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => document.removeEventListener('click', swallow, { capture: true }), 0);
    }
  };

  private readonly handleRangeCancel = (): void => {
    this.stopRangeDrag();
  };

  private stopRangeDrag(): void {
    this.rangeDrag = null;
    document.removeEventListener('pointermove', this.handleRangeMove);
    document.removeEventListener('pointerup', this.handleRangeEnd);
    document.removeEventListener('pointercancel', this.handleRangeCancel);
    document.removeEventListener('selectstart', preventDefault);
  }

  /** The cell of this grid that holds `el`. */
  private cellRefOf(el: Element | null): CellRef | null {
    const cellEl = el?.closest<HTMLElement>('[role="gridcell"]');
    const rowId = cellEl?.closest('[data-blok-database-table-row]')?.getAttribute('data-row-id');
    const propertyId = cellEl?.getAttribute('data-property-id');

    if (cellEl === null || cellEl === undefined || !this.root.contains(cellEl) || typeof rowId !== 'string' || typeof propertyId !== 'string') {
      return null;
    }

    return { rowId, propertyId };
  }

  // ─── Keys ───

  private readonly handleKeydown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || this.isEditing || !(event.target instanceof Node) || !this.root.contains(event.target)) {
      return;
    }
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
      return;
    }
    if (event.key === 'Escape' && this.rangeDrag?.dragging === true) {
      event.preventDefault();
      this.stopRangeDrag();

      return;
    }
    if (event.key === 'Escape' && this.fillDrag !== null) {
      event.preventDefault();
      this.handleFillCancel();

      return;
    }
    if (event.target instanceof HTMLButtonElement && (event.key === 'Enter' || event.key === ' ')) {
      return;
    }

    const selection = this.state.selection;

    if (event.key === 'Escape') {
      const held = this.escapeHold !== null && this.escapeHold === selection;

      this.escapeHold = null;
      if (held) {
        event.preventDefault();

        return;
      }
      this.escape(event);

      return;
    }
    const mod = isModKey(event);

    if (mod && event.key === '/' && selection !== null && !this.readOnly && this.callbacks.bulkEdit !== undefined) {
      event.preventDefault();
      this.callbacks.bulkEdit(this.selectedRowIds());

      return;
    }
    // notion-motion.md Round 13: Blok then selects every page block, and the cell ring goes.
    // Rows go too, so the bulk bar never shows beside the block selection.
    if (mod && event.key.toLowerCase() === 'a' && !event.shiftKey && !event.altKey && selection !== null) {
      this.state.selection = null;
      this.paint();

      return;
    }
    if (mod && selection?.kind === 'cell' && !this.readOnly && this.fillKey(event)) {
      return;
    }
    const command = { m: 'comment', p: 'moveTo' } as const;
    const key = event.key.toLowerCase();

    if (selection?.kind === 'rows' && selection.rowIds.length === 1 && mod && event.shiftKey && (key === 'm' || key === 'p')) {
      if (this.callbacks.rowCommand?.(selection.rowIds[0], command[key]) === true) event.preventDefault();

      return;
    }
    if (selection?.kind === 'rows' && mod && event.key.toLowerCase() === 'd' && !this.readOnly) {
      event.preventDefault();
      this.callbacks.duplicateRows(selection.rowIds);

      return;
    }
    if (selection?.kind !== 'cell') {
      if ((event.key === 'Backspace' || event.key === 'Delete') && selection?.kind === 'rows' && !this.readOnly) {
        event.preventDefault();
        this.callbacks.deleteRows(selection.rowIds, true);
      }

      return;
    }
    this.cellKey(event, selection);
  };

  /** notion-motion.md Round 63 §1: after a row drop focus is on body, and Escape still clears the rows. */
  private readonly handleBodyEscape = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.target !== document.body || event.defaultPrevented || isEscapeConsumed(event)) return;
    if (this.state.selection?.kind !== 'rows' || this.isEditing || this.state.busy) return;
    this.escape(event);
  };

  /**
   * Rows an arrow from a block picked (RULES C8) have focus on the page: Delete or Backspace trashes them.
   * Only that pick: every grid listens on document, and a checkbox pick left behind must not go.
   */
  private readonly handleBodyDelete = (event: KeyboardEvent): void => {
    if ((event.key !== 'Backspace' && event.key !== 'Delete') || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target !== document.body || event.defaultPrevented || !this.root.isConnected) return;
    const selection = this.state.selection;

    if (selection?.kind !== 'rows' || selection !== this.state.blockArrowPick) return;
    if (this.readOnly || this.isEditing || this.state.busy) return;
    event.preventDefault();
    this.callbacks.deleteRows(selection.rowIds, true);
  };

  /** notion-motion.md Round 56 §3: after a Tab left no cell selected, ArrowDown selects the edited row, then the next one. */
  private readonly handleBodyArrow = (event: KeyboardEvent): void => {
    const from = this.state.arrowRow;

    if (event.key !== 'ArrowDown' || event.target !== document.body || event.defaultPrevented || from === undefined || !this.root.isConnected) return;
    if (from.selection !== this.state.selection || this.isEditing || this.state.busy) {
      this.state.arrowRow = undefined;

      return;
    }
    const rows = this.rowIds();
    const index = rows.indexOf(from.rowId);

    if (index === -1) {
      this.state.arrowRow = undefined;

      return;
    }
    event.preventDefault();
    const rowId = from.selection === null ? from.rowId : rows[Math.min(index + 1, rows.length - 1)];

    this.selectRows([rowId]);
    this.state.arrowRow = { rowId, selection: this.state.selection };
  };

  private escape(event: KeyboardEvent): void {
    const selection = this.state.selection;

    if (selection === null) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (selection.kind === 'cell') {
      this.selectRows(this.selectedRowIds());

      return;
    }
    this.state.selection = null;
    this.paint();
    this.callbacks.rowsEscaped?.();
  }

  private cellKey(event: KeyboardEvent, selection: Extract<TableSelection, { kind: 'cell' }>): void {
    const arrows: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    const rtl = getComputedStyle(this.root).direction === 'rtl';
    const step = arrows[event.key];

    if (step !== undefined) {
      event.preventDefault();
      // notion-motion.md Round 72 §3: every Cmd arrow, with or without Shift, runs to the edge; offset() clamps.
      const reach = isModKey(event) ? Math.max(this.rowIds().length, this.columnIds().length) : 1;
      const dr = step[0] * reach;
      const dc = (rtl ? -step[1] : step[1]) * reach;

      if (event.shiftKey) {
        this.state.selection = { ...selection, focus: this.offset(selection.focus, dr, dc) };
      } else {
        const next = this.offset(selection.anchor, dr, dc);

        this.state.selection = { kind: 'cell', anchor: next, focus: next };
      }
      this.paint();
      const target = this.cellEl(this.state.selection.kind === 'cell' ? this.state.selection.focus : selection.anchor);
      const scroller = target?.closest<HTMLElement>('[data-blok-database-table-scroller]');

      // notion-motion.md Round 73 §1: a Cmd step across columns scrolls the whole way, with the browser's own smooth scroll.
      if (reach > 1 && dc !== 0 && scroller) {
        const end = Math.max(0, scroller.scrollWidth - scroller.clientWidth) * (rtl ? -1 : 1);

        scroller.scrollTo({ left: dc > 0 ? end : 0, behavior: prefersReducedMotion() ? 'instant' : 'smooth' });

        return;
      }
      this.reveal(target);

      return;
    }

    switch (event.key) {
      case 'Tab': {
        event.preventDefault();
        // notion-motion.md Round 29 §3: Shift+Tab on a selected cell does nothing.
        if (event.shiftKey) {
          return;
        }
        const next = this.offset(selection.anchor, 0, 1);

        this.state.selection = { kind: 'cell', anchor: next, focus: next };
        this.paint();
        this.reveal(this.cellEl(next));

        return;
      }
      case 'Enter':
        event.preventDefault();
        if (this.pressCellButton(event, selection)) {
          return;
        }
        this.reveal(this.cellEl(selection.anchor));
        this.openEditor(selection.anchor);

        return;
      case 'Backspace':
      case 'Delete':
        event.preventDefault();
        this.clearRange();

        return;
      // Notion keeps the selection put; unprevented, the page scrolls (findings K07).
      case 'Home':
      case 'End':
        event.preventDefault();

        return;
      default:
        break;
    }

    if (!isPrintableKey(event) || this.readOnly) {
      return;
    }
    const property = this.columns.find((p) => p.id === selection.anchor.propertyId);

    // Notion: Enter toggles a checkbox, Space does nothing (and must not scroll).
    if (property?.type === 'checkbox' && event.key !== ' ') {
      return;
    }
    event.preventDefault();
    if (property?.type !== 'checkbox') {
      this.reveal(this.cellEl(selection.anchor));
      this.openEditor(selection.anchor, event.key);
    }
  }

  /** Mod+Enter on one selected cell clicks its button, read-only too: OPEN only reads. */
  private pressCellButton(event: KeyboardEvent, selection: Extract<TableSelection, { kind: 'cell' }>): boolean {
    const single = selection.anchor.rowId === selection.focus.rowId && selection.anchor.propertyId === selection.focus.propertyId;

    if (!isModKey(event) || event.shiftKey || event.altKey || !single) {
      return false;
    }
    const button = this.cellEl(selection.anchor)?.querySelector<HTMLElement>(CELL_BUTTON) ?? null;

    button?.click();

    return button !== null;
  }

  private clearRange(): void {
    if (this.readOnly) {
      return;
    }
    const write = (): void => {
      for (const ref of this.rangeRefs()) {
        const property = this.columns.find((p) => p.id === ref.propertyId);

        const empty = property === undefined ? undefined : emptyValueOf(property);
        const current = this.rows.get(ref.rowId)?.properties[ref.propertyId];

        if (property !== undefined && empty !== undefined && JSON.stringify(current ?? empty) !== JSON.stringify(empty)) {
          this.commit(ref, empty);
        }
      }
    };

    // Backwards: a row on the page twice is found as its first element.
    this.batchRowEls = new Map([...this.root.querySelectorAll<HTMLElement>('[data-blok-database-table-row]')].reverse()
      .map((el) => [el.getAttribute('data-row-id') ?? '', el]));
    try {
      if (this.callbacks.batchCells === undefined) write();
      else this.callbacks.batchCells(write);
    } finally {
      this.batchRowEls = null;
    }
    this.paint();
    this.callbacks.editEnded();
  }
}
