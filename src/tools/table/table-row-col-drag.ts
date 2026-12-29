import { getElementDirection } from '../../components/utils/direction';
import { syncPortalDirection } from '../../components/utils/portal-direction';

import { BORDER_STYLE, BORDER_WIDTH, CELL_ATTR, CELL_COL_ATTR, ownRows } from './table-core';
import { TableControlTouch } from './table-control-touch';
import { setGridBusy } from './table-grid-busy';
import { colEdgeX, gridX } from './table-direction';
import type { RowColAction } from './table-row-col-controls';
import { createGripDotsSvg } from './table-grip-visuals';

/** Notion picks a row up on the first pixel of travel. */
const DRAG_THRESHOLD = 0;
/** A merge-locked row is refused only after a clear drag, so a click still opens its menu. */
const REJECT_THRESHOLD = 10;
const GHOST_ATTR = 'data-blok-table-drag-ghost';
const HEADING_ATTR = 'data-blok-table-heading';

/** The heading fill hangs off the row's mark, so a cloned cell needs it on an ancestor. */
const copyHeadingMark = (row: Element, target: HTMLElement): void => {
  if (row.hasAttribute(HEADING_ATTR)) {
    target.setAttribute(HEADING_ATTR, '');
  }
};

/**
 * A column's cells come from different rows, so the clones cannot share the
 * heading row's mark: the heading cell keeps its own resolved look instead.
 */
const keepHeadingLook = (row: Element, cell: HTMLElement, clone: HTMLElement): void => {
  if (!row.hasAttribute(HEADING_ATTR)) {
    return;
  }

  const look = getComputedStyle(cell);

  Object.assign(clone.style, {
    backgroundColor: look.backgroundColor,
    fontWeight: look.fontWeight,
    color: look.color,
  });
};

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), Math.max(min, max));
const CURSOR_ATTR = 'data-blok-table-drag-cursor';
const LINE_PX = 3;
/** Notion's ghost grip, long side along the row's start edge. */
const GHOST_GRIP_THICKNESS = 14;
const GHOST_GRIP_LENGTH = 22;
/** A row's ghost grip stands this far clear of the ghost (Notion). */
const GHOST_GRIP_GAP = 0.5;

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

/** A release point, in viewport coordinates. */
export interface DropPoint {
  x: number;
  y: number;
}

export interface TableDragOptions {
  grid: HTMLElement;
  onAction: (action: RowColAction) => void;
  /**
   * Drag started/ended. `dragIndex` is the row/column being carried (-1 when the
   * drag ended), so listeners can paint the whole range as selected — the user
   * needs to see WHAT is moving, not just that something is.
   */
  onDragStateChange?: (isDragging: boolean, dragType: 'row' | 'col' | null, dragIndex: number, dropPoint?: DropPoint) => void;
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
  private onDragStateChange: ((isDragging: boolean, dragType: 'row' | 'col' | null, dragIndex: number, dropPoint?: DropPoint) => void) | null;
  /** Where a drag was let go. Nothing moves after the release, so the hover is read from here. */
  private dropPoint: DropPoint | undefined;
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
  private hiddenContent: HTMLElement[] = [];
  private ghostEl: HTMLElement | null = null;
  private ghostCard: HTMLElement | null = null;
  private cursorShield: HTMLElement | null = null;
  private ghostOffsetX = 0;
  private ghostOffsetY = 0;

  private boundDocPointerMove: (e: PointerEvent) => void;
  private boundDocPointerUp: (e: PointerEvent) => void;
  private boundDocPointerCancel: () => void;
  /** Capture on window: the table's own Escape steps and the editor must not see it. */
  private readonly cancelOnEscape = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') {
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    this.cancel();
  };
  private readonly touch = new TableControlTouch(() => this.cancel());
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
    this.boundDocPointerCancel = this.cancel.bind(this);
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
    window.addEventListener('keydown', this.cancelOnEscape, true);

    return new Promise<boolean>(resolve => {
      this.resolveTracking = resolve;
    });
  }

  /**
   * Lets a finger on this grip drag once it is held.
   * @param grip - a row or column grip
   */
  public watchTouch(grip: HTMLElement): void {
    this.touch.watch(grip);
  }

  /** Ends the gesture with no move: Escape, a second finger, or the browser took the pointer (a swipe scrolls). */
  private cancel(): void {
    // A cancelled press is not a click, so the grip's menu stays shut.
    this.resolveTracking?.(true);
    this.cleanup();
  }

  public cleanup(): void {
    this.touch.cancel();
    document.removeEventListener('selectstart', this.preventSelect);
    setGridBusy(this.grid, false);
    document.body.style.cursor = '';

    this.hiddenContent.forEach(el => {
      Object.assign(el.style, { visibility: '' });
    });
    this.hiddenContent = [];

    this.cursorShield?.remove();
    this.cursorShield = null;

    this.dropIndicator?.remove();
    this.dropIndicator = null;

    this.ghostEl?.remove();
    this.ghostEl = null;
    this.ghostCard = null;

    document.removeEventListener('pointermove', this.boundDocPointerMove);
    document.removeEventListener('pointerup', this.boundDocPointerUp);
    document.removeEventListener('pointercancel', this.boundDocPointerCancel);
    window.removeEventListener('keydown', this.cancelOnEscape, true);

    if (this.dropPoint === undefined) {
      this.onDragStateChange?.(false, null, -1);
    } else {
      this.onDragStateChange?.(false, null, -1, this.dropPoint);
    }
    this.dropPoint = undefined;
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

    const cursor = allowed ? 'grabbing' : 'not-allowed';

    document.body.style.cursor = cursor;
    // Cells set their own text cursor, so the body cursor alone never shows over them.
    if (this.cursorShield && this.cursorShield.style.cursor !== cursor) {
      this.cursorShield.style.cursor = cursor;
    }
  }

  private handleDocPointerMove(e: PointerEvent): void {
    if (this.touch.mayScroll(e)) {
      return;
    }

    const dx = Math.abs(e.clientX - this.dragStartX);
    const dy = Math.abs(e.clientY - this.dragStartY);
    const passedThreshold = dx > DRAG_THRESHOLD || dy > DRAG_THRESHOLD;

    // A row/column locked by a merge never enters drag state — no ghost, no
    // drop indicator. The owner explains the refusal instead.
    if (this.isDragRejected) {
      if ((dx > REJECT_THRESHOLD || dy > REJECT_THRESHOLD) && !this.isRejectionReported && this.dragType !== null) {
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
      this.dropPoint = { x: e.clientX, y: e.clientY };
      this.finishDrag(e);
      this.resolveTracking?.(true);
    } else {
      // A rejected gesture that passed the threshold was still a DRAG attempt,
      // not a click — resolving `true` keeps the grip popover from opening.
      const wasRejectedDrag = this.isDragRejected
        && (Math.abs(e.clientX - this.dragStartX) > REJECT_THRESHOLD
          || Math.abs(e.clientY - this.dragStartY) > REJECT_THRESHOLD);

      this.resolveTracking?.(wasRejectedDrag);
    }

    this.cleanup();
  }

  private startDrag(): void {
    // Not user-select on the grid: Blink inherits it, so writing it restyles every cell.
    document.addEventListener('selectstart', this.preventSelect);
    setGridBusy(this.grid, true);
    document.body.style.cursor = 'grabbing';
    this.onDragStateChange?.(true, this.dragType, this.dragFromIndex);

    this.createGhost();
    this.hideSourceCells();
    this.createDropIndicator();
    this.createCursorShield();
  }

  /**
   * The carried row leaves an empty gap, as in Notion: only the content hides,
   * so the cells keep their borders and fill. Run after the ghost cloned it.
   */
  private hideSourceCells(): void {
    const rows = ownRows(this.grid);
    const cells = this.dragType === 'row'
      ? Array.from(rows[this.dragFromIndex] ? ownCells(rows[this.dragFromIndex]) : [])
      : rows.map(row => ownCellInCol(row, this.dragFromIndex)).filter((cell): cell is HTMLElement => cell !== null);
    const content = cells.flatMap(cell => Array.from(cell.children)).filter((el): el is HTMLElement => el instanceof HTMLElement);

    content.forEach(el => {
      Object.assign(el.style, { visibility: 'hidden' });
    });
    this.hiddenContent = content;
  }

  private createCursorShield(): void {
    const shield = document.createElement('div');

    shield.setAttribute(CURSOR_ATTR, '');
    Object.assign(shield.style, { position: 'fixed', inset: '0', zIndex: '49', cursor: 'grabbing' });
    this.cursorShield = shield;
    document.body.appendChild(shield);
  }

  private createDropIndicator(): void {
    this.dropIndicator = document.createElement('div');

    const style = this.dropIndicator.style;

    style.position = 'absolute';
    style.backgroundColor = 'var(--blok-blue-fill-accent)';
    style.zIndex = '5';
    style.pointerEvents = 'none';
    this.dropIndicator.setAttribute('contenteditable', 'false');

    if (this.dragType === 'row') {
      style.height = `${LINE_PX}px`;
      style.left = `${-BORDER_WIDTH}px`;
      style.right = '0';
    } else {
      const rows = ownRows(this.grid);
      const lastRow = rows[rows.length - 1];
      const bottomPx = lastRow ? lastRow.offsetTop + lastRow.offsetHeight : 0;

      style.width = `${LINE_PX}px`;
      style.top = `${-BORDER_WIDTH}px`;
      style.height = `${bottomPx + BORDER_WIDTH}px`;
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

    const dropIndex = this.getRowDropIndex(e.clientY - gridRect.top);
    const topPx = this.getRowDropTopPx(dropIndex);
    // The line sits inside the row it lands next to: on its bottom edge going down.
    const next = `${dropIndex > this.dragFromIndex ? topPx - LINE_PX : topPx}px`;

    if (this.dropIndicator.style.top !== next) {
      this.dropIndicator.style.top = next;
    }
    this.reflectDropAllowed(this.isDropAllowed(dropIndex));
  }

  private updateColIndicator(e: PointerEvent, gridRect: DOMRect): void {
    if (!this.dropIndicator) {
      return;
    }

    const direction = getElementDirection(this.grid);
    const edges = getCumulativeColEdges(this.grid);
    const dropIndex = this.getColDropIndex(e.clientX - gridRect.left, edges, direction);
    const edgeX = colEdgeX(edges, dropIndex, direction);
    // Inside the column it lands next to: the edge toward the drag goes in by the line's width.
    const isInlineEnd = dropIndex > this.dragFromIndex;
    const isPhysicalRight = direction === 'rtl' ? !isInlineEnd : isInlineEnd;
    const next = `${isPhysicalRight ? edgeX - LINE_PX : edgeX}px`;

    if (this.dropIndicator.style.left !== next) {
      this.dropIndicator.style.left = next;
    }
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
    style.opacity = '0.9';
    // Under the drop line (z 5): both stack in the editor's context, see mountGhost.
    style.zIndex = '4';

    const card = document.createElement('div');

    card.setAttribute('data-blok-table-drag-ghost-card', '');
    Object.assign(card.style, {
      backgroundColor: 'var(--blok-fill-page)',
      borderRadius: 'var(--blok-radius-mark)',
      // The top and left lines belong to the grid, not to the cloned cells.
      borderTop: BORDER_STYLE,
      borderLeft: BORDER_STYLE,
      // Notion's 2px frame, under the cells: their 1px lines cover its outer half, and a filled
      // cell covers the rest. Inset starts inside the card's own two lines, hence 1px there, 2px opposite.
      boxShadow: 'inset -0.5px -0.5px 0 1.5px var(--blok-blue-line-accent), var(--blok-shadow-outline-lg)',
      overflow: 'hidden',
    });
    ghost.appendChild(card);

    this.ghostEl = ghost;
    this.ghostCard = card;

    const sourceRect = this.getSourceRect();

    if (this.dragType === 'row') {
      this.buildRowGhost();
    }

    if (this.dragType === 'col') {
      this.buildColumnGhost();
    }

    ghost.append(this.buildGhostGrip());

    // Cells lay out and align by the ghost's dir, like the grid's.
    syncPortalDirection(ghost, { source: this.grid });
    // Body-mounted, it would take the page font and wrap its text unlike the row.
    style.fontFamily = getComputedStyle(this.grid).fontFamily;
    this.ghostMount().appendChild(ghost);

    if (sourceRect) {
      // The card's own top and left lines sit outside the row.
      const left = sourceRect.left - BORDER_WIDTH;
      const top = sourceRect.top - BORDER_WIDTH;

      style.left = `${left}px`;
      style.top = `${top}px`;
      this.ghostOffsetX = this.dragStartX - left;
      this.ghostOffsetY = this.dragStartY - top;
    }
  }

  /**
   * The editor root, outside the blocks, so no block sees an edit. The editor is
   * its own stacking context: from body the ghost would cover the drop line.
   */
  private ghostMount(): HTMLElement {
    return this.grid.closest<HTMLElement>('[data-blok-editor]') ?? document.body;
  }

  /** The grip rides along in its pressed (blue) look: just outside a row's start edge, centered on a column's top line. */
  private buildGhostGrip(): HTMLElement {
    const isRow = this.dragType === 'row';
    const grip = document.createElement('div');

    grip.setAttribute('data-blok-table-drag-ghost-grip', '');
    Object.assign(grip.style, {
      position: 'absolute',
      width: `${isRow ? GHOST_GRIP_THICKNESS : GHOST_GRIP_LENGTH}px`,
      height: `${isRow ? GHOST_GRIP_LENGTH : GHOST_GRIP_THICKNESS}px`,
      ...(isRow
        ? { insetInlineStart: `${-(GHOST_GRIP_THICKNESS + GHOST_GRIP_GAP)}px`, top: '50%', translate: '0 -50%' }
        : { left: '50%', top: `${BORDER_WIDTH / 2}px`, translate: '-50% -50%' }),
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 'var(--blok-radius-control-sm)',
      backgroundColor: 'var(--blok-blue-line-accent)',
      color: 'var(--blok-text-on-accent)',
    });

    const dots = createGripDotsSvg(isRow ? 'vertical' : 'horizontal');

    // White, from the grip's ink.
    dots.classList.remove('opacity-0', 'text-gray-400');
    grip.appendChild(dots);

    return grip;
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

    if (!sourceRow || !this.ghostCard) {
      return;
    }

    const cardStyle = this.ghostCard.style;

    cardStyle.display = 'flex';
    copyHeadingMark(sourceRow, this.ghostCard);

    const cells = ownCells(sourceRow);

    cells.forEach(cell => {
      const clone = cell.cloneNode(true) as HTMLElement;

      clone.style.width = `${cell.offsetWidth}px`;
      // The cell's own height is 0, which only a table row stretches.
      clone.style.height = `${cell.offsetHeight}px`;
      clone.style.flexShrink = '0';
      clone.removeAttribute('contenteditable');
      this.ghostCard?.appendChild(clone);
    });
  }

  private buildColumnGhost(): void {
    if (!this.ghostCard) {
      return;
    }

    const rows = ownRows(this.grid);
    const cardStyle = this.ghostCard.style;

    cardStyle.display = 'flex';
    cardStyle.flexDirection = 'column';

    rows.forEach(row => {
      const cellEl = ownCellInCol(row, this.dragFromIndex);

      if (!cellEl) {
        return;
      }

      const clone = cellEl.cloneNode(true) as HTMLElement;

      clone.style.width = `${cellEl.offsetWidth}px`;
      clone.style.height = `${cellEl.offsetHeight}px`;
      clone.removeAttribute('contenteditable');
      keepHeadingLook(row, cellEl, clone);
      this.ghostCard?.appendChild(clone);
    });
  }

  private updateGhostPosition(e: PointerEvent): void {
    if (!this.ghostEl) {
      return;
    }

    const style = this.ghostEl.style;
    const gridRect = this.grid.getBoundingClientRect();

    // Notion's bounds: a row ghost stays from 8px above the table to 32px
    // above its bottom; a column ghost may hang a third of its width past
    // either edge.
    if (this.dragType === 'row') {
      const top = clamp(e.clientY - this.ghostOffsetY - gridRect.top, -8, gridRect.height - 32);

      style.top = `${gridRect.top + top}px`;
    }

    if (this.dragType === 'col') {
      const width = this.getColSourceWidth();
      const left = clamp(e.clientX - this.ghostOffsetX - gridRect.left, -width / 3, gridRect.width - (2 / 3) * width);

      style.left = `${gridRect.left + left}px`;
    }
  }

  private getColSourceWidth(): number {
    const firstRow = ownRows(this.grid)[0];
    const cell = firstRow ? ownCellInCol(firstRow, this.dragFromIndex) : null;

    return cell?.offsetWidth ?? 0;
  }

  /**
   * Notion's rule: the row under the pointer, on its edge facing the drag.
   * Below the source that is after the row, above it before. Returned as an
   * insert-before index into the rows as they are now.
   */
  private toFacingEdge(hovered: number): number {
    return hovered > this.dragFromIndex ? hovered + 1 : hovered;
  }

  private getRowDropIndex(relativeY: number): number {
    const rows = Array.from(ownRows(this.grid));
    const below = rows.findIndex(row => relativeY < row.offsetTop + row.offsetHeight);
    const hovered = below === -1 ? rows.length - 1 : below;

    return this.toFacingEdge(Math.max(0, hovered));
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
    const colCount = Math.max(1, edges.length - 1);
    const after = edges.slice(1).findIndex(end => relativeX < end);
    const hovered = after === -1 ? colCount - 1 : after;

    return this.toFacingEdge(hovered);
  }
}
