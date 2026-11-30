import { DATA_ATTR } from '../../components/constants/data-attributes';
import type { I18n } from '../../../types/api';
import { createTooltipContent } from '../../components/modules/toolbar/tooltip';
import { show as showTooltip, showReadout, hide as hideTooltip } from '../../components/utils/tooltip';
import { getElementDirection } from '../../components/utils/direction';

import { isTableBleeding } from './table-bleed';
import { inlineAxis, measureLastColumnWidth, measureLastRowHeight, scrollToInlineEnd } from './table-direction';
import { AUTO_SCROLL_GAIN_PER_SECOND, AUTO_SCROLL_VIEWPORT_BAND, COLUMN_HOLD_FIRST_STEP_MS, COLUMN_HOLD_STEP_MS, verticalPort } from './table-scroll-port';
import type { InlineAxis } from './table-direction';

const CORNER_DRAG_ATTR = 'data-blok-table-corner-drag';

export interface TableCornerDragOptions {
  wrapper: HTMLElement;
  gridEl: HTMLElement;
  i18n: I18n;
  onAddRow: () => void;
  onAddColumn: () => void;
  onRemoveLastRow: () => void;
  onRemoveLastColumn: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  getTableSize: () => { rows: number; cols: number };
  canRemoveLastRow: () => boolean;
  canRemoveLastColumn: () => boolean;
  onClickAdd?: () => void;
}

const DRAG_THRESHOLD = 5;

/** How far the 36x36 hit zone straddles the grid corner, in px. */
const CORNER_OFFSET = 16;

/**
 * Upper bound on how many rows/columns a single pointermove may add or remove.
 * Only a runaway guard — a full-screen flick adds a few dozen at most.
 */
const MAX_STEPS_PER_MOVE = 200;

/**
 * How far past the scroll container's right edge the pointer must be to arm the
 * auto-scroll. Kept at 0: while the pointer is still inside the container the
 * corner can be dragged normally, and growing on top of that would move the
 * table without the user asking.
 */
const AUTO_SCROLL_OVERSHOOT = 0;

/**
 * How far past the container edge the pointer must pull back from its furthest
 * point to pause the auto-scroll, and push out again to resume it. Absorbs hand
 * tremor: a held pointer wobbles a pixel or two, and flipping the loop off on
 * every wobble stopped the growth outright.
 */
const AUTO_SCROLL_RETREAT_SLACK = 4;

/** Which way the page auto-scroll is running, if at all. */
type VerticalAutoScroll = 'none' | 'down' | 'up';

/**
 * Horizontal positions in the drag state are mirrored for RTL by `axis`, so
 * "right"/"outward" below always means toward the table's inline end.
 */
interface DragState {
  axis: InlineAxis;
  startX: number;
  startY: number;
  /**
   * The grid width the pointer asks for: the width at pointerdown plus every
   * pixel of horizontal travel. Kept as a WIDTH, not a right edge, because the
   * edge stops meaning anything once the grid overflows its scroll container:
   * scrolled to the end, removing a column clamps the scroll and the edge stays
   * put, so an edge-based walk sees "still a column away" on every pointermove.
   */
  targetWidth: number;
  /**
   * Where the pointer landed inside the handle, as the distance to the grid's
   * bottom edge. Held for the whole gesture so the corner tracks the pointer from
   * wherever it was grabbed instead of jumping under it.
   */
  grabOffsetY: number;
  pointerId: number;
  didDrag: boolean;
  /**
   * The target width when the pointer last crossed the container edge outward.
   * Travel past the edge never resizes the table on its own, so pulling back
   * there can only pay back what the auto-scroll laid down, never go below this.
   */
  edgeTargetWidth: number;
  /** Furthest the pointer has reached past the container edge, or null inside it. */
  retreatPeak: number | null;
  /**
   * Innermost point of a pull-back that began past the container edge, or null.
   * While set, the auto-scroll does not grow the table: heading back toward it
   * must never add columns.
   */
  retreatFloor: number | null;
  /** Last seen pointer position — the auto-scroll runs without new events. */
  pointerX: number;
  pointerY: number;
  autoScrollFrame: number | null;
  /** Timestamp of the previous auto-scroll frame; 0 before the first one. */
  autoScrollAt: number;
  /** When a held column drag takes its next step; 0 while not held. */
  nextColumnAt: number;
  /** Growth earned from the pointer but not yet spent on a whole row. */
  pendingY: number;
  /**
   * Which way the page auto-scroll is running. Sticky on purpose: its own reveal
   * scroll parks the corner exactly on the arming threshold, so re-deriving this
   * every frame let sub-pixel jitter cancel the loop.
   */
  verticalArm: VerticalAutoScroll;
}

export class TableCornerDrag {
  private wrapper: HTMLElement;
  private gridEl: HTMLElement;
  private hitZone: HTMLElement;
  private i18n: I18n;
  private getTableSize: () => { rows: number; cols: number };
  private onAddRow: () => void;
  private onAddColumn: () => void;
  private onRemoveLastRow: () => void;
  private onRemoveLastColumn: () => void;
  private onDragStart: () => void;
  private onDragEnd: () => void;
  private canRemoveLastRow: () => boolean;
  private canRemoveLastColumn: () => boolean;
  private onClickAdd: (() => void) | null;
  private dragState: DragState | null = null;
  private scrollContainer: HTMLElement | null = null;
  private boundScrollHandler: (() => void) | null = null;
  private scrollContainerResizeObserver: ResizeObserver | null = null;
  private readonly boundMouseEnter: () => void;
  private readonly boundMouseLeave: () => void;
  private readonly boundPointerDown: (e: PointerEvent) => void;
  private readonly boundPointerMove: (e: PointerEvent) => void;
  private readonly boundPointerUp: (e: PointerEvent) => void;
  private readonly boundPointerCancel: () => void;

  constructor(options: TableCornerDragOptions) {
    this.wrapper = options.wrapper;
    this.gridEl = options.gridEl;
    this.i18n = options.i18n;
    this.getTableSize = options.getTableSize;
    this.onAddRow = options.onAddRow;
    this.onAddColumn = options.onAddColumn;
    this.onRemoveLastRow = options.onRemoveLastRow;
    this.onRemoveLastColumn = options.onRemoveLastColumn;
    this.onDragStart = options.onDragStart;
    this.onDragEnd = options.onDragEnd;
    this.canRemoveLastRow = options.canRemoveLastRow;
    this.canRemoveLastColumn = options.canRemoveLastColumn;
    this.onClickAdd = options.onClickAdd ?? null;

    this.hitZone = document.createElement('div');
    this.hitZone.setAttribute(CORNER_DRAG_ATTR, '');
    // Chrome, not content: placing it (scroll, direction flip) is not an edit.
    this.hitZone.setAttribute(DATA_ATTR.mutationFree, 'true');
    this.hitZone.setAttribute('contenteditable', 'false');
    this.hitZone.style.position = 'absolute';
    this.hitZone.style.width = '36px';
    this.hitZone.style.height = '36px';
    this.hitZone.style.cursor = 'nwse-resize';
    this.hitZone.style.zIndex = '2';
    this.hitZone.style.pointerEvents = 'auto';
    this.hitZone.style.bottom = '-36px';
    this.hitZone.style.right = '-16px';

    this.boundMouseEnter = this.handleMouseEnter.bind(this);
    this.boundMouseLeave = this.handleMouseLeave.bind(this);
    this.boundPointerDown = this.handlePointerDown.bind(this);
    this.boundPointerMove = this.handlePointerMove.bind(this);
    this.boundPointerUp = this.handlePointerUp.bind(this);
    this.boundPointerCancel = this.handlePointerCancel.bind(this);

    this.hitZone.addEventListener('mouseenter', this.boundMouseEnter);
    this.hitZone.addEventListener('mouseleave', this.boundMouseLeave);
    this.hitZone.addEventListener('pointerdown', this.boundPointerDown);

    this.wrapper.appendChild(this.hitZone);
    this.syncPosition();
  }

  /**
   * Pin the hit zone to the grid's bottom-right corner.
   *
   * The old static `bottom: -36px; right: -16px` was measured against the
   * wrapper, which does not grow with the grid inside its scroll container — so
   * adding a column left the handle stranded well inside the table (measured:
   * grid right edge moved 699px -> 816px while the handle stayed put).
   *
   * The right edge is clamped to the scroll container's visible right edge, the
   * same rule TableAddControls.visibleSpan() applies.
   */
  public syncPosition(): void {
    const gridRect = this.gridEl.getBoundingClientRect();
    const wrapperRect = this.wrapper.getBoundingClientRect();

    // jsdom and pre-layout return all-zero rects; keep the static offsets.
    if (gridRect.width === 0 && gridRect.height === 0) {
      return;
    }

    const isRtl = getElementDirection(this.gridEl) === 'rtl';
    const axis = inlineAxis(isRtl ? 'rtl' : 'ltr');
    const scrollEnd = this.scrollContainer !== null ? axis.end(this.scrollContainer.getBoundingClientRect()) : Infinity;
    const visibleEnd = Math.min(axis.end(gridRect), scrollEnd);
    // A top-level scroller ends at the editor's edge: hanging past it would make the page scroll sideways.
    const corner = isTableBleeding(this.wrapper)
      ? Math.min(visibleEnd - CORNER_OFFSET, scrollEnd - this.hitZone.offsetWidth)
      : visibleEnd - CORNER_OFFSET;
    // The corner sits at the inline end: measure from the wrapper's left in LTR, its right in RTL.
    const fromStart = `${corner - axis.start(wrapperRect)}px`;

    this.hitZone.style.bottom = '';
    this.hitZone.style.left = isRtl ? '' : fromStart;
    this.hitZone.style.right = isRtl ? fromStart : '';
    this.hitZone.style.top = `${gridRect.bottom - wrapperRect.top - CORNER_OFFSET}px`;
    this.hitZone.style.cursor = this.resizeCursor(isRtl);
  }

  private resizeCursor(isRtl: boolean): string {
    return isRtl ? 'nesw-resize' : 'nwse-resize';
  }

  public attachScrollContainer(sc: HTMLElement): void {
    if (this.scrollContainer && this.boundScrollHandler) {
      this.scrollContainer.removeEventListener('scroll', this.boundScrollHandler);
    }

    this.scrollContainerResizeObserver?.disconnect();

    this.scrollContainer = sc;
    this.boundScrollHandler = (): void => { this.syncPosition(); };
    sc.addEventListener('scroll', this.boundScrollHandler, { passive: true });

    this.scrollContainerResizeObserver = new ResizeObserver(() => {
      this.syncPosition();
    });
    this.scrollContainerResizeObserver.observe(sc);
  }

  private updateTooltip(): void {
    const size = this.getTableSize();

    showReadout(this.hitZone, `${size.cols}\u00D7${size.rows}`, { placement: 'bottom' });
  }

  /**
   * Hovering teaches the gesture; only once a drag is under way does the size
   * readout take over. The corner carries no painted mark, so a bare "3x2"
   * would name the table's size without ever saying what the handle does.
   */
  private handleMouseEnter(): void {
    showTooltip(
      this.hitZone,
      createTooltipContent([this.i18n.t('tools.table.dragToAddRemoveRowsColumns')]),
      { placement: 'bottom' }
    );
  }

  private handleMouseLeave(): void {
    if (this.dragState !== null) {
      return;
    }
    hideTooltip();
  }

  private measureLastRowHeight(): number {
    return measureLastRowHeight(this.gridEl);
  }

  private measureLastColumnWidth(gridRect: DOMRect, axis: InlineAxis): number {
    return measureLastColumnWidth(this.gridEl, gridRect, axis);
  }

  private handlePointerDown(e: PointerEvent): void {
    const gridRect = this.gridEl.getBoundingClientRect();
    const axis = inlineAxis(getElementDirection(this.gridEl));

    this.dragState = {
      axis,
      startX: axis.x(e.clientX),
      startY: e.clientY,
      targetWidth: gridRect.width,
      edgeTargetWidth: gridRect.width,
      grabOffsetY: gridRect.bottom - e.clientY,
      retreatPeak: null,
      retreatFloor: null,
      pointerId: e.pointerId,
      didDrag: false,
      pointerX: axis.x(e.clientX),
      pointerY: e.clientY,
      autoScrollFrame: null,
      autoScrollAt: 0,
      nextColumnAt: 0,
      pendingY: 0,
      verticalArm: 'none',
    };

    this.updateTooltip();

    this.hitZone.setPointerCapture(e.pointerId);
    this.hitZone.addEventListener('pointermove', this.boundPointerMove);
    this.hitZone.addEventListener('pointerup', this.boundPointerUp);
    // Pointer capture makes the browser fire pointercancel INSTEAD of pointerup
    // when it takes the gesture over, so without this the drag state (and the
    // body cursor/user-select overrides) would never be released.
    this.hitZone.addEventListener('pointercancel', this.boundPointerCancel);
  }

  /**
   * The gesture was taken away (touch pan, device disruption). Rows/columns
   * added during the drag are already committed one by one, so this only tears
   * the drag down — and, unlike pointerup, it must NOT fall into the
   * "tap = add a row and a column" branch: the user never released the pointer.
   */
  private handlePointerCancel(): void {
    if (this.dragState === null) {
      return;
    }

    const { didDrag, pointerId } = this.dragState;

    this.stopAutoScroll();
    this.dragState = null;
    hideTooltip();
    this.hitZone.releasePointerCapture(pointerId);
    this.hitZone.removeEventListener('pointermove', this.boundPointerMove);
    this.hitZone.removeEventListener('pointerup', this.boundPointerUp);
    this.hitZone.removeEventListener('pointercancel', this.boundPointerCancel);

    if (didDrag) {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      this.onDragEnd();
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    if (this.dragState === null) {
      return;
    }

    const pointerX = this.dragState.axis.x(e.clientX);
    const dx = pointerX - this.dragState.startX;
    const dy = e.clientY - this.dragState.startY;

    if (!this.dragState.didDrag) {
      const distance = Math.sqrt(dx * dx + dy * dy);

      if (distance < DRAG_THRESHOLD) {
        return;
      }

      this.dragState.didDrag = true;
      document.body.style.cursor = this.resizeCursor(getElementDirection(this.gridEl) === 'rtl');
      document.body.style.userSelect = 'none';
      this.onDragStart();
    }

    const previousX = this.dragState.pointerX;

    this.dragState.pointerX = pointerX;
    this.dragState.pointerY = e.clientY;
    this.updateRetreat(pointerX);
    this.updateVerticalArming();
    this.dragState.targetWidth = this.nextTargetWidth(previousX, pointerX);

    const rect = this.gridEl.getBoundingClientRect();
    const targetBottom = this.verticalAutoScroll() === 'none'
      ? e.clientY + this.dragState.grabOffsetY
      : rect.bottom;

    this.resizeToCorner(this.dragState.targetWidth, targetBottom);

    this.updateTooltip();
    // Rows/columns just committed changed the grid's extent; follow it.
    this.syncPosition();
    this.updateAutoScroll();
  }

  /**
   * Pulling back toward the table while past the container edge pauses the
   * auto-scroll; pushing out again resumes it. Both need the slack, measured from
   * the furthest and nearest points reached. Back inside there is nothing to pause.
   */
  private updateRetreat(nextX: number): void {
    const state = this.dragState;

    if (state === null) {
      return;
    }

    const edge = this.scrollContainer ? this.columnEdge(this.scrollContainer, state.axis) : Infinity;

    if (nextX <= edge) {
      state.retreatPeak = null;
      state.retreatFloor = null;

      return;
    }

    if (state.retreatFloor === null) {
      state.retreatPeak = Math.max(state.retreatPeak ?? nextX, nextX);

      if (nextX < state.retreatPeak - AUTO_SCROLL_RETREAT_SLACK) {
        state.retreatFloor = nextX;
      }

      return;
    }

    state.retreatFloor = Math.min(state.retreatFloor, nextX);

    if (nextX > state.retreatFloor + AUTO_SCROLL_RETREAT_SLACK) {
      state.retreatFloor = null;
      state.retreatPeak = nextX;
    }
  }

  /**
   * Apply a horizontal move to the target width. Travel inside the container
   * always counts. Travel past its edge counts outward only while the auto-scroll
   * is not running — when it is, the meter already turns that overshoot into
   * columns, and counting it twice makes every pixel worth a whole column.
   * Inward travel past the edge
   * can only pay back what was added out there, so a flick out and back leaves
   * the table as it was.
   */
  private nextTargetWidth(previousX: number, nextX: number): number {
    const state = this.dragState;

    if (state === null) {
      return 0;
    }

    if (this.scrollContainer === null) {
      return state.targetWidth + nextX - previousX;
    }

    const edge = this.columnEdge(this.scrollContainer, state.axis);
    const outward = Math.max(nextX, edge) - Math.max(previousX, edge);
    const inward = Math.min(nextX, edge) - Math.min(previousX, edge);

    if (outward < 0) {
      // A wobble inside the retreat slack pays back nothing: its outward half
      // never counted, so counting this half would drain the target.
      const payBack = nextX > edge && state.retreatFloor === null ? 0 : outward;

      return Math.max(state.edgeTargetWidth, state.targetWidth + payBack) + inward;
    }

    const atEdge = state.targetWidth + inward;

    if (previousX <= edge && nextX > edge) {
      state.edgeTargetWidth = atEdge;
    }

    return this.shouldAutoScrollRight() ? atEdge : atEdge + outward;
  }

  /**
   * Notion keeps extending a table that has run out of visible room: drag the
   * corner past the scroll container's right edge and it scrolls to keep the
   * corner in view, appending columns for as long as the pointer is held there.
   *
   * Two conditions, both required. The pointer must be outside the container —
   * inside it the geometry walk reaches the corner unaided, and scrolling then
   * would move the table without being asked. And the grid must actually
   * overflow, or there is nothing to scroll into view.
   */
  private updateAutoScroll(): void {
    if (this.dragState === null) {
      return;
    }

    // Re-check after the walk: growing the table may have brought the corner down.
    this.updateVerticalArming();

    if (!this.shouldAutoScroll()) {
      this.stopAutoScroll();

      return;
    }

    if (this.dragState.autoScrollFrame !== null) {
      return;
    }

    this.dragState.autoScrollAt = 0;
    this.dragState.autoScrollFrame = requestAnimationFrame(timestamp => { this.autoScrollTick(timestamp); });
  }

  private shouldAutoScroll(): boolean {
    return this.shouldAutoScrollRight() || this.overshootLeft() > 0 || this.verticalAutoScroll() !== 'none';
  }

  /**
   * How far into the screen's inline-start band the pointer is held while the
   * table still reaches past it. Held growth has no limit, so pulling back must
   * not stop where the screen ends.
   */
  private overshootLeft(): number {
    const state = this.dragState;

    if (state === null || !state.didDrag) {
      return 0;
    }
    const band = state.axis.start(verticalPort(this.gridEl)) + AUTO_SCROLL_VIEWPORT_BAND;

    // Asked last: whether the last column may go costs a pass over its cells.
    if (state.pointerX >= band || state.axis.end(this.gridEl.getBoundingClientRect()) <= band || !this.canRemoveLastColumn()) {
      return 0;
    }

    return band - state.pointerX;
  }

  private shouldAutoScrollRight(): boolean {
    const sc = this.scrollContainer;

    if (sc === null || this.dragState === null || !this.dragState.didDrag || this.dragState.retreatFloor !== null) {
      return false;
    }

    if (sc.scrollWidth <= sc.clientWidth + 1) {
      return false;
    }

    return this.dragState.pointerX > this.columnEdge(sc, this.dragState.axis) + AUTO_SCROLL_OVERSHOOT;
  }

  private shouldAutoScrollDown(): boolean {
    return this.verticalAutoScroll() === 'down';
  }

  /**
   * Where columns start auto-growing: the container's end, but never closer to
   * the screen edge than the band. In full screen the container runs to the
   * window edge, so without the band there is no room to hold the pointer past it.
   */
  private columnEdge(sc: HTMLElement, axis: InlineAxis): number {
    return Math.min(axis.end(sc.getBoundingClientRect()), axis.end(verticalPort(this.gridEl)) - AUTO_SCROLL_VIEWPORT_BAND);
  }

  private overshootDown(): number {
    if (this.dragState === null) {
      return 0;
    }

    return Math.max(0, this.dragState.pointerY - (verticalPort(this.gridEl).bottom - AUTO_SCROLL_VIEWPORT_BAND));
  }

  private overshootUp(): number {
    if (this.dragState === null) {
      return 0;
    }

    return Math.max(0, verticalPort(this.gridEl).top + AUTO_SCROLL_VIEWPORT_BAND - this.dragState.pointerY);
  }

  private shouldAutoScrollUp(): boolean {
    return this.verticalAutoScroll() === 'up';
  }

  /** One metered step for the vertical axis: down appends a row, up drops one. */
  private meteredBottom(edge: DOMRect, down: boolean, up: boolean): number {
    if (down) {
      return edge.bottom + 1;
    }

    if (up) {
      return edge.bottom - this.measureLastRowHeight() - 1;
    }

    return edge.bottom;
  }

  private verticalAutoScroll(): VerticalAutoScroll {
    if (this.dragState === null || !this.dragState.didDrag) {
      return 'none';
    }

    return this.dragState.verticalArm;
  }

  /**
   * Vertically the table is bounded by the box that scrolls it (the window, or
   * the full-screen modal), not by its own scroller, which hides overflow-y. Both
   * ends matter: the bottom band grows the table when the pointer runs out of
   * screen, the top band keeps shrinking it in the mirrored case.
   *
   * Arming needs the pointer AND the corner inside the band — a corner still
   * mid-screen can be dragged to the pointer normally, and metering on top of
   * that would resize the table without being asked. Staying armed needs only the
   * pointer, because the reveal scroll parks the corner right on the threshold:
   * measured in Chrome, a corner at 695.98 against a 696 limit cancelled the
   * loop after two rows.
   */
  private updateVerticalArming(): void {
    const state = this.dragState;

    if (state === null || !state.didDrag) {
      return;
    }

    const port = verticalPort(this.gridEl);
    const lower = port.bottom - AUTO_SCROLL_VIEWPORT_BAND;
    const upper = port.top + AUTO_SCROLL_VIEWPORT_BAND;
    const bottom = this.gridEl.getBoundingClientRect().bottom;

    if (state.pointerY >= lower) {
      if (state.verticalArm !== 'down') {
        state.verticalArm = bottom >= lower ? 'down' : 'none';
      }

      return;
    }

    if (state.pointerY <= upper) {
      if (state.verticalArm !== 'up') {
        state.verticalArm = bottom <= upper ? 'up' : 'none';
      }

      return;
    }

    state.verticalArm = 'none';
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
    state.nextColumnAt = 0;
    state.pendingY = 0;
    state.verticalArm = 'none';
  }

  /** Held columns go at one fixed pace both ways, after a short first wait. */
  private isColumnStepDue(timestamp: number): boolean {
    const state = this.dragState;

    if (state === null) {
      return false;
    }
    // The first wait keeps a drag released just past the edge from adding.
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

  private autoScrollTick(timestamp: number): void {
    const state = this.dragState;

    if (state === null) {
      return;
    }

    state.autoScrollFrame = null;

    const right = this.shouldAutoScrollRight();
    const left = this.overshootLeft();
    const down = this.shouldAutoScrollDown();
    const up = this.shouldAutoScrollUp();

    if (!right && left === 0 && !down && !up) {
      return;
    }

    /*
     * The first frame only starts the clock — holding briefly (a drag that ends
     * just past the edge) must not append anything. Everything after is measured
     * off the frame timestamp, so the rate does not follow the refresh rate.
     */
    const elapsed = state.autoScrollAt === 0 ? 0 : (timestamp - state.autoScrollAt) / 1000;

    state.autoScrollAt = timestamp;

    if ((right || left > 0) && this.isColumnStepDue(timestamp)) {
      const rect = this.gridEl.getBoundingClientRect();
      // Any target past the width appends exactly one column; one whole last column short drops exactly that one.
      const width = right ? rect.width + 1 : rect.width - this.measureLastColumnWidth(rect, state.axis);

      this.resizeToCorner(width, rect.bottom);
      // The pointer asked for the column the hold just laid down or took away.
      state.targetWidth += this.gridEl.getBoundingClientRect().width - rect.width;
    }

    if (down || up) {
      const overshoot = down ? this.overshootDown() : this.overshootUp();

      state.pendingY += overshoot * AUTO_SCROLL_GAIN_PER_SECOND * elapsed;

      const step = this.measureLastRowHeight();

      if (step > 0 && state.pendingY >= step) {
        state.pendingY -= step;

        const edge = this.gridEl.getBoundingClientRect();

        this.resizeToCorner(edge.width, this.meteredBottom(edge, down, up));
      }
    }

    // Scrolling stays per-frame even between columns, so the reveal is smooth.
    if (right && this.scrollContainer !== null) {
      scrollToInlineEnd(this.scrollContainer);
    }

    if (down || up) {
      const port = verticalPort(this.gridEl);
      const bottom = this.gridEl.getBoundingClientRect().bottom;
      // Down: past the lower band. Up, negative: risen above the upper band.
      const move = down
        ? Math.max(0, bottom - (port.bottom - AUTO_SCROLL_VIEWPORT_BAND))
        : Math.min(0, bottom - (port.top + AUTO_SCROLL_VIEWPORT_BAND));

      if (move !== 0) {
        port.scrollBy(move);
      }
    }

    /*
     * Re-anchor to the corner's new on-screen position. Without this the pointer
     * would owe back every pixel the auto-scroll travelled before it could
     * shrink anything — dragging away from the edge would do nothing. Columns need
     * no re-anchor: they are measured as a width, which scrolling never moves.
     */
    if (down || up) {
      state.grabOffsetY = this.gridEl.getBoundingClientRect().bottom - state.pointerY;
    }

    this.syncPosition();
    this.updateTooltip();

    state.autoScrollFrame = requestAnimationFrame(next => { this.autoScrollTick(next); });
  }

  /**
   * Grow or shrink the grid until it is as wide as the drag asks and its bottom
   * edge meets the dragged point — Notion's model. Every decision is made against
   * the grid's live geometry rather than a step frozen at pointerdown, which is
   * what keeps the corner glued to the pointer across columns and rows of
   * unequal size.
   *
   * Adding stops as soon as the grid reaches the target, and removing only
   * fires once the target has cleared the whole last column/row, so the two
   * directions can never fight over the same pixel.
   */
  private resizeToCorner(targetWidth: number, targetBottom: number): void {
    const cursor = { rect: this.gridEl.getBoundingClientRect(),
      steps: 0 };

    // jsdom and pre-layout report an empty box; there is nothing to measure.
    if (cursor.rect.width === 0 && cursor.rect.height === 0) {
      return;
    }

    while (targetWidth > cursor.rect.width && cursor.steps++ < MAX_STEPS_PER_MOVE) {
      this.onAddColumn();

      const grown = this.nextRect(cursor.rect, (next, prev) => next.width > prev.width);

      if (grown === null) {
        break;
      }
      cursor.rect = grown;
    }

    // Measuring the last column costs a pass over every cell; only pay for it
    // while the corner is actually being dragged back into the grid.
    while (targetWidth < cursor.rect.width && cursor.steps++ < MAX_STEPS_PER_MOVE && this.canRemoveLastColumn()) {
      const width = this.measureLastColumnWidth(cursor.rect, this.dragState?.axis ?? inlineAxis(getElementDirection(this.gridEl)));

      if (width <= 0 || targetWidth > cursor.rect.width - width) {
        break;
      }
      this.onRemoveLastColumn();

      const shrunk = this.nextRect(cursor.rect, (next, prev) => next.width < prev.width);

      if (shrunk === null) {
        break;
      }
      cursor.rect = shrunk;
    }

    while (targetBottom > cursor.rect.bottom && cursor.steps++ < MAX_STEPS_PER_MOVE) {
      this.onAddRow();

      const grown = this.nextRect(cursor.rect, (next, prev) => next.bottom > prev.bottom);

      if (grown === null) {
        break;
      }
      cursor.rect = grown;
    }

    while (targetBottom < cursor.rect.bottom && cursor.steps++ < MAX_STEPS_PER_MOVE && this.canRemoveLastRow()) {
      const height = this.measureLastRowHeight();

      if (height <= 0 || targetBottom > cursor.rect.bottom - height) {
        break;
      }
      this.onRemoveLastRow();

      const shrunk = this.nextRect(cursor.rect, (next, prev) => next.bottom < prev.bottom);

      if (shrunk === null) {
        break;
      }
      cursor.rect = shrunk;
    }
  }

  /**
   * The grid's geometry after a row/column was committed, or null when the edge
   * did not move the way the caller expected — a grid that cannot follow (a
   * width-constrained layout, a rejected operation) would otherwise spin its
   * loop until the step budget ran out.
   */
  private nextRect(
    previous: DOMRect,
    moved: (next: DOMRect, previous: DOMRect) => boolean
  ): DOMRect | null {
    const next = this.gridEl.getBoundingClientRect();

    return moved(next, previous) ? next : null;
  }

  private handlePointerUp(_e: PointerEvent): void {
    if (this.dragState === null) {
      return;
    }

    const { didDrag, pointerId } = this.dragState;

    this.stopAutoScroll();
    this.dragState = null;
    hideTooltip();
    this.hitZone.releasePointerCapture(pointerId);
    this.hitZone.removeEventListener('pointermove', this.boundPointerMove);
    this.hitZone.removeEventListener('pointerup', this.boundPointerUp);
    // handlePointerDown binds pointercancel on every drag; without this a stale
    // listener accumulates per completed drag.
    this.hitZone.removeEventListener('pointercancel', this.boundPointerCancel);

    if (!didDrag) {
      if (this.onClickAdd) {
        this.onClickAdd();
      } else {
        this.onAddRow();
        this.onAddColumn();
      }
    } else {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      this.onDragEnd();
    }
  }

  public setDisplay(visible: boolean): void {
    this.hitZone.style.display = visible ? '' : 'none';
  }

  public setInteractive(interactive: boolean): void {
    this.hitZone.style.pointerEvents = interactive ? 'auto' : 'none';
  }

  public destroy(): void {
    if (this.scrollContainer && this.boundScrollHandler) {
      this.scrollContainer.removeEventListener('scroll', this.boundScrollHandler);
      this.scrollContainer = null;
      this.boundScrollHandler = null;
    }

    this.scrollContainerResizeObserver?.disconnect();
    this.scrollContainerResizeObserver = null;

    this.hitZone.removeEventListener('mouseenter', this.boundMouseEnter);
    this.hitZone.removeEventListener('mouseleave', this.boundMouseLeave);
    this.hitZone.removeEventListener('pointerdown', this.boundPointerDown);
    this.hitZone.removeEventListener('pointermove', this.boundPointerMove);
    this.hitZone.removeEventListener('pointerup', this.boundPointerUp);
    this.hitZone.removeEventListener('pointercancel', this.boundPointerCancel);
    if (this.dragState?.didDrag) {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    }
    this.stopAutoScroll();
    this.dragState = null;
    hideTooltip();
    this.hitZone.remove();
  }
}
