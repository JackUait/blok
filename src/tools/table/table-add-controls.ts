import type { I18n } from '../../../types/api';
import { DATA_ATTR } from '../../components/constants/data-attributes';
import { IconPlus20 } from '../../components/icons';
import { createTooltipContent } from '../../components/modules/toolbar/tooltip';
import { hide as hideTooltip, onHover, showReadout } from '../../components/utils/tooltip';
import { twMerge } from '../../components/utils/tw';
import { getElementDirection } from '../../components/utils/direction';
import type { TextDirection } from '../../components/utils/direction';

import { inlineAxis, measureLastColumnWidth, measureLastRowHeight, scrollToInlineEnd } from './table-direction';
import { isTableBleeding } from './table-bleed';
import { AUTO_SCROLL_GAIN_PER_SECOND, AUTO_SCROLL_VIEWPORT_BAND, COLUMN_HOLD_FIRST_STEP_MS, COLUMN_HOLD_STEP_MS, revealBottom, verticalPort } from './table-scroll-port';

const ADD_ROW_ATTR = 'data-blok-table-add-row';
const ADD_COL_ATTR = 'data-blok-table-add-col';
const HIDE_DELAY_MS = 150;
/** Space between the grid and each add bar. The bar overhangs the tool root's 20px end padding by 2px. */
const ADD_BAR_GAP = 6;
/** The add bars' hit area across the bar. */
const ADD_BAR_HIT = 32;
const ADD_BAR_OFFSET = `-${ADD_BAR_HIT + ADD_BAR_GAP}px`;
/** The thumb under a wide table (table-scroll-thumb.ts). While it is held, the bars stay hidden. */
const HELD_THUMB_SELECTOR = ':scope > [data-blok-table-thumb-rail] > [data-blok-dragging]';
/** How long a scroll must stop before the bars follow the pointer again. */
const SCROLL_QUIET_MS = 150;
const DRAG_THRESHOLD = 5;

/**
 * How close (px) the cursor must be to a grid edge for
 * the corresponding add button to appear.
 */
const PROXIMITY_PX = 40;

const HIT_AREA_CLASSES = [
  'flex',
  'items-center',
  'justify-center',
  'transition-opacity',
  'duration-150',
];

const VISUAL_CLASSES = [
  'flex',
  'items-center',
  'justify-center',
  'border',
  'border-gray-300',
  'rounded-(--blok-radius-control-sm)',
  'group-hover/add:bg-gray-50',
];

const ICON_SIZE = '12';

/** A runaway guard: a grid that cannot change size would loop forever. */
const MAX_STEPS_PER_MOVE = 200;

interface DragState {
  axis: 'row' | 'col';
  startPos: number;
  /**
   * Grid height (row drag) or width (column drag) at pointerdown. A size, not
   * an edge: adding a column scrolls the table to its end, which pins the
   * right edge while the width keeps growing.
   */
  startSize: number;
  pointerId: number;
  didDrag: boolean;
  /** Pointer positions are mirrored in RTL, so outward is always positive. */
  direction: TextDirection;
  /** Last pointer position: the auto-scroll keeps running without new events. */
  pointerPos: number;
  autoScrollFrame: number | null;
  /** Timestamp of the previous auto-scroll frame; 0 before the first one. */
  autoScrollAt: number;
  /** Growth earned from holding the pointer at the edge, not yet spent on a whole row. */
  pending: number;
  /** When a held column drag takes its next step; 0 while not held. */
  nextColumnAt: number;
}

/**
 * Write a button's insets from the wrapper's inline start and end. Both
 * physical sides are always written so a stale one cannot win after a flip.
 */
const setInlineInsets = (el: HTMLElement, isRtl: boolean, start: string, end: string): void => {
  const { style } = el;

  style.left = isRtl ? end : start;
  style.right = isRtl ? start : end;
};

interface TableAddControlsOptions {
  wrapper: HTMLElement;
  grid: HTMLElement;
  i18n: I18n;
  onAddRow: () => void;
  onAddColumn: () => void;
  onDragStart: () => void;
  /** Returns true if a row/column was actually added or removed. */
  onDragAddRow: () => boolean;
  onDragRemoveRow: () => boolean;
  onDragAddCol: () => boolean;
  onDragRemoveCol: () => boolean;
  onDragEnd: () => void;
  getTableSize: () => { rows: number; cols: number };
  /** Returns the pixel width of a newly added column, used as the drag unit size. */
  getNewColumnWidth?: () => number;
}

/**
 * Manages hover-to-reveal "+" buttons for adding rows and columns to the table.
 * Buttons only appear when the cursor is near the relevant edge of the grid.
 * Supports both click (add one) and drag (add multiple) interactions.
 */
export class TableAddControls {
  private wrapper: HTMLElement;
  private grid: HTMLElement;
  private i18n: I18n;
  private addRowBtn: HTMLElement;
  private addColBtn: HTMLElement;
  private rowHideTimeout: ReturnType<typeof setTimeout> | null = null;
  private colHideTimeout: ReturnType<typeof setTimeout> | null = null;
  private rowVisible = false;
  private colVisible = false;
  private interactive = true;
  private dragState: DragState | null = null;

  private boundMouseMove: (e: MouseEvent) => void;
  private boundDocumentMouseMove: (e: MouseEvent) => void;
  private boundMouseLeave: () => void;
  private boundAddRowClick: () => void;
  private boundAddColClick: () => void;
  private onDragStart: () => void;
  private onDragAddRow: () => boolean;
  private onDragRemoveRow: () => boolean;
  private onDragAddCol: () => boolean;
  private onDragRemoveCol: () => boolean;
  private onDragEnd: () => void;
  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerUp: (e: PointerEvent) => void;
  private boundPointerCancel: (e: PointerEvent) => void;
  private boundRowPointerDown: (e: PointerEvent) => void;
  private boundColPointerDown: (e: PointerEvent) => void;
  private getTableSize: () => { rows: number; cols: number };
  private getNewColumnWidth: (() => number) | undefined;
  private scrollContainer: HTMLElement | null = null;
  private boundScrollHandler: (() => void) | null = null;
  /** Set while the table scrolls, and SCROLL_QUIET_MS after: the bars stay hidden. */
  private scrollQuietTimeout: ReturnType<typeof setTimeout> | null = null;
  /** A scroll our own click or drag starts (to the new column) keeps the bars. */
  private ownScrollFrame: number | null = null;
  private scrollContainerResizeObserver: ResizeObserver | null = null;
  /** A scroll fires no mouse event, so the bars are checked against the last spot seen. Null once the pointer leaves the window. */
  private lastPointer: { clientX: number; clientY: number } | null = null;
  /** Runs SCROLL_QUIET_MS after the page (or any box around the table) last scrolled. */
  private pageScrollTimeout: ReturnType<typeof setTimeout> | null = null;
  private boundPageScroll: (e: Event) => void;
  private boundPointerOut: (e: MouseEvent) => void;
  private boundTrackPointer: (e: PointerEvent) => void;
  private boundTrackPointerUp: (e: PointerEvent) => void;

  constructor(options: TableAddControlsOptions) {
    this.wrapper = options.wrapper;
    this.grid = options.grid;
    this.i18n = options.i18n;

    this.boundAddRowClick = (): void => {
      options.onAddRow();
      this.reveal('row');
    };
    this.boundAddColClick = (): void => {
      options.onAddColumn();
      this.reveal('col');
    };
    this.onDragStart = options.onDragStart;
    this.onDragAddRow = options.onDragAddRow;
    this.onDragRemoveRow = options.onDragRemoveRow;
    this.onDragAddCol = options.onDragAddCol;
    this.onDragRemoveCol = options.onDragRemoveCol;
    this.onDragEnd = options.onDragEnd;
    this.getTableSize = options.getTableSize;
    this.getNewColumnWidth = options.getNewColumnWidth;
    this.boundMouseMove = this.handleMouseMove.bind(this);
    this.boundDocumentMouseMove = this.handleDocumentMouseMove.bind(this);
    this.boundMouseLeave = this.handleMouseLeave.bind(this);
    this.boundPageScroll = this.handlePageScroll.bind(this);
    // A press that calls preventDefault (a + drag, the scroll thumb) sends no mouse events while held.
    this.boundTrackPointer = (e: PointerEvent): void => {
      this.lastPointer = { clientX: e.clientX, clientY: e.clientY };
    };
    this.boundTrackPointerUp = (e: PointerEvent): void => {
      this.lastPointer = { clientX: e.clientX, clientY: e.clientY };

      // Capture phase: the thumb still says it is held. Its release ends a scroll.
      if (this.wrapper.querySelector(HELD_THUMB_SELECTOR) !== null) {
        this.restartScrollQuiet();
      }
    };
    this.boundPointerOut = (e: MouseEvent): void => {
      if (e.relatedTarget === null) {
        this.lastPointer = null;
      }
    };
    this.boundPointerMove = this.handlePointerMove.bind(this);
    this.boundPointerUp = this.handlePointerUp.bind(this);
    this.boundPointerCancel = this.handlePointerCancel.bind(this);
    this.boundRowPointerDown = (e: PointerEvent): void => this.handlePointerDown('row', e);
    this.boundColPointerDown = (e: PointerEvent): void => this.handlePointerDown('col', e);

    this.addRowBtn = this.createAddRowButton();
    this.addColBtn = this.createAddColumnButton();

    this.wrapper.appendChild(this.addRowBtn);
    this.wrapper.appendChild(this.addColBtn);
    this.syncRowButtonWidth();

    this.wrapper.addEventListener('mousemove', this.boundMouseMove);
    this.wrapper.addEventListener('mouseleave', this.boundMouseLeave);
    document.addEventListener('mousemove', this.boundDocumentMouseMove);
    document.addEventListener('mouseout', this.boundPointerOut);
    document.addEventListener('scroll', this.boundPageScroll, { capture: true, passive: true });
    document.addEventListener('pointermove', this.boundTrackPointer, { capture: true, passive: true });
    document.addEventListener('pointerup', this.boundTrackPointerUp, { capture: true, passive: true });

    this.addRowBtn.addEventListener('pointerdown', this.boundRowPointerDown);
    this.addColBtn.addEventListener('pointerdown', this.boundColPointerDown);
  }

  /**
   * The grid's visible part along the inline axis, measured from the wrapper's
   * inline start, and where the scroller ends. Null before layout (and in jsdom).
   */
  private visibleSpan(direction: TextDirection): { start: number; end: number; gridEnd: number; scrollEnd: number } | null {
    const scroller = this.grid.parentElement;
    const wrapperRect = this.wrapper.getBoundingClientRect();

    if (scroller === null || scroller === this.wrapper || wrapperRect.width <= 0) {
      return null;
    }

    const axis = inlineAxis(direction);
    const gridRect = this.grid.getBoundingClientRect();
    const scrollRect = scroller.getBoundingClientRect();
    const origin = axis.start(wrapperRect);

    return {
      start: Math.max(axis.start(gridRect), axis.start(scrollRect)) - origin,
      end: Math.min(axis.end(gridRect), axis.end(scrollRect)) - origin,
      gridEnd: axis.end(gridRect) - origin,
      scrollEnd: axis.end(scrollRect) - origin,
    };
  }

  /**
   * Fit the add-row bar under the grid's visible part, and put the add-column
   * bar past the grid's end. A table that spans the editor ends its scroller at
   * the editor's edge, so there the column bar hides while the grid's end is
   * scrolled out of view, like Notion's: placed past the clip, it would stick
   * out of the editor.
   */
  private placeToSpan(span: { start: number; end: number; gridEnd: number; scrollEnd: number }, isRtl: boolean): void {
    this.addRowBtn.style.width = `${span.end - span.start}px`;
    setInlineInsets(this.addRowBtn, isRtl, `${span.start}px`, '');

    if (!isTableBleeding(this.wrapper)) {
      this.addColBtn.style.visibility = '';
      this.addColBtn.style.width = `${ADD_BAR_HIT}px`;
      setInlineInsets(this.addColBtn, isRtl, `${span.end + ADD_BAR_GAP}px`, '');

      return;
    }

    const room = span.scrollEnd - span.gridEnd;
    const endOutOfView = room < -1;
    // With room for it, the bar keeps its gap and its hit area narrows to end at the
    // scroller's end: the 16px bar is drawn at the hit area's start, so it still fits.
    // Without (the text column reaches the editor's end), it hangs past, as on a nested table.
    const width = !endOutOfView && room >= ADD_BAR_HIT ? Math.min(ADD_BAR_HIT, room - ADD_BAR_GAP) : ADD_BAR_HIT;

    this.addColBtn.style.visibility = endOutOfView && this.dragState?.axis !== 'col' ? 'hidden' : '';
    this.addColBtn.style.width = `${width}px`;
    setInlineInsets(this.addColBtn, isRtl, `${endOutOfView ? span.scrollEnd - ADD_BAR_HIT : span.gridEnd + ADD_BAR_GAP}px`, '');
  }

  /**
   * Match the add-row button width and horizontal position to the grid.
   *
   * Pixel mode (colWidths set): clamp to the scroll container's visible
   * width so the button never overflows the table boundary.
   *
   * Percent mode (no colWidths): once laid out, size it to the grid's
   * visible end, since full screen moves the end room from the wrapper into
   * the scroller. Before layout, use `left`/`right` from the wrapper padding.
   */
  public syncRowButtonWidth(): void {
    const gridWidth = this.grid.style.width;
    const direction = getElementDirection(this.wrapper);
    const isRtl = direction === 'rtl';
    const span = this.visibleSpan(direction);

    this.addRowBtn.style.transform = '';

    if (span !== null) {
      this.placeToSpan(span, isRtl);
    } else if (gridWidth && gridWidth.endsWith('px')) {
      const scrollContainer = this.grid.parentElement;
      const isInsideScrollContainer = scrollContainer !== null && scrollContainer !== this.wrapper;
      const numericWidth = parseFloat(gridWidth);
      const visibleWidth = isInsideScrollContainer && scrollContainer.clientWidth > 0
        ? Math.min(numericWidth, scrollContainer.clientWidth)
        : numericWidth;

      this.addRowBtn.style.width = `${visibleWidth}px`;
      setInlineInsets(this.addRowBtn, isRtl, '0px', '');
      setInlineInsets(this.addColBtn, isRtl, `${visibleWidth + ADD_BAR_GAP}px`, '');
    } else {
      const wrapperStyle = getComputedStyle(this.wrapper);
      const paddingEnd = parseFloat(isRtl ? wrapperStyle.paddingLeft : wrapperStyle.paddingRight) || 0;

      this.addRowBtn.style.width = '';
      setInlineInsets(this.addRowBtn, isRtl, '0px', `${paddingEnd}px`);
      setInlineInsets(this.addColBtn, isRtl, '', `${paddingEnd - ADD_BAR_HIT - ADD_BAR_GAP}px`);
    }

    // Pin both buttons' positions to the grid's rendered rect to prevent
    // scrollbar-induced wrapper height inflation from shifting them.
    //
    // On systems with traditional (non-overlay) scrollbars a horizontal scrollbar
    // consumes layout height in the scroll container; the wrapper inherits that extra
    // height. Without explicit pinning:
    //   - add-col button: `bottom: 0` stretches it taller than the grid
    //   - add-row button: `bottom: -38px` shifts it further below the grid
    const gridRect = this.grid.getBoundingClientRect();
    const wrapperRect = this.wrapper.getBoundingClientRect();
    const gridHeight = gridRect.height;

    if (gridHeight > 0) {
      // add-col: fix height to grid height
      this.addColBtn.style.height = `${gridHeight}px`;
      this.addColBtn.style.bottom = '';

      // add-row: fix top to grid bottom (relative to wrapper top) + the gap
      const gridBottomRelativeToWrapper = gridRect.bottom - wrapperRect.top;

      // The thumb rail sits below this bar: tables.css gives it the room.
      this.addRowBtn.style.top = `${gridBottomRelativeToWrapper + ADD_BAR_GAP}px`;
      this.addRowBtn.style.bottom = '';
    } else {
      // Pre-layout fallback (e.g. JSDOM where getBoundingClientRect returns zeros)
      this.addColBtn.style.height = '';
      this.addColBtn.style.bottom = '0px';

      this.addRowBtn.style.top = '';
      this.addRowBtn.style.bottom = ADD_BAR_OFFSET;
    }
  }

  /**
   * Toggle display of both add buttons.
   * Used to hide controls during row/column drag operations.
   */
  public setDisplay(visible: boolean): void {
    const display = visible ? '' : 'none';

    this.addRowBtn.style.display = display;
    this.addColBtn.style.display = display;
  }

  /**
   * Toggle interactivity of both add buttons without removing them from the DOM.
   * Disables pointer events and hover effects during cell selection.
   */
  public setInteractive(interactive: boolean): void {
    this.interactive = interactive;

    if (!interactive) {
      this.addRowBtn.style.pointerEvents = 'none';
      this.addColBtn.style.pointerEvents = 'none';

      return;
    }

    this.addRowBtn.style.pointerEvents = this.rowVisible ? '' : 'none';
    this.addColBtn.style.pointerEvents = this.colVisible ? '' : 'none';
  }

  /**
   * Attach a passive scroll listener to the scroll container so button
   * positions are kept in sync when the user scrolls the table horizontally.
   */
  public attachScrollContainer(sc: HTMLElement): void {
    if (this.scrollContainer && this.boundScrollHandler) {
      this.scrollContainer.removeEventListener('scroll', this.boundScrollHandler);
    }

    this.scrollContainerResizeObserver?.disconnect();

    this.scrollContainer = sc;
    this.boundScrollHandler = (): void => {
      this.syncRowButtonWidth();
      this.hideWhileScrolling();
    };
    sc.addEventListener('scroll', this.boundScrollHandler, { passive: true });

    this.scrollContainerResizeObserver = new ResizeObserver(() => {
      this.syncRowButtonWidth();
    });
    this.scrollContainerResizeObserver.observe(sc);
  }

  public destroy(): void {
    this.stopAutoScroll();
    this.clearScrollQuiet();
    if (this.pageScrollTimeout !== null) {
      clearTimeout(this.pageScrollTimeout);
      this.pageScrollTimeout = null;
    }
    if (this.ownScrollFrame !== null) {
      cancelAnimationFrame(this.ownScrollFrame);
      this.ownScrollFrame = null;
    }

    if (this.scrollContainer && this.boundScrollHandler) {
      this.scrollContainer.removeEventListener('scroll', this.boundScrollHandler);
      this.scrollContainer = null;
      this.boundScrollHandler = null;
    }

    this.scrollContainerResizeObserver?.disconnect();
    this.scrollContainerResizeObserver = null;

    this.wrapper.removeEventListener('mousemove', this.boundMouseMove);
    this.wrapper.removeEventListener('mouseleave', this.boundMouseLeave);
    document.removeEventListener('mousemove', this.boundDocumentMouseMove);
    document.removeEventListener('mouseout', this.boundPointerOut);
    document.removeEventListener('scroll', this.boundPageScroll, { capture: true });
    document.removeEventListener('pointermove', this.boundTrackPointer, { capture: true });
    document.removeEventListener('pointerup', this.boundTrackPointerUp, { capture: true });
    this.addRowBtn.removeEventListener('pointerdown', this.boundRowPointerDown);
    this.addColBtn.removeEventListener('pointerdown', this.boundColPointerDown);

    if (this.dragState) {
      const target = this.dragState.axis === 'row' ? this.addRowBtn : this.addColBtn;

      target.removeEventListener('pointermove', this.boundPointerMove);
      target.removeEventListener('pointerup', this.boundPointerUp);
      target.removeEventListener('pointercancel', this.boundPointerCancel);
      document.body.style.cursor = '';
      this.dragState = null;
    }

    this.clearRowTimeout();
    this.clearColTimeout();

    this.addRowBtn.remove();
    this.addColBtn.remove();
  }

  private showDimensionTooltip(): void {
    if (!this.dragState) {
      return;
    }

    const size = this.getTableSize();
    const target = this.dragState.axis === 'row' ? this.addRowBtn : this.addColBtn;
    const opts = this.dragState.axis === 'row'
      ? { placement: 'bottom' as const, marginTop: -16 }
      : { placement: 'bottom' as const };

    showReadout(target, `${size.cols}\u00D7${size.rows}`, opts);
  }

  private handlePointerDown(axis: 'row' | 'col', e: PointerEvent): void {
    e.preventDefault();

    const target = axis === 'row' ? this.addRowBtn : this.addColBtn;

    target.setPointerCapture(e.pointerId);

    const direction = getElementDirection(this.grid);

    this.dragState = {
      axis,
      startPos: axis === 'row' ? e.clientY : inlineAxis(direction).x(e.clientX),
      startSize: this.measureGridSize(axis),
      pointerId: e.pointerId,
      didDrag: false,
      direction,
      pointerPos: axis === 'row' ? e.clientY : inlineAxis(direction).x(e.clientX),
      autoScrollFrame: null,
      autoScrollAt: 0,
      pending: 0,
      nextColumnAt: 0,
    };

    target.addEventListener('pointermove', this.boundPointerMove);
    target.addEventListener('pointerup', this.boundPointerUp);
    target.addEventListener('pointercancel', this.boundPointerCancel);
  }

  private handlePointerMove(e: PointerEvent): void {
    if (!this.dragState) {
      return;
    }

    const { axis, startPos, startSize, direction } = this.dragState;
    const currentPos = axis === 'row' ? e.clientY : inlineAxis(direction).x(e.clientX);
    const delta = currentPos - startPos;

    if (!this.dragState.didDrag) {
      if (Math.abs(delta) <= DRAG_THRESHOLD) {
        return;
      }

      // Before the first add, so it joins the drag's undo step.
      this.dragState.didDrag = true;
      document.body.style.cursor = axis === 'row' ? 'row-resize' : 'col-resize';
      this.onDragStart();
    }

    this.resizeTo(axis, startSize + delta, direction);
    this.showDimensionTooltip();
    this.dragState.pointerPos = currentPos;
    this.syncAutoScroll();
  }

  /** The new row (or column) and its add bar, scrolled into view. */
  private reveal(axis: 'row' | 'col'): void {
    if (axis === 'row') {
      revealBottom(this.grid, this.grid.getBoundingClientRect().bottom + this.addRowBtn.offsetHeight);
    } else if (this.scrollContainer !== null) {
      scrollToInlineEnd(this.scrollContainer);
    }
  }

  /**
   * How far into the edge band of whatever scrolls the table (the window, or
   * the full-screen modal) the pointer is held, in px: the pointer has run out
   * of screen to drag with. Mid-screen, the bar follows the pointer on its own,
   * and growing on top of that would move the table unasked.
   *
   * Negative when a column drag is held at the inline start while the table
   * still reaches past the pointer: held growth has no limit, so pulling back
   * must not stop where the screen ends.
   */
  private autoScrollOvershoot(): number {
    const state = this.dragState;

    if (state === null || !state.didDrag) {
      return 0;
    }
    const port = verticalPort(this.grid);

    if (state.axis === 'row') {
      const lower = port.bottom - AUTO_SCROLL_VIEWPORT_BAND;

      // Armed once one more row and the bar under it would not fit before the band.
      if (this.grid.getBoundingClientRect().bottom + this.measureAddUnit('row') + this.addRowBtn.offsetHeight < lower) {
        return 0;
      }

      return Math.max(0, state.pointerPos - lower);
    }
    const sc = this.scrollContainer;

    if (sc === null) {
      return 0;
    }
    const axis = inlineAxis(state.direction);
    const band = axis.end(port) - AUTO_SCROLL_VIEWPORT_BAND;
    const isClipped = sc.scrollWidth > sc.clientWidth + 1;
    const startBand = axis.start(port) + AUTO_SCROLL_VIEWPORT_BAND;

    if (state.pointerPos < startBand) {
      return axis.end(this.grid.getBoundingClientRect()) > startBand ? state.pointerPos - startBand : 0;
    }

    // A grid that fits is armed once one more column and the bar would not fit
    // before the band: in full screen the bar already sits by the window edge.
    if (!isClipped && axis.end(this.grid.getBoundingClientRect()) + this.measureAddUnit('col') + this.addColBtn.offsetWidth < band) {
      return 0;
    }

    return Math.max(0, state.pointerPos - band);
  }

  private syncAutoScroll(): void {
    const state = this.dragState;

    if (state === null) {
      return;
    }
    if (this.autoScrollOvershoot() === 0) {
      this.stopAutoScroll();

      return;
    }
    if (state.autoScrollFrame === null) {
      state.autoScrollFrame = requestAnimationFrame(timestamp => this.autoScrollTick(timestamp));
    }
  }

  private stopAutoScroll(): void {
    const state = this.dragState;

    if (state === null) {
      return;
    }
    if (state.autoScrollFrame !== null) {
      cancelAnimationFrame(state.autoScrollFrame);
      state.autoScrollFrame = null;
    }
    state.autoScrollAt = 0;
    state.pending = 0;
    state.nextColumnAt = 0;
  }

  /**
   * Same feel as the corner drag: rows grow with how far past the edge the
   * pointer is held, columns at one fixed pace both ways. Then the drag
   * re-anchors so pulling back from the edge shrinks from where the table is.
   */
  private autoScrollTick(timestamp: number): void {
    const state = this.dragState;

    if (state === null) {
      return;
    }
    state.autoScrollFrame = null;

    const overshoot = this.autoScrollOvershoot();

    if (overshoot === 0) {
      this.stopAutoScroll();

      return;
    }

    if (this.isStepDue(timestamp, overshoot)) {
      const isShrinking = overshoot < 0;
      const add = state.axis === 'row' ? this.onDragAddRow : this.onDragAddCol;

      (isShrinking ? this.onDragRemoveCol : add)();
      this.syncRowButtonWidth();
      state.startSize = this.measureGridSize(state.axis) - (state.pointerPos - state.startPos);
      this.showDimensionTooltip();
    }

    this.reveal(state.axis);
    state.autoScrollFrame = requestAnimationFrame(next => this.autoScrollTick(next));
  }

  /** Whether this frame of a held drag adds or removes a row/column. */
  private isStepDue(timestamp: number, overshoot: number): boolean {
    const state = this.dragState;

    if (state === null) {
      return false;
    }

    if (state.axis === 'col') {
      // The wait before the first step keeps a drag released just past the edge from adding.
      if (state.nextColumnAt === 0) {
        state.nextColumnAt = timestamp + COLUMN_HOLD_FIRST_STEP_MS;
      }
      if (timestamp < state.nextColumnAt) {
        return false;
      }
      // From the due time, so frame lag does not slow the pace; after a stall, from now, so it does not burst.
      state.nextColumnAt += COLUMN_HOLD_STEP_MS;
      if (state.nextColumnAt <= timestamp) {
        state.nextColumnAt = timestamp + COLUMN_HOLD_STEP_MS;
      }

      return true;
    }

    // The first frame only starts the clock: a drag released just past the edge adds nothing.
    const elapsed = state.autoScrollAt === 0 ? 0 : (timestamp - state.autoScrollAt) / 1000;
    const unit = this.measureAddUnit('row');

    state.autoScrollAt = timestamp;
    state.pending += Math.abs(overshoot) * AUTO_SCROLL_GAIN_PER_SECOND * elapsed;

    if (unit <= 0 || state.pending < unit) {
      return false;
    }
    state.pending -= unit;

    return true;
  }

  /**
   * Add or remove rows/columns until the grid's size is the closest whole
   * row/column to `target`. Units are measured live: the last column may be
   * one the user widened, the next one gets the new-column width.
   */
  private resizeTo(axis: 'row' | 'col', target: number, direction: TextDirection): void {
    const changes = { count: 0 };

    // `some` stops at the first step that returns true.
    Array.from({ length: MAX_STEPS_PER_MOVE }).some(() => {
      const size = this.measureGridSize(axis);

      // No layout yet: nothing to measure the pointer against.
      if (size === 0) {
        return true;
      }

      const addUnit = this.measureAddUnit(axis);
      const lastUnit = this.measureLastUnit(axis, direction);

      // Nearest whole unit: the edge stays within half a row/column of the
      // pointer. Every unit the pointer crossed goes in one step, measured
      // once after: each measure lays out the whole table. A unit that came
      // out a different size is corrected on the next turn.
      const adds = addUnit > 0 ? Math.floor((target - size) / addUnit + 0.5) : 0;
      const removes = lastUnit > 0 ? Math.ceil((size - target) / lastUnit - 0.5) : 0;
      const changed = adds > 0
        ? this.stepSize(axis, 'add', size, adds)
        : removes > 0 && this.stepSize(axis, 'remove', size, removes);

      if (!changed) {
        return true;
      }

      changes.count += 1;

      return false;
    });

    if (changes.count > 0) {
      this.syncRowButtonWidth();
    }
  }

  /**
   * Up to `count` adds or removes. A refused one (the last row/column has
   * content) stops the run; a run that does not change the size ends the loop.
   */
  private stepSize(axis: 'row' | 'col', kind: 'add' | 'remove', size: number, count: number): boolean {
    const [add, remove] = axis === 'row'
      ? [this.onDragAddRow, this.onDragRemoveRow]
      : [this.onDragAddCol, this.onDragRemoveCol];
    const callback = kind === 'add' ? add : remove;

    // `every` stops at the first refusal.
    Array.from({ length: Math.min(count, MAX_STEPS_PER_MOVE) }).every(() => callback());

    const next = this.measureGridSize(axis);

    return kind === 'add' ? next > size : next < size;
  }

  private measureGridSize(axis: 'row' | 'col'): number {
    const rect = this.grid.getBoundingClientRect();

    return axis === 'row' ? rect.height : rect.width;
  }

  private measureAddUnit(axis: 'row' | 'col'): number {
    if (axis === 'row') {
      return measureLastRowHeight(this.grid);
    }

    return this.getNewColumnWidth?.() || measureLastColumnWidth(this.grid, this.grid.getBoundingClientRect(), inlineAxis(getElementDirection(this.grid)));
  }

  private measureLastUnit(axis: 'row' | 'col', direction: TextDirection): number {
    if (axis === 'row') {
      return measureLastRowHeight(this.grid);
    }

    return measureLastColumnWidth(this.grid, this.grid.getBoundingClientRect(), inlineAxis(direction));
  }

  private handlePointerUp(_e: PointerEvent): void {
    if (!this.dragState) {
      return;
    }

    this.stopAutoScroll();

    const { axis, pointerId, didDrag } = this.dragState;

    const target = axis === 'row' ? this.addRowBtn : this.addColBtn;

    target.releasePointerCapture(pointerId);
    target.removeEventListener('pointermove', this.boundPointerMove);
    target.removeEventListener('pointerup', this.boundPointerUp);
    target.removeEventListener('pointercancel', this.boundPointerCancel);

    document.body.style.cursor = '';
    hideTooltip();
    this.dragState = null;
    this.markOwnScroll();

    if (!didDrag) {
      const clickHandler = axis === 'row' ? this.boundAddRowClick : this.boundAddColClick;

      clickHandler();

      return;
    }

    this.onDragEnd();
  }

  /**
   * Handle pointercancel — browser aborted the pointer (touch gesture, system dialog, etc.).
   * Cleans up drag state without triggering click or commit actions.
   */
  private handlePointerCancel(_e: PointerEvent): void {
    if (!this.dragState) {
      return;
    }

    this.stopAutoScroll();

    const { axis, didDrag } = this.dragState;

    const target = axis === 'row' ? this.addRowBtn : this.addColBtn;

    target.removeEventListener('pointermove', this.boundPointerMove);
    target.removeEventListener('pointerup', this.boundPointerUp);
    target.removeEventListener('pointercancel', this.boundPointerCancel);

    document.body.style.cursor = '';
    hideTooltip();
    this.dragState = null;

    if (didDrag) {
      this.onDragEnd();
    }
  }

  private handleMouseMove(e: Pick<MouseEvent, 'clientX' | 'clientY'>): void {
    if (this.scrollQuietTimeout !== null || this.wrapper.querySelector(HELD_THUMB_SELECTOR) !== null) {
      return;
    }

    const gridRect = this.grid.getBoundingClientRect();
    const scrollContainer = this.grid.parentElement;
    const isInsideScrollContainer = scrollContainer !== null && scrollContainer !== this.wrapper;
    const axis = inlineAxis(getElementDirection(this.grid));
    const visibleEnd = isInsideScrollContainer
      ? Math.min(axis.end(gridRect), axis.end(scrollContainer.getBoundingClientRect()))
      : axis.end(gridRect);

    const distFromBottom = Math.abs(e.clientY - gridRect.bottom);
    const distFromEnd = Math.abs(axis.x(e.clientX) - visibleEnd);

    if (distFromBottom <= PROXIMITY_PX) {
      this.showRow();
    } else {
      this.scheduleHideRow();
    }

    if (distFromEnd <= PROXIMITY_PX) {
      this.showCol();
    } else {
      this.scheduleHideCol();
    }
  }

  private handleMouseLeave(): void {
    this.scheduleHideRow();
    this.scheduleHideCol();
  }

  /**
   * Document-level mousemove handler.
   * Catches mouse movements outside the wrapper (e.g. in the ::after
   * pseudo-element zone below the grid, which has pointer-events-none).
   * Delegates to handleMouseMove when the cursor is within the proximity
   * zone around the grid; schedules hiding when the cursor is far away.
   */
  private handleDocumentMouseMove(e: MouseEvent): void {
    this.lastPointer = { clientX: e.clientX, clientY: e.clientY };

    if (this.wrapper.contains(e.target as Node)) {
      return;
    }

    this.handleOutsideMove(e);
  }

  private handleOutsideMove(e: Pick<MouseEvent, 'clientX' | 'clientY'>): void {
    const gridRect = this.grid.getBoundingClientRect();
    const margin = PROXIMITY_PX;
    const nearGrid =
      e.clientX >= gridRect.left - margin &&
      e.clientX <= gridRect.right + margin &&
      e.clientY >= gridRect.top - margin &&
      e.clientY <= gridRect.bottom + margin;

    if (nearGrid) {
      this.handleMouseMove(e);
    } else {
      this.scheduleHideRow();
      this.scheduleHideCol();
    }
  }

  private showRow(): void {
    this.clearRowTimeout();

    if (!this.rowVisible) {
      this.addRowBtn.style.opacity = '1';
      this.addRowBtn.style.pointerEvents = this.interactive ? '' : 'none';
      this.rowVisible = true;
    }
  }

  private showCol(): void {
    this.clearColTimeout();

    if (!this.colVisible) {
      this.addColBtn.style.opacity = '1';
      this.addColBtn.style.pointerEvents = this.interactive ? '' : 'none';
      this.colVisible = true;
    }
  }

  private scheduleHideRow(): void {
    if (!this.rowVisible || this.rowHideTimeout !== null || this.dragState?.axis === 'row') {
      return;
    }

    this.rowHideTimeout = setTimeout(() => {
      this.addRowBtn.style.opacity = '0';
      this.addRowBtn.style.pointerEvents = 'none';
      this.rowVisible = false;
      this.rowHideTimeout = null;
    }, HIDE_DELAY_MS);
  }

  private scheduleHideCol(): void {
    if (!this.colVisible || this.colHideTimeout !== null || this.dragState?.axis === 'col') {
      return;
    }

    this.colHideTimeout = setTimeout(() => {
      this.addColBtn.style.opacity = '0';
      this.addColBtn.style.pointerEvents = 'none';
      this.colVisible = false;
      this.colHideTimeout = null;
    }, HIDE_DELAY_MS);
  }

  /** The scroll a click or drag-end makes fires its event before the next frame. */
  private markOwnScroll(): void {
    if (this.ownScrollFrame !== null) {
      cancelAnimationFrame(this.ownScrollFrame);
    }
    this.ownScrollFrame = requestAnimationFrame(() => {
      this.ownScrollFrame = null;
    });
  }

  private hideWhileScrolling(): void {
    if (this.dragState !== null || this.ownScrollFrame !== null) {
      return;
    }

    this.restartScrollQuiet();
    this.clearRowTimeout();
    this.clearColTimeout();
    this.addRowBtn.style.opacity = '0';
    this.addRowBtn.style.pointerEvents = 'none';
    this.addColBtn.style.opacity = '0';
    this.addColBtn.style.pointerEvents = 'none';
    this.rowVisible = false;
    this.colVisible = false;
  }

  private restartScrollQuiet(): void {
    this.clearScrollQuiet();
    this.scrollQuietTimeout = setTimeout(() => {
      this.scrollQuietTimeout = null;
      this.recheckZones();
    }, SCROLL_QUIET_MS);
  }

  /** Only restarts a timer: no layout reads while the page scrolls. The table's own scroll has its handler. */
  private handlePageScroll(e: Event): void {
    if (e.target === this.scrollContainer || this.lastPointer === null) {
      return;
    }

    if (this.pageScrollTimeout !== null) {
      clearTimeout(this.pageScrollTimeout);
    }
    this.pageScrollTimeout = setTimeout(() => {
      this.pageScrollTimeout = null;
      this.recheckZones();
    }, SCROLL_QUIET_MS);
  }

  /** After a scroll, show or hide the bars for where the still pointer now is, as a move there would. */
  private recheckZones(): void {
    const point = this.lastPointer;

    if (point === null || this.dragState !== null) {
      return;
    }

    const r = this.wrapper.getBoundingClientRect();
    const inWrapper = point.clientX >= r.left && point.clientX <= r.right && point.clientY >= r.top && point.clientY <= r.bottom;

    if (inWrapper) {
      this.handleMouseMove(point);
    } else {
      this.handleOutsideMove(point);
    }
  }

  private clearScrollQuiet(): void {
    if (this.scrollQuietTimeout !== null) {
      clearTimeout(this.scrollQuietTimeout);
      this.scrollQuietTimeout = null;
    }
  }

  private clearRowTimeout(): void {
    if (this.rowHideTimeout !== null) {
      clearTimeout(this.rowHideTimeout);
      this.rowHideTimeout = null;
    }
  }

  private clearColTimeout(): void {
    if (this.colHideTimeout !== null) {
      clearTimeout(this.colHideTimeout);
      this.colHideTimeout = null;
    }
  }

  /**
   * Enter/Space on a focused add affordance adds one row/column, the same as a
   * click. Both keys must be swallowed: the affordance sits inside the block's
   * contenteditable subtree, where Enter would otherwise split the block and
   * Space would type into it.
   */
  private handleAddKeydown(axis: 'row' | 'col', e: KeyboardEvent): void {
    if (e.key !== 'Enter' && e.key !== ' ') {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    if (!this.interactive) {
      return;
    }

    if (axis === 'row') {
      this.boundAddRowClick();
    } else {
      this.boundAddColClick();
    }
  }

  /**
   * The affordances are revealed by cursor proximity, so a keyboard user would
   * otherwise focus something painted at opacity 0.
   */
  private attachKeyboardAffordance(btn: HTMLElement, axis: 'row' | 'col'): void {
    btn.setAttribute('role', 'button');
    btn.setAttribute('tabindex', '0');
    btn.setAttribute(
      'aria-label',
      this.i18n.t(axis === 'row' ? 'tools.table.clickToAddRow' : 'tools.table.clickToAddColumn')
    );

    btn.addEventListener('keydown', (e: KeyboardEvent) => this.handleAddKeydown(axis, e));
    btn.addEventListener('focus', () => {
      if (axis === 'row') {
        this.showRow();
      } else {
        this.showCol();
      }
    });
    btn.addEventListener('blur', () => {
      if (axis === 'row') {
        this.scheduleHideRow();
      } else {
        this.scheduleHideCol();
      }
    });
  }

  private createAddRowButton(): HTMLElement {
    const btn = document.createElement('div');

    btn.className = twMerge(HIT_AREA_CLASSES, 'group/add', 'items-start', 'cursor-row-resize');
    btn.setAttribute(ADD_ROW_ATTR, '');
    btn.setAttribute('contenteditable', 'false');
    btn.setAttribute(DATA_ATTR.mutationFree, 'true');
    this.attachKeyboardAffordance(btn, 'row');
    btn.style.opacity = '0';
    btn.style.pointerEvents = 'none';
    btn.style.position = 'absolute';
    btn.style.left = '0';
    btn.style.bottom = ADD_BAR_OFFSET;
    btn.style.zIndex = '1';
    btn.style.height = `${ADD_BAR_HIT}px`;

    const visual = document.createElement('div');

    visual.className = twMerge(VISUAL_CLASSES);
    visual.style.width = '100%';
    visual.style.height = '16px';

    this.appendIcon(visual);
    btn.appendChild(visual);

    onHover(btn, createTooltipContent([
      this.i18n.t('tools.table.clickToAddRow'),
      this.i18n.t('tools.table.dragToAddRemoveRows'),
    ]), { placement: 'bottom', marginTop: -16 });

    return btn;
  }

  private createAddColumnButton(): HTMLElement {
    const btn = document.createElement('div');

    btn.className = twMerge(HIT_AREA_CLASSES, 'group/add', 'justify-start', 'cursor-col-resize');
    btn.setAttribute(ADD_COL_ATTR, '');
    btn.setAttribute('contenteditable', 'false');
    btn.setAttribute(DATA_ATTR.mutationFree, 'true');
    this.attachKeyboardAffordance(btn, 'col');
    btn.style.opacity = '0';
    btn.style.pointerEvents = 'none';
    btn.style.position = 'absolute';
    btn.style.right = ADD_BAR_OFFSET;
    btn.style.top = '0px';
    btn.style.bottom = '0px';
    btn.style.width = `${ADD_BAR_HIT}px`;

    const visual = document.createElement('div');

    visual.className = twMerge(VISUAL_CLASSES);
    visual.style.width = '16px';
    visual.style.height = '100%';

    this.appendIcon(visual);
    btn.appendChild(visual);

    onHover(btn, createTooltipContent([
      this.i18n.t('tools.table.clickToAddColumn'),
      this.i18n.t('tools.table.dragToAddRemoveColumns'),
    ]), { placement: 'bottom' });

    return btn;
  }

  private appendIcon(parent: HTMLElement): void {
    parent.insertAdjacentHTML('beforeend', IconPlus20);

    const svg = parent.querySelector('svg');

    if (svg) {
      svg.setAttribute('width', ICON_SIZE);
      svg.setAttribute('height', ICON_SIZE);
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.classList.add('text-gray-500', 'pointer-events-none');
    }
  }
}
