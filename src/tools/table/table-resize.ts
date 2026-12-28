import { DATA_ATTR } from '../../components/constants/data-attributes';
import { setGridBusy } from './table-grid-busy';
import { drawStyles } from '../../components/utils/drawn-styles';
import { getElementDirection, inlineDelta } from '../../components/utils/direction';
import type { TextDirection } from '../../components/utils/direction';
import { watchLayout } from '../../components/utils/layout-steps';
import type { LayoutStep } from '../../components/utils/layout-steps';

import { BORDER_WIDTH, CELL_ATTR, CELL_COL_ATTR, ROW_ATTR } from './table-core';
import { gridX } from './table-direction';
import { readPixelWidths } from './table-operations';

const RESIZE_ATTR = 'data-blok-table-resize';
/** Set by TableCellSelection on the box it draws around the selected cells. */
const SELECTION_OVERLAY_SELECTOR = ':scope > [data-blok-table-selection-overlay]';
/** Notion: the 3px strip on the border is both the hit area and the line. */
const HANDLE_HIT_WIDTH = 3;
const RESIZE_LINE_WIDTH = 3;
/** Notion lets a column shrink to 35px. Layout keeps its own floor (table-core MIN_COL_WIDTH). */
const RESIZE_MIN_COL_WIDTH = 35;
/** Two clicks on the same handle within this window count as a double-click. */
const DBLCLICK_MS = 300;

/**
 * Handles column resize drag interaction on the table grid.
 * Each handle controls the column on its inline-start side.
 * Table width = sum of all column widths.
 */
export class TableResize {
  private _enabled = true;

  private gridEl: HTMLElement;
  private colWidths: number[];
  private onChange: (widths: number[]) => void;
  private onDragStart: (() => void) | null;
  private onDrag: (() => void) | null;
  private onResetWidths: (() => void) | null;
  private isDragging = false;
  private dragStartX = 0;
  private dragDirection: TextDirection = 'ltr';
  private dragColIndex = -1;
  private startColWidth = 0;
  /** True once a drag has moved — so a no-move press-release reads as a click. */
  private didDrag = false;
  /** Timestamp + column of the last press-release, for double-click detection. */
  private lastClickTime = 0;
  private lastClickCol = -1;
  private dragColElements: HTMLElement[] | null = null;
  /** Escape was pressed during this drag: later moves and the release change nothing. */
  private dragCancelled = false;
  /** The width styles before the drag, put back if the resizer is torn down mid-drag. */
  private dragStartStyles: { width: string; minWidth: string; cols: string[] } | null = null;
  private handles: HTMLElement[] = [];
  private needsInitialApply: boolean;
  private bodyObserver: MutationObserver | null = null;
  private rowSizes: ReturnType<typeof watchLayout> | null = null;

  private boundPointerDown: (e: PointerEvent) => void;
  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerUp: (e: PointerEvent) => void;
  private boundPointerCancel: (e: PointerEvent) => void;
  /** Set by a press. The widths of the moves are saved at the release. */
  private endDrawing: (() => void) | null = null;
  private readonly preventSelect = (e: Event): void => e.preventDefault();
  /** Notion: Escape mid-drag puts the column back; the release then keeps it. */
  private readonly cancelOnEscape = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !this.isDragging || this.dragCancelled) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    this.dragCancelled = true;
    this.colWidths[this.dragColIndex] = this.startColWidth;
    this.restoreDragStartStyles();
    this.updateHandlePositions();
    const handle = this.handles[this.dragColIndex];

    if (handle !== undefined) {
      handle.style.opacity = '0';
    }
    this.onDrag?.();
  };

  public get enabled(): boolean {
    return this._enabled;
  }

  public set enabled(value: boolean) {
    this._enabled = value;

    const pointerEvents = value ? '' : 'none';

    this.handles.forEach(handle => {
      const el: HTMLElement = handle;

      el.style.pointerEvents = pointerEvents;
    });
  }

  constructor(gridEl: HTMLElement, colWidths: number[], onChange: (widths: number[]) => void, onDragStart?: () => void, onDrag?: () => void, skipInitialApply = false, onResetWidths?: () => void) {
    this.gridEl = gridEl;
    this.colWidths = [...colWidths];
    this.onChange = onChange;
    this.onDragStart = onDragStart ?? null;
    this.onDrag = onDrag ?? null;
    this.onResetWidths = onResetWidths ?? null;
    this.needsInitialApply = skipInitialApply;

    this.boundPointerDown = this.onPointerDown.bind(this);
    this.boundPointerMove = this.onPointerMove.bind(this);
    this.boundPointerUp = this.onPointerEnd.bind(this);
    this.boundPointerCancel = this.onPointerEnd.bind(this);

    this.gridEl.style.position = 'relative';

    if (!skipInitialApply) {
      this.applyWidths();
    }

    this.createHandles();
    this.watchRows();

    this.gridEl.addEventListener('pointerdown', this.boundPointerDown);
  }

  public get isInUse(): boolean {
    return this.isDragging;
  }

  public destroy(): void {
    // Torn down mid-drag (a paste, an undo, a remote change): put the old widths
    // back and do not commit. The caller may have just set new model widths,
    // and committing would overwrite them with the dragged ones.
    if (this.isDragging) {
      this.isDragging = false;
      this.endDrawing?.();
      this.restoreDragStartStyles();
    }
    this.bodyObserver?.disconnect();
    this.bodyObserver = null;
    this.rowSizes?.disconnect();
    this.rowSizes = null;
    setGridBusy(this.gridEl, false);
    this.gridEl.removeEventListener('pointerdown', this.boundPointerDown);
    document.removeEventListener('pointermove', this.boundPointerMove);
    document.removeEventListener('pointerup', this.boundPointerUp);
    document.removeEventListener('pointercancel', this.boundPointerCancel);
    document.removeEventListener('selectstart', this.preventSelect);
    window.removeEventListener('keydown', this.cancelOnEscape, true);
    this.dragColElements = null;

    this.handles.forEach(handle => handle.remove());
    this.handles = [];
  }

  private createHandles(): void {
    const colCount = this.colWidths.length;

    if (colCount < 2) {
      return;
    }

    Array.from({ length: colCount }).forEach((_, i) => {
      const handle = this.createHandle(i);

      this.handles.push(handle);
      this.gridEl.appendChild(handle);
    });
  }

  private createHandle(colIndex: number): HTMLElement {
    const handle = document.createElement('div');

    handle.setAttribute(RESIZE_ATTR, '');
    // Chrome, not content: placing it (scroll, direction flip) is not an edit.
    handle.setAttribute(DATA_ATTR.mutationFree, 'true');
    handle.setAttribute('data-col', String(colIndex));
    handle.style.position = 'absolute';
    handle.style.top = `-${BORDER_WIDTH}px`;
    handle.style.bottom = '0px';
    handle.style.width = `${HANDLE_HIT_WIDTH}px`;
    handle.style.left = `${this.getHandleOffsetPx(colIndex)}px`;
    handle.style.cursor = 'col-resize';
    handle.style.zIndex = '2';
    handle.style.setProperty('--blok-table-resize-line-x', `${this.getLineOffsetPx(colIndex)}px`);
    handle.style.background = `linear-gradient(to right, transparent var(--blok-table-resize-line-x), var(--blok-blue-line-accent) var(--blok-table-resize-line-x), var(--blok-blue-line-accent) calc(var(--blok-table-resize-line-x) + ${RESIZE_LINE_WIDTH}px), transparent calc(var(--blok-table-resize-line-x) + ${RESIZE_LINE_WIDTH}px))`;
    handle.style.opacity = '0';
    // Notion: 150ms, after a 50ms wait, so a pointer passing over does not flash it.
    handle.style.transition = 'opacity 150ms ease 50ms';
    handle.setAttribute('contenteditable', 'false');
    this.roundOuterEdge(handle, colIndex, getElementDirection(this.gridEl) === 'rtl');

    const showUnlessOnSelection = (e: MouseEvent): void => {
      if (!this.isDragging) {
        handle.style.opacity = this.isOnSelectionEdge(handle, e.clientY) ? '0' : '1';
      }
    };

    handle.addEventListener('mouseenter', showUnlessOnSelection);
    handle.addEventListener('mousemove', showUnlessOnSelection);

    handle.addEventListener('mouseleave', () => {
      if (!this.isDragging) {
        handle.style.opacity = '0';
      }
    });

    return handle;
  }

  /**
   * The selected cell's box draws its own inline-end border with the options
   * pill on it, so the resize line there would paint over both. The overlay
   * edge sits within the hit width of exactly one handle.
   */
  private isOnSelectionEdge(handle: HTMLElement, clientY: number): boolean {
    const overlay = this.gridEl.querySelector<HTMLElement>(SELECTION_OVERLAY_SELECTOR);

    if (overlay === null) {
      return false;
    }

    const box = overlay.getBoundingClientRect();

    if (clientY < box.top || clientY > box.bottom) {
      return false;
    }

    const edgeX = getElementDirection(this.gridEl) === 'rtl' ? box.left : box.right;
    const handleRect = handle.getBoundingClientRect();

    return edgeX >= handleRect.left && edgeX <= handleRect.right;
  }

  /**
   * The last handle's line runs along the table's outer edge, so its outer
   * corners follow the table's rounding.
   */
  private roundOuterEdge(handle: HTMLElement, colIndex: number, isRtl: boolean): void {
    const isOuter = colIndex === this.colWidths.length - 1;
    const right = isOuter && !isRtl ? 'var(--blok-radius-table)' : '';
    const left = isOuter && isRtl ? 'var(--blok-radius-table)' : '';
    const el: HTMLElement = handle;

    el.style.borderTopRightRadius = right;
    el.style.borderBottomRightRadius = right;
    el.style.borderTopLeftRadius = left;
    el.style.borderBottomLeftRadius = left;
  }

  /**
   * Keep each handle off the rows where a merged cell hides its border.
   * The handle is a full-height strip above the cells and its pointerdown
   * calls preventDefault, so over a merged cell it would eat the click.
   * clip-path also clips hit testing, so the strip stays one element.
   *
   * Merge and split swap the <tbody> without re-creating TableResize, and
   * typing changes row heights, so both are watched.
   */
  private watchRows(): void {
    this.bodyObserver = new MutationObserver(() => this.observeRowSizes());
    this.bodyObserver.observe(this.gridEl, { childList: true });
    this.observeRowSizes();
  }

  /**
   * watchLayout runs its job once at the start, and that clips the handles,
   * so clipping here too would measure twice.
   */
  private observeRowSizes(): void {
    if (typeof ResizeObserver === 'undefined') {
      this.clipHandlesToVisibleBorders();

      return;
    }

    this.rowSizes?.disconnect();
    this.rowSizes = watchLayout(this.bodyRows(), () => this.measureRows());
  }

  /** The clips need no new layout: moving a handle sideways keeps its top and height. */
  private measureRows(): LayoutStep {
    const measured = this.needsInitialApply && !this.isDragging ? readPixelWidths(this.gridEl) : [];
    const isMoved = measured.length === this.colWidths.length && measured.some((w, i) => w > 0 && Math.abs(w - this.colWidths[i]) > 0.5);

    if (isMoved) {
      this.colWidths = [...measured];
    }
    const placeHandles = isMoved ? this.measureHandles() : null;
    const clipHandles = this.measureClips();

    return () => {
      placeHandles?.();
      clipHandles();

      return undefined;
    };
  }

  private bodyRows(): HTMLElement[] {
    return Array.from(this.gridEl.querySelectorAll<HTMLElement>(`:scope > tbody > [${ROW_ATTR}]`));
  }

  /**
   * For each border index, the rows where a merged cell spans across it.
   * Border `c` is the right edge of column `c`.
   */
  private crossedRowsByBorder(rows: HTMLElement[]): Map<number, Set<number>> {
    const crossed = new Map<number, Set<number>>();

    rows.forEach((row, r) => {
      row.querySelectorAll<HTMLTableCellElement>(`:scope > [${CELL_ATTR}]`).forEach(cell => {
        const col = Number(cell.getAttribute(CELL_COL_ATTR));
        const colSpan = cell.colSpan || 1;
        const rowSpan = cell.rowSpan || 1;

        if (colSpan < 2 || Number.isNaN(col)) {
          return;
        }

        Array.from({ length: colSpan - 1 }, (_, i) => col + i).forEach(border => {
          const set = crossed.get(border) ?? new Set<number>();

          Array.from({ length: rowSpan }, (_, i) => r + i).forEach(covered => set.add(covered));
          crossed.set(border, set);
        });
      });
    });

    return crossed;
  }

  private clipHandlesToVisibleBorders(): void {
    this.measureClips()();
  }

  /** @returns what writes the clips it measured */
  private measureClips(): () => void {
    const rows = this.bodyRows();
    const crossed = this.crossedRowsByBorder(rows);

    const clips = this.handles.map((handle, border) => {
      const hidden = crossed.get(border);

      return hidden === undefined ? '' : this.clipForVisibleRows(handle, rows, hidden);
    });

    return () => this.handles.forEach((handle, border) => {
      const { style } = handle;
      const clip = clips[border] ?? '';

      if (style.clipPath !== clip) {
        style.clipPath = clip;
      }
    });
  }

  /**
   * A clip that keeps only the runs of rows where the border is visible,
   * in the handle's own coordinates. The first and last runs reach the
   * handle's ends so the table's top border stays grabbable.
   */
  private clipForVisibleRows(handle: HTMLElement, rows: HTMLElement[], hidden: Set<number>): string {
    const handleRect = handle.getBoundingClientRect();
    const runs: Array<[number, number]> = [];

    rows.forEach((row, r) => {
      if (hidden.has(r)) {
        return;
      }

      const rowRect = row.getBoundingClientRect();
      const top = r === 0 ? 0 : rowRect.top - handleRect.top;
      const bottom = r === rows.length - 1 ? handleRect.height : rowRect.bottom - handleRect.top;
      const last = runs[runs.length - 1];

      if (last !== undefined && !hidden.has(r - 1) && r > 0) {
        last[1] = bottom;
      } else {
        runs.push([top, bottom]);
      }
    });

    if (runs.length === 0) {
      return 'inset(50%)';
    }

    const round = (n: number): number => Math.round(n * 100) / 100;
    const path = runs
      .map(([top, bottom]) => `M0 ${round(top)} H${HANDLE_HIT_WIDTH} V${round(bottom)} H0 Z`)
      .join('');

    return `path('${path}')`;
  }

  private getHandleLeftPx(colIndex: number): number {
    return this.colWidths.slice(0, colIndex + 1).reduce((sum, w) => sum + w, 0);
  }

  /**
   * `left` offset of a handle, clamped so the handle NEVER pokes outside the
   * grid's own box.
   *
   * A handle is a HANDLE_HIT_WIDTH-wide hit area centred on the column border
   * it controls. For the last column that border IS the table's inline-end edge, so
   * a centred handle would hang HANDLE_HIT_WIDTH / 2 px past the grid — and the
   * grid lives inside an `overflow-x: auto` scroll container (every table has
   * one, see Table.render), which counts that overhang as scrollable content.
   * A table that fits its container would then grow a horizontal scrollbar and
   * a right-edge haze. Clamping shifts the last handle inwards so its right
   * edge lands exactly ON the border: still straddling/touching it, still
   * grabbable, but contributing nothing to scrollWidth.
   */
  private getHandleOffsetPx(colIndex: number): number {
    const gridWidth = this.colWidths.reduce((sum, w) => sum + w, 0);
    // Centred on the 1px border line, which ends at the border x (Notion's strip sits 1px before the cell).
    const centred = this.getBorderX(colIndex) - BORDER_WIDTH / 2 - HANDLE_HIT_WIDTH / 2;

    return Math.max(0, Math.min(centred, gridWidth - HANDLE_HIT_WIDTH));
  }

  private getBorderX(colIndex: number): number {
    const gridWidth = this.colWidths.reduce((sum, w) => sum + w, 0);

    return gridX(this.getHandleLeftPx(colIndex), gridWidth, getElementDirection(this.gridEl));
  }

  /**
   * Where the 2px line starts inside its handle. The border it marks is the
   * physically-left cell's 1px border-right, which ends AT the border x, so
   * its centre is BORDER_WIDTH / 2 before it. Clamped so an edge handle (see
   * getHandleOffsetPx) still draws its whole line.
   */
  private getLineOffsetPx(colIndex: number): number {
    const lineStart = this.getBorderX(colIndex) - BORDER_WIDTH / 2 - RESIZE_LINE_WIDTH / 2;

    return Math.max(0, Math.min(lineStart - this.getHandleOffsetPx(colIndex), HANDLE_HIT_WIDTH - RESIZE_LINE_WIDTH));
  }

  /**
   * Re-place the handles after a direction flip. Moves them in place: a
   * rebuild adds and removes DOM in the block, which counts as an edit.
   */
  public reposition(): void {
    this.updateHandlePositions();
  }

  /**
   * Re-place the handles for new column widths, in place. A fluid table's
   * widths change whenever its box does (full screen), and a rebuild counts as an edit.
   */
  public repositionFor(widths: number[]): void {
    if (widths.length !== this.colWidths.length) {
      return;
    }
    this.colWidths = [...widths];
    this.updateHandlePositions();
  }

  private updateHandlePositions(): void {
    this.measureHandles()();
  }

  /** @returns what writes the places it measured */
  private measureHandles(): () => void {
    const isRtl = getElementDirection(this.gridEl) === 'rtl';
    const places = this.handles.map((handle, i) => ({ handle, left: `${this.getHandleOffsetPx(i)}px`, line: `${this.getLineOffsetPx(i)}px` }));

    return () => places.forEach(({ handle, left, line }, i) => {
      Object.assign(handle.style, { left });
      handle.style.setProperty('--blok-table-resize-line-x', line);
      this.roundOuterEdge(handle, i, isRtl);
    });
  }

  private onPointerDown(e: PointerEvent): void {
    if (!this._enabled) {
      return;
    }

    const target = e.target as HTMLElement;

    if (!target.hasAttribute(RESIZE_ATTR)) {
      return;
    }

    e.preventDefault();

    const colElements = this.resolveColElements();
    const stylesBefore = {
      width: this.gridEl.style.width,
      minWidth: this.gridEl.style.minWidth,
      cols: colElements.map(col => col.style.width),
    };

    if (this.needsInitialApply) {
      this.applyWidths(colElements);
      this.updateHandlePositions();
      this.needsInitialApply = false;
    }

    const colStr = target.getAttribute('data-col');

    if (colStr === null) {
      return;
    }

    const colIndex = Number(colStr);

    /**
     * Notion parity: double-clicking a column border resets the table to evenly
     * distributed, page-fitted columns — the inline equivalent of the settings
     * menu's "Fit to page width", reachable without opening any menu. Detected
     * from pointer events because the pointerdown preventDefault() above
     * suppresses the native dblclick. A second press on the same handle within
     * DBLCLICK_MS of a no-drag release counts as the double-click.
     */
    const now = Date.now();
    const isDoubleClick = this.onResetWidths !== null &&
      !this.didDrag &&
      this.lastClickCol === colIndex &&
      now - this.lastClickTime < DBLCLICK_MS;

    if (isDoubleClick) {
      this.lastClickTime = 0;
      this.lastClickCol = -1;
      this.onResetWidths?.();

      return;
    }

    this.dragColIndex = colIndex;
    this.didDrag = false;
    this.dragCancelled = false;
    this.isDragging = true;
    this.dragStartStyles = stylesBefore;
    this.dragStartX = e.clientX;
    this.dragDirection = getElementDirection(this.gridEl);
    this.startColWidth = this.colWidths[this.dragColIndex];
    this.dragColElements = colElements;

    this.onDragStart?.();
    // Not user-select on the grid: Blink inherits it, so writing it restyles every cell.
    document.addEventListener('selectstart', this.preventSelect);
    setGridBusy(this.gridEl, true);

    target.style.opacity = '1';

    if (target.setPointerCapture) {
      target.setPointerCapture(e.pointerId);
    }

    this.endDrawing = drawStyles([this.gridEl, ...colElements]);

    document.addEventListener('pointermove', this.boundPointerMove);
    document.addEventListener('pointerup', this.boundPointerUp);
    // With pointer capture the browser fires pointercancel INSTEAD of pointerup
    // when it takes the gesture over (touch pan, device disruption). Without
    // this listener the drag would stay "active" forever: dangling document
    // listeners, text selection blocked for good — and onChange never called,
    // so the widths already painted into the DOM never reach the model.
    document.addEventListener('pointercancel', this.boundPointerCancel);
    window.addEventListener('keydown', this.cancelOnEscape, true);
  }

  private onPointerMove(e: PointerEvent): void {
    if (!this.isDragging || this.dragCancelled) {
      return;
    }

    const deltaPx = inlineDelta(e.clientX - this.dragStartX, this.dragDirection);
    const rawWidth = this.startColWidth + deltaPx;
    const newWidth = Math.max(RESIZE_MIN_COL_WIDTH, rawWidth);

    // Only a width-changing move counts as a drag. A 0-delta pointermove (some
    // browsers emit one between the clicks of a double-click) must NOT flag a
    // drag, or it would defeat the double-click reset detection.
    if (newWidth !== this.startColWidth) {
      this.didDrag = true;
    }
    this.colWidths[this.dragColIndex] = newWidth;
    this.applyWidths(this.dragColElements ?? undefined);
    this.updateHandlePositions();
    this.onDrag?.();
  }

  /**
   * End of a resize drag — pointerup AND pointercancel.
   *
   * A cancelled drag COMMITS rather than aborts: every pointermove has already
   * written its widths into the <col> elements and the grid width, so bailing
   * out without committing would leave the DOM resized while the model still
   * holds the old widths — the table would silently snap back on the next
   * render/save. Committing keeps model and DOM in agreement and keeps the
   * result the user was looking at when the gesture was taken away.
   */
  private onPointerEnd(e: PointerEvent): void {
    if (!this.isDragging) {
      return;
    }

    this.isDragging = false;
    this.endDrawing?.();
    setGridBusy(this.gridEl, false);

    // Record this release for double-click detection: a no-drag release arms the
    // next press on the same handle to be treated as a double-click.
    this.lastClickTime = Date.now();
    this.lastClickCol = this.dragColIndex;

    const activeHandle = this.handles[this.dragColIndex];

    // Released still on the border: keep the line. Hiding it here and letting
    // the next mouseenter bring it back blinks it.
    if (activeHandle && (!activeHandle.matches(':hover') || this.isOnSelectionEdge(activeHandle, e.clientY))) {
      activeHandle.style.opacity = '0';
    }

    document.removeEventListener('pointermove', this.boundPointerMove);
    document.removeEventListener('pointerup', this.boundPointerUp);
    document.removeEventListener('pointercancel', this.boundPointerCancel);
    document.removeEventListener('selectstart', this.preventSelect);
    window.removeEventListener('keydown', this.cancelOnEscape, true);
    this.dragColElements = null;

    if (!this.dragCancelled) {
      this.onChange([...this.colWidths]);
    }
  }

  private restoreDragStartStyles(): void {
    const before = this.dragStartStyles;

    if (before === null) {
      return;
    }
    this.gridEl.style.width = before.width;
    this.gridEl.style.minWidth = before.minWidth;
    (this.dragColElements ?? this.resolveColElements()).forEach((col, i) => {
      if (i < before.cols.length) {
        const el: HTMLElement = col;

        el.style.width = before.cols[i];
      }
    });
  }

  private resolveColElements(): HTMLElement[] {
    const colgroup = this.gridEl.querySelector('colgroup');

    if (!colgroup) {
      return [];
    }

    return Array.from(colgroup.querySelectorAll<HTMLElement>('col'));
  }

  private applyWidths(cols: HTMLElement[] = this.resolveColElements()): void {
    const totalWidth = this.colWidths.reduce((sum, w) => sum + w, 0);

    this.gridEl.style.width = `${totalWidth + BORDER_WIDTH}px`;
    // Leaving fluid mode: the percent-mode floor would fight the pinned width.
    this.gridEl.style.minWidth = '';

    cols.forEach((colEl, i) => {
      if (i < this.colWidths.length) {
        const el: HTMLElement = colEl;

        el.style.width = `${this.colWidths[i]}px`;
      }
    });
  }
}
