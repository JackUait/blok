import type { I18n } from '../../../types/api';
import { isGridBusy } from './table-grid-busy';
import { Dom } from '../../components/dom';
import {
  IconCellBottomCenter20,
  IconCellBottomLeft20,
  IconCellBottomRight20,
  IconCellMiddleCenter20,
  IconCellMiddleLeft20,
  IconCellMiddleRight20,
  IconCellTopCenter20,
  IconCellTopLeft20,
  IconCellTopRight20,
  IconClearContents20, IconTableCellMenuDots20, IconPaintRoller20, IconMergeCells20, IconSplitCell20 } from '../../components/icons';
import { DATA_ATTR } from '../../components/constants/data-attributes';
import { isEscapeConsumed } from '../../components/utils/consumed-escape';
import { popoverOrSheet, PopoverItemType } from '../../components/utils/popover';
import type { PopoverDesktop } from '../../components/utils/popover';
import { twMerge } from '../../components/utils/tw';

import { isCaretAtEndOfInput, isCaretAtStartOfInput } from '../../components/utils/caret';
import { getElementDirection, logicalArrow } from '../../components/utils/direction';
import { hasCrossHostSelectionWithin } from '../../components/selection/cross-block-range';

import { CELL_ATTR, CELL_COL_ATTR, CELL_ROW_ATTR, ROW_ATTR, ownRows, rowCells } from './table-core';
import { CELL_BLOCKS_ATTR } from './table-cell-blocks';
import { createCellColorPicker } from './table-cell-color-picker';
import type { CellColorMode } from './table-cell-color-picker';
import { inlineAxis } from './table-direction';
import { stepCell, tabCell } from './table-cell-ladder';
import type { Ladder, LadderLevel } from './table-cell-ladder';
import type { InlineAxis } from './table-direction';
import type { CellPlacement, LegacyCellContent } from './types';
import { isCellWithBlocks } from './types';

import { PopoverEvent } from '@/types/utils/popover/popover-event';
import type { PopoverItemParams } from '@/types/utils/popover/popover-item';
import { menuWidthPx } from '../../components/utils/popover/menu-width';
import { isModKey } from '../../components/utils/mod-key';

const SELECTED_ATTR = 'data-blok-table-cell-selected';

const SELECTION_BORDER = '2px solid var(--blok-blue-line-accent)';

const PILL_ATTR = 'data-blok-table-selection-pill';
const PILL_WIDTH = 12;
const PILL_HEIGHT = 18;
/** Notion's idle pill: 6x12 with its 2px page-colored ring inside the box. */
const PILL_IDLE_WIDTH = 6;
const PILL_IDLE_HEIGHT = 12;
const PILL_IDLE_RING = 2;

const RANGE_HANDLE_ATTR = 'data-blok-table-range-handle';
/** Notion: a 15px hit circle centred on each corner of a range drags that corner. */
const RANGE_HANDLE_SIZE = 15;
type RangeCorner = 'top-start' | 'top-end' | 'bottom-start' | 'bottom-end';
const RANGE_CORNERS: RangeCorner[] = ['top-start', 'top-end', 'bottom-start', 'bottom-end'];

const createCellMenuDotsSvg = (): SVGElement => {
  const svg = Dom.make('div', null, { innerHTML: IconTableCellMenuDots20 }).firstElementChild as SVGElement;

  svg.setAttribute('width', '4');
  svg.setAttribute('height', '14');
  // Crop the rotated 20-unit icon without scaling its dots.
  svg.setAttribute('viewBox', '8 3 4 14');
  svg.setAttribute('fill', 'currentColor');
  svg.classList.add('opacity-0', 'transition-opacity', 'duration-150', 'text-white', 'pointer-events-none');

  for (const circle of svg.querySelectorAll('circle')) {
    circle.setAttribute('transform', 'rotate(90 10 10)');
  }

  return svg;
};

/** Menu order: row by row, as the spots sit in a cell. */
const PLACEMENT_ROWS: Array<{ placement: CellPlacement; key: string; icon: string }> = [
  { placement: 'top-left', key: 'tools.table.placementTopLeft', icon: IconCellTopLeft20 },
  { placement: 'top-center', key: 'tools.table.placementTopCenter', icon: IconCellTopCenter20 },
  { placement: 'top-right', key: 'tools.table.placementTopRight', icon: IconCellTopRight20 },
  { placement: 'middle-left', key: 'tools.table.placementMiddleLeft', icon: IconCellMiddleLeft20 },
  { placement: 'middle-center', key: 'tools.table.placementMiddleCenter', icon: IconCellMiddleCenter20 },
  { placement: 'middle-right', key: 'tools.table.placementMiddleRight', icon: IconCellMiddleRight20 },
  { placement: 'bottom-left', key: 'tools.table.placementBottomLeft', icon: IconCellBottomLeft20 },
  { placement: 'bottom-center', key: 'tools.table.placementBottomCenter', icon: IconCellBottomCenter20 },
  { placement: 'bottom-right', key: 'tools.table.placementBottomRight', icon: IconCellBottomRight20 },
];

/** Saved left/right mean the grid's start/end, so an RTL table shows them on the other side. */
const mirrorPlacement = (placement: CellPlacement): CellPlacement => {
  if (placement.endsWith('-left')) {
    return placement.replace('-left', '-right') as CellPlacement;
  }

  if (placement.endsWith('-right')) {
    return placement.replace('-right', '-left') as CellPlacement;
  }

  return placement;
};

const PILL_CLASSES = [
  'absolute',
  'z-3',
  'rounded-(--blok-radius-control-sm)',
  'select-none',
  'transition-[opacity,background-color,width,height]',
  'duration-150',
  'flex',
  'items-center',
  'justify-center',
  'overflow-hidden',
  'cursor-pointer',
  'bg-blue-500',
  'border-solid',
  'bg-clip-padding',
];

export interface SelectionRange {
  minRow: number;
  maxRow: number;
  minCol: number;
  maxCol: number;
}

const rangeCellIds = (content: LegacyCellContent[][], range: SelectionRange): string[][][] | null => {
  const rows = content.slice(range.minRow, range.maxRow + 1);

  if (range.minRow < 0 || range.minCol < 0 || rows.length !== range.maxRow - range.minRow + 1) {
    return null;
  }

  const ids = rows.map(row => row.slice(range.minCol, range.maxCol + 1).map(cell => (isCellWithBlocks(cell) ? cell.blocks : [])));

  return ids.every(row => row.length === range.maxCol - range.minCol + 1) ? ids : null;
};

const findBlock = (grid: string[][][], blockId: string): [number, number] | null => {
  for (const [r, row] of grid.entries()) {
    const c = row.findIndex(ids => ids.includes(blockId));

    if (c >= 0) {
      return [r, c];
    }
  }

  return null;
};

const anchorShift = (
  anchorId: string,
  boxed: string[][][],
  range: SelectionRange,
  after: LegacyCellContent[][]
): [number, number] | null => {
  const from = findBlock(boxed, anchorId);
  const to = findBlock(after.map(row => row.map(cell => (isCellWithBlocks(cell) ? cell.blocks : []))), anchorId);

  if (from === null || to === null) {
    return null;
  }

  return [to[0] - range.minRow - from[0], to[1] - range.minCol - from[1]];
};

/** The row and column id of every cell in the box, or null when one lacks them. */
const rangeCellKeys = (content: LegacyCellContent[][], range: SelectionRange): string[][] | null => {
  const rows = content.slice(range.minRow, range.maxRow + 1);
  const width = range.maxCol - range.minCol + 1;

  if (range.minRow < 0 || range.minCol < 0 || rows.length !== range.maxRow - range.minRow + 1) {
    return null;
  }

  const keys = rows.map(row => row.slice(range.minCol, range.maxCol + 1).map(cell =>
    (isCellWithBlocks(cell) && cell.rowId !== undefined && cell.id !== undefined ? `${cell.rowId}:${cell.id}` : null)));

  return keys.every(row => row.length === width && row.every(key => key !== null)) ? keys as string[][] : null;
};

/**
 * Follow the box by its cells' row and column ids. Undo and redo give cells
 * other blocks, so block ids alone would lose the box. Undefined when the
 * cells carry no ids; then the caller follows blocks instead.
 */
const remapByCellIds = (
  range: SelectionRange,
  before: LegacyCellContent[][],
  after: LegacyCellContent[][]
): SelectionRange | null | undefined => {
  const keys = rangeCellKeys(before, range);

  if (keys === null) {
    return undefined;
  }

  const anchor = keys[0][0];
  const minRow = after.findIndex(row => row.some(cell => isCellWithBlocks(cell) && `${cell.rowId}:${cell.id}` === anchor));
  const minCol = minRow < 0 ? -1 : after[minRow].findIndex(cell => isCellWithBlocks(cell) && `${cell.rowId}:${cell.id}` === anchor);

  if (minRow < 0 || minCol < 0) {
    return null;
  }

  const moved = {
    minRow,
    maxRow: minRow + range.maxRow - range.minRow,
    minCol,
    maxCol: minCol + range.maxCol - range.minCol,
  };

  return JSON.stringify(rangeCellKeys(after, moved)) === JSON.stringify(keys) ? moved : null;
};

/**
 * Find where a box sits after the table data was replaced: shift it to
 * follow its cells' blocks. Null when those cells are not all there, in the
 * same layout, any more; then a Delete would clear cells the user never boxed.
 */
export const remapSelectionRange = (
  range: SelectionRange,
  before: LegacyCellContent[][],
  after: LegacyCellContent[][]
): SelectionRange | null => {
  const byIds = remapByCellIds(range, before, after);

  if (byIds !== undefined) {
    return byIds;
  }

  const boxed = rangeCellIds(before, range);

  if (boxed === null) {
    return null;
  }

  const anchorId = boxed.flat(2)[0];
  const shift = anchorId === undefined ? [0, 0] : anchorShift(anchorId, boxed, range, after);

  if (shift === null) {
    return null;
  }

  const [rowShift, colShift] = shift;
  const moved = {
    minRow: range.minRow + rowShift,
    maxRow: range.maxRow + rowShift,
    minCol: range.minCol + colShift,
    maxCol: range.maxCol + colShift,
  };

  return JSON.stringify(rangeCellIds(after, moved)) === JSON.stringify(boxed) ? moved : null;
};

export interface CellCoord {
  row: number;
  col: number;
}

/**
 * Inline marks that can be toggled across a whole cell rectangle at once
 * (Notion: "Format multiple cells at once"). Mirrors the shortcut-driven
 * inline tools — link/equation/marker open menus and are excluded.
 */
export type CellMark = 'bold' | 'italic' | 'underline' | 'strikethrough' | 'code';

/** Direction of a fill operation (Cmd/Ctrl+R = right, Cmd/Ctrl+D = down). */
export type FillDirection = 'right' | 'down';

type ArrowDirection = 'left' | 'right' | 'up' | 'down';

const VERTICAL_ARROWS: Record<string, ArrowDirection> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
};

/**
 * Resolve the plain (unmodified except Shift) arrow direction of a keydown.
 * Cmd/Ctrl/Alt+Shift+Arrow are native or block-movement gestures and are left alone.
 * 'left'/'right' are column order, so they follow the grid: in an RTL grid
 * ArrowLeft steps to the next column.
 */
const resolveArrowDirection = (e: KeyboardEvent, grid: Element): ArrowDirection | null => {
  if (!e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) {
    return null;
  }

  const inline = logicalArrow(e.key, getElementDirection(grid));

  if (inline !== null) {
    return inline === 'forward' ? 'right' : 'left';
  }

  return VERTICAL_ARROWS[e.key] ?? null;
};

/**
 * Map a Cmd/Ctrl(+Shift) keydown onto the inline mark it toggles.
 * Keys mirror the inline tools' own `static shortcut` declarations.
 */
const resolveMarkShortcut = (e: KeyboardEvent): CellMark | null => {
  if (!isModKey(e) || e.altKey) {
    return null;
  }

  const key = e.key.toLowerCase();

  if (e.shiftKey) {
    return key === 's' ? 'strikethrough' : null;
  }

  switch (key) {
    case 'b':
      return 'bold';
    case 'i':
      return 'italic';
    case 'u':
      return 'underline';
    case 'e':
      return 'code';
    default:
      return null;
  }
};

/**
 * Map a Cmd/Ctrl keydown onto a fill direction.
 *
 * NOTE: Cmd/Ctrl+D is also the editor-wide "duplicate block" shortcut
 * (see src/components/modules/blockManager/shortcuts.ts). It is only shadowed
 * here while a MULTI-cell rectangle is selected — a state in which duplicating
 * the caret's cell-child block is meaningless. Single-cell selections and
 * plain carets keep the global binding.
 */
const resolveFillShortcut = (e: KeyboardEvent): FillDirection | null => {
  if (!isModKey(e) || e.altKey || e.shiftKey) {
    return null;
  }

  const key = e.key.toLowerCase();

  if (key === 'r') {
    return 'right';
  }

  return key === 'd' ? 'down' : null;
};

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

/**
 * Whether a grip drag, a column resize or a running cross-cell drag owns the grid.
 */
const isOtherInteractionActive = (grid: HTMLElement): boolean => {
  return isGridBusy(grid) || grid.hasAttribute(DATA_ATTR.gestureOwner);
};

/**
 * Handles rectangular cell selection via click-and-drag.
 * Selection starts when a pointer drag crosses from one cell into another.
 * Selected cells are highlighted with a blue outer border around the selection rectangle
 * using an absolutely-positioned overlay div.
 */
interface CellSelectionOptions {
  grid: HTMLElement;
  rectangleSelection?: { cancelActiveSelection: () => void };
  /**
   * `isMultiCell` is true only for a real range. A single-cell caret box exists
   * whenever the caret is anywhere in the table, so consumers that suppress
   * pointer gestures must gate on the range, not on mere selection existence.
   */
  onSelectionActiveChange?: (hasSelection: boolean, isMultiCell: boolean) => void;
  onSelectionRangeChange?: (range: SelectionRange) => void;
  /** `keepRange`: the range stays selected and no cell gets the caret (a Delete, Notion U162). */
  onClearContent?: (cells: HTMLElement[], options?: { keepRange: true }) => void;
  onCopy?: (cells: HTMLElement[], clipboardData: DataTransfer) => void;
  onCut?: (cells: HTMLElement[], clipboardData: DataTransfer) => void;
  onColorChange?: (cells: HTMLElement[], color: string | null, mode: CellColorMode) => void;
  onPlacementChange?: (cells: HTMLElement[], placement: CellPlacement) => void;
  getCellPlacement?: (row: number, col: number) => CellPlacement | undefined;
  /** Current background color of the cell at (row, col), or undefined if none. */
  getCellColor?: (row: number, col: number) => string | undefined;
  /** Current text color of the cell at (row, col), or undefined if none. */
  getCellTextColor?: (row: number, col: number) => string | undefined;
  onPointerDragActiveChange?: (active: boolean) => void;
  isPopoverOpen?: () => boolean;
  /** Called to check if the current selection range can be merged. */
  canMergeCells?: (range: SelectionRange) => boolean;
  /** Called when user requests to merge the selected cells. */
  onMergeCells?: (range: SelectionRange) => void;
  /** Called to check if the cell at (row, col) is a merge origin that can be split. */
  isMergedCell?: (row: number, col: number) => boolean;
  /** Called when user requests to unmerge every merged cell in the range. */
  onSplitCell?: (range: SelectionRange) => void;
  /** Returns the colspan and rowspan of the cell at (row, col). Used to expand the selection rect to full merged-cell spans. */
  getCellSpan?: (row: number, col: number) => { colspan: number; rowspan: number };
  /** Returns the origin of the merge covering (row, col), or null when the cell is not merged. Used to expand the rect UP/LEFT onto merge origins. */
  getMergeOrigin?: (row: number, col: number) => [number, number] | null;
  /** False = no cell of the table is merged, so a rect needs no look at each cell in it. */
  hasMerges?: () => boolean;
  /** Escape on a selected row selects the table as a block (RULES C6). */
  onSelectTable?: () => void;
  /** Backspace on selected rows deletes them, as one undo step (RULES C6). */
  onDeleteRows?: (minRow: number, maxRow: number) => void;
  /** Enter or a typed key on a selected cell puts the caret at the end of the cell (RULES C6). */
  onCaretToCellEnd?: (cell: HTMLElement) => void;
  /** Toggle an inline mark across every block of every selected cell, as one undo step. */
  onFormatCells?: (cells: HTMLElement[], mark: CellMark) => void;
  /** Fill the leftmost column right / the top row down across the selected rectangle, as one undo step. */
  onFillCells?: (cells: HTMLElement[], range: SelectionRange, direction: FillDirection) => void;
  i18n: I18n;
}

export class TableCellSelection {
  private grid: HTMLElement;
  private rectangleSelection?: { cancelActiveSelection: () => void };
  private onSelectionActiveChange: ((hasSelection: boolean, isMultiCell: boolean) => void) | undefined;
  private onClearContent: ((cells: HTMLElement[], options?: { keepRange: true }) => void) | undefined;
  private i18n: I18n;
  private anchorCell: CellCoord | null = null;
  private extentCell: CellCoord | null = null;
  /** The cell a pointer range was dragged from. It outlives the drag, until the range clears. */
  private rangeStart: CellCoord | null = null;
  private isSelecting = false;
  /** The text selection in the grid when the press began, if any. */
  private pressSelection: Range | null = null;
  /** Read once per pointer drag: past which side the pointer reaches the last column. */
  private dragAxis: InlineAxis = inlineAxis('ltr');
  private hasSelection = false;
  private selectedCells: HTMLElement[] = [];
  private overlay: HTMLElement | null = null;
  private pill: HTMLElement | null = null;
  /** The current selection shows no pill. Reset by the next selection. */
  private pillLeftOut = false;
  private pillPopover: PopoverDesktop | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private observedCells = new Set<HTMLElement>();
  private lassoOverlay: HTMLElement | null = null;

  private onCopy: ((cells: HTMLElement[], clipboardData: DataTransfer) => void) | undefined;
  private onCut: ((cells: HTMLElement[], clipboardData: DataTransfer) => void) | undefined;
  private onColorChange: ((cells: HTMLElement[], color: string | null, mode: CellColorMode) => void) | undefined;
  private onPlacementChange: ((cells: HTMLElement[], placement: CellPlacement) => void) | undefined;
  private getCellPlacement: ((row: number, col: number) => CellPlacement | undefined) | undefined;
  private getCellColor: ((row: number, col: number) => string | undefined) | undefined;
  private getCellTextColor: ((row: number, col: number) => string | undefined) | undefined;
  private onSelectionRangeChange: ((range: SelectionRange) => void) | undefined;
  private onPointerDragActiveChange: ((active: boolean) => void) | undefined;
  private isPopoverOpen: (() => boolean) | undefined;
  private canMergeCells: ((range: SelectionRange) => boolean) | undefined;
  private onMergeCells: ((range: SelectionRange) => void) | undefined;
  private isMergedCell: ((row: number, col: number) => boolean) | undefined;
  private onSplitCell: ((range: SelectionRange) => void) | undefined;
  private getCellSpan: ((row: number, col: number) => { colspan: number; rowspan: number }) | undefined;
  private getMergeOrigin: ((row: number, col: number) => [number, number] | null) | undefined;
  private hasMerges: () => boolean;
  private onFormatCells: ((cells: HTMLElement[], mark: CellMark) => void) | undefined;
  private onSelectTable: (() => void) | undefined;
  private onDeleteRows: ((minRow: number, maxRow: number) => void) | undefined;
  private onCaretToCellEnd: ((cell: HTMLElement) => void) | undefined;
  /** The Escape ladder's rung, while cells or rows are selected with no caret (RULES C6). */
  private ladder: Ladder | null = null;
  private onFillCells: ((cells: HTMLElement[], range: SelectionRange, direction: FillDirection) => void) | undefined;
  private lastPaintedRange: SelectionRange | null = null;
  private focusBeforeMenu: HTMLElement | null = null;
  private isReturningFocus = false;

  /**
   * Anchor/extent of a KEYBOARD-driven rectangle. Kept separate from
   * anchorCell/extentCell (which are pointer-drag scratch state, nulled on
   * pointerup) so Shift+Arrow can keep extending from a stable origin.
   */
  private keyboardAnchor: CellCoord | null = null;
  private keyboardExtent: CellCoord | null = null;

  private boundPointerDown: (e: PointerEvent) => void;
  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerUp: () => void;
  private boundPointerCancel: () => void;
  private boundClearSelection: (e: PointerEvent) => void;
  private boundCancelRectangle: (e: MouseEvent) => void;
  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyDownCapture: (e: KeyboardEvent) => void;
  private boundLadderKeyDown: (e: KeyboardEvent) => void;
  private boundCopyHandler: (e: ClipboardEvent) => void;
  private boundCutHandler: (e: ClipboardEvent) => void;
  private boundPreventDragStart: (e: Event) => void;
  private boundFocusIn: (e: FocusEvent) => void;

  constructor(options: CellSelectionOptions) {
    this.grid = options.grid;
    this.rectangleSelection = options.rectangleSelection;
    this.onSelectionActiveChange = options.onSelectionActiveChange;
    this.onClearContent = options.onClearContent;
    this.onCopy = options.onCopy;
    this.onCut = options.onCut;
    this.onColorChange = options.onColorChange;
    this.onPlacementChange = options.onPlacementChange;
    this.getCellPlacement = options.getCellPlacement;
    this.getCellColor = options.getCellColor;
    this.getCellTextColor = options.getCellTextColor;
    this.onSelectionRangeChange = options.onSelectionRangeChange;
    this.onPointerDragActiveChange = options.onPointerDragActiveChange;
    this.isPopoverOpen = options.isPopoverOpen;
    this.canMergeCells = options.canMergeCells;
    this.onMergeCells = options.onMergeCells;
    this.isMergedCell = options.isMergedCell;
    this.onSplitCell = options.onSplitCell;
    this.getCellSpan = options.getCellSpan;
    this.getMergeOrigin = options.getMergeOrigin;
    this.hasMerges = options.hasMerges ?? ((): boolean => true);
    this.onFormatCells = options.onFormatCells;
    this.onSelectTable = options.onSelectTable;
    this.onDeleteRows = options.onDeleteRows;
    this.onCaretToCellEnd = options.onCaretToCellEnd;
    this.onFillCells = options.onFillCells;
    this.i18n = options.i18n;
    this.grid.style.position = 'relative';

    this.boundPointerDown = this.handlePointerDown.bind(this);
    this.boundPointerMove = this.handlePointerMove.bind(this);
    this.boundPointerUp = this.handlePointerUp.bind(this);
    this.boundPointerCancel = this.handlePointerCancel.bind(this);
    this.boundClearSelection = this.handleClearSelection.bind(this);
    this.boundCancelRectangle = this.handleCancelRectangle.bind(this);
    this.boundKeyDown = this.handleKeyDown.bind(this);
    this.boundKeyDownCapture = this.handleKeyDownCapture.bind(this);
    this.boundLadderKeyDown = this.handleLadderKeyDown.bind(this);
    this.boundCopyHandler = this.handleCopy.bind(this);
    this.boundCutHandler = this.handleCut.bind(this);
    this.boundPreventDragStart = this.handleDragStart.bind(this);
    this.boundFocusIn = this.handleFocusIn.bind(this);

    this.grid.addEventListener('pointerdown', this.boundPointerDown);
    this.grid.addEventListener('dragstart', this.boundPreventDragStart);
    /**
     * The box belongs to the cell that HOLDS THE CARET. Painting it only from
     * pointerup made it pointer-only state: Tab, Shift+Tab and the arrow keys
     * moved the caret to another cell and left the box behind on the last cell
     * a pointer had touched, and tabbing OUT of the last cell left the table
     * looking focused with the caret two blocks away. Focus is the one signal
     * every caret path shares — pointer, keyboard, and programmatic moves alike.
     *
     * On `document`, not the grid: a grid-scoped listener can see the caret
     * arrive but never see it leave.
     */
    document.addEventListener('focusin', this.boundFocusIn);
    /**
     * Capture phase: the core's cross-block selection, the inline-tool shortcut
     * manager and the block-duplication shortcut all listen on `document` in the
     * BUBBLE phase and were registered earlier. Only a capture-phase listener can
     * claim a key before them (and stopPropagation() then keeps it from them).
     */
    document.addEventListener('keydown', this.boundKeyDownCapture, true);
    document.addEventListener('keydown', this.boundKeyDown);
    /**
     * A rung has no caret, so its keys target <body>. The editor's own document
     * capture listener reads a body Enter as "add a block" and an arrow as
     * "select a block", so the ladder claims its keys on window, before it.
     */
    window.addEventListener('keydown', this.boundLadderKeyDown, true);
    document.addEventListener('copy', this.boundCopyHandler);
    document.addEventListener('cut', this.boundCutHandler);
  }

  /** The cell menu is open or a range is being dragged. */
  public get isInUse(): boolean {
    return this.pillPopover !== null || this.anchorCell !== null;
  }

  public destroy(): void {
    this.destroyPillPopover();
    this.disconnectResizeObserver();
    this.clearSelection();
    // Ensure Yjs sync suppression and the range drag are cleaned up if destroyed mid-drag.
    if (this.anchorCell) {
      this.onPointerDragActiveChange?.(false);
      this.setRangeDrag(false);
    }
    this.grid.removeEventListener('pointerdown', this.boundPointerDown);
    this.grid.removeEventListener('dragstart', this.boundPreventDragStart);
    document.removeEventListener('focusin', this.boundFocusIn);
    document.removeEventListener('pointermove', this.boundPointerMove);
    document.removeEventListener('pointerup', this.boundPointerUp);
    document.removeEventListener('pointercancel', this.boundPointerCancel);
    window.removeEventListener('contextmenu', this.boundPointerCancel, true);
    window.removeEventListener('blur', this.boundPointerCancel);
    document.removeEventListener('pointerdown', this.boundClearSelection);
    document.removeEventListener('mousemove', this.boundCancelRectangle, true);
    document.removeEventListener('keydown', this.boundKeyDownCapture, true);
    document.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keydown', this.boundLadderKeyDown, true);
    document.removeEventListener('copy', this.boundCopyHandler);
    document.removeEventListener('cut', this.boundCutHandler);
  }

  /**
   * Programmatically select an entire row.
   * `pill: false` leaves out the cell menu pill: Notion's row selected by a drop has none.
   */
  public selectRow(rowIndex: number, options: { pill?: boolean } = {}): void {
    const colCount = this.getLogicalColumnCount();

    if (colCount === 0) {
      return;
    }

    this.showProgrammaticSelection(rowIndex, 0, rowIndex, colCount - 1, options.pill !== false);
  }

  /**
   * Programmatically select an entire column. `pill` as in {@link selectRow}.
   */
  public selectColumn(colIndex: number, options: { pill?: boolean } = {}): void {
    const rows = this.ownRows();
    const rowCount = rows.length;

    if (rowCount === 0) {
      return;
    }

    this.showProgrammaticSelection(0, colIndex, rowCount - 1, colIndex, options.pill !== false);
  }

  /**
   * Clear any active programmatic or drag selection.
   */
  public clearActiveSelection(): void {
    this.clearSelection();
  }

  /**
   * Re-fit the overlay after the layout moved under it (a direction flip).
   */
  public reposition(): void {
    this.repositionOverlay();
    this.overlay?.querySelectorAll<HTMLElement>(`[${RANGE_HANDLE_ATTR}]`).forEach(handle => {
      this.syncRangeHandleCursor(handle, handle.getAttribute(RANGE_HANDLE_ATTR) as RangeCorner);
    });
  }

  /**
   * Return the currently painted selection range, or null if nothing is selected.
   */
  public getSelectedRange(): SelectionRange | null {
    return this.hasSelection ? this.lastPaintedRange : null;
  }

  /**
   * The cell a pointer range was dragged from, while that range lasts.
   */
  public getRangeStart(): CellCoord | null {
    return this.rangeStart === null ? null : { ...this.rangeStart };
  }

  /**
   * Programmatically restore a selection range (e.g. after a DOM rebuild).
   */
  public selectRange(range: SelectionRange): void {
    this.showProgrammaticSelection(range.minRow, range.minCol, range.maxRow, range.maxCol);
  }

  /**
   * Escape from a caret in a cell selects that cell and drops the caret: the
   * first rung of the ladder (RULES C6).
   * @returns false when the caret is not in this grid
   */
  public escapeFromCaret(): boolean {
    const caret = this.resolveCaretCell();

    if (caret === null) {
      return false;
    }

    const cell = this.ownCellOf(caret.input);

    // The caret's box is already this cell: keep it, a repaint restyles the grips for nothing.
    if (this.hasSelection && this.selectedCells.length === 1 && this.selectedCells[0] === cell) {
      this.keyboardAnchor = caret.coord;
      this.keyboardExtent = caret.coord;
      this.ladder = { level: 'cell', anchor: caret.coord, extent: caret.coord };
    } else {
      this.setLadder('cell', caret.coord, caret.coord);
    }
    this.dropCaret();

    return true;
  }

  /**
   * Select rows as the ladder's second rung.
   * @param minRow - first row
   * @param maxRow - last row, inclusive
   */
  public selectLadderRows(minRow: number, maxRow: number = minRow): void {
    this.setLadder('row', { row: minRow, col: 0 }, { row: maxRow, col: 0 });
  }

  /**
   * Prevent native drag-and-drop while a cell selection drag is in progress.
   * Without this, the browser can fire dragstart on contenteditable cells
   * during a pointer drag, which suppresses pointermove events and breaks
   * the cell selection.
   */
  private handleDragStart(e: Event): void {
    if (!this.anchorCell) {
      return;
    }

    /**
     * A held press on selected text starts a text drag, as outside tables. The
     * press is not a cell gesture any more, so end it now: its drag flag would
     * drop the moved text's Yjs writes. Only a selection that stood at the
     * press counts: Chrome also starts a drag when the text this same gesture
     * selected (lines of one cell) covers the press point.
     */
    if (!this.isSelecting && this.isSameAsPressSelection()) {
      this.handlePointerCancel();

      return;
    }

    e.preventDefault();
  }

  private selectedTextInGrid(): Range | null {
    const text = window.getSelection();

    if (text === null || text.isCollapsed || text.rangeCount === 0 || !this.grid.contains(text.anchorNode)) {
      return null;
    }

    return text.getRangeAt(0).cloneRange();
  }

  private isSameAsPressSelection(): boolean {
    const now = this.selectedTextInGrid();
    const then = this.pressSelection;

    return now !== null && then !== null &&
      now.startContainer === then.startContainer && now.startOffset === then.startOffset &&
      now.endContainer === then.endContainer && now.endOffset === then.endOffset;
  }

  private handlePointerDown(e: PointerEvent): void {
    // Don't interfere with grip drags, resize, or add-button drags
    if (isOtherInteractionActive(this.grid)) {
      return;
    }

    // Only respond to primary button. A press a block in the cell claimed (a
    // media resize handle) is its gesture: the drag flag below would drop
    // the block's commit, which lands before our document pointerup.
    if (e.button !== 0 || e.defaultPrevented) {
      return;
    }

    // Don't start selection from grip elements
    const target = e.target as HTMLElement;

    if (target.closest('[data-blok-table-grip]') || target.closest('[data-blok-table-resize]') || target.closest(`[${PILL_ATTR}]`)) {
      return;
    }

    const cell = this.resolveCellCoord(target);

    if (!cell) {
      return;
    }

    // If clicking the same single-cell that's already selected, keep the
    // selection instead of clearing and re-creating it (avoids border flash).
    const clickedSameCell = this.hasSelection
      && this.lastPaintedRange !== null
      && this.lastPaintedRange.minRow === cell.row
      && this.lastPaintedRange.maxRow === cell.row
      && this.lastPaintedRange.minCol === cell.col
      && this.lastPaintedRange.maxCol === cell.col;

    if (clickedSameCell) {
      // Remove the document clear handler so it doesn't fire for this click
      document.removeEventListener('pointerdown', this.boundClearSelection);
    } else if (this.hasSelection) {
      this.clearSelection();
    }

    this.anchorCell = cell;
    this.pressSelection = this.selectedTextInGrid();

    if (!clickedSameCell) {
      /**
       * Draw the box on the pressed cell now, without making it a selection
       * yet — pointerup still decides that. Leaving the table with no box while
       * the button is held reads as a blink.
       */
      this.extentCell = cell;
      this.paintSelection();
      // The old box's document clear handler runs after this one and would
      // wipe the box just drawn. That box is already cleared above.
      document.removeEventListener('pointerdown', this.boundClearSelection);
    }

    this.isSelecting = false;
    this.dragAxis = inlineAxis(getElementDirection(this.grid));

    // Suppress DOM-mutation-triggered Yjs syncs for the duration of this pointer drag.
    // The browser can mutate contenteditable DOM across cell boundaries during a drag,
    // and writing that corrupted state to Yjs would break undo.
    this.onPointerDragActiveChange?.(true);

    // Listen to mousemove in capture phase to cancel RectangleSelection before it runs
    document.addEventListener('mousemove', this.boundCancelRectangle, true);
    document.addEventListener('pointermove', this.boundPointerMove);
    document.addEventListener('pointerup', this.boundPointerUp);
    // pointercancel fires when the browser interrupts the pointer sequence (e.g. touch scroll).
    document.addEventListener('pointercancel', this.boundPointerCancel);
    // No pointerup comes after these, and the drag flag above would block every Yjs write.
    // Ctrl+click on macOS is a main-button press that opens a context menu.
    window.addEventListener('contextmenu', this.boundPointerCancel, true);
    window.addEventListener('blur', this.boundPointerCancel);
  }

  private handlePointerMove(e: PointerEvent): void {
    if (!this.anchorCell) {
      return;
    }

    const target = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;

    if (!target) {
      return;
    }

    const cell = this.resolveCellCoord(target);

    if (!cell) {
      // Pointer left the grid — clamp to edge
      this.clampExtentToEdge(e);

      return;
    }

    // Still in the same cell as anchor — don't start selection yet
    if (!this.isSelecting && cell.row === this.anchorCell.row && cell.col === this.anchorCell.col) {
      return;
    }

    // Crossed into a different cell — start selection
    if (!this.isSelecting) {
      this.isSelecting = true;
      this.rangeStart = { ...this.anchorCell };
      // Crossing a cell boundary is multi-cell by definition.
      this.onSelectionActiveChange?.(true, true);

      // Prevent native text selection from extending across cell boundaries.
      // handlePointerUp ends it.
      this.setRangeDrag(true);

      // Clear any native text selection that may have formed within the anchor cell.
      window.getSelection()?.removeAllRanges();
    }

    // Update extent and repaint
    if (!this.extentCell || this.extentCell.row !== cell.row || this.extentCell.col !== cell.col) {
      this.extentCell = cell;
      this.paintSelection();
    }
  }

  /**
   * A drag that spans cells is a range, not text: Blok's cross-block selection
   * stands down even once the pointer leaves the table, and the drag start
   * clears the native one, which then does not grow over other cells. No
   * `user-select` on the grid: Blink inherits it, so it restyles every cell.
   */
  private setRangeDrag(on: boolean): void {
    this.grid.toggleAttribute(DATA_ATTR.gestureOwner, on);
  }

  private handleCancelRectangle(_e: MouseEvent): void {
    // Cancel RectangleSelection in capture phase, before it processes the event
    if (!this.rectangleSelection) {
      return;
    }

    this.rectangleSelection.cancelActiveSelection();

    // Also directly hide the overlay since cancelActiveSelection() doesn't work when called repeatedly
    // Looked up once: every mouse move comes here, and a miss walks the whole page.
    if (this.lassoOverlay?.isConnected !== true) {
      this.lassoOverlay = document.querySelector<HTMLElement>('[data-blok-overlay-rectangle]');
    }

    if (this.lassoOverlay !== null && this.lassoOverlay.style.display !== 'none') {
      this.lassoOverlay.style.display = 'none';
    }
  }

  private handlePointerUp(): void {
    document.removeEventListener('mousemove', this.boundCancelRectangle, true);
    document.removeEventListener('pointermove', this.boundPointerMove);
    document.removeEventListener('pointerup', this.boundPointerUp);
    document.removeEventListener('pointercancel', this.boundPointerCancel);
    window.removeEventListener('contextmenu', this.boundPointerCancel, true);
    window.removeEventListener('blur', this.boundPointerCancel);

    // Re-enable Yjs sync suppression that was set in handlePointerDown.
    this.onPointerDragActiveChange?.(false);

    if (this.isSelecting) {
      // End the range drag that handlePointerMove began when crossing cells.
      this.setRangeDrag(false);
      this.hasSelection = true;

      if (this.lastPaintedRange) {
        this.onSelectionRangeChange?.(this.lastPaintedRange);
      }

      // Listen for next pointerdown anywhere to clear selection.
      // Register synchronously — pointerdown for the drag already fired
      // before this pointerup, so there is no risk of the current
      // interaction's pointerdown triggering the clear handler.
      document.addEventListener('pointerdown', this.boundClearSelection);
    } else if (this.anchorCell) {
      // A whole-cell rectangle must not coexist with a selection the user made
      // INSIDE the cell (a drag across several lines of one cell) — that inner
      // selection is the meaningful one, the rectangle would be misleading.
      // Both shapes count: the block-level one, and the cross-line TEXT range
      // that the same gesture produces now.
      const hasInnerSelection = this.grid.querySelector(`[${DATA_ATTR.selected}="true"]`) !== null ||
        hasCrossHostSelectionWithin(this.grid);

      if (this.hasSelection && hasInnerSelection) {
        this.clearSelection();
      } else if (this.hasSelection) {
        // Already selected (same single cell) — just re-register clear handler
        document.addEventListener('pointerdown', this.boundClearSelection);
      } else if (!hasInnerSelection) {
        // Single click without drag — select the clicked cell
        this.showProgrammaticSelection(
          this.anchorCell.row,
          this.anchorCell.col,
          this.anchorCell.row,
          this.anchorCell.col,
        );
      } else {
        // Drop the box pointerdown drew; the inner selection wins.
        this.restoreModifiedCells();
        this.lastPaintedRange = null;
      }
    }

    this.isSelecting = false;
    this.anchorCell = null;
    this.extentCell = null;
    this.pressSelection = null;
  }

  /**
   * A cancelled press (a touch scroll) selects nothing: it drops the box the
   * press or drag drew. Pressing the already-selected cell keeps it.
   */
  private handlePointerCancel(): void {
    const wasSelecting = this.isSelecting;
    const keepsSelection = this.hasSelection && !wasSelecting;

    this.isSelecting = false;
    this.anchorCell = null;
    this.extentCell = null;
    this.setRangeDrag(false);
    // With no anchor and no drag, this only removes listeners and ends the drag flag.
    this.handlePointerUp();

    if (keepsSelection) {
      document.addEventListener('pointerdown', this.boundClearSelection);

      return;
    }
    // A drag already reported itself as active; clearSelection reports the end only for a selection.
    this.hasSelection = this.hasSelection || wasSelecting;
    this.clearSelection();
  }

  /**
   * The box belongs to the cell that HOLDS THE CARET — so it follows focus into
   * a cell, and it goes away when focus leaves the table entirely.
   *
   * Deliberately inert while a pointer drag or a Shift+Arrow extension owns the
   * selection: those paint a MULTI-cell rectangle whose caret sits in one of its
   * cells, and collapsing to that one cell would destroy the rectangle the user
   * is building. The pointer paths paint from pointerup and clear from a
   * document pointerdown; this handler is what makes the KEYBOARD and
   * programmatic caret moves behave the same way.
   */
  private handleFocusIn(e: FocusEvent): void {
    // A rung has no caret, so a caret back in the grid (a click into the cell) ends the ladder.
    if (this.ladder !== null && e.target instanceof Node && this.grid.contains(e.target)) {
      this.endLadder();
    }

    if (this.isReturningFocus || this.isSelecting || this.anchorCell !== null || this.keyboardAnchor !== null) {
      return;
    }

    const target = e.target;

    if (!(target instanceof HTMLElement)) {
      return;
    }

    const cell = this.grid.contains(target)
      ? target.closest<HTMLElement>(`[${CELL_ATTR}]`)
      : null;

    if (cell !== null) {
      this.boxSingleCell(cell);

      return;
    }

    if (this.keepsBoxWhileFocused(target)) {
      return;
    }

    /**
     * The caret left the table (Tab out of the last cell, arrow key past an
     * edge, a click on another block). Nothing in the grid holds it, so nothing
     * in the grid may look focused.
     */
    if (this.hasSelection) {
      this.clearSelection();
    }
  }

  /**
   * The table's own chrome (grips, add buttons, resize handles, the pill) and
   * the popovers it opens all take focus while the selection they act on must
   * survive — a row grip paints a row and then hands focus to its menu.
   */
  private keepsBoxWhileFocused(target: HTMLElement): boolean {
    const tableHolder = this.grid.closest('[data-blok-id]');

    return (tableHolder !== null && tableHolder.contains(target)) ||
      target.closest(`[${PILL_ATTR}]`) !== null ||
      target.closest('[data-blok-popover-opened]') !== null;
  }

  private boxSingleCell(cell: HTMLElement): void {
    /**
     * Already the only boxed cell — repainting on every keystroke would tear
     * down and rebuild the overlay for nothing. Compared by ELEMENT so a merged
     * origin (one <td>, a multi-cell logical range) is recognised too.
     */
    if (this.hasSelection && this.selectedCells.length === 1 && this.selectedCells[0] === cell) {
      return;
    }

    const coord = this.resolveCellCoord(cell);

    if (coord === null) {
      return;
    }

    this.showProgrammaticSelection(coord.row, coord.col, coord.row, coord.col);
  }

  private handleClearSelection(e: PointerEvent): void {
    const target = e.target;

    if (target instanceof HTMLElement && target.closest(`[${PILL_ATTR}]`)) {
      return;
    }

    // Resizing a column acts on the table, not on the selection inside it.
    if (target instanceof HTMLElement && this.grid.contains(target) && target.closest('[data-blok-table-resize]') !== null) {
      return;
    }

    // Don't clear when clicking inside an open popover — the user may be
    // clicking a popover item whose pointerdown bubbles to the document.
    // Popovers render on document.body and carry `data-blok-popover-opened`.
    if (target instanceof HTMLElement && target.closest('[data-blok-popover-opened]') !== null) {
      return;
    }

    if (this.pillPopover !== null) {
      this.destroyPillPopover();
    }

    document.removeEventListener('pointerdown', this.boundClearSelection);
    this.clearSelection();
  }

  private handleKeyDown(e: KeyboardEvent): void {
    // Only trigger when selection is active
    if (!this.hasSelection) {
      return;
    }

    // Check for Delete or Backspace
    if (e.key !== 'Delete' && e.key !== 'Backspace') {
      return;
    }

    // For single-cell selections, let the browser handle Delete/Backspace
    // as normal character-level editing in the contenteditable cell.
    if (this.selectedCells.length <= 1) {
      return;
    }

    // Prevent default behavior
    e.preventDefault();

    const range = this.lastPaintedRange;

    this.onClearContent?.([...this.selectedCells], { keepRange: true });

    if (range === null) {
      this.clearSelection();

      return;
    }

    // Notion U162: the emptied range stays selected, with no caret.
    this.selectRange(range);
  }

  /**
   * Capture-phase keyboard entry point into the rectangular cell selection.
   *
   * Owns three gestures that must never reach the core handlers:
   * - Shift+Arrow  → create/extend the cell rectangle (instead of the core's
   *                  cross-block selection, which would select cell-child blocks)
   * - Cmd/Ctrl(+Shift)+mark → bulk-format every selected cell
   * - Cmd/Ctrl+R / Cmd/Ctrl+D → fill right / fill down
   *
   * Everything it does not claim is left to propagate untouched.
   */
  private handleKeyDownCapture(e: KeyboardEvent): void {
    if (isOtherInteractionActive(this.grid)) {
      return;
    }

    // A key pressed in an open menu (the row or column grip menu) is the
    // menu's: Cmd/Ctrl+D there duplicates, it is not a fill down.
    if (e.target instanceof Element && e.target.closest(`[${DATA_ATTR.popover}]`) !== null) {
      return;
    }

    const arrow = resolveArrowDirection(e, this.grid);

    if (arrow !== null) {
      if (this.tryExtendKeyboardSelection(arrow, e.key)) {
        e.preventDefault();
        e.stopPropagation();
      }

      return;
    }

    /**
     * Bulk formatting and fill only make sense across a real rectangle. With a
     * single cell (or no selection) the normal inline-toolbar / duplicate-block
     * shortcuts keep their meaning.
     */
    if (!this.hasSelection || this.selectedCells.length <= 1) {
      return;
    }

    const mark = resolveMarkShortcut(e);

    if (mark !== null) {
      e.preventDefault();
      e.stopPropagation();
      this.onFormatCells?.([...this.selectedCells], mark);

      return;
    }

    const fill = resolveFillShortcut(e);

    if (fill !== null && this.lastPaintedRange !== null) {
      e.preventDefault();
      e.stopPropagation();
      this.onFillCells?.([...this.selectedCells], this.lastPaintedRange, fill);
    }
  }

  /**
   * Create or extend the keyboard rectangle in the given direction.
   * Returns true when the gesture was claimed (caller prevents/stops the event).
   */
  private tryExtendKeyboardSelection(direction: ArrowDirection, key: string): boolean {
    /**
     * A block selection inside the grid (e.g. Cmd+A on a cell line) owns
     * Shift+Arrow — it extends that intra-cell line selection. A whole-cell
     * rectangle must not compete with it.
     */
    if (this.grid.querySelector(`[${DATA_ATTR.selected}="true"]`) !== null) {
      return false;
    }

    const origin = this.resolveKeyboardOrigin(direction, key);

    if (origin === null) {
      return false;
    }

    const { anchor, extent } = origin;
    const range = this.lastPaintedRange ?? {
      minRow: anchor.row,
      maxRow: anchor.row,
      minCol: anchor.col,
      maxCol: anchor.col,
    };
    const next = this.nextExtent(anchor, extent, range, direction);

    if (this.hasSelection && next.row === extent.row && next.col === extent.col) {
      // Already clamped against the grid edge — swallow the key so the caret
      // does not escape the table, but there is nothing to repaint.
      return true;
    }

    /**
     * The rectangle replaces the caret's text selection: a native Range cannot
     * span cells, and leaving one behind would let a later inline-format act on
     * a stale in-cell range. Same substrate rule as the pointer path.
     */
    window.getSelection()?.removeAllRanges();

    this.showProgrammaticSelection(anchor.row, anchor.col, next.row, next.col);

    // showProgrammaticSelection() clears selection state first (which resets the
    // keyboard anchor), so record the new origin afterwards.
    this.keyboardAnchor = anchor;
    this.keyboardExtent = next;

    return true;
  }

  /**
   * Resolve the anchor/extent a keyboard extension starts from:
   * - an existing keyboard rectangle keeps its anchor
   * - an existing pointer rectangle is adopted (corner-to-corner)
   * - otherwise the caret's cell, but only at the cell's text boundary
   */
  private resolveKeyboardOrigin(direction: ArrowDirection, key: string): { anchor: CellCoord; extent: CellCoord } | null {
    if (this.hasSelection && this.keyboardAnchor !== null && this.keyboardExtent !== null) {
      return { anchor: this.keyboardAnchor, extent: this.keyboardExtent };
    }

    /**
     * Adopt a POINTER-made rectangle, but only a genuinely multi-cell one.
     * A plain click into a cell also leaves a 1x1 selection painted while the
     * caret sits in the text — extending from that would turn every mid-text
     * Shift+Arrow into a cell-rectangle gesture. A 1x1 selection therefore falls
     * through to the caret-boundary check below, exactly like a bare caret.
     */
    if (this.hasSelection && this.lastPaintedRange !== null && this.selectedCells.length > 1) {
      const { minRow, minCol, maxRow, maxCol } = this.lastPaintedRange;

      return {
        anchor: { row: minRow, col: minCol },
        extent: { row: maxRow, col: maxCol },
      };
    }

    const caret = this.resolveCaretCell();

    if (caret === null || !this.isCaretAtCellBoundary(caret.input, direction, key)) {
      return null;
    }

    return { anchor: caret.coord, extent: caret.coord };
  }

  /**
   * Resolve the cell (and editable input) the caret currently sits in,
   * or null when the caret is not inside this grid.
   */
  private resolveCaretCell(): { coord: CellCoord; input: HTMLElement } | null {
    const selection = window.getSelection();
    const node = selection?.anchorNode ?? null;
    const element = node instanceof HTMLElement ? node : node?.parentElement ?? null;

    if (element === null || !this.grid.contains(element)) {
      return null;
    }

    const input = element.closest<HTMLElement>('[contenteditable="true"]');
    const coord = this.resolveCellCoord(element);

    if (input === null || coord === null) {
      return null;
    }

    return { coord, input };
  }

  /**
   * True when the caret sits at the far edge of the whole CELL (not merely of
   * its own block): the last block's end for Down or an arrow toward the text's
   * end, the first block's start for Up or an arrow toward the text's start.
   * Left/Right read that from the text's own direction, not the grid's.
   * Anywhere else, Shift+Arrow stays a normal text/line gesture inside the cell.
   */
  private isCaretAtCellBoundary(input: HTMLElement, direction: ArrowDirection, key: string): boolean {
    const inline = logicalArrow(key, getElementDirection(input));
    const towardsEnd = inline === null ? direction === 'down' : inline === 'forward';
    const container = input.closest<HTMLElement>(`[${CELL_BLOCKS_ATTR}]`);
    const blockHolder = input.closest<HTMLElement>('[data-blok-id]');

    if (container !== null && blockHolder !== null) {
      const holders = Array.from(container.querySelectorAll<HTMLElement>('[data-blok-id]'));
      const edgeHolder = towardsEnd ? holders[holders.length - 1] : holders[0];

      if (edgeHolder !== blockHolder) {
        return false;
      }
    }

    return towardsEnd ? isCaretAtEndOfInput(input) : isCaretAtStartOfInput(input);
  }

  /**
   * Compute the next extent cell, stepping off the CURRENT PAINTED RANGE rather
   * than off the raw extent — the painted range already absorbed any merged
   * spans, so a step always clears the whole merge instead of landing on a
   * covered coordinate (which would be a visual no-op).
   */
  private nextExtent(
    anchor: CellCoord,
    extent: CellCoord,
    range: SelectionRange,
    direction: ArrowDirection,
  ): CellCoord {
    const maxRow = this.ownRows().length - 1;
    const maxCol = this.getLogicalColumnCount() - 1;

    switch (direction) {
      case 'right':
        return extent.col >= anchor.col
          ? { row: extent.row, col: clamp(range.maxCol + 1, 0, maxCol) }
          : this.shrinkExtent(anchor, extent, range, direction);
      case 'left':
        return extent.col <= anchor.col
          ? { row: extent.row, col: clamp(range.minCol - 1, 0, maxCol) }
          : this.shrinkExtent(anchor, extent, range, direction);
      case 'down':
        return extent.row >= anchor.row
          ? { row: clamp(range.maxRow + 1, 0, maxRow), col: extent.col }
          : this.shrinkExtent(anchor, extent, range, direction);
      case 'up':
        return extent.row <= anchor.row
          ? { row: clamp(range.minRow - 1, 0, maxRow), col: extent.col }
          : this.shrinkExtent(anchor, extent, range, direction);
    }
  }

  /**
   * Pull the far edge of the range one step toward the anchor. The first step
   * inward can still be covered by a merge that reaches the far edge, and
   * painting it would change nothing. So walk inward until the painted range
   * really shrinks. When nothing shrinks it, land on the anchor's line, so the
   * next press grows past the anchor.
   */
  private shrinkExtent(
    anchor: CellCoord,
    extent: CellCoord,
    range: SelectionRange,
    direction: ArrowDirection,
  ): CellCoord {
    const vertical = direction === 'up' || direction === 'down';
    // Left/Up pull the max edge in; Right/Down pull the min edge in.
    const pullsMaxEdge = direction === 'left' || direction === 'up';
    const edgeOf = (rect: SelectionRange): number => {
      if (vertical) {
        return pullsMaxEdge ? rect.maxRow : rect.minRow;
      }

      return pullsMaxEdge ? rect.maxCol : rect.minCol;
    };
    const at = (line: number): CellCoord => vertical
      ? { row: line, col: extent.col }
      : { row: extent.row, col: line };
    const edge = edgeOf(range);
    const stop = vertical ? anchor.row : anchor.col;
    const step = pullsMaxEdge ? -1 : 1;
    const count = Math.abs(stop - edge);

    const shrunk = Array.from({ length: Math.max(count - 1, 0) }, (_, i) => at(edge + step * (i + 1)))
      .find(candidate => edgeOf(this.expandRectToMergedSpans({
        minRow: Math.min(anchor.row, candidate.row),
        maxRow: Math.max(anchor.row, candidate.row),
        minCol: Math.min(anchor.col, candidate.col),
        maxCol: Math.max(anchor.col, candidate.col),
      })) !== edge);

    return shrunk ?? at(stop);
  }

  /**
   * Paint a rung: one cell or rectangle at `cell`, whole rows at `row`.
   * No pill, so Escape climbs instead of closing a menu.
   */
  private setLadder(level: LadderLevel, anchor: CellCoord, extent: CellCoord): void {
    const minRow = Math.min(anchor.row, extent.row);
    const maxRow = Math.max(anchor.row, extent.row);

    if (level === 'row') {
      this.showProgrammaticSelection(minRow, 0, maxRow, this.getLogicalColumnCount() - 1, false);
    } else {
      this.showProgrammaticSelection(minRow, Math.min(anchor.col, extent.col), maxRow, Math.max(anchor.col, extent.col), false);
      this.keyboardAnchor = anchor;
      this.keyboardExtent = extent;
    }

    this.ladder = { level, anchor, extent };
    this.dropCaret();
  }

  /** Leave the ladder but keep the box. The keyboard anchor goes too, or focusin stays inert. */
  private endLadder(): void {
    this.ladder = null;
    this.keyboardAnchor = null;
    this.keyboardExtent = null;
  }

  /** A rung has no caret, as in Notion: focus leaves the grid. */
  private dropCaret(): void {
    const active = document.activeElement;

    if (!(active instanceof HTMLElement) || !this.grid.contains(active)) {
      return;
    }

    window.getSelection()?.removeAllRanges();
    active.blur();
  }

  private handleLadderKeyDown(e: KeyboardEvent): void {
    if (this.ladder === null || !this.hasSelection || isOtherInteractionActive(this.grid)) {
      return;
    }

    // The caret is back in the grid: its keys edit text again.
    if (this.grid.contains(document.activeElement)) {
      this.endLadder();

      return;
    }

    if (e.target instanceof Element && e.target.closest(`[${DATA_ATTR.popover}]`) !== null) {
      return;
    }

    if (this.handleLadderKey(e, this.ladder)) {
      e.stopPropagation();
    }
  }

  /**
   * A key on a rung (RULES C6). Keys taken here never leave the table.
   * @returns true when the key was taken; it is already prevented unless it types
   */
  private handleLadderKey(e: KeyboardEvent, ladder: Ladder): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey || isEscapeConsumed(e)) {
      return false;
    }

    const range = this.lastPaintedRange;

    if (range === null) {
      return false;
    }

    const rows = this.ownRows().length;
    const take = (): true => {
      e.preventDefault();

      return true;
    };

    if (ladder.level === 'row') {
      return this.handleLadderRowKey(e, ladder, range, rows) && take();
    }

    if (e.key.length === 1) {
      this.leaveLadderForCaret();

      return true;
    }

    return this.handleLadderCellKey(e, ladder, range, rows) && take();
  }

  private handleLadderCellKey(e: KeyboardEvent, ladder: Ladder, range: SelectionRange, rows: number): boolean {
    const cols = this.getLogicalColumnCount();

    switch (e.key) {
      case 'Escape':
        this.setLadder('row', { row: range.minRow, col: 0 }, { row: range.maxRow, col: 0 });

        return true;
      case 'Enter':
        this.leaveLadderForCaret();

        return true;
      case 'Backspace':
      case 'Delete':
        this.onClearContent?.([ ...this.selectedCells ], { keepRange: true });
        this.setLadder('cell', ladder.anchor, ladder.extent);

        return true;
      case 'Tab': {
        const next = tabCell(range, e.shiftKey, rows, cols);

        if (next !== null) {
          this.setLadder('cell', next, next);
        }

        return true;
      }
      default:
        break;
    }

    const arrow = this.ladderArrow(e.key);

    if (arrow === null) {
      return false;
    }

    if (e.shiftKey) {
      this.tryExtendKeyboardSelection(arrow, e.key);
      this.ladder = { level: 'cell', anchor: ladder.anchor, extent: this.keyboardExtent ?? ladder.extent };

      return true;
    }

    const next = stepCell(range, arrow, rows, cols);

    if (next !== null) {
      this.setLadder('cell', next, next);
    }

    return true;
  }

  private handleLadderRowKey(e: KeyboardEvent, ladder: Ladder, range: SelectionRange, rows: number): boolean {
    switch (e.key) {
      case 'Escape':
        this.clearSelection();
        this.onSelectTable?.();

        return true;
      case 'Backspace':
      case 'Delete':
        // A table keeps at least one row.
        if (range.maxRow - range.minRow + 1 < rows) {
          this.onDeleteRows?.(range.minRow, range.maxRow);
        }

        return true;
      case 'ArrowUp':
      case 'ArrowDown': {
        const step = e.key === 'ArrowUp' ? -1 : 1;

        if (e.shiftKey) {
          const row = clamp(ladder.extent.row + step, 0, rows - 1);

          this.setLadder('row', ladder.anchor, { row, col: 0 });

          return true;
        }

        const row = step < 0 ? range.minRow - 1 : range.maxRow + 1;

        if (row >= 0 && row < rows) {
          this.selectLadderRows(row);
        }

        return true;
      }
      // Notion: nothing, and the row stays selected.
      case 'Enter':
      case 'Tab':
      case 'ArrowLeft':
      case 'ArrowRight':
        return true;
      default:
        return false;
    }
  }

  /** Arrow keys in grid order: Left and Right follow the grid's direction. */
  private ladderArrow(key: string): ArrowDirection | null {
    const inline = logicalArrow(key, getElementDirection(this.grid));

    if (inline !== null) {
      return inline === 'forward' ? 'right' : 'left';
    }

    return VERTICAL_ARROWS[key] ?? null;
  }

  /** Enter or a typed key: the caret goes to the end of the first selected cell, and the ladder ends. */
  private leaveLadderForCaret(): void {
    const cell = this.selectedCells[0];

    this.clearSelection();

    if (cell !== undefined) {
      this.onCaretToCellEnd?.(cell);
    }
  }

  private handleCopy(e: ClipboardEvent): void {
    if (!this.hasSelection || !e.clipboardData) {
      return;
    }

    // For single-cell selections, if the user has a non-collapsed native text
    // selection within the cell's contenteditable (i.e., they selected specific
    // text characters), defer to the browser's native copy so their text
    // selection is copied rather than the whole cell block structure.
    if (this.selectedCells.length <= 1 && this.hasNativeTextSelection()) {
      return;
    }

    e.preventDefault();
    this.onCopy?.([...this.selectedCells], e.clipboardData);
  }

  private handleCut(e: ClipboardEvent): void {
    if (!this.hasSelection || !e.clipboardData) {
      return;
    }

    // For single-cell selections, if the user has a non-collapsed native text
    // selection within the cell's contenteditable, defer to the browser's native
    // cut so their text selection is cut rather than clearing the entire cell.
    // Blok's document cut listener runs first: it may already have cut that text
    // and collapsed the range, so a handled single-cell cut is a text cut too.
    if (this.selectedCells.length <= 1 && (this.hasNativeTextSelection() || e.defaultPrevented)) {
      return;
    }

    e.preventDefault();
    this.onCut?.([...this.selectedCells], e.clipboardData);
    this.onClearContent?.([...this.selectedCells]);
    this.clearSelection();
  }

  /**
   * Returns true if the browser has a non-collapsed text selection (i.e. the
   * user has selected one or more characters inside a contenteditable), as
   * opposed to a mere caret position or no selection at all.
   */
  private hasNativeTextSelection(): boolean {
    const selection = window.getSelection();

    return selection !== null && !selection.isCollapsed;
  }

  private clearSelection(): void {
    const hadSelection = this.hasSelection;

    this.restoreModifiedCells();
    this.hasSelection = false;
    this.lastPaintedRange = null;
    this.rangeStart = null;
    this.focusBeforeMenu = null;
    this.keyboardAnchor = null;
    this.keyboardExtent = null;
    this.ladder = null;

    if (hadSelection) {
      this.onSelectionActiveChange?.(false, false);
    }
  }

  private restoreModifiedCells(): void {
    this.destroyPillPopover();
    this.disconnectResizeObserver();
    this.grid.removeAttribute(DATA_ATTR.toolSelection);

    this.selectedCells.forEach(cell => {
      cell.removeAttribute(SELECTED_ATTR);
    });

    this.pillLeftOut = false;

    if (this.pill) {
      this.pill.remove();
      this.pill = null;
    }

    if (this.overlay) {
      this.overlay.remove();
      this.overlay = null;
    }

    this.selectedCells = [];
  }

  private showProgrammaticSelection(
    fromRow: number,
    fromCol: number,
    toRow: number,
    toCol: number,
    withPill = true,
  ): void {
    this.clearSelection();
    this.pillLeftOut = !withPill;
    this.anchorCell = { row: fromRow, col: fromCol };
    this.extentCell = { row: toRow, col: toCol };
    this.paintSelection();
    this.hasSelection = true;
    this.onSelectionActiveChange?.(true, this.selectedCells.length > 1);

    if (this.lastPaintedRange) {
      this.onSelectionRangeChange?.(this.lastPaintedRange);
    }

    this.anchorCell = null;
    this.extentCell = null;

    // Listen for next pointerdown anywhere to clear the programmatic selection.
    // Register synchronously to avoid race conditions where a fast
    // pointerdown arrives before the next animation frame.
    document.addEventListener('pointerdown', this.boundClearSelection);
  }

  /**
   * Expand a selection rect to fully include every merge it touches. Iterates
   * until the rect is stable, since pulling in a new merged cell may expose
   * further cells that extend beyond the current boundary.
   *
   * A merge is pulled in from its ORIGIN outward, so the rect grows up and left
   * as readily as down and right: a slot inside the rect can be covered by a
   * merge that starts above or to the left of it, and leaving that merge half
   * inside makes the rectangle unmergeable (canMergeCells refuses a partially
   * overlapping merge) even though the merged cell is painted as selected.
   */
  private expandRectToMergedSpans(rect: SelectionRange): SelectionRange {
    return this.hasMerges() ? this.expandRectStep(rect) : rect;
  }

  private expandRectStep(rect: SelectionRange): SelectionRange {
    const getCellSpan = this.getCellSpan;

    if (!getCellSpan) {
      return rect;
    }

    const rows = Array.from({ length: rect.maxRow - rect.minRow + 1 }, (_, i) => rect.minRow + i);
    const cols = Array.from({ length: rect.maxCol - rect.minCol + 1 }, (_, i) => rect.minCol + i);

    const getMergeOrigin = this.getMergeOrigin;

    const expanded = rows.reduce<SelectionRange>((acc, r) => {
      return cols.reduce<SelectionRange>((inner, c) => {
        // Measure the merge from its origin: a covered slot reports a 1x1 span
        // of its own and would otherwise leave its merge half outside the rect.
        const [originRow, originCol] = getMergeOrigin?.(r, c) ?? [r, c];
        const { colspan, rowspan } = getCellSpan(originRow, originCol);

        return {
          minRow: Math.min(inner.minRow, originRow),
          maxRow: Math.max(inner.maxRow, originRow + rowspan - 1),
          minCol: Math.min(inner.minCol, originCol),
          maxCol: Math.max(inner.maxCol, originCol + colspan - 1),
        };
      }, acc);
    }, rect);

    const changed =
      expanded.minRow !== rect.minRow ||
      expanded.maxRow !== rect.maxRow ||
      expanded.minCol !== rect.minCol ||
      expanded.maxCol !== rect.maxCol;

    return changed ? this.expandRectStep(expanded) : expanded;
  }

  /**
   * True when the range is exactly one merged cell. Decided from the painted
   * range, so every path that lands on one merge (click, restore, grip,
   * keyboard) gets Split, not Merge.
   */
  private isSingleMergedCell(range: SelectionRange): boolean {
    // The top-left of an expanded range is always a merge origin.
    const span = this.getCellSpan?.(range.minRow, range.minCol);

    if (span === undefined || (span.colspan === 1 && span.rowspan === 1)) {
      return false;
    }

    return span.colspan === range.maxCol - range.minCol + 1 && span.rowspan === range.maxRow - range.minRow + 1;
  }

  /**
   * True when any merge sits in the range. The painted range already holds
   * every merge it touches whole, so each merge's origin is inside it.
   */
  private hasMergedCell(range: SelectionRange): boolean {
    const rows = Array.from({ length: range.maxRow - range.minRow + 1 }, (_, i) => range.minRow + i);
    const cols = Array.from({ length: range.maxCol - range.minCol + 1 }, (_, i) => range.minCol + i);

    return rows.some(row => cols.some(col => this.isMergedCell?.(row, col) === true));
  }

  private paintSelection(): void {
    if (!this.anchorCell || !this.extentCell) {
      return;
    }

    // Compute rectangle bounds
    const minRow = Math.min(this.anchorCell.row, this.extentCell.row);
    const maxRow = Math.max(this.anchorCell.row, this.extentCell.row);
    const minCol = Math.min(this.anchorCell.col, this.extentCell.col);
    const maxCol = Math.max(this.anchorCell.col, this.extentCell.col);

    this.lastPaintedRange = this.expandRectToMergedSpans({ minRow, maxRow, minCol, maxCol });

    const { minRow: expandedMinRow, maxRow: expandedMaxRow, minCol: expandedMinCol, maxCol: expandedMaxCol } = this.lastPaintedRange;

    const rows = this.ownRows();

    const before = this.selectedCells;

    this.selectedCells = this.collectCellsInRange(rows, expandedMinRow, expandedMaxRow, expandedMinCol, expandedMaxCol);

    const selected = new Set(this.selectedCells);

    before.filter(cell => !selected.has(cell)).forEach(cell => cell.removeAttribute(SELECTED_ATTR));
    this.selectedCells.filter(cell => !cell.hasAttribute(SELECTED_ATTR)).forEach(cell => cell.setAttribute(SELECTED_ATTR, ''));

    if (this.selectedCells.length > 1) {
      this.grid.setAttribute(DATA_ATTR.toolSelection, JSON.stringify(this.lastPaintedRange));
    } else {
      this.grid.removeAttribute(DATA_ATTR.toolSelection);
    }

    // Calculate overlay position from bounding rects of corner cells.
    // Try coordinate-based lookup first (works with merged cells),
    // then fall back to index-based lookup for backwards compatibility.
    const firstCell = this.findCellByCoordOrIndex(rows, expandedMinRow, expandedMinCol);
    const lastCell = this.findCellByCoordOrIndex(rows, expandedMaxRow, expandedMaxCol);

    if (!firstCell || !lastCell) {
      return;
    }

    // Create overlay once, reuse on subsequent paints
    if (!this.overlay) {
      this.overlay = document.createElement('div');
      this.overlay.setAttribute('data-blok-table-selection-overlay', '');
      this.overlay.style.position = 'absolute';
      this.overlay.style.border = SELECTION_BORDER;
      this.overlay.style.pointerEvents = 'none';
      this.overlay.style.boxSizing = 'border-box';
      // Notion and highlight rule 7: a 2px ring with corner 2.
      this.overlay.style.borderRadius = 'var(--blok-radius-mark)';
      RANGE_CORNERS.forEach(corner => this.overlay?.appendChild(this.createRangeHandle(corner)));
      this.grid.appendChild(this.overlay);
    }

    // Only a range of cells has corners worth dragging; a single box stays clickable to its edges.
    this.overlay.querySelectorAll<HTMLElement>(`[${RANGE_HANDLE_ATTR}]`).forEach(handle => {
      const display = this.selectedCells.length > 1 ? '' : 'none';

      if (handle.style.display !== display) {
        Object.assign(handle.style, { display });
      }
    });

    // Create pill once, reuse on subsequent paints
    if (!this.pill && !this.pillLeftOut) {
      this.pill = this.createPill();
      this.grid.appendChild(this.pill);
    }

    this.layoutOverlay(firstCell, lastCell);

    this.observeCellResizes();
  }

  /**
   * Recalculate overlay and pill positions from the last painted range.
   * Called by the ResizeObserver when selected cells change size.
   */
  private repositionOverlay(): void {
    const range = this.lastPaintedRange;

    if (!range || !this.overlay) {
      return;
    }

    const rows = this.ownRows();
    const firstCell = this.findCellByCoordOrIndex(rows, range.minRow, range.minCol);
    const lastCell = this.findCellByCoordOrIndex(rows, range.maxRow, range.maxCol);

    if (!firstCell || !lastCell) {
      return;
    }

    this.layoutOverlay(firstCell, lastCell);
  }

  /**
   * Fit the overlay over the range's corner cells and pin the pill to its
   * inline-end border.
   */
  private layoutOverlay(firstCell: HTMLElement, lastCell: HTMLElement): void {
    const gridRect = this.grid.getBoundingClientRect();
    const firstRect = firstCell.getBoundingClientRect();
    const lastRect = lastCell.getBoundingClientRect();

    // getBoundingClientRect() measures from the border-box edge, but
    // position:absolute offsets from the padding-box edge. Subtract
    // grid border widths to align with cell edges.
    const gridStyle = getComputedStyle(this.grid);
    const borderTop = parseFloat(gridStyle.borderTopWidth) || 0;
    const borderLeft = parseFloat(gridStyle.borderLeftWidth) || 0;

    // In RTL the first cell is the right one, so take the union of both rects.
    const rangeLeft = Math.min(firstRect.left, lastRect.left);
    const rangeRight = Math.max(firstRect.right, lastRect.right);
    const width = rangeRight - rangeLeft + 1;
    const height = lastRect.bottom - firstRect.top + 1;

    // Extend overlay 1px outward to cover adjacent borders:
    // grid border-top/border-left at the top/left edge, or the neighbouring
    // row's border-bottom / column's border-right otherwise.
    const top = firstRect.top - gridRect.top - borderTop - 1;
    const left = rangeLeft - gridRect.left - borderLeft - 1;

    if (this.overlay) {
      this.overlay.style.top = `${top}px`;
      this.overlay.style.left = `${left}px`;
      this.overlay.style.width = `${width}px`;
      this.overlay.style.height = `${height}px`;
    }

    if (this.pill) {
      // Centre of the 2px inline-end border; translate(-50%,-50%) handles centering
      const isRtl = gridStyle.direction === 'rtl';

      this.pill.style.left = `${isRtl ? left + 1 : left + width - 1}px`;
      this.pill.style.top = `${top + height / 2}px`;
    }
  }

  /**
   * Observe the selected cells for size changes so the overlay stays in sync
   * when cell content grows or shrinks. Only cells that joined or left are
   * touched: each newly observed cell is measured and reported once.
   */
  private observeCellResizes(): void {
    this.resizeObserver ??= new ResizeObserver(() => {
      this.repositionOverlay();
    });

    const observer = this.resizeObserver;
    const before = this.observedCells;
    const now = new Set(this.selectedCells);

    before.forEach(cell => !now.has(cell) && observer.unobserve(cell));
    now.forEach(cell => !before.has(cell) && observer.observe(cell));
    this.observedCells = now;
  }

  private disconnectResizeObserver(): void {
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    this.observedCells = new Set();
  }

  private createRangeHandle(corner: RangeCorner): HTMLElement {
    const handle = document.createElement('div');
    const isTop = corner.startsWith('top');
    const isStart = corner.endsWith('start');
    const offset = `${-RANGE_HANDLE_SIZE / 2}px`;

    handle.setAttribute(RANGE_HANDLE_ATTR, corner);
    handle.setAttribute('contenteditable', 'false');
    Object.assign(handle.style, {
      position: 'absolute',
      width: `${RANGE_HANDLE_SIZE}px`,
      height: `${RANGE_HANDLE_SIZE}px`,
      pointerEvents: 'auto',
    }, isTop ? { top: offset } : { bottom: offset }, isStart ? { insetInlineStart: offset } : { insetInlineEnd: offset });
    this.syncRangeHandleCursor(handle, corner);
    handle.addEventListener('pointerdown', (e) => this.startCornerResize(e, corner));

    return handle;
  }

  /** The top-left and bottom-right corners pull diagonally down-right; RTL swaps which corner is the start. */
  private syncRangeHandleCursor(handle: HTMLElement, corner: RangeCorner): void {
    const isRtl = getElementDirection(this.grid) === 'rtl';
    const isMainDiagonal = (corner === 'top-start' || corner === 'bottom-end') !== isRtl;
    const cursor = isMainDiagonal ? 'nwse-resize' : 'nesw-resize';

    if (handle.style.cursor !== cursor) {
      Object.assign(handle.style, { cursor });
    }
  }

  /** Drag a corner of the range: the opposite corner holds still, as in Notion. */
  private startCornerResize(e: PointerEvent, corner: RangeCorner): void {
    const range = this.lastPaintedRange;

    if (e.button !== 0 || range === null) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();

    const isTop = corner.startsWith('top');
    const isStart = corner.endsWith('start');

    this.anchorCell = { row: isTop ? range.maxRow : range.minRow, col: isStart ? range.maxCol : range.minCol };
    this.extentCell = { row: isTop ? range.minRow : range.maxRow, col: isStart ? range.minCol : range.maxCol };
    this.isSelecting = true;
    this.setRangeDrag(true);
    this.dragAxis = inlineAxis(getElementDirection(this.grid));
    this.onPointerDragActiveChange?.(true);

    document.removeEventListener('pointerdown', this.boundClearSelection);
    document.addEventListener('mousemove', this.boundCancelRectangle, true);
    document.addEventListener('pointermove', this.boundPointerMove);
    document.addEventListener('pointerup', this.boundPointerUp);
    document.addEventListener('pointercancel', this.boundPointerCancel);
    window.addEventListener('contextmenu', this.boundPointerCancel, true);
    window.addEventListener('blur', this.boundPointerCancel);
  }

  private createPill(): HTMLElement {
    const pill = document.createElement('div');

    pill.setAttribute(PILL_ATTR, '');
    // Marks the pill as a per-cell OPTIONS menu trigger (Notion's ⋯), not a drag
    // grip. A single focused cell surfaces it, so it is the single-cell colour /
    // action entry point and must read as a menu.
    pill.setAttribute('data-blok-table-cell-menu', '');
    pill.setAttribute('contenteditable', 'false');
    pill.className = twMerge(PILL_CLASSES);
    pill.style.width = `${PILL_IDLE_WIDTH}px`;
    pill.style.height = `${PILL_IDLE_HEIGHT}px`;
    pill.style.pointerEvents = 'auto';
    pill.style.transform = 'translate(-50%, -50%)';
    pill.style.borderWidth = `${PILL_IDLE_RING}px`;

    const svg = createCellMenuDotsSvg();

    pill.appendChild(svg);

    pill.addEventListener('mouseenter', () => {
      if (this.pillPopover === null) {
        this.expandPill();
      }
    });
    pill.addEventListener('mouseleave', () => {
      if (this.pillPopover === null) {
        this.collapsePill();
      }
    });
    pill.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      this.openPillPopover();
    });

    return pill;
  }

  private openPillPopover(): void {
    this.destroyPillPopover();

    if (!this.pill) {
      return;
    }

    this.expandPill();

    const active = document.activeElement;

    this.focusBeforeMenu = active instanceof HTMLElement && this.grid.contains(active) ? active : null;

    const colorPickerItems: PopoverItemParams[] = [];

    if (this.onColorChange !== undefined) {
      // Seed the picker with the selection origin's applied colors so the active
      // swatch reflects the cell's real fill instead of always showing Default.
      const colorOrigin = this.lastPaintedRange;
      const currentColors = colorOrigin
        ? {
          textColor: this.getCellTextColor?.(colorOrigin.minRow, colorOrigin.minCol) ?? null,
          backgroundColor: this.getCellColor?.(colorOrigin.minRow, colorOrigin.minCol) ?? null,
        }
        : undefined;

      const { element: pickerElement, focusActiveSwatch } = createCellColorPicker({
        i18n: this.i18n,
        currentColors,
        onColorSelect: (color: string | null, mode: CellColorMode): void => {
          this.onColorChange?.([...this.selectedCells], color, mode);
        },
      });

      colorPickerItems.push({
        icon: IconPaintRoller20,
        title: this.i18n.t('tools.table.cellColor'),
        name: 'cellColor',
        children: {
          items: [{
            type: PopoverItemType.Html,
            element: pickerElement,
          }],
          isFlippable: false,
          onOpen: () => {
            queueMicrotask(focusActiveSwatch);
          },
        },
      });
    }

    const placementItems: PopoverItemParams[] = [];

    if (this.onPlacementChange !== undefined) {
      const origin = this.lastPaintedRange;
      const current = (origin ? this.getCellPlacement?.(origin.minRow, origin.minCol) : undefined) ?? 'top-left';
      const isRtl = getElementDirection(this.grid) === 'rtl';
      const shownCurrent = isRtl ? mirrorPlacement(current) : current;

      placementItems.push({
        icon: PLACEMENT_ROWS.find(row => row.placement === shownCurrent)?.icon,
        title: this.i18n.t('tools.table.placement'),
        name: 'cellPlacement',
        children: {
          columns: 3,
          width: 'auto',
          // Rows go in saved order, start first, so an RTL menu (filled from the right) puts each spot on its side.
          items: PLACEMENT_ROWS.map(({ placement }): PopoverItemParams => {
            const shown = isRtl ? mirrorPlacement(placement) : placement;
            const { key, icon } = PLACEMENT_ROWS.find(row => row.placement === shown) ?? PLACEMENT_ROWS[0];

            return {
              icon,
              title: this.i18n.t(key),
              name: `cellPlacement-${shown}`,
              // One toggle group makes the rows a radio group for assistive tech.
              toggle: 'cellPlacement',
              isActive: placement === current,
              closeOnActivate: true,
              onActivate: (): void => {
                this.onPlacementChange?.([...this.selectedCells], placement);
              },
            };
          }),
        },
      });
    }

    const mergeItems: PopoverItemParams[] = [];

    if (this.lastPaintedRange && this.onMergeCells) {
      const range = this.lastPaintedRange;
      const isMultiCell = range.minRow !== range.maxRow || range.minCol !== range.maxCol;
      const canMerge = isMultiCell && !this.isSingleMergedCell(range) && this.canMergeCells?.(range);

      if (canMerge) {
        mergeItems.push({
          icon: IconMergeCells20,
          name: 'table-merge-cells',
          title: this.i18n.t('tools.table.mergeCells'),
          closeOnActivate: true,
          onActivate: (): void => {
            this.onMergeCells?.(range);
            this.clearSelection();
          },
        });
      }
    }

    if (this.lastPaintedRange && this.onSplitCell) {
      const range = this.lastPaintedRange;

      if (this.hasMergedCell(range)) {
        mergeItems.push({
          icon: IconSplitCell20,
          name: 'table-split-cell',
          title: this.i18n.t('tools.table.splitCell'),
          closeOnActivate: true,
          onActivate: (): void => {
            this.onSplitCell?.(range);
            this.clearSelection();
          },
        });
      }
    }

    const items: PopoverItemParams[] = [
      ...colorPickerItems,
      ...placementItems,
      ...mergeItems,
      {
        icon: IconClearContents20,
        name: 'table-clear-selection',
        title: this.i18n.t('tools.table.clearSelection'),
        isDestructive: true,
        closeOnActivate: true,
        onActivate: (): void => {
          this.onClearContent?.([...this.selectedCells]);
          this.clearSelection();
        },
      },
    ];

    const pillBox = this.pill.getBoundingClientRect();

    this.pillPopover = popoverOrSheet({
      items,
      trigger: this.pill,
      flippable: true,
      class: 'blok-table-menu',
      width: menuWidthPx('table-cell-menu', this.i18n.getLocale?.()),
      // The reference menu tucks its top-left corner under the pill's centre.
      cover: true,
      position: new DOMRect(pillBox.left + pillBox.width / 2, pillBox.top + pillBox.height / 2, 0, 0),
      positionContext: this.grid,
    }, { title: this.i18n.t('tools.table.title'), close: this.i18n.t('find.close'), back: this.i18n.t('a11y.back') });

    this.pillPopover.on(PopoverEvent.Closed, () => {
      if (this.pillPopover === null) {
        return;
      }

      const menu = this.pillPopover.getElement();

      this.destroyPillPopover();

      this.collapsePill();
      this.returnFocusFromMenu(menu);
    });

    this.pillPopover.show();
  }

  /**
   * Pressing a menu item moves focus into the menu, and closing the menu drops
   * it on <body>. Put it back in the cell it came from. Skipped when the user
   * already moved focus somewhere else.
   */
  private returnFocusFromMenu(menu: HTMLElement): void {
    const target = this.focusBeforeMenu;
    const active = document.activeElement;

    this.focusBeforeMenu = null;

    if (target === null || !target.isConnected) {
      return;
    }

    if (active !== null && active !== document.body && !menu.contains(active)) {
      return;
    }

    // Refocusing a cell must not collapse the selection to that one cell.
    this.isReturningFocus = true;

    try {
      target.focus({ preventScroll: true });
    } finally {
      this.isReturningFocus = false;
    }
  }

  private expandPill(): void {
    if (!this.pill) {
      return;
    }

    this.pill.style.width = `${PILL_WIDTH}px`;
    this.pill.style.height = `${PILL_HEIGHT}px`;
    // Only the thin idle pill wears the page-colored ring.
    this.pill.style.borderWidth = '0px';

    const svg = this.pill.querySelector('svg');

    if (svg) {
      svg.classList.remove('opacity-0');
      svg.classList.add('opacity-100');
    }
  }

  private collapsePill(): void {
    if (!this.pill) {
      return;
    }

    this.pill.style.width = `${PILL_IDLE_WIDTH}px`;
    this.pill.style.height = `${PILL_IDLE_HEIGHT}px`;
    this.pill.style.borderWidth = `${PILL_IDLE_RING}px`;

    const svg = this.pill.querySelector('svg');

    if (svg) {
      svg.classList.add('opacity-0');
      svg.classList.remove('opacity-100');
    }
  }

  private destroyPillPopover(): void {
    if (this.pillPopover !== null) {
      const popover = this.pillPopover;

      this.pillPopover = null;
      popover.destroy();
    }
  }

  /**
   * True when `el` belongs to this grid and not to a table nested in one of
   * its cells. Nested tables reuse the same row/cell attributes and
   * coordinates, so a plain descendant query mixes both tables.
   */
  private isOwnElement(el: Element): boolean {
    const owner = el.closest('table');

    return owner === null || owner === this.grid || !this.grid.contains(owner);
  }

  private ownRows(): Element[] {
    return ownRows(this.grid);
  }

  /**
   * The cell of this grid that holds `el`, walking out of any nested table.
   */
  private ownCellOf(el: Element | null): HTMLElement | null {
    const cell = el?.closest<HTMLElement>(`[${CELL_ATTR}]`) ?? null;

    if (cell === null || this.isOwnElement(cell)) {
      return cell;
    }

    return this.ownCellOf(cell.parentElement);
  }

  private resolveCellCoord(target: HTMLElement): CellCoord | null {
    const cell = this.ownCellOf(target);

    if (!cell) {
      return null;
    }

    const row = cell.closest<HTMLElement>(`[${ROW_ATTR}]`);

    if (!row) {
      return null;
    }

    // Verify cell is within our grid
    if (!this.grid.contains(row)) {
      return null;
    }

    // Prefer logical coordinate attributes stamped by reindexCoordinates() —
    // these are correct even when rows have fewer physical <td> elements than
    // logical columns (e.g. after a colspan/rowspan merge).
    const cellRowAttr = cell.getAttribute(CELL_ROW_ATTR);
    const cellColAttr = cell.getAttribute(CELL_COL_ATTR);

    if (cellRowAttr !== null && cellColAttr !== null) {
      const rowIndex = parseInt(cellRowAttr, 10);
      const colIndex = parseInt(cellColAttr, 10);

      if (!isNaN(rowIndex) && !isNaN(colIndex)) {
        return { row: rowIndex, col: colIndex };
      }
    }

    // Fallback: physical DOM index — only used for grids without coordinate
    // attributes (e.g. legacy non-table grid elements).
    const rows = this.ownRows();
    const rowIndex = rows.indexOf(row);

    if (rowIndex < 0) {
      return null;
    }

    const colIndex = rowCells(row).findIndex(own => own === cell);

    if (colIndex < 0) {
      return null;
    }

    return { row: rowIndex, col: colIndex };
  }

  private clampExtentToEdge(e: PointerEvent): void {
    if (!this.anchorCell || !this.isSelecting) {
      return;
    }

    const gridRect = this.grid.getBoundingClientRect();
    const rows = this.ownRows();
    const rowCount = rows.length;
    const colCount = this.getLogicalColumnCount();

    if (rowCount === 0 || colCount === 0) {
      return;
    }

    const row = this.clampAxis(e.clientY, gridRect.top, gridRect.bottom, rowCount, this.extentCell?.row ?? this.anchorCell.row);
    const axis = this.dragAxis;
    const col = this.clampAxis(axis.x(e.clientX), axis.start(gridRect), axis.end(gridRect), colCount, this.extentCell?.col ?? this.anchorCell.col);

    const clamped = { row, col };

    if (!this.extentCell || this.extentCell.row !== clamped.row || this.extentCell.col !== clamped.col) {
      this.extentCell = clamped;
      this.paintSelection();
    }
  }

  private collectCellsInRange(
    rows: Element[],
    minRow: number,
    maxRow: number,
    minCol: number,
    maxCol: number,
  ): HTMLElement[] {
    // With no merge in the table a cell sits at its own index. Also the
    // fallback for grids without coordinate attributes.
    if (!this.hasMerges() || this.grid.querySelector(`[${CELL_ROW_ATTR}]`) === null) {
      return rows
        .slice(minRow, maxRow + 1)
        .flatMap(row => rowCells(row).slice(minCol, maxCol + 1));
    }

    // The range already covers its merges, so nothing above it reaches in.
    const near = rows.slice(this.getCellSpan ? minRow : 0, maxRow + 1);

    return near.flatMap(rowCells).filter(cell => {
      const rowAttr = cell.getAttribute(CELL_ROW_ATTR);
      const colAttr = cell.getAttribute(CELL_COL_ATTR);

      if (rowAttr === null || colAttr === null) {
        return false;
      }

      const cellRow = Number(rowAttr);
      const cellCol = Number(colAttr);
      const cellMaxRow = cellRow + (cell.rowSpan || 1) - 1;
      const cellMaxCol = cellCol + (cell.colSpan || 1) - 1;

      // Include if the cell's area overlaps the selection range
      return cellRow <= maxRow && cellMaxRow >= minRow
        && cellCol <= maxCol && cellMaxCol >= minCol;
    });
  }

  /**
   * Find the cell occupying logical coordinate (row, col).
   *
   * A merge-covered coordinate has no <td> of its own — the cell that occupies
   * it is the merge ORIGIN, which sits at a lower row and/or column. So when
   * the exact-coordinate lookup misses, scan every cell for the one whose span
   * RECTANGLE contains (row, col). The scan is grid-wide, not row-scoped: a
   * coordinate covered by a rowspan lives in an earlier <tr> entirely.
   *
   * The physical-index fallback is reserved for grids that carry no coordinate
   * attributes at all (legacy non-table grid elements). On a merge-touched
   * grid a physical <td> index diverges from the logical column, so using it
   * resolves a real but WRONG cell further right — which stretched the
   * selection overlay across the columns beyond the merge instead of boxing
   * just the merged cell.
   */
  private findCellByCoordOrIndex(
    rows: Element[],
    row: number,
    col: number,
  ): HTMLElement | undefined {
    const coordCell = rows.slice(row, row + 1).flatMap(rowCells).find(cell =>
      cell.getAttribute(CELL_ROW_ATTR) === String(row) && cell.getAttribute(CELL_COL_ATTR) === String(col)
    );

    if (coordCell) {
      return coordCell;
    }

    const hasCoordAttrs = this.grid.querySelector(`[${CELL_ROW_ATTR}]`) !== null;

    if (hasCoordAttrs) {
      return rows.flatMap(rowCells).find(cell => {
        const cellRow = Number(cell.getAttribute(CELL_ROW_ATTR));
        const cellCol = Number(cell.getAttribute(CELL_COL_ATTR));

        return cellRow <= row && cellRow + (cell.rowSpan || 1) - 1 >= row
          && cellCol <= col && cellCol + (cell.colSpan || 1) - 1 >= col;
      });
    }

    const physicalRow = rows[row];

    return physicalRow === undefined ? undefined : rowCells(physicalRow)[col];
  }

  /**
   * Get the logical column count from the colgroup, falling back to the
   * physical cell count in the first row when no colgroup exists.
   */
  private getLogicalColumnCount(): number {
    const colgroupCount = Array.from(this.grid.querySelectorAll('colgroup'))
      .find(colgroup => this.isOwnElement(colgroup))?.querySelectorAll('col').length;

    if (colgroupCount !== undefined && colgroupCount > 0) {
      return colgroupCount;
    }

    const firstRow = this.ownRows()[0];

    return firstRow === undefined ? 0 : rowCells(firstRow).length;
  }

  /**
   * Clamp a pointer coordinate to an axis range, returning the edge index
   * when outside or the fallback when inside.
   */
  private clampAxis(pointer: number, min: number, max: number, count: number, fallback: number): number {
    if (pointer < min) {
      return 0;
    }

    if (pointer > max) {
      return count - 1;
    }

    return fallback;
  }
}
