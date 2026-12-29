import type { I18n } from '../../../types/api';
import { DATA_ATTR } from '../../components/constants/data-attributes';
import { IconPlus20 } from '../../components/icons';
import { createTooltipContent, TOOLTIP_INK } from '../../components/modules/toolbar/tooltip';
import { hide as hideTooltip, onHover, show as showTooltip, showReadout } from '../../components/utils/tooltip';
import { twMerge } from '../../components/utils/tw';
import { getElementDirection } from '../../components/utils/direction';
import type { TextDirection } from '../../components/utils/direction';

import { inlineAxis, scrollToInlineEnd } from './table-direction';
import type { InlineAxis } from './table-direction';
import { TableControlTouch } from './table-control-touch';
import { isTableBleeding } from './table-bleed';
import { columnSteps, rowSteps } from './table-add-steps';
import { revealBottom } from './table-scroll-port';

const ADD_ROW_ATTR = 'data-blok-table-add-row';
const ADD_COL_ATTR = 'data-blok-table-add-col';
const HIDE_DELAY_MS = 150;
/** Space between the grid and each add bar (Notion). The bar overhangs the tool root's 20px end padding by 3px. */
const ADD_BAR_GAP = 9;
/** The add bars' hit area across the bar. */
const ADD_BAR_HIT = 32;
/** Notion's bar: 14px thick, 9px off the grid, with a 1px ring outside (tables.css). */
const ADD_BAR_THICKNESS = 14;
/** The box ends 1px short of each grid end, so the 1px ring outside it ends flush with the grid (Notion). */
const ADD_BAR_LENGTH = 'calc(100% - 2px)';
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
/** TableCornerDrag's hit zone. */
const CORNER_SELECTOR = ':scope > [data-blok-table-corner-drag]';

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
  'border-gray-300',
  'rounded-(--blok-radius-control-sm)',
  'group-hover/add:bg-gray-50',
];

const ICON_SIZE = '12';
/** The 20-unit + with 1 unit of air, so it reads 8px across as Notion's. Its line is thickened to stay about 1.1px. */
const ICON_VIEW_BOX = '-1 -1 22 22';
const ICON_STROKE = '2';

/** A runaway guard: a grid that cannot change size would loop forever. */
const MAX_STEPS_PER_MOVE = 200;

interface DragState {
  axis: 'row' | 'col';
  startPos: number;
  /** Rows (row drag) or columns (column drag) at pointerdown. */
  startCount: number;
  pointerId: number;
  didDrag: boolean;
  /** Pointer positions are mirrored in RTL, so outward is always positive. */
  direction: TextDirection;
}

/**
 * Write a button's insets from the wrapper's inline start and end. Both
 * physical sides are always written so a stale one cannot win after a flip.
 */
/** The drawn bar inside an add button's hit strip. */
const visualBar = (button: HTMLElement): HTMLElement => button.firstElementChild instanceof HTMLElement ? button.firstElementChild : button;

const HINT = { placement: 'bottom', atOnce: true, anchor: visualBar } as const;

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
  private cornerDragging = false;
  private colVisible = false;
  private interactive = true;
  private dragState: DragState | null = null;
  private hints = new Map<HTMLElement, HTMLElement>();
  private dropFrame: number | null = null;
  private readonly touch = new TableControlTouch(() => this.handlePointerCancel());

  private boundMouseMove: (e: MouseEvent) => void;
  private boundDocumentMouseMove: (e: MouseEvent) => void;
  private boundMouseLeave: (e: MouseEvent) => void;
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
  private boundPointerCancel: () => void;
  private boundRowPointerDown: (e: PointerEvent) => void;
  private boundColPointerDown: (e: PointerEvent) => void;
  private getTableSize: () => { rows: number; cols: number };
  private scrollContainer: HTMLElement | null = null;
  private boundScrollHandler: (() => void) | null = null;
  /** Set while the table scrolls, and SCROLL_QUIET_MS after: the bars stay hidden. */
  private scrollQuietTimeout: ReturnType<typeof setTimeout> | null = null;
  /** A scroll our own click or drag starts (to the new column) keeps the bars. */
  private ownScrollFrame: number | null = null;
  private scrollContainerResizeObserver: ResizeObserver | null = null;
  /** A scroll fires no mouse event, so the bars are checked against the last spot seen. Null once the pointer leaves the window or a finger lifts. */
  private lastPointer: { clientX: number; clientY: number } | null = null;
  /** Whether the last pointer event came from a finger. */
  private isByFinger = false;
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
    this.boundMouseMove = this.handleMouseMove.bind(this);
    this.boundDocumentMouseMove = this.handleDocumentMouseMove.bind(this);
    this.boundMouseLeave = this.handleMouseLeave.bind(this);
    this.boundPageScroll = this.handlePageScroll.bind(this);
    // A press that calls preventDefault (a + drag, the scroll thumb) sends no mouse events while held.
    this.boundTrackPointer = (e: PointerEvent): void => {
      this.isByFinger = e.pointerType === 'touch';
      this.lastPointer = { clientX: e.clientX, clientY: e.clientY };
    };
    this.boundTrackPointerUp = (e: PointerEvent): void => {
      this.isByFinger = e.pointerType === 'touch';
      // A lifted finger points at nothing.
      this.lastPointer = this.isByFinger ? null : { clientX: e.clientX, clientY: e.clientY };

      // Capture phase: the thumb still says it is held. Its release ends a scroll.
      if (this.wrapper.querySelector(HELD_THUMB_SELECTOR) !== null) {
        this.restartScrollQuiet();
      }
      // A dropped block moves the table under a still pointer, and no move follows.
      if (this.lastPointer !== null && this.wrapper.closest(`[${DATA_ATTR.dragging}="true"]`) !== null) {
        this.recheckAfterDrop();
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

    [this.addRowBtn, this.addColBtn].forEach(btn => this.touch.watch(btn));
    this.addRowBtn.addEventListener('pointerdown', this.boundRowPointerDown);
    this.addColBtn.addEventListener('pointerdown', this.boundColPointerDown);
  }

  /**
   * The grid's visible part along the inline axis, measured from the wrapper's
   * inline start, and where the scroller ends. Null before layout (and in jsdom).
   */
  private visibleSpan(direction: TextDirection): { start: number; end: number; gridEnd: number; scrollEnd: number; windowEnd: number } | null {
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
      windowEnd: axis.end({ left: 0, right: document.documentElement.clientWidth }) - origin,
    };
  }

  /**
   * Fit the add-row bar under the grid's visible part, and put the add-column
   * bar past the grid's end. A table that spans the editor ends its scroller at
   * the editor's edge, so there the column bar hides while the grid's end is
   * scrolled out of view, like Notion's: placed past the clip, it would stick
   * out of the editor.
   */
  private placeToSpan(span: { start: number; end: number; gridEnd: number; scrollEnd: number; windowEnd: number }, isRtl: boolean): void {
    this.addRowBtn.style.width = `${span.end - span.start}px`;
    setInlineInsets(this.addRowBtn, isRtl, `${span.start}px`, '');

    // Past the window's end the unseen hit area would let the page scroll sideways on a phone.
    const fitWindow = (width: number, barStart: number): number =>
      Math.min(width, Math.max(ADD_BAR_THICKNESS, span.windowEnd - barStart));

    if (!isTableBleeding(this.wrapper)) {
      this.addColBtn.style.visibility = '';
      this.addColBtn.style.width = `${fitWindow(ADD_BAR_HIT, span.end + ADD_BAR_GAP)}px`;
      setInlineInsets(this.addColBtn, isRtl, `${span.end + ADD_BAR_GAP}px`, '');

      return;
    }

    const room = span.scrollEnd - span.gridEnd;
    const endOutOfView = room < -1;
    // With room for it, the bar keeps its gap and its hit area narrows to end at the
    // scroller's end: the 14px bar is drawn at the hit area's start, so it still fits.
    // Without (the text column reaches the editor's end), it hangs past, as on a nested table.
    const width = !endOutOfView && room >= ADD_BAR_HIT ? Math.min(ADD_BAR_HIT, room - ADD_BAR_GAP) : ADD_BAR_HIT;

    this.addColBtn.style.visibility = endOutOfView && this.dragState?.axis !== 'col' ? 'hidden' : '';
    this.addColBtn.style.width = `${endOutOfView ? width : fitWindow(width, span.gridEnd + ADD_BAR_GAP)}px`;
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
      this.addRowBtn.style.height = `${this.rowHitHeight(gridRect.bottom + ADD_BAR_GAP)}px`;
    } else {
      // Pre-layout fallback (e.g. JSDOM where getBoundingClientRect returns zeros)
      this.addColBtn.style.height = '';
      this.addColBtn.style.bottom = '0px';

      this.addRowBtn.style.top = '';
      this.addRowBtn.style.bottom = ADD_BAR_OFFSET;
      this.addRowBtn.style.height = `${ADD_BAR_HIT}px`;
    }
  }

  /**
   * The add-row bar's hit height, cut to end at the table block's own box.
   * Past it, the bar would take clicks meant for the block below (its top gap).
   * @param barTop - the bar's top in client px
   */
  private rowHitHeight(barTop: number): number {
    const holder = this.wrapper.closest(`[${DATA_ATTR.element}]`);

    if (holder === null) {
      return ADD_BAR_HIT;
    }

    const room = holder.getBoundingClientRect().bottom - barTop;

    return Math.min(ADD_BAR_HIT, Math.max(ADD_BAR_THICKNESS, room));
  }

  /**
   * Toggle display of both add buttons.
   * Used to hide controls during row/column drag operations.
   */
  public setDisplay(visible: boolean): void {
    const display = visible ? '' : 'none';

    this.addRowBtn.style.display = display;
    this.addColBtn.style.display = display;

    // A finger hovers nothing: a second one ends a drag while the first is still down.
    if (!visible || this.isByFinger) {
      return;
    }

    // A row or column drag sends no mouse events, and none follow the release.
    // Notion: a bar under the still pointer is there at once after a drop, with no fade.
    this.addRowBtn.style.transition = 'none';
    this.addColBtn.style.transition = 'none';
    this.recheckZones();
    // Commit the new opacity before the fade comes back.
    this.addRowBtn.offsetHeight;
    this.addRowBtn.style.transition = '';
    this.addColBtn.style.transition = '';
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
    this.touch.cancel();
    this.clearScrollQuiet();
    if (this.pageScrollTimeout !== null) {
      clearTimeout(this.pageScrollTimeout);
      this.pageScrollTimeout = null;
    }
    if (this.ownScrollFrame !== null) {
      cancelAnimationFrame(this.ownScrollFrame);
      this.ownScrollFrame = null;
    }
    if (this.dropFrame !== null) {
      cancelAnimationFrame(this.dropFrame);
      this.dropFrame = null;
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
    const bar = visualBar(target).getBoundingClientRect();

    // The bubble is kept inside the window, so past the edge it would name a bar nobody sees (Notion shows none).
    if (bar.top > window.innerHeight || bar.bottom < 0 || bar.left > window.innerWidth || bar.right < 0) {
      hideTooltip();

      return;
    }

    // Notion's readout hangs 6px under the visible bar's 1px ring; a column's sits 4px toward the start.
    const opts = this.dragState.axis === 'row'
      ? { placement: 'bottom' as const, gap: 7, anchor: visualBar }
      : { placement: 'bottom' as const, gap: 7, shift: -4, anchor: visualBar };

    showReadout(target, `${size.cols} \u00D7 ${size.rows}`, opts);
  }

  private handlePointerDown(axis: 'row' | 'col', e: PointerEvent): void {
    e.preventDefault();

    const target = axis === 'row' ? this.addRowBtn : this.addColBtn;

    target.setPointerCapture(e.pointerId);

    const direction = getElementDirection(this.grid);

    this.dragState = {
      axis,
      startPos: axis === 'row' ? e.clientY : inlineAxis(direction).x(e.clientX),
      startCount: this.countOf(axis),
      pointerId: e.pointerId,
      didDrag: false,
      direction,
    };

    target.addEventListener('pointermove', this.boundPointerMove);
    target.addEventListener('pointerup', this.boundPointerUp);
    target.addEventListener('pointercancel', this.boundPointerCancel);
  }

  private handlePointerMove(e: PointerEvent): void {
    if (!this.dragState || this.touch.mayScroll(e)) {
      return;
    }

    const { axis, startPos, startCount, direction } = this.dragState;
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

    const added = this.resizeTo(axis, startCount + (axis === 'row' ? rowSteps(delta) : columnSteps(delta)));

    // A new column can land past the scroller's end. The page itself never scrolls (Notion).
    if (added && axis === 'col') {
      this.reveal('col');
    }
    this.showDimensionTooltip();
  }

  private countOf(axis: 'row' | 'col'): number {
    const size = this.getTableSize();

    return axis === 'row' ? size.rows : size.cols;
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
   * Add or remove rows/columns until the table has `target` of them. A refused
   * remove (the last row/column has content) stops the run. Returns whether
   * anything was added.
   */
  private resizeTo(axis: 'row' | 'col', target: number): boolean {
    const [add, remove] = axis === 'row'
      ? [this.onDragAddRow, this.onDragRemoveRow]
      : [this.onDragAddCol, this.onDragRemoveCol];
    const start = this.countOf(axis);
    const floor = Math.max(1, target);
    const delta = floor - start;

    if (delta === 0) {
      return false;
    }

    // `every` stops at the first refusal.
    Array.from({ length: Math.min(Math.abs(delta), MAX_STEPS_PER_MOVE) }).every(() => (delta > 0 ? add() : remove()));
    this.syncRowButtonWidth();

    return delta > 0;
  }

  private handlePointerUp(e: PointerEvent): void {
    if (!this.dragState) {
      return;
    }

    const { axis, pointerId, didDrag } = this.dragState;

    const target = axis === 'row' ? this.addRowBtn : this.addColBtn;

    target.releasePointerCapture(pointerId);
    target.removeEventListener('pointermove', this.boundPointerMove);
    target.removeEventListener('pointerup', this.boundPointerUp);
    target.removeEventListener('pointercancel', this.boundPointerCancel);

    document.body.style.cursor = '';
    hideTooltip();
    this.dragState = null;
    this.markOwnScroll(didDrag && e.pointerType !== 'touch' ? (): void => this.hintUnder(target, e) : undefined);

    if (!didDrag) {
      const clickHandler = axis === 'row' ? this.boundAddRowClick : this.boundAddColClick;

      clickHandler();

      return;
    }

    this.onDragEnd();
  }

  /**
   * The browser aborted the pointer (touch gesture, system dialog, etc.), or a second finger landed.
   * Cleans up drag state without triggering click or commit actions.
   */
  private handlePointerCancel(): void {
    if (!this.dragState) {
      return;
    }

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

    if (this.cornerDragging) {
      this.showOnlyBarUnder(e, gridRect, visibleEnd, axis);

      return;
    }

    const distFromBottom = Math.abs(e.clientY - gridRect.bottom);
    const distFromEnd = Math.abs(axis.x(e.clientX) - visibleEnd);
    const nearBottom = distFromBottom <= PROXIMITY_PX;
    const nearEnd = distFromEnd <= PROXIMITY_PX;
    const onCorner = nearBottom && nearEnd && this.isOnCornerHandle(e);
    // Notion: the corner handle shows neither bar, and near both edges only one
    // bar shows, the one whose edge is nearer (a tie goes to the column).
    const showRow = nearBottom && !onCorner && (!nearEnd || distFromBottom < distFromEnd);
    const showCol = nearEnd && !onCorner && (!nearBottom || distFromEnd <= distFromBottom);

    if (showRow) {
      this.showRow();
    } else {
      this.scheduleHideRow();
    }

    if (showCol) {
      this.showCol();
    } else {
      this.scheduleHideCol();
    }
  }

  /**
   * Notion freezes the cell hover while the corner drags: a bar shows only
   * while the pointer is on it, the gap from the grid's edge included.
   * @param on - true while the corner drag runs
   */
  public setCornerDragging(on: boolean): void {
    this.cornerDragging = on;
  }

  private showOnlyBarUnder(e: Pick<MouseEvent, 'clientX' | 'clientY'>, gridRect: DOMRect, visibleEnd: number, axis: InlineAxis): void {
    const col = this.addColBtn.getBoundingClientRect();
    const row = this.addRowBtn.getBoundingClientRect();
    const x = axis.x(e.clientX);
    const colFar = Math.max(axis.x(col.left), axis.x(col.right));
    const onCol = e.clientY >= col.top && e.clientY <= col.bottom && x >= visibleEnd && x <= colFar;
    const onRow = e.clientX >= row.left && e.clientX <= row.right && e.clientY >= gridRect.bottom && e.clientY <= row.bottom;

    if (onRow) {
      this.showRow();
    } else {
      this.scheduleHideRow();
    }

    if (onCol) {
      this.showCol();
    } else {
      this.scheduleHideCol();
    }
  }

  private isOnCornerHandle(e: Pick<MouseEvent, 'clientX' | 'clientY'>): boolean {
    const corner = this.wrapper.querySelector(CORNER_SELECTOR);

    if (corner === null) {
      return false;
    }

    const rect = corner.getBoundingClientRect();

    return e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
  }

  /**
   * A leave is an outside move at the leave point. A bar drag's release sends
   * one with no move after it, so hiding here would drop a bar still in reach.
   */
  private handleMouseLeave(e: MouseEvent): void {
    // After a tap Chrome on Linux sends a leave at 0,0. A finger never hovers, so it cannot leave.
    if (this.isByFinger) {
      return;
    }
    this.handleOutsideMove(e);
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

  /** Notion: a drag released on its bar shows the bar's hint again. */
  private hintUnder(bar: HTMLElement, point: Pick<PointerEvent, 'clientX' | 'clientY'>): void {
    const hint = this.hints.get(bar);
    const rect = bar.getBoundingClientRect();
    const isOnBar = point.clientX >= rect.left && point.clientX < rect.right && point.clientY >= rect.top && point.clientY < rect.bottom;

    if (hint !== undefined && isOnBar) {
      showTooltip(bar, hint, HINT);
    }
  }

  /** The drop itself runs on the mouseup after this pointerup, so the zones are read a frame later. */
  private recheckAfterDrop(): void {
    if (this.dropFrame !== null) {
      cancelAnimationFrame(this.dropFrame);
    }
    this.dropFrame = requestAnimationFrame(() => {
      this.dropFrame = null;
      this.recheckZones();
    });
  }

  /**
   * The scroll a click or drag-end makes fires its event before the next frame.
   * @param after - runs once that scroll is over; a scroll closes an open hint
   */
  private markOwnScroll(after?: () => void): void {
    if (this.ownScrollFrame !== null) {
      cancelAnimationFrame(this.ownScrollFrame);
    }
    this.ownScrollFrame = requestAnimationFrame(() => {
      this.ownScrollFrame = null;
      after?.();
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

  private attachHint(btn: HTMLElement, lines: string[]): void {
    const content = createTooltipContent(lines, TOOLTIP_INK);

    this.hints.set(btn, content);
    onHover(btn, content, HINT);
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
    visual.style.width = ADD_BAR_LENGTH;
    visual.style.height = `${ADD_BAR_THICKNESS}px`;

    this.appendIcon(visual);
    btn.appendChild(visual);

    this.attachHint(btn, [
      this.i18n.t('tools.table.clickToAddRow'),
      this.i18n.t('tools.table.dragToAddRemoveRows'),
    ]);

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
    visual.style.width = `${ADD_BAR_THICKNESS}px`;
    visual.style.height = ADD_BAR_LENGTH;

    this.appendIcon(visual);
    btn.appendChild(visual);

    this.attachHint(btn, [
      this.i18n.t('tools.table.clickToAddColumn'),
      this.i18n.t('tools.table.dragToAddRemoveColumns'),
    ]);

    return btn;
  }

  private appendIcon(parent: HTMLElement): void {
    parent.insertAdjacentHTML('beforeend', IconPlus20);

    const svg = parent.querySelector('svg');

    if (svg) {
      svg.setAttribute('width', ICON_SIZE);
      svg.setAttribute('height', ICON_SIZE);
      svg.setAttribute('viewBox', ICON_VIEW_BOX);
      svg.querySelector('path')?.setAttribute('stroke-width', ICON_STROKE);
      svg.classList.add('text-gray-500', 'pointer-events-none');
    }
  }
}
