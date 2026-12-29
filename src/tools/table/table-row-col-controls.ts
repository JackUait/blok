import type { I18n } from '../../../types/api';
import { DATA_ATTR } from '../../components/constants/data-attributes';
import { getElementDirection } from '../../components/utils/direction';
import { hide as hideTooltip, showReadout } from '../../components/utils/tooltip';
import { twMerge } from '../../components/utils/tw';

import type { CellColorMode } from './table-cell-color-picker';
import { BORDER_WIDTH, CELL_ATTR, CELL_COL_ATTR, CELL_ROW_ATTR, ownRows, rowCells } from './table-core';
import { colEdgeX, gridX } from './table-direction';
import { collapseGrip, createGripDotsSvg, expandGrip, GRIP_PILL_LENGTH, sizeGrip } from './table-grip-visuals';
import { getCumulativeColEdges, TableRowColDrag, type DropPoint } from './table-row-col-drag';
import { createGripPopover } from './table-row-col-popover';
import type { PopoverState } from './table-row-col-popover';

const GRIP_ATTR = 'data-blok-table-grip';
const GRIP_COL_ATTR = 'data-blok-table-grip-col';
const GRIP_ROW_ATTR = 'data-blok-table-grip-row';
/** Present on grips whose row/column is locked in place by a merge. */
export const GRIP_DRAG_DISABLED_ATTR = 'data-blok-table-grip-drag-disabled';
const HIDE_DELAY_MS = 150;
const MOUSE_EVENTS = ['pointermove', 'pointerdown', 'pointerup'] as const;
/** Set by table-fullscreen.ts on the modal box and its header. */
const FULLSCREEN_ATTR = 'data-blok-table-fullscreen';
const FULLSCREEN_HEADER_SELECTOR = '[data-blok-table-fullscreen-header]';

/** Where a mouse rests, and what it was over when it got there. */
interface StillMouse {
  readonly x: number;
  readonly y: number;
  readonly over: EventTarget | null;
  /** Something else lies over the table there. */
  readonly isCovered?: boolean;
}

/** The row at `y` from the grid's top, or -1. Halves the list, so a long table reads a few rows. */
const rowAtY = (rows: HTMLElement[], y: number, from = 0, to = rows.length): number => {
  if (from >= to) {
    return -1;
  }
  const middle = Math.floor((from + to) / 2);
  const { offsetTop, offsetHeight } = rows[middle];

  if (y < offsetTop) {
    return rowAtY(rows, y, from, middle);
  }

  return y < offsetTop + offsetHeight ? middle : rowAtY(rows, y, middle + 1, to);
};

interface GripFrame {
  gridOffset: number;
  visibleStart: number;
  visibleWidth: number;
  rowGripX: number;
  colGripY: number;
  /**
   * Viewport top and overlay left for a column grip held under the full-screen
   * header. Held fixed: Chrome scrolls the modal before the scroll event re-places
   * grips, so an absolute grip rode up under the header on a fast scroll.
   */
  colFixed?: { top: number; originLeft: number };
  /**
   * Viewport numbers for a row grip held on the modal's start edge. Held fixed:
   * the modal clips at that edge and half the grip lies outside it.
   * `top` is the overlay's top with the modal scrolled to 0.
   */
  rowFixed?: { modal: HTMLElement; left: number; top: number; scrollTop: number; range: number; bandTop: number; bandBottom: number };
}

/** A held row grip's scroll-driven motion, and the scroll range it was built for. */
interface Ride {
  animation: Animation;
  modal: HTMLElement;
  range: number;
}

const CENTRED = 'translate(-50%, -50%)';

/**
 * Actions that can be performed on rows/columns
 */
export type RowColAction =
  | { type: 'insert-row-above'; index: number }
  | { type: 'insert-row-below'; index: number }
  | { type: 'insert-col-left'; index: number }
  | { type: 'insert-col-right'; index: number }
  | { type: 'move-row'; fromIndex: number; toIndex: number }
  | { type: 'move-col'; fromIndex: number; toIndex: number }
  | { type: 'duplicate-row'; index: number; count?: number }
  | { type: 'duplicate-col'; index: number; count?: number }
  | { type: 'delete-row'; index: number; count?: number }
  | { type: 'delete-col'; index: number; count?: number }
  | { type: 'toggle-heading' }
  | { type: 'toggle-heading-column' };

export interface TableRowColControlsOptions {
  grid: HTMLElement;
  overlay?: HTMLElement;
  scrollContainer?: HTMLElement;
  getColumnCount: () => number;
  getRowCount: () => number;
  isHeadingRow: () => boolean;
  isHeadingColumn: () => boolean;
  onAction: (action: RowColAction) => void;
  /** Wipe the content of every cell in the grip's rows/columns (colors survive). */
  onClearContents: (type: 'row' | 'col', index: number, count: number) => void;
  /** Paint every cell in the grip's rows/columns. */
  onColorChange: (type: 'row' | 'col', index: number, color: string | null, mode: CellColorMode, count: number) => void;
  onDragStateChange?: (isDragging: boolean, dragType: 'row' | 'col' | null, dragIndex: number) => void;
  onGripClick?: (type: 'row' | 'col', index: number) => void;
  onGripPopoverClose?: () => void;
  /** Can this row/column be dragged at all? See TableDragOptions.canDrag. */
  canDrag?: (type: 'row' | 'col', index: number) => boolean;
  /** Can the dragged row/column land here? See TableDragOptions.canDrop. */
  canDrop?: (type: 'row' | 'col', fromIndex: number, toIndex: number) => boolean;
  i18n: I18n;
}

export const GRIP_CAPSULE_CLASSES = [
  'absolute',
  'z-3',
  'rounded-(--blok-radius-control-sm)',
  'cursor-pointer',
  'select-none',
  'border-solid',
  'bg-clip-padding',
  // The grip is placed with translate(-50%, -50%), so its top-left corner is its centre point.
  'origin-top-left',
  'transition-[opacity,scale,background-color,width,height]',
  'duration-100',
  'ease-in-out',
  'group',
  'flex',
  'items-center',
  'justify-center',
  'overflow-hidden',
];

export const GRIP_IDLE_CLASSES = [
  'bg-gray-300',
  'opacity-0',
  'scale-70',
  'pointer-events-none',
];

export const GRIP_VISIBLE_CLASSES = [
  'bg-gray-300',
  'opacity-100',
  'scale-100',
  'pointer-events-auto',
];

export const GRIP_ACTIVE_CLASSES = [
  'bg-blue-500',
  'text-white',
  'opacity-100',
  'scale-100',
  'pointer-events-auto',
];

/**
 * The column grip sits on the top row. A merged cell below it shares no edge
 * with that grip, so its columns get the usual one-column grip.
 */
const colGripSpan = (row: number, colSpan: number): number => row > 0 ? 1 : colSpan;

/**
 * Manages row and column grip handles with popover menus and drag-to-reorder.
 */
export class TableRowColControls {
  private grid: HTMLElement;
  private overlay: HTMLElement | undefined;
  private scrollContainer: HTMLElement | undefined;
  private getColumnCount: () => number;
  private getRowCount: () => number;
  private isHeadingRow: () => boolean;
  private isHeadingColumn: () => boolean;
  private onAction: (action: RowColAction) => void;
  private onClearContents: (type: 'row' | 'col', index: number, count: number) => void;
  private onColorChange: (type: 'row' | 'col', index: number, color: string | null, mode: CellColorMode, count: number) => void;
  private onGripClick: ((type: 'row' | 'col', index: number) => void) | undefined;
  private onGripPopoverClose: (() => void) | undefined;
  private i18n: I18n;

  private colGrips: HTMLElement[] = [];
  private rowGrips: HTMLElement[] = [];
  private popoverState: PopoverState = { popover: null, grip: null };
  private lockedGrip: HTMLElement | null = null;
  /** The axis of the running row or column drag. */
  private draggedType: 'row' | 'col' | null = null;
  /** The other axis's grip a drop showed under the still pointer, while the moved grip is locked. */
  private dropHoverType: 'row' | 'col' | null = null;
  private boundUnlockGrip: (e: PointerEvent) => void;
  private hideTimeout: ReturnType<typeof setTimeout> | null = null;
  private activeColGripIndex = -1;
  private activeRowGripIndex = -1;
  /** Row/col of the cell holding the caret. Its grips stay up whatever the pointer hovers. */
  private pinnedRowIndex = -1;
  private pinnedColIndex = -1;
  /**
   * How many rows/cols the hovered and the pinned grip stand for. A merged cell
   * acts as one cell: one grip per axis, centred on it, acting on every row/col it covers.
   */
  private hoverRowSpan = 1;
  private hoverColSpan = 1;
  private pinnedRowSpan = 1;
  private pinnedColSpan = 1;
  private isInsideTable = false;
  private rowResizeObserver: ResizeObserver | null = null;
  private rides = new Map<HTMLElement, Ride>();
  /** Null for a finger and while a button is held: then the grips stay where they are. */
  private mouse: StillMouse | null = null;

  private drag: TableRowColDrag;
  private canDrag: ((type: 'row' | 'col', index: number) => boolean) | undefined;
  private isRejectionTooltipShown = false;

  private boundMouseOver: (e: MouseEvent) => void;
  private boundMouseLeave: (e: MouseEvent) => void;
  private boundPointerDown: (e: PointerEvent) => void;
  private readonly keepMouse = ({ pointerType, buttons, clientX, clientY, target }: PointerEvent): void => {
    this.mouse = pointerType === 'mouse' && buttons === 0 ? { x: clientX, y: clientY, over: target } : null;
  };
  private readonly forgetMouse = (): void => {
    this.mouse = null;
  };
  private boundScrollHandler: (() => void) | null = null;
  private boundModalScrollHandler: ((e: Event) => void) | null = null;

  constructor(options: TableRowColControlsOptions) {
    this.grid = options.grid;
    this.overlay = options.overlay;
    this.scrollContainer = options.scrollContainer;
    this.getColumnCount = options.getColumnCount;
    this.getRowCount = options.getRowCount;
    this.isHeadingRow = options.isHeadingRow;
    this.isHeadingColumn = options.isHeadingColumn;
    this.onAction = options.onAction;
    this.onClearContents = options.onClearContents;
    this.onColorChange = options.onColorChange;
    this.onGripClick = options.onGripClick;
    this.onGripPopoverClose = options.onGripPopoverClose;
    this.canDrag = options.canDrag;
    this.i18n = options.i18n;

    this.drag = new TableRowColDrag({
      grid: this.grid,
      onAction: this.onAction,
      onDragStateChange: (isDragging, dragType, dragIndex, dropPoint) => {
        this.handleDragStateChange(isDragging, dragType, dropPoint);
        options.onDragStateChange?.(isDragging, dragType, dragIndex);
      },
      canDrag: options.canDrag,
      canDrop: options.canDrop,
      onDragRejected: (type, index) => this.explainDragRejected(type, index),
    });

    this.boundMouseOver = this.handleMouseOver.bind(this);
    this.boundMouseLeave = this.handleMouseLeave.bind(this);
    this.boundPointerDown = this.handlePointerDown.bind(this);
    this.boundUnlockGrip = this.handleUnlockGrip.bind(this);

    this.createGrips();

    this.grid.addEventListener('mouseover', this.boundMouseOver);
    // A merged cell covers several rows/cols, and mouseover fires only on entry.
    this.grid.addEventListener('mousemove', this.boundMouseOver);
    this.grid.addEventListener('mouseleave', this.boundMouseLeave);
    MOUSE_EVENTS.forEach(name => document.addEventListener(name, this.keepMouse, { capture: true, passive: true }));
    document.documentElement.addEventListener('mouseleave', this.forgetMouse);
  }

  /**
   * Recreate grips after structural changes (row/column add/delete/move).
   * Preserves the active grip state when a popover is open so the grip
   * remains visible after being recreated.
   */
  public refresh(): void {
    const popoverGripInfo = this.popoverState.grip
      ? this.detectGripType(this.popoverState.grip)
      : null;

    this.destroyGrips();
    this.createGrips();

    if (!popoverGripInfo) {
      return;
    }

    const newGrip = popoverGripInfo.type === 'col'
      ? this.colGrips[popoverGripInfo.index]
      : this.rowGrips[popoverGripInfo.index];

    if (!newGrip) {
      return;
    }

    this.popoverState.grip = newGrip;
    this.hideAllGripsExcept(newGrip);
    this.applyActiveClasses(newGrip);
    sizeGrip(newGrip, popoverGripInfo.type, true);
  }

  /**
   * Set a specific grip to active (blue) state without opening the popover.
   * Hides all other grips.
   */
  public setActiveGrip(type: 'row' | 'col', index: number): void {
    const grip = type === 'col'
      ? this.colGrips[index]
      : this.rowGrips[index];

    if (!grip) {
      return;
    }

    this.unlockGrip();
    this.clearHideTimeout();
    this.hideAllGripsExcept(grip);
    this.applyActiveClasses(grip);
    sizeGrip(grip, type, true);

    this.lockedGrip = grip;

    document.addEventListener('pointerdown', this.boundUnlockGrip);
  }

  /**
   * Keep the grips of `cell` visible on top of the hover pair. Pass null to release them.
   */
  public pinCell(cell: { row: number; col: number; rowSpan?: number; colSpan?: number } | null): void {
    const prevRow = this.pinnedRowIndex;
    const prevCol = this.pinnedColIndex;

    this.pinnedRowIndex = cell?.row ?? -1;
    this.pinnedColIndex = cell?.col ?? -1;
    this.pinnedRowSpan = cell?.rowSpan ?? 1;
    this.pinnedColSpan = colGripSpan(this.pinnedRowIndex, cell?.colSpan ?? 1);

    if (prevCol >= 0 && prevCol !== this.pinnedColIndex && prevCol !== this.activeColGripIndex && prevCol < this.colGrips.length) {
      this.applyIdleClasses(this.colGrips[prevCol]);
      this.positionGrip('col', prevCol);
    }
    if (prevRow >= 0 && prevRow !== this.pinnedRowIndex && prevRow !== this.activeRowGripIndex && prevRow < this.rowGrips.length) {
      this.applyIdleClasses(this.rowGrips[prevRow]);
      this.positionGrip('row', prevRow);
    }

    this.showPinnedGrips();
  }

  private showPinnedGrips(): void {
    this.syncPinnedGrip('col');
    this.syncPinnedGrip('row');
  }

  /**
   * Show the pinned grip of one axis, at its span. When the hovered grip's rows
   * overlap the pinned grip's rows, the pinned one hides: they would stack.
   */
  private syncPinnedGrip(type: 'row' | 'col'): void {
    // An open menu or a locked grip shows only its own grip.
    if (this.isGripInteractionLocked()) {
      return;
    }

    const pinned = type === 'row' ? this.pinnedRowIndex : this.pinnedColIndex;
    const span = type === 'row' ? this.pinnedRowSpan : this.pinnedColSpan;
    const active = type === 'row' ? this.activeRowGripIndex : this.activeColGripIndex;
    const activeSpan = type === 'row' ? this.hoverRowSpan : this.hoverColSpan;
    const grip = (type === 'row' ? this.rowGrips : this.colGrips)[pinned];

    if (grip === undefined) {
      return;
    }

    this.positionGrip(type, pinned);

    if (active >= 0 && active !== pinned && active < pinned + span && pinned < active + activeSpan) {
      this.applyIdleClasses(grip);

      return;
    }

    // No fade: the grips mark the caret cell like its box does, and a fade replays after every undo rebuild.
    if (!grip.hasAttribute('data-blok-table-grip-visible')) {
      this.applyVisibleClasses(grip, true);
    }
  }

  /**
   * How many rows/cols a grip stands for right now. Hover wins over the pin:
   * the grip under the pointer describes what the pointer is on.
   */
  private getGripSpan(type: 'row' | 'col', index: number): number {
    if (type === 'row') {
      if (index === this.activeRowGripIndex) {
        return this.hoverRowSpan;
      }

      return index === this.pinnedRowIndex ? this.pinnedRowSpan : 1;
    }

    if (index === this.activeColGripIndex) {
      return this.hoverColSpan;
    }

    return index === this.pinnedColIndex ? this.pinnedColSpan : 1;
  }

  private handleUnlockGrip(e: PointerEvent): void {
    document.removeEventListener('pointerdown', this.boundUnlockGrip);

    if (this.lockedGrip) {
      this.applyIdleClasses(this.lockedGrip);
      this.lockedGrip = null;
    }
    this.dropHoverType = null;

    this.showPinnedGrips();

    // Re-evaluate grip visibility: the preceding mouseover was blocked
    // by isGripInteractionLocked(). Check if pointer is over a table cell.
    const target = e.target instanceof HTMLElement ? e.target : null;
    const cell = target ? this.findOwnCell(target) : null;

    if (cell) {
      const position = this.getPointerPosition(cell);

      if (position) {
        this.clearHideTimeout();
        this.showColGrip(position.col, position.colSpan);
        this.showRowGrip(position.row, position.rowSpan);
        this.isInsideTable = true;
      }
    }
  }

  private unlockGrip(): void {
    document.removeEventListener('pointerdown', this.boundUnlockGrip);
    this.lockedGrip = null;
    this.dropHoverType = null;
  }

  /** The grip a drop showed goes with the pointer, as a hover grip does. The locked grip stays. */
  private hideDropHoverGrip(): void {
    const type = this.dropHoverType;

    if (type === null) {
      return;
    }

    this.dropHoverType = null;
    this.clearHideTimeout();
    this.hideTimeout = setTimeout(() => {
      this.hideTimeout = null;
      if (type === 'col') {
        this.hideColGrip();
      } else {
        this.hideRowGrip();
      }
    }, HIDE_DELAY_MS);
  }

  /**
   * Return the indices of the currently visible grips, or null if none are active.
   */
  public getVisibleGripIndices(): { col: number; row: number } | null {
    if (this.activeColGripIndex < 0 && this.activeRowGripIndex < 0) {
      return null;
    }

    return { col: this.activeColGripIndex, row: this.activeRowGripIndex };
  }

  /**
   * Programmatically restore grip visibility (e.g. after a DOM rebuild during undo).
   */
  public restoreVisibleGrips(col: number, row: number): void {
    // The indices were read before the rebuild. An undo can remove the row or
    // column they point at, so an index past the end shows nothing.
    const colIndex = col < this.colGrips.length ? col : -1;
    const rowIndex = row < this.rowGrips.length ? row : -1;

    // Set isInsideTable BEFORE showing grips so applyVisibleClasses()
    // skips the CSS opacity transition (no flash).
    this.isInsideTable = colIndex >= 0 || rowIndex >= 0;

    if (colIndex >= 0) {
      this.showColGrip(colIndex);
    }
    if (rowIndex >= 0) {
      this.showRowGrip(rowIndex);
    }
  }

  public get isPopoverOpen(): boolean {
    return this.popoverState.popover !== null;
  }

  public destroy(): void {
    this.destroyPopover();
    this.unlockGrip();
    this.drag.cleanup();
    this.grid.removeEventListener('mouseover', this.boundMouseOver);
    this.grid.removeEventListener('mousemove', this.boundMouseOver);
    this.grid.removeEventListener('mouseleave', this.boundMouseLeave);
    MOUSE_EVENTS.forEach(name => document.removeEventListener(name, this.keepMouse, { capture: true }));
    document.documentElement.removeEventListener('mouseleave', this.forgetMouse);
    this.clearHideTimeout();
    this.destroyGrips();
  }

  private createGrips(): void {
    const colCount = this.getColumnCount();
    const rowCount = this.getRowCount();
    const gripContainer = this.overlay ?? this.grid;

    Array.from({ length: colCount }).forEach((_, i) => {
      const grip = this.createGripElement('col', i);

      this.colGrips.push(grip);
      gripContainer.appendChild(grip);
    });

    Array.from({ length: rowCount }).forEach((_, i) => {
      const grip = this.createGripElement('row', i);

      this.rowGrips.push(grip);
      gripContainer.appendChild(grip);
    });

    this.positionGrips();
    this.observeRowHeights();
    this.attachScrollListener();
    this.showPinnedGrips();
  }

  private attachScrollListener(): void {
    if (this.overlay && this.scrollContainer) {
      this.boundScrollHandler = () => this.positionGrips();
      this.scrollContainer.addEventListener('scroll', this.boundScrollHandler);
    }
    if (this.overlay) {
      // Scroll does not bubble, so the full-screen modal's own scroll is caught here.
      this.boundModalScrollHandler = (e: Event) => {
        if (e.target === this.scrollContainer || !(e.target instanceof Node) || !e.target.contains(this.grid)) {
          return;
        }
        if (e.target instanceof HTMLElement && e.target.hasAttribute(FULLSCREEN_ATTR)) {
          this.positionGrips();
        } else {
          this.followMouse();
        }
      };
      document.addEventListener('scroll', this.boundModalScrollHandler, { capture: true, passive: true });
    }
  }

  private detachScrollListener(): void {
    if (this.boundScrollHandler && this.scrollContainer) {
      this.scrollContainer.removeEventListener('scroll', this.boundScrollHandler);
      this.boundScrollHandler = null;
    }
    if (this.boundModalScrollHandler) {
      document.removeEventListener('scroll', this.boundModalScrollHandler, { capture: true });
      this.boundModalScrollHandler = null;
    }
  }

  private destroyGrips(): void {
    this.rowResizeObserver?.disconnect();
    this.rowResizeObserver = null;
    this.detachScrollListener();
    this.colGrips.forEach(g => g.remove());
    this.rowGrips.forEach((g) => {
      this.stopRide(g);
      g.remove();
    });
    this.colGrips = [];
    this.rowGrips = [];
    this.activeColGripIndex = -1;
    this.activeRowGripIndex = -1;
    this.hoverColSpan = 1;
    this.hoverRowSpan = 1;
    this.isInsideTable = false;
  }

  private createGripElement(type: 'row' | 'col', index: number): HTMLElement {
    const grip = document.createElement('div');
    const isDragLocked = this.canDrag !== undefined && !this.canDrag(type, index);

    grip.className = twMerge(GRIP_CAPSULE_CLASSES, GRIP_IDLE_CLASSES);
    grip.setAttribute(GRIP_ATTR, '');
    grip.setAttribute(type === 'col' ? GRIP_COL_ATTR : GRIP_ROW_ATTR, String(index));
    grip.setAttribute('contenteditable', 'false');
    // Chrome, not content: moving it (scroll, direction flip) is not an edit.
    grip.setAttribute(DATA_ATTR.mutationFree, 'true');
    grip.setAttribute('role', 'button');
    grip.setAttribute('tabindex', '0');
    grip.setAttribute('aria-haspopup', 'menu');
    // A locked grip advertises only the half of its contract that still works.
    grip.setAttribute(
      'aria-label',
      isDragLocked
        ? this.i18n.t('blockSettings.clickToOpenMenu')
        : `${this.i18n.t('blockSettings.dragToMove')}. ${this.i18n.t('blockSettings.clickToOpenMenu')}`
    );

    // A row/column locked inside a merge cannot be reordered, but the grip
    // still opens its menu. A grab cursor would promise a drag; a not-allowed
    // one reads as broken. A drag attempt gets a tooltip saying why instead.
    if (isDragLocked) {
      grip.setAttribute(GRIP_DRAG_DISABLED_ATTR, '');
      grip.style.cursor = 'pointer';
    }

    sizeGrip(grip, type, false);
    grip.style.transform = CENTRED;

    grip.appendChild(createGripDotsSvg(type === 'col' ? 'horizontal' : 'vertical'));

    grip.addEventListener('pointerdown', this.boundPointerDown);
    this.drag.watchTouch(grip);
    grip.addEventListener('mouseenter', () => {
      if (this.overlay) {
        this.clearHideTimeout();
      }
      if (this.isGripInteractionLocked()) {
        return;
      }
      expandGrip(grip, type);
      // Notion: on a grip, the other axis's pill goes. The next cell hovered brings it back.
      if (type === 'col') {
        this.hideRowGrip();
      } else {
        this.hideColGrip();
      }
    });
    grip.addEventListener('mouseleave', () => {
      if (this.isGripInteractionLocked()) {
        return;
      }
      collapseGrip(grip, type);
      if (this.overlay) {
        this.scheduleHideAll();
      }
    });

    // Grips are revealed by hovering their row/column, so keyboard focus has to
    // reveal them too — otherwise the tab stop lands on something at opacity 0.
    grip.addEventListener('focus', () => {
      this.clearHideTimeout();

      if (type === 'col') {
        this.showColGrip(index);
      } else {
        this.showRowGrip(index);
      }

      if (!this.isGripInteractionLocked()) {
        expandGrip(grip, type);
      }
    });
    grip.addEventListener('blur', () => {
      if (this.isGripInteractionLocked()) {
        return;
      }
      collapseGrip(grip, type);
      this.scheduleHideAll();
    });

    // The grip lives inside the block's contenteditable subtree: an unswallowed
    // Enter splits the block and Space types into it.
    grip.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') {
        return;
      }

      e.preventDefault();
      e.stopPropagation();
      this.openPopover(type, index);
    });

    return grip;
  }

  /**
   * Reposition grips to match current row/column layout.
   * Called after resize or structural changes.
   */
  public positionGrips(): void {
    const rows = ownRows(this.grid);
    const firstRow = rows[0];

    if (!firstRow) {
      return;
    }

    const edges = getCumulativeColEdges(this.grid);
    const direction = getElementDirection(this.grid);
    const frame = this.getGripFrame(direction);

    // Every read before the first write: a read after one lays out the whole table.
    const centers = this.rowGrips.map((_, i) => this.rowCenter(i, rows));

    this.colGrips.forEach((grip, i) => this.placeColGrip(grip, i, edges, direction, frame));
    this.rowGrips.forEach((grip, i) => this.placeRowGrip(grip, centers[i], frame));
  }

  private positionGrip(type: 'row' | 'col', index: number): void {
    const grip = (type === 'row' ? this.rowGrips : this.colGrips)[index];

    if (grip === undefined) {
      return;
    }

    const direction = getElementDirection(this.grid);
    const frame = this.getGripFrame(direction);

    if (type === 'row') {
      this.placeRowGrip(grip, this.rowCenter(index, ownRows(this.grid)), frame);
    } else {
      this.placeColGrip(grip, index, getCumulativeColEdges(this.grid), direction, frame);
    }
  }

  private placeColGrip(
    grip: HTMLElement,
    i: number,
    edges: number[],
    direction: 'ltr' | 'rtl',
    frame: GripFrame
  ): void {
    if (i + 1 >= edges.length) {
      return;
    }

    const end = Math.min(i + this.getGripSpan('col', i), edges.length - 1);
    const centerX = (colEdgeX(edges, i, direction) + colEdgeX(edges, end, direction)) / 2;
    const adjustedX = centerX + frame.gridOffset;
    const style = grip.style;

    const fixed = frame.colFixed;

    style.position = fixed === undefined ? '' : 'fixed';
    // Half of a held grip lies over the header (z-index 5 in tables.css).
    style.zIndex = fixed === undefined ? '' : '6';
    style.top = `${fixed?.top ?? frame.colGripY}px`;
    style.transform = CENTRED;

    if (!this.overlay) {
      style.left = `${adjustedX}px`;

      return;
    }

    // The overlay does not clip, and a hidden grip still takes up layout space.
    // A grip must fit whole inside the visible strip: a top-level scroller ends
    // at the editor's edge, and a grip hanging past it makes the page scroll sideways.
    const half = grip.offsetWidth / 2;
    const visibleStart = frame.visibleStart + half;
    const visibleEnd = frame.visibleStart + frame.visibleWidth - half;
    const isOutOfView = adjustedX < visibleStart || adjustedX > visibleEnd;

    style.visibility = isOutOfView ? 'hidden' : '';

    const left = isOutOfView ? Math.min(Math.max(adjustedX, visibleStart), visibleEnd) : adjustedX;

    style.left = `${left + (fixed?.originLeft ?? 0)}px`;
  }

  /** Where row grip `i` centers on its rows, or null when its row is gone. */
  private rowCenter(i: number, rows: ArrayLike<HTMLElement>): number | null {
    if (i >= rows.length) {
      return null;
    }

    // Only a grip standing for a merged cell spans rows; an idle one stays in
    // its own row, or grip 0 of a rowspan would sit on top of grip 1.
    const first = rows[i];
    const last = rows[Math.min(i + this.getGripSpan('row', i), rows.length) - 1];

    return (first.offsetTop + last.offsetTop + last.offsetHeight) / 2;
  }

  private placeRowGrip(grip: HTMLElement, centerY: number | null, frame: GripFrame): void {
    if (centerY === null) {
      return;
    }

    const style = grip.style;

    const fixed = frame.rowFixed;

    style.transform = CENTRED;

    if (fixed === undefined) {
      this.stopRide(grip);
      style.position = '';
      style.visibility = '';
      style.left = `${frame.rowGripX}px`;
      style.top = `${centerY}px`;

      return;
    }

    const y = fixed.top + centerY - fixed.scrollTop;
    const half = GRIP_PILL_LENGTH / 2;
    // Fixed, so the modal no longer clips it: a row out of view would show over the backdrop.
    const isOutOfView = y - half < fixed.bandTop || y + half > fixed.bandBottom;
    const rides = !isOutOfView && this.rideScroll(grip, fixed);

    if (!rides) {
      this.stopRide(grip);
    }
    style.position = 'fixed';
    style.left = `${fixed.left}px`;
    // A riding grip is placed for scroll 0 and the ride moves it from there.
    style.top = `${rides ? fixed.top + centerY : y}px`;
    style.visibility = isOutOfView ? 'hidden' : '';
  }

  /**
   * Moves a fixed row grip with the modal's scroll, in step with it. Placed
   * from the scroll event alone it trails its row on a fast scroll.
   * False where there is no ScrollTimeline: the scroll listener re-places it.
   */
  private rideScroll(grip: HTMLElement, fixed: NonNullable<GripFrame['rowFixed']>): boolean {
    if (typeof ScrollTimeline !== 'function') {
      return false;
    }
    const ride = this.rides.get(grip);

    // Closing the modal cancels every animation in it, so a kept ride may be dead.
    if (ride?.modal === fixed.modal && ride.range === fixed.range && ride.animation.playState !== 'idle') {
      return true;
    }
    ride?.animation.cancel();
    this.rides.set(grip, {
      modal: fixed.modal,
      range: fixed.range,
      animation: grip.animate(
        [{ translate: '0 0' }, { translate: `0 ${-fixed.range}px` }],
        { timeline: new ScrollTimeline({ source: fixed.modal, axis: 'block' }), fill: 'both' }
      ),
    });

    return true;
  }

  private stopRide(grip: HTMLElement): void {
    this.rides.get(grip)?.animation.cancel();
    this.rides.delete(grip);
  }

  /**
   * Where the grid and the visible strip sit inside the grip container.
   * A frame line starts at the grid edge and runs inward, so a grip centred on
   * it sits BORDER_WIDTH / 2 inside that edge.
   * Row grips ride the grid's visible inline-start edge: the grid's own edge,
   * or the scroller's once the grid scrolls past it. A top-level scroller
   * reaches past the wrapper to the editor's edge (table-bleed.ts).
   */
  private getGripFrame(direction: 'ltr' | 'rtl'): GripFrame {
    const scroller = this.overlay ? this.scrollContainer : undefined;
    const colGripY = BORDER_WIDTH / 2;

    if (!scroller) {
      const gridWidth = this.grid.offsetWidth;

      return { gridOffset: 0, visibleStart: 0, visibleWidth: Infinity, rowGripX: gridX(BORDER_WIDTH / 2, gridWidth, direction), colGripY };
    }

    if (direction === 'ltr') {
      const gridOffset = -scroller.scrollLeft;
      const visibleStart = scroller.offsetLeft;

      return this.pinToModalEdges({ gridOffset, visibleStart, visibleWidth: scroller.clientWidth, rowGripX: Math.max(gridOffset, visibleStart) + BORDER_WIDTH / 2, colGripY }, direction);
    }

    const containerLeft = (this.overlay ?? scroller).getBoundingClientRect().left;
    const scrollerRect = scroller.getBoundingClientRect();
    const gridRect = this.grid.getBoundingClientRect();

    return this.pinToModalEdges({
      gridOffset: gridRect.left - containerLeft,
      visibleStart: scrollerRect.left - containerLeft,
      visibleWidth: scroller.clientWidth,
      rowGripX: Math.min(gridRect.right, scrollerRect.right) - containerLeft - BORDER_WIDTH / 2,
      colGripY,
    }, direction);
  }

  /**
   * In full screen the modal clips the table, and its scroller runs past the
   * grid to the modal edges. A grip whose table border scrolled away hangs from
   * the modal's visible edge instead: the start side, or the header's bottom line.
   * Both sit centred on that line. They are fixed for it: the modal clips at its
   * start edge, and the header covers anything in the table's own layer.
   */
  private pinToModalEdges(frame: GripFrame, direction: 'ltr' | 'rtl'): GripFrame {
    const modal = this.grid.closest<HTMLElement>(`[${FULLSCREEN_ATTR}]`);
    const header = modal?.querySelector<HTMLElement>(FULLSCREEN_HEADER_SELECTOR) ?? null;

    if (this.overlay === undefined || modal === null || header === null) {
      return frame;
    }
    const origin = this.overlay.getBoundingClientRect();
    const box = modal.getBoundingClientRect();
    const start = box.left + modal.clientLeft - origin.left;
    const end = start + modal.clientWidth;
    // Not the header's own rect: it is fixed inside the table root, and the
    // opening transform on that root moves it off the modal's top (tables.css).
    const headerBottom = box.top + modal.clientTop + header.offsetHeight;
    const top = headerBottom - origin.top;
    const rowLine = direction === 'ltr' ? frame.gridOffset : frame.gridOffset + this.grid.offsetWidth;
    const rowStuck = direction === 'ltr' ? rowLine < start : rowLine > end;
    const colStuck = frame.colGripY < top;
    const pinned = { ...frame, visibleStart: start, visibleWidth: end - start };

    if (rowStuck) {
      pinned.rowGripX = direction === 'ltr' ? start : end;
      pinned.rowFixed = {
        modal,
        left: pinned.rowGripX + origin.left,
        top: origin.top + modal.scrollTop,
        scrollTop: modal.scrollTop,
        range: modal.scrollHeight - modal.clientHeight,
        bandTop: headerBottom,
        bandBottom: box.top + modal.clientTop + modal.clientHeight,
      };
    }
    if (colStuck) {
      pinned.colGripY = top;
      // Centred on the header's border-bottom, the last pixel of its box.
      pinned.colFixed = { top: headerBottom - BORDER_WIDTH / 2, originLeft: origin.left };
    }

    return pinned;
  }

  /**
   * Set up ResizeObserver to watch for row height changes and reposition grips.
   */
  private observeRowHeights(): void {
    this.rowResizeObserver?.disconnect();

    this.rowResizeObserver = new ResizeObserver(() => {
      this.positionGrips();
    });

    const rows = ownRows(this.grid);

    rows.forEach(row => {
      this.rowResizeObserver?.observe(row);
    });
  }

  private isGripInteractionLocked(): boolean {
    return this.popoverState.popover !== null || this.lockedGrip !== null;
  }

  private handleMouseOver(e: MouseEvent): void {
    if (this.isGripInteractionLocked()) {
      return;
    }

    const target = e.target as HTMLElement;
    const cell = this.findOwnCell(target);

    if (cell) {
      this.showGripsOf(cell);
    }
  }

  /**
   * The browser sends no mouse event when the page moves under a mouse at rest,
   * so the row under it comes from the table's own sizes.
   */
  private followMouse(): void {
    const at = this.mouse;

    if (at === null || this.isGripInteractionLocked() || this.draggedType !== null) {
      return;
    }
    const rows = ownRows(this.grid);
    const row = rowAtY(rows, at.y - this.grid.getBoundingClientRect().top);
    const wasOnCell = at.over instanceof Element && this.findOwnCell(at.over) !== null;

    if (row < 0) {
      this.mouse = { x: at.x, y: at.y, over: null };
      if (wasOnCell && this.hideTimeout === null) {
        this.scheduleHideAll();
      }

      return;
    }
    const isShown = row >= this.activeRowGripIndex && row < this.activeRowGripIndex + this.hoverRowSpan;

    if (at.isCovered === true || (wasOnCell && isShown)) {
      return;
    }
    const hit = (wasOnCell ? this.cellBelow(rows[row], at.x) : null) ?? document.elementFromPoint(at.x, at.y);
    const cell = hit === null ? null : this.findOwnCell(hit);
    // A grip scrolls away from the mouse. Anything else that is no cell stays: asking again walks every cell.
    const isCovered = cell === null && !hit?.closest(`[${GRIP_ATTR}]`);

    this.mouse = { x: at.x, y: at.y, over: cell, isCovered };
    if (cell !== null) {
      this.showGripsOf(cell);
    }
  }

  /** The cell of `row` in the hovered column, or null where a merge puts another cell under the mouse. */
  private cellBelow(row: HTMLElement, x: number): HTMLElement | null {
    const cell = rowCells(row).find(own => own.getAttribute(CELL_COL_ATTR) === String(this.activeColGripIndex));
    const box = cell?.getBoundingClientRect();

    return cell !== undefined && box !== undefined && x >= box.left && x < box.right ? cell : null;
  }

  private showGripsOf(cell: HTMLElement): void {
    this.clearHideTimeout();

    const position = this.getPointerPosition(cell);

    if (!position) {
      return;
    }

    this.showColGrip(position.col, position.colSpan);
    this.showRowGrip(position.row, position.rowSpan);
    this.isInsideTable = true;
  }

  private handleMouseLeave(): void {
    if (this.isGripInteractionLocked()) {
      this.hideDropHoverGrip();

      return;
    }

    this.scheduleHideAll();
  }

  /**
   * The cell of THIS table that contains `target`. Inside a nested table the
   * closest cell belongs to the inner table and carries its coordinates.
   */
  private findOwnCell(target: Element): HTMLElement | null {
    const cell = target.closest<HTMLElement>(`[${CELL_ATTR}]`);
    const row = cell?.parentElement;

    if (!cell || !row) {
      return null;
    }

    if (Array.from(ownRows(this.grid)).includes(row)) {
      return cell;
    }

    return this.findOwnCell(row);
  }

  /**
   * The cell under the pointer. A merged cell counts as one cell: its origin
   * and the rows/cols it covers.
   */
  private getPointerPosition(cell: HTMLElement): { row: number; col: number; rowSpan: number; colSpan: number } | null {
    const position = this.getCellPosition(cell);

    if (!position) {
      return null;
    }

    return {
      ...position,
      rowSpan: (cell as HTMLTableCellElement).rowSpan || 1,
      colSpan: colGripSpan(position.row, (cell as HTMLTableCellElement).colSpan || 1),
    };
  }

  private getCellPosition(cell: HTMLElement): { row: number; col: number } | null {
    const rowAttr = cell.getAttribute(CELL_ROW_ATTR);
    const colAttr = cell.getAttribute(CELL_COL_ATTR);

    if (rowAttr === null || colAttr === null) {
      return null;
    }

    const row = parseInt(rowAttr, 10);
    const col = parseInt(colAttr, 10);

    if (isNaN(row) || isNaN(col)) {
      return null;
    }

    return { row, col };
  }

  /**
   * Show or hide all grip elements by toggling display.
   * Used to hide grips during add-button drag operations.
   * Preserves visibility of the grip with an active popover.
   */
  public setGripsDisplay(visible: boolean): void {
    const display = visible ? '' : 'none';

    [...this.colGrips, ...this.rowGrips].forEach(grip => {
      const el: HTMLElement = grip;

      // Don't hide the grip that has an active popover
      if (!visible && grip === this.popoverState.grip) {
        return;
      }

      el.style.display = display;
    });
  }

  /**
   * Immediately hide all grips (no delay). Used when the table's size starts to change.
   */
  public hideAllGrips(): void {
    this.clearHideTimeout();
    this.hideColGrip();
    this.hideRowGrip();
    this.isInsideTable = false;
  }

  private showColGrip(index: number, span = 1): void {
    if (this.activeColGripIndex === index && this.hoverColSpan === span) {
      return;
    }

    this.hideColGrip();
    this.activeColGripIndex = index;
    this.hoverColSpan = span;
    this.applyVisibleClasses(this.colGrips[index]);
    this.positionGrip('col', index);
    this.syncPinnedGrip('col');
  }

  private hideColGrip(): void {
    const prev = this.activeColGripIndex;

    if (prev >= 0 && prev < this.colGrips.length && prev !== this.pinnedColIndex) {
      this.applyIdleClasses(this.colGrips[prev]);
    }

    this.activeColGripIndex = -1;
    this.hoverColSpan = 1;
    this.positionGrip('col', prev);
    this.syncPinnedGrip('col');
  }

  private showRowGrip(index: number, span = 1): void {
    if (this.activeRowGripIndex === index && this.hoverRowSpan === span) {
      return;
    }

    this.hideRowGrip();
    this.activeRowGripIndex = index;
    this.hoverRowSpan = span;
    this.applyVisibleClasses(this.rowGrips[index]);
    this.positionGrip('row', index);
    this.syncPinnedGrip('row');
  }

  private hideRowGrip(): void {
    const prev = this.activeRowGripIndex;

    if (prev >= 0 && prev < this.rowGrips.length && prev !== this.pinnedRowIndex) {
      this.applyIdleClasses(this.rowGrips[prev]);
    }

    this.activeRowGripIndex = -1;
    this.hoverRowSpan = 1;
    this.positionGrip('row', prev);
    this.syncPinnedGrip('row');
  }

  private applyVisibleClasses(grip: HTMLElement, instant = this.isInsideTable): void {
    const el = grip;
    const isCol = el.hasAttribute(GRIP_COL_ATTR);
    const type: 'col' | 'row' = isCol ? 'col' : 'row';

    sizeGrip(el, type, false);

    if (instant) {
      el.style.transition = 'none';
    }

    el.className = twMerge(GRIP_CAPSULE_CLASSES, GRIP_VISIBLE_CLASSES);
    el.setAttribute('data-blok-table-grip-visible', '');

    if (instant) {
      el.offsetHeight;
      el.style.transition = '';
    }

    const svg = el.querySelector('svg');

    if (svg) {
      svg.classList.remove('text-white', 'opacity-100');
      svg.classList.add('text-gray-400', 'opacity-0');
    }
  }

  private applyActiveClasses(grip: HTMLElement): void {
    Object.assign(grip, { className: twMerge(GRIP_CAPSULE_CLASSES, GRIP_ACTIVE_CLASSES) });
    grip.setAttribute('data-blok-table-grip-visible', '');

    const svg = grip.querySelector('svg');

    if (svg) {
      svg.classList.remove('text-gray-400', 'opacity-0');
      svg.classList.add('text-white', 'opacity-100');
    }
  }

  private hideAllGripsExcept(activeGrip: HTMLElement): void {
    [...this.colGrips, ...this.rowGrips].forEach(grip => {
      if (grip !== activeGrip) {
        this.applyIdleClasses(grip);
      }
    });
  }

  private applyIdleClasses(grip: HTMLElement): void {
    const el = grip;
    const isCol = el.hasAttribute(GRIP_COL_ATTR);
    const type: 'col' | 'row' = isCol ? 'col' : 'row';
    // Same size as the visible pill: size is in the transition list, so any
    // difference would play on reveal as a blob shrinking into the pill.

    if (this.isInsideTable) {
      el.style.transition = 'none';
    }

    sizeGrip(el, type, false);
    el.className = twMerge(GRIP_CAPSULE_CLASSES, GRIP_IDLE_CLASSES);
    el.removeAttribute('data-blok-table-grip-visible');

    const svg = el.querySelector('svg');

    if (svg) {
      svg.classList.add('opacity-0');
      svg.classList.remove('opacity-100');
    }

    if (this.isInsideTable) {
      el.offsetHeight;
      el.style.transition = '';
    }
  }

  private handleDragStateChange(isDragging: boolean, dragType: 'row' | 'col' | null, dropPoint?: DropPoint): void {
    [...this.colGrips, ...this.rowGrips].forEach(grip => {
      const el: HTMLElement = grip;

      el.style.display = isDragging ? 'none' : '';
    });

    if (isDragging) {
      this.draggedType = dragType;

      return;
    }

    const crossType = this.draggedType === 'row' ? 'col' : 'row';

    this.draggedType = null;

    if (dropPoint !== undefined && this.lockedGrip !== null) {
      this.showDropHoverGrip(crossType, dropPoint);
    }
  }

  /**
   * Notion: after a drop the cell under the still pointer shows its grip on the
   * other axis, next to the moved row's or column's selected grip.
   */
  private showDropHoverGrip(type: 'row' | 'col', point: DropPoint): void {
    // The table's own controls (the full screen button) can sit over the cell.
    const cell = document.elementsFromPoint(point.x, point.y)
      .map(hit => this.findOwnCell(hit))
      .find(found => found !== null) ?? null;
    const position = cell === null ? null : this.getPointerPosition(cell);

    if (position === null) {
      return;
    }

    // The index from before the drag may still be set; showing the same index would then do nothing.
    if (type === 'col') {
      this.hideColGrip();
      this.showColGrip(position.col, position.colSpan);
    } else {
      this.hideRowGrip();
      this.showRowGrip(position.row, position.rowSpan);
    }
    this.dropHoverType = type;
    this.isInsideTable = true;
  }

  private scheduleHideAll(): void {
    this.hideTimeout = setTimeout(() => {
      this.hideColGrip();
      this.hideRowGrip();
      this.isInsideTable = false;
      this.hideTimeout = null;
      this.showPinnedGrips();
    }, HIDE_DELAY_MS);
  }

  private clearHideTimeout(): void {
    if (this.hideTimeout !== null) {
      clearTimeout(this.hideTimeout);
      this.hideTimeout = null;
    }
  }

  // ── Click / Drag discrimination ──────────────────────────────

  private handlePointerDown(e: PointerEvent): void {
    const target = e.target as HTMLElement;
    const grip = target.closest<HTMLElement>(`[${GRIP_ATTR}]`);

    if (!grip) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    const detected = this.detectGripType(grip);

    if (!detected) {
      return;
    }

    void this.drag
      .beginTracking(detected.type, detected.index, e.clientX, e.clientY)
      .then(wasDrag => {
        if (this.isRejectionTooltipShown) {
          this.isRejectionTooltipShown = false;
          hideTooltip();
        }

        if (!wasDrag) {
          this.openPopover(detected.type, detected.index);
        }
      });
  }

  private explainDragRejected(type: 'row' | 'col', index: number): void {
    const grip = type === 'col' ? this.colGrips[index] : this.rowGrips[index];

    if (grip === undefined) {
      return;
    }

    // Row grips sit at the inline start, so the tip goes outside the table.
    const rowPlacement = getElementDirection(this.grid) === 'rtl' ? 'right' : 'left';

    this.isRejectionTooltipShown = true;
    showReadout(
      grip,
      this.i18n.t(type === 'col' ? 'tools.table.columnLockedByMerge' : 'tools.table.rowLockedByMerge'),
      { placement: type === 'col' ? 'top' : rowPlacement }
    );
  }

  private detectGripType(grip: HTMLElement): { type: 'row' | 'col'; index: number } | null {
    const colStr = grip.getAttribute(GRIP_COL_ATTR);

    if (colStr !== null) {
      return { type: 'col', index: Number(colStr) };
    }

    const rowStr = grip.getAttribute(GRIP_ROW_ATTR);

    if (rowStr !== null) {
      return { type: 'row', index: Number(rowStr) };
    }

    return null;
  }

  // ── Popover menus ────────────────────────────────────────────

  private openPopover(type: 'row' | 'col', index: number): void {
    const grip = type === 'col' ? this.colGrips[index] : this.rowGrips[index];

    // Rebuilding would replay the open animation; the menu is already there.
    if (this.popoverState.popover !== null && grip !== undefined && this.popoverState.grip === grip) {
      return;
    }

    this.popoverState = createGripPopover(
      type,
      index,
      this.getGripSpan(type, index),
      { col: this.colGrips, row: this.rowGrips },
      {
        getColumnCount: this.getColumnCount,
        getRowCount: this.getRowCount,
        isHeadingRow: this.isHeadingRow,
        isHeadingColumn: this.isHeadingColumn,
        onAction: this.onAction,
        onClearContents: this.onClearContents,
        onColorChange: this.onColorChange,
        i18n: this.i18n,
      },
      {
        clearHideTimeout: () => this.clearHideTimeout(),
        hideAllGripsExcept: (grip) => this.hideAllGripsExcept(grip),
        applyActiveClasses: (grip) => this.applyActiveClasses(grip),
        applyVisibleClasses: (grip) => this.applyVisibleClasses(grip),
        scheduleHideAll: () => this.scheduleHideAll(),
        destroyPopover: () => this.destroyPopover(),
        onGripPopoverClose: this.onGripPopoverClose,
      }
    );

    // Show after storing state so callbacks (e.g. onGripClick → setGripsDisplay)
    // see the updated popoverState.grip reference
    this.popoverState.popover?.show();
    this.onGripClick?.(type, index);
  }

  private destroyPopover(): void {
    if (this.popoverState.popover !== null) {
      const popoverRef = this.popoverState.popover;

      this.popoverState = { popover: null, grip: null };
      popoverRef.destroy();
    }
  }
}
