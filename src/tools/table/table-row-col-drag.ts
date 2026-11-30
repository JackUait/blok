import { getElementDirection } from '../../components/utils/direction';
import { syncPortalDirection } from '../../components/utils/portal-direction';

import { BORDER_WIDTH, CELL_ATTR, CELL_COL_ATTR, ownRows } from './table-core';
import { setGridBusy } from './table-grid-busy';
import { colEdgeX, gridX } from './table-direction';
import type { RowColAction } from './table-row-col-controls';

const DRAG_THRESHOLD = 10;
const GHOST_ATTR = 'data-blok-table-drag-ghost';

// Direct children only: a nested table's cells are descendants too.
const ownCells = (row: Element): NodeListOf<HTMLElement> =>
  row.querySelectorAll<HTMLElement>(`:scope > [${CELL_ATTR}]`);

const ownCellInCol = (row: Element, col: number): HTMLElement | null =>
  row.querySelector<HTMLElement>(`:scope > [${CELL_COL_ATTR}="${col}"]`);

/**
 * Build cumulative column edge positions from the first row's cells.
 * Returns an array of [0, w0, w0+w1, ...]: each column's inline-start edge plus
 * the inline end of the last column, in reading order. Map to physical x with
 * colEdgeX (table-direction.ts).
 */
export const getCumulativeColEdges = (grid: HTMLElement): number[] => {
  const colgroup = grid.querySelector(':scope > colgroup');

  if (colgroup) {
    const cols = Array.from(colgroup.querySelectorAll('col'));

    return cols.reduce<number[]>(
      (edges, col) => {
        const last = edges[edges.length - 1];
        const width = (col as HTMLElement).offsetWidth || parseFloat((col as HTMLElement).style.width) || 0;

        return [...edges, last + width];
      },
      [0]
    );
  }

  // Fallback for grids without colgroup
  const firstRow = ownRows(grid)[0];

  if (!firstRow) {
    return [0];
  }

  const cells = Array.from(ownCells(firstRow));

  return cells.reduce<number[]>(
    (edges, cell) => {
      const last = edges[edges.length - 1];

      return [...edges, last + cell.offsetWidth];
    },
    [0]
  );
};

export interface TableDragOptions {
  grid: HTMLElement;
  onAction: (action: RowColAction) => void;
  /**
   * Drag started/ended. `dragIndex` is the row/column being carried (-1 when the
   * drag ended), so listeners can paint the whole range as selected — the user
   * needs to see WHAT is moving, not just that something is.
   */
  onDragStateChange?: (isDragging: boolean, dragType: 'row' | 'col' | null, dragIndex: number) => void;
  /**
   * Can this row/column be picked up at all? False when it is part of a merge
   * that extends beyond it. The gesture is then rejected on sight instead of
   * running a full drag that silently snaps back.
   */
  canDrag?: (type: 'row' | 'col', index: number) => boolean;
  /** A gesture refused by canDrag passed the drag threshold. Fires once per gesture. */
  onDragRejected?: (type: 'row' | 'col', index: number) => void;
  /**
   * Can the dragged row/column land at this index? False when the drop would
   * cut through a merged span. Drives live feedback during the drag (the drop
   * indicator hides and the cursor turns to not-allowed) and blocks the action
   * on release.
   */
  canDrop?: (type: 'row' | 'col', fromIndex: number, toIndex: number) => boolean;
}

/**
 * Handles drag-to-reorder for table rows and columns.
 * Tracks pointer movement, highlights source cells, and shows a drop indicator line.
 */
export class TableRowColDrag {
  private grid: HTMLElement;
  private onAction: (action: RowColAction) => void;
  private onDragStateChange: ((isDragging: boolean, dragType: 'row' | 'col' | null, dragIndex: number) => void) | null;
  private canDrag: ((type: 'row' | 'col', index: number) => boolean) | null;
  private onDragRejected: ((type: 'row' | 'col', index: number) => void) | null;
  private canDrop: ((type: 'row' | 'col', fromIndex: number, toIndex: number) => boolean) | null;

  /** The grabbed row/column is locked in place (merge would tear) — reject the gesture. */
  private isDragRejected = false;
  private isRejectionReported = false;

  private isDragging = false;
  private dragType: 'row' | 'col' | null = null;
  private dragFromIndex = -1;
  private dragStartX = 0;
  private dragStartY = 0;
  private dropIndicator: HTMLElement | null = null;
  private dragOverlayCells: Array<{ el: HTMLElement; originalBg: string }> = [];
  private ghostEl: HTMLElement | null = null;
  private ghostOffsetX = 0;
  private ghostOffsetY = 0;

  private boundDocPointerMove: (e: PointerEvent) => void;
  private boundDocPointerUp: (e: PointerEvent) => void;
  private boundDocPointerCancel: () => void;
  private readonly preventSelect = (e: Event): void => e.preventDefault();

  /** Resolves when drag ends — set by beginTracking, consumed by caller */
  private resolveTracking: ((wasDrag: boolean) => void) | null = null;

  constructor(options: TableDragOptions) {
    this.grid = options.grid;
    this.onAction = options.onAction;
    this.onDragStateChange = options.onDragStateChange ?? null;
    this.canDrag = options.canDrag ?? null;
    this.onDragRejected = options.onDragRejected ?? null;
    this.canDrop = options.canDrop ?? null;

    this.boundDocPointerMove = this.handleDocPointerMove.bind(this);
    this.boundDocPointerUp = this.handleDocPointerUp.bind(this);
    this.boundDocPointerCancel = this.handleDocPointerCancel.bind(this);
  }

  /**
   * Start tracking pointer after a grip pointerdown.
   * Returns a promise that resolves to `true` if the user dragged (>threshold)
   * or `false` if it was a click.
   */
  public beginTracking(
    type: 'row' | 'col',
    index: number,
    startX: number,
    startY: number
  ): Promise<boolean> {
    this.dragType = type;
    this.dragFromIndex = index;
    this.dragStartX = startX;
    this.dragStartY = startY;
    this.isDragRejected = this.canDrag !== null && !this.canDrag(type, index);

    document.addEventListener('pointermove', this.boundDocPointerMove);
    document.addEventListener('pointerup', this.boundDocPointerUp);
    document.addEventListener('pointercancel', this.boundDocPointerCancel);

    return new Promise<boolean>(resolve => {
      this.resolveTracking = resolve;
    });
  }

  public cleanup(): void {
    document.removeEventListener('selectstart', this.preventSelect);
    setGridBusy(this.grid, false);
    document.body.style.cursor = '';

    this.dragOverlayCells.forEach(overlay => {
      const cellEl = overlay.el;

      // Restore the user's original inline color rather than blanking it.
      cellEl.style.backgroundColor = overlay.originalBg;
      cellEl.style.opacity = '';
    });
    this.dragOverlayCells = [];

    this.dropIndicator?.remove();
    this.dropIndicator = null;

    this.ghostEl?.remove();
    this.ghostEl = null;

    document.removeEventListener('pointermove', this.boundDocPointerMove);
    document.removeEventListener('pointerup', this.boundDocPointerUp);
    document.removeEventListener('pointercancel', this.boundDocPointerCancel);

    this.onDragStateChange?.(false, null, -1);
    this.isDragging = false;
    this.isDragRejected = false;
    this.isRejectionReported = false;
    this.dragType = null;
    this.dragFromIndex = -1;
    this.resolveTracking = null;
  }

  /**
   * The index the row/column would land on, expressed the way the model splices
   * it: an insert position in the array AFTER the source has been removed.
   */
  private toDropIndex(rawDropIndex: number): number {
    return rawDropIndex > this.dragFromIndex ? rawDropIndex - 1 : rawDropIndex;
  }

  /**
   * Would dropping here tear a merge? Reflected live: the drop indicator is
   * hidden and the cursor turns not-allowed, and finishDrag refuses the move.
   */
  private isDropAllowed(rawDropIndex: number): boolean {
    if (!this.canDrop || !this.dragType) {
      return true;
    }

    return this.canDrop(this.dragType, this.dragFromIndex, this.toDropIndex(rawDropIndex));
  }

  /** Show/hide the drop indicator and the cursor for a (dis)allowed drop. */
  private reflectDropAllowed(allowed: boolean): void {
    if (this.dropIndicator) {
      this.dropIndicator.style.display = allowed ? '' : 'none';
    }

    document.body.style.cursor = allowed ? 'grabbing' : 'not-allowed';
  }

  private handleDocPointerMove(e: PointerEvent): void {
    const dx = Math.abs(e.clientX - this.dragStartX);
    const dy = Math.abs(e.clientY - this.dragStartY);
    const passedThreshold = dx > DRAG_THRESHOLD || dy > DRAG_THRESHOLD;

    // A row/column locked by a merge never enters drag state — no ghost, no
    // drop indicator. The owner explains the refusal instead.
    if (this.isDragRejected) {
      if (passedThreshold && !this.isRejectionReported && this.dragType !== null) {
        this.isRejectionReported = true;
        this.onDragRejected?.(this.dragType, this.dragFromIndex);
      }

      return;
    }

    if (!this.isDragging && passedThreshold) {
      this.isDragging = true;
      this.startDrag();
    }

    if (this.isDragging) {
      this.updateDragIndicator(e);
      this.updateGhostPosition(e);
    }
  }

  private handleDocPointerUp(e: PointerEvent): void {
    document.removeEventListener('pointermove', this.boundDocPointerMove);
    document.removeEventListener('pointerup', this.boundDocPointerUp);
    document.removeEventListener('pointercancel', this.boundDocPointerCancel);

    if (this.isDragging) {
      this.finishDrag(e);
      this.resolveTracking?.(true);
    } else {
      // A rejected gesture that passed the threshold was still a DRAG attempt,
      // not a click — resolving `true` keeps the grip popover from opening.
      const wasRejectedDrag = this.isDragRejected
        && (Math.abs(e.clientX - this.dragStartX) > DRAG_THRESHOLD
          || Math.abs(e.clientY - this.dragStartY) > DRAG_THRESHOLD);

      this.resolveTracking?.(wasRejectedDrag);
    }

    this.cleanup();
  }

  /**
   * Handle pointercancel — browser aborted the pointer (touch gesture, system dialog, etc.).
   * Cleans up without applying the move (treats as abort).
   */
  private handleDocPointerCancel(): void {
    this.resolveTracking?.(this.isDragging);
    this.cleanup();
  }

  private startDrag(): void {
    // Not user-select on the grid: Blink inherits it, so writing it restyles every cell.
    document.addEventListener('selectstart', this.preventSelect);
    setGridBusy(this.grid, true);
    document.body.style.cursor = 'grabbing';
    this.onDragStateChange?.(true, this.dragType, this.dragFromIndex);

    this.highlightSourceCells();
    this.createDropIndicator();
    this.createGhost();
  }

  private highlightSourceCells(): void {
    const rows = ownRows(this.grid);

    if (this.dragType === 'row') {
      this.highlightRowCells(rows);

      return;
    }

    if (this.dragType === 'col') {
      this.highlightColumnCells(rows);
    }
  }

  private highlightRowCells(rows: readonly Element[]): void {
    const row = rows[this.dragFromIndex];

    if (!row) {
      return;
    }

    const dragBg = this.getDragSourceBg();
    const cells = ownCells(row);

    cells.forEach(node => {
      const cellEl = node;

      this.dragOverlayCells.push({ el: cellEl, originalBg: cellEl.style.backgroundColor });
      cellEl.style.backgroundColor = dragBg;
      cellEl.style.opacity = '0.7';
    });
  }

  private highlightColumnCells(rows: readonly Element[]): void {
    const dragBg = this.getDragSourceBg();

    rows.forEach(row => {
      const cellEl = ownCellInCol(row, this.dragFromIndex);

      if (!cellEl) {
        return;
      }

      this.dragOverlayCells.push({ el: cellEl, originalBg: cellEl.style.backgroundColor });
      cellEl.style.backgroundColor = dragBg;
      cellEl.style.opacity = '0.7';
    });
  }

  private getDragSourceBg(): string {
    return getComputedStyle(this.grid).getPropertyValue('--blok-table-drag-source-bg').trim() || '#f3f4f6';
  }

  private isDarkMode(): boolean {
    const theme = document.documentElement.getAttribute('data-blok-theme');

    if (theme === 'dark') {
      return true;
    }

    if (theme === 'light') {
      return false;
    }

    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  }

  private createDropIndicator(): void {
    this.dropIndicator = document.createElement('div');

    const style = this.dropIndicator.style;

    style.position = 'absolute';
    style.backgroundColor = 'var(--blok-table-accent)';
    style.borderRadius = 'var(--blok-radius-pill)';
    style.zIndex = '5';
    style.pointerEvents = 'none';
    this.dropIndicator.setAttribute('contenteditable', 'false');

    if (this.dragType === 'row') {
      style.height = '3px';
      style.left = `${-BORDER_WIDTH}px`;
      style.right = '0';
      style.transition = 'top 100ms ease';
    } else {
      const rows = ownRows(this.grid);
      const lastRow = rows[rows.length - 1];
      const bottomPx = lastRow ? lastRow.offsetTop + lastRow.offsetHeight : 0;

      style.width = '3px';
      style.top = `${-BORDER_WIDTH}px`;
      style.height = `${bottomPx + BORDER_WIDTH}px`;
      style.transition = 'left 100ms ease';
    }

    this.grid.appendChild(this.dropIndicator);
  }

  private updateDragIndicator(e: PointerEvent): void {
    if (!this.dropIndicator) {
      return;
    }

    const gridRect = this.grid.getBoundingClientRect();

    if (this.dragType === 'row') {
      this.updateRowIndicator(e, gridRect);

      return;
    }

    if (this.dragType === 'col') {
      this.updateColIndicator(e, gridRect);
    }
  }

  private updateRowIndicator(e: PointerEvent, gridRect: DOMRect): void {
    if (!this.dropIndicator) {
      return;
    }

    const relativeY = e.clientY - gridRect.top;
    const dropIndex = this.getRowDropIndex(relativeY);
    const topPx = this.getRowDropTopPx(dropIndex);

    this.dropIndicator.style.top = `${topPx - 1.5}px`;
    this.reflectDropAllowed(this.isDropAllowed(dropIndex));
  }

  private updateColIndicator(e: PointerEvent, gridRect: DOMRect): void {
    if (!this.dropIndicator) {
      return;
    }

    const direction = getElementDirection(this.grid);
    const edges = getCumulativeColEdges(this.grid);
    const dropIndex = this.getColDropIndex(e.clientX - gridRect.left, edges, direction);

    this.dropIndicator.style.left = `${colEdgeX(edges, dropIndex, direction) - 1.5}px`;
    this.reflectDropAllowed(this.isDropAllowed(dropIndex));
  }

  private finishDrag(e: PointerEvent): void {
    const gridRect = this.grid.getBoundingClientRect();

    if (this.dragType === 'row') {
      this.finishRowDrag(e, gridRect);

      return;
    }

    if (this.dragType === 'col') {
      this.finishColDrag(e, gridRect);
    }
  }

  private finishRowDrag(e: PointerEvent, gridRect: DOMRect): void {
    const relativeY = e.clientY - gridRect.top;
    const rawDropIndex = this.getRowDropIndex(relativeY);
    const dropIndex = this.toDropIndex(rawDropIndex);

    if (dropIndex !== this.dragFromIndex && this.isDropAllowed(rawDropIndex)) {
      this.onAction({ type: 'move-row', fromIndex: this.dragFromIndex, toIndex: dropIndex });
    }
  }

  private finishColDrag(e: PointerEvent, gridRect: DOMRect): void {
    const direction = getElementDirection(this.grid);
    const rawDropIndex = this.getColDropIndex(e.clientX - gridRect.left, getCumulativeColEdges(this.grid), direction);
    const dropIndex = this.toDropIndex(rawDropIndex);

    if (dropIndex !== this.dragFromIndex && this.isDropAllowed(rawDropIndex)) {
      this.onAction({ type: 'move-col', fromIndex: this.dragFromIndex, toIndex: dropIndex });
    }
  }

  private createGhost(): void {
    const ghost = document.createElement('div');

    ghost.setAttribute(GHOST_ATTR, '');
    ghost.setAttribute('contenteditable', 'false');
    // The ghost is body-mounted and clones table cells that carry Tailwind
    // utility classes (CELL_CLASSES: `py-1 px-2 text-sm …`). Compiled
    // utilities are scoped to `[data-blok-interface]`/`[data-blok-popover]`
    // roots, so without this bare attribute the cloned cells render unstyled
    // in consumer apps. Enforced by body-mount-scope-law.test.ts.
    ghost.setAttribute('data-blok-interface', 'table-drag-ghost');

    const style = ghost.style;

    style.position = 'fixed';
    style.pointerEvents = 'none';
    style.opacity = '0.5';
    style.zIndex = '50';
    style.borderRadius = 'var(--blok-radius-control-sm)';
    style.overflow = 'hidden';
    style.boxShadow = this.isDarkMode()
      ? '0 8px 24px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(255, 255, 255, 0.08)'
      : '0 4px 12px rgba(0, 0, 0, 0.15)';

    this.ghostEl = ghost;

    const sourceRect = this.getSourceRect();

    if (this.dragType === 'row') {
      this.buildRowGhost();
    }

    if (this.dragType === 'col') {
      this.buildColumnGhost();
    }

    // Cells lay out and align by the ghost's dir, like the grid's.
    syncPortalDirection(ghost, { source: this.grid });
    // Body-mounted, it would take the page font and wrap its text unlike the row.
    style.fontFamily = getComputedStyle(this.grid).fontFamily;
    document.body.appendChild(ghost);

    if (sourceRect) {
      style.left = `${sourceRect.left}px`;
      style.top = `${sourceRect.top}px`;
      this.ghostOffsetX = this.dragStartX - sourceRect.left;
      this.ghostOffsetY = this.dragStartY - sourceRect.top;
    }
  }

  private getSourceRect(): DOMRect | null {
    if (this.dragType === 'row') {
      return this.getRowSourceRect();
    }

    if (this.dragType === 'col') {
      return this.getColSourceRect();
    }

    return null;
  }

  private getRowSourceRect(): DOMRect | null {
    const rows = ownRows(this.grid);
    const sourceRow = rows[this.dragFromIndex];

    return sourceRow?.getBoundingClientRect() ?? null;
  }

  private getColSourceRect(): DOMRect | null {
    const rows = ownRows(this.grid);
    const firstRow = rows[0];
    const lastRow = rows[rows.length - 1];

    if (!firstRow || !lastRow) {
      return null;
    }

    const firstCell = ownCellInCol(firstRow, this.dragFromIndex);
    const lastCell = ownCellInCol(lastRow, this.dragFromIndex);

    if (!firstCell || !lastCell) {
      return null;
    }

    const firstRect = firstCell.getBoundingClientRect();
    const lastRect = lastCell.getBoundingClientRect();

    return new DOMRect(firstRect.left, firstRect.top, firstRect.width, lastRect.bottom - firstRect.top);
  }

  private buildRowGhost(): void {
    const rows = ownRows(this.grid);
    const sourceRow = rows[this.dragFromIndex];

    if (!sourceRow || !this.ghostEl) {
      return;
    }

    const ghostStyle = this.ghostEl.style;

    ghostStyle.display = 'flex';
    ghostStyle.height = `${sourceRow.offsetHeight}px`;

    const cells = ownCells(sourceRow);

    cells.forEach(cell => {
      const clone = cell.cloneNode(true) as HTMLElement;

      clone.style.width = `${cell.offsetWidth}px`;
      clone.style.flexShrink = '0';
      clone.removeAttribute('contenteditable');
      this.ghostEl?.appendChild(clone);
    });
  }

  private buildColumnGhost(): void {
    if (!this.ghostEl) {
      return;
    }

    const rows = ownRows(this.grid);
    const ghostStyle = this.ghostEl.style;

    ghostStyle.display = 'flex';
    ghostStyle.flexDirection = 'column';

    rows.forEach(row => {
      const cellEl = ownCellInCol(row, this.dragFromIndex);

      if (!cellEl) {
        return;
      }

      const clone = cellEl.cloneNode(true) as HTMLElement;

      clone.style.width = `${cellEl.offsetWidth}px`;
      clone.style.height = `${cellEl.offsetHeight}px`;
      clone.removeAttribute('contenteditable');
      this.ghostEl?.appendChild(clone);
    });
  }

  private updateGhostPosition(e: PointerEvent): void {
    if (!this.ghostEl) {
      return;
    }

    const style = this.ghostEl.style;

    if (this.dragType === 'row') {
      style.top = `${e.clientY - this.ghostOffsetY}px`;
    }

    if (this.dragType === 'col') {
      style.left = `${e.clientX - this.ghostOffsetX}px`;
    }
  }

  private getRowDropIndex(relativeY: number): number {
    const rows = Array.from(ownRows(this.grid));

    const edges = rows.map(row => row.offsetTop);

    if (rows.length > 0) {
      const lastRow = rows[rows.length - 1];

      edges.push(lastRow.offsetTop + lastRow.offsetHeight);
    }

    const distances = edges.map(edge => Math.abs(relativeY - edge));
    const minDist = Math.min(...distances);

    return distances.indexOf(minDist);
  }

  private getRowDropTopPx(dropIndex: number): number {
    const rows = ownRows(this.grid);

    if (dropIndex < rows.length) {
      return rows[dropIndex].offsetTop;
    }

    if (rows.length > 0) {
      const lastRow = rows[rows.length - 1];

      return lastRow.offsetTop + lastRow.offsetHeight;
    }

    return 0;
  }

  private getColDropIndex(physicalX: number, edges: number[], direction: 'ltr' | 'rtl'): number {
    const relativeX = gridX(physicalX, edges[edges.length - 1] ?? 0, direction);
    const distances = edges.map(edge => Math.abs(relativeX - edge));
    const minDist = Math.min(...distances);

    return distances.indexOf(minDist);
  }
}
