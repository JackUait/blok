import type { AutoScroll } from '../../components/modules/drag/utils/AutoScroll';
import { drawPictures } from '../../components/utils/picture-when-shown';
import { copyGhostRadius, mountGhost } from './copy-ghost-radius';
import { createDatabaseAutoScroll, listAutoScrollSpeed } from './database-auto-scroll';
import { DatabaseDropLine } from './database-drop-line';
import { swallowClickAfterCancel } from './drag-click-guard';

/** Notion starts a row drag once the pointer is more than 6px away. */
const DRAG_THRESHOLD = 6;

/**
 * Notion's slot flip on a 30px list row (research/live-db-views-1.md, db-list-row-flip-grab-offset,
 * walked skipping fading lines): 14.8 walking down, 13.3 walking back up, wherever the row was grabbed.
 */
const FLIP_DOWN = 0.49;
const FLIP_UP = 0.443;

export interface ListRowDragResult {
  rowId: string;
  beforeRowId: string | null;
  afterRowId: string | null;
  /** Grouped lists only: the group the row lands in, and the one it came from. */
  groupKey?: string;
  fromGroupKey?: string;
}

const GROUP = '[data-blok-database-list-group]';

const groupKeyOf = (el: Element | null | undefined): string | null =>
  el?.closest(GROUP)?.getAttribute('data-option-id') ?? null;

export interface ListRowDragOptions {
  wrapper: HTMLElement;
  onDrop: (result: ListRowDragResult) => void;
}

/**
 * Handles pointer-based drag-and-drop for list rows.
 * Supports vertical-only movement for reordering rows within a list.
 */
export class DatabaseListRowDrag {
  private readonly wrapper: HTMLElement;
  private readonly onDrop: (result: ListRowDragResult) => void;

  private isDragging = false;
  private rowId = '';
  private startX = 0;
  private startY = 0;
  private ghostEl: HTMLElement | null = null;
  private sourceRow: HTMLElement | null = null;
  private ghostOffsetY = 0;
  private ghostOffsetX = 0;
  /** Where a fixed ghost at 0,0 lands: not the viewport corner inside a transformed ancestor. */
  private ghostOrigin = { x: 0, y: 0 };
  private readonly dropLine: DatabaseDropLine;
  private autoScroll: AutoScroll | null = null;
  private lastPointer: PointerEvent | null = null;
  /** The row the pointer last passed, so the flip back up waits for FLIP_UP. */
  private passed: HTMLElement | null = null;

  private readonly boundPointerMove: (e: PointerEvent) => void;
  private readonly boundPointerUp: (e: PointerEvent) => void;
  private readonly boundPointerCancel: () => void;
  private readonly boundKeyDown: (e: KeyboardEvent) => void;
  private readonly boundReleaseHeld: () => void;
  private heldSource: HTMLElement | null = null;

  constructor(options: ListRowDragOptions) {
    this.wrapper = options.wrapper;
    this.onDrop = options.onDrop;
    this.dropLine = new DatabaseDropLine(options.wrapper);

    this.boundPointerMove = this.handlePointerMove.bind(this);
    this.boundPointerUp = this.handlePointerUp.bind(this);
    this.boundPointerCancel = this.handlePointerCancel.bind(this);
    this.boundKeyDown = this.handleKeyDown.bind(this);
    this.boundReleaseHeld = this.releaseHeld.bind(this);
  }

  /**
   * Start tracking pointer after a pointerdown on a list row.
   */
  public beginTracking(rowId: string, startX: number, startY: number): void {
    this.cleanup();
    this.rowId = rowId;
    this.startX = startX;
    this.startY = startY;
    this.isDragging = false;
    this.sourceRow = this.wrapper.querySelector(`[data-row-id="${rowId}"]`);

    document.addEventListener('pointermove', this.boundPointerMove);
    document.addEventListener('pointerup', this.boundPointerUp);
    document.addEventListener('pointercancel', this.boundPointerCancel);
    // Window capture runs before Blok's own keydown capture on document, so its Escape never enters navigation mode.
    window.addEventListener('keydown', this.boundKeyDown, true);
  }

  public cleanup(): void {
    this.releaseHeld();
    document.removeEventListener('pointermove', this.boundPointerMove);
    document.removeEventListener('pointerup', this.boundPointerUp);
    document.removeEventListener('pointercancel', this.boundPointerCancel);
    window.removeEventListener('keydown', this.boundKeyDown, true);

    this.autoScroll?.destroy();
    this.autoScroll = null;
    this.lastPointer = null;
    this.passed = null;

    this.ghostEl?.remove();
    this.ghostEl = null;

    this.dropLine.hide();

    if (this.sourceRow) {
      this.sourceRow.removeAttribute('data-blok-database-drag-source');
      this.sourceRow = null;
    }
    this.wrapper.removeAttribute('data-blok-database-list-row-dragging');

    this.isDragging = false;
    this.rowId = '';
    this.ghostOffsetY = 0;
    this.ghostOffsetX = 0;
    this.ghostOrigin = { x: 0, y: 0 };
  }

  /** True while a drag has passed the threshold and not yet dropped. */
  public get active(): boolean {
    return this.isDragging;
  }

  public destroy(): void {
    this.cleanup();
    this.dropLine.destroy();
  }

  private handlePointerMove(e: PointerEvent): void {
    const dy = Math.abs(e.clientY - this.startY);

    if (!this.isDragging && dy > DRAG_THRESHOLD) {
      this.isDragging = true;
      this.startActiveDrag(e);
    }

    if (this.isDragging) {
      this.lastPointer = e;
      this.updateGhostPosition(e);
      this.updateDropIndicator(e);
      this.autoScroll?.start(e.clientY);
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    if (this.isDragging) {
      this.commitDrop(e);
    }

    this.cleanup();
  }

  private handlePointerCancel(): void {
    this.cleanup();
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (e.key !== 'Escape') {
      return;
    }
    const held = this.isDragging ? this.sourceRow : null;

    if (this.isDragging) {
      e.preventDefault();
      e.stopPropagation();
      swallowClickAfterCancel();
    }
    this.cleanup();
    if (held) {
      this.holdSourceUntilRelease(held);
      // Notion's row takes focus here. Escape set the keyboard modality, so the row shows its focus ring.
      held.focus({ preventScroll: true });
    }
  }

  /**
   * The button is still held after Escape, so :active would paint the 0.10 press.
   * Notion keeps the row at its 0.06 fill until the release.
   */
  private holdSourceUntilRelease(row: HTMLElement): void {
    row.setAttribute('data-blok-database-drag-source', '');
    this.heldSource = row;
    document.addEventListener('pointerup', this.boundReleaseHeld, true);
    document.addEventListener('pointercancel', this.boundReleaseHeld, true);
  }

  private releaseHeld(): void {
    if (!this.heldSource) {
      return;
    }
    document.removeEventListener('pointerup', this.boundReleaseHeld, true);
    document.removeEventListener('pointercancel', this.boundReleaseHeld, true);
    this.heldSource.removeAttribute('data-blok-database-drag-source');
    this.heldSource = null;
  }

  private startActiveDrag(e: PointerEvent): void {
    if (this.sourceRow) {
      const rect = this.sourceRow.getBoundingClientRect();

      this.ghostOffsetY = this.startY - rect.top;
      this.ghostOffsetX = this.startX - rect.left;
      this.sourceRow.setAttribute('data-blok-database-drag-source', '');
    }
    this.wrapper.setAttribute('data-blok-database-list-row-dragging', '');

    this.createGhost(e);
    this.autoScroll = createDatabaseAutoScroll(this.sourceRow ?? this.wrapper, 'y', listAutoScrollSpeed, () => {
      if (this.lastPointer !== null) {
        this.updateDropIndicator(this.lastPointer);
      }
    });
  }

  private createGhost(e: PointerEvent): void {
    const ghost = document.createElement('div');

    ghost.setAttribute('data-blok-database-ghost', '');
    ghost.setAttribute('contenteditable', 'false');

    const style = ghost.style;

    style.position = 'fixed';
    style.pointerEvents = 'none';
    style.opacity = '0.4';
    style.zIndex = '50';
    style.overflow = 'hidden';

    if (this.sourceRow) {
      drawPictures(this.sourceRow);
      const clone = this.sourceRow.cloneNode(true) as HTMLElement;

      clone.removeAttribute('data-blok-database-drag-source');
      // The ghost clips its content, so the row's 1px margins would make it 32 tall (Notion: 30).
      clone.style.margin = '0';
      ghost.appendChild(clone);

      copyGhostRadius(this.sourceRow, ghost);

      style.width = `${this.sourceRow.getBoundingClientRect().width}px`;
    }
    style.left = '0px';
    style.top = '0px';
    mountGhost(this.sourceRow ?? this.wrapper, ghost);
    const origin = ghost.getBoundingClientRect();

    this.ghostOrigin = { x: origin.left, y: origin.top };
    this.ghostEl = ghost;
    this.updateGhostPosition(e);
  }

  /** findings-listgallery L21: the row copy follows the pointer on both axes, as Notion's does. */
  private updateGhostPosition(e: PointerEvent): void {
    if (!this.ghostEl) {
      return;
    }

    this.ghostEl.style.left = `${e.clientX - this.ghostOffsetX - this.ghostOrigin.x}px`;
    this.ghostEl.style.top = `${e.clientY - this.ghostOffsetY - this.ghostOrigin.y}px`;
  }

  private updateDropIndicator(e: PointerEvent): void {
    const { beforeEl, endOf } = this.getDropPosition(e.clientY);

    if (endOf !== undefined) {
      const rect = endOf.getBoundingClientRect();

      // The group itself names the slot: the line sits under its last row, not on that row's top.
      this.dropLine.showHorizontal({ left: rect.left, centerY: rect.bottom, width: rect.width, slot: endOf.closest(GROUP) });

      return;
    }

    if (beforeEl instanceof HTMLElement) {
      const rect = beforeEl.getBoundingClientRect();

      // notion-motion.md Round 52 §1: the 4px line's top is the target row's top − 2.
      this.dropLine.showHorizontal({ left: rect.left, centerY: rect.top, width: rect.width, slot: beforeEl });

      return;
    }

    // The source row stays in place, so it can be the last row the line sits under.
    const last = this.rowEls().at(-1);

    if (last === undefined) {
      this.dropLine.hide();

      return;
    }

    const rect = last.getBoundingClientRect();

    this.dropLine.showHorizontal({ left: rect.left, centerY: rect.bottom, width: rect.width, slot: 'end' });
  }

  /** Rows a drop can land by: a folded group keeps its rows in the DOM with empty boxes. */
  private rowEls(): HTMLElement[] {
    return Array.from(this.wrapper.querySelectorAll<HTMLElement>('[data-blok-database-list-row]'))
      .filter((row) => row.closest(`${GROUP}[data-collapsed]`) === null);
  }

  /**
   * `endOf`: in a grouped list, the last row of the group the pointer is still in when the next row
   * belongs to a later group (Notion's table walk keeps the line under a group's last row until the
   * pointer reaches the next group).
   */
  private getDropPosition(clientY: number): { beforeEl: Element | null; endOf?: HTMLElement } {
    const rows = this.rowEls().filter((row) => row.getAttribute('data-row-id') !== this.rowId);

    for (const row of rows) {
      const rect = row.getBoundingClientRect();
      const flip = rect.top + rect.height * (row === this.passed ? FLIP_UP : FLIP_DOWN);

      if (clientY < flip) {
        const previous = rows[rows.indexOf(row) - 1] ?? null;

        this.passed = previous;

        return this.stillInGroupOf(previous, row, clientY) ? { beforeEl: null, endOf: previous ?? undefined } : { beforeEl: row };
      }
    }
    this.passed = rows.at(-1) ?? null;

    return { beforeEl: null };
  }

  /** The pointer has not reached `row`'s group yet, and `previous` ends an earlier one. */
  private stillInGroupOf(previous: HTMLElement | null, row: HTMLElement, clientY: number): boolean {
    const group = row.closest(GROUP);

    return previous !== null && group !== null && previous.closest(GROUP) !== group && clientY < group.getBoundingClientRect().top;
  }

  private commitDrop(e: PointerEvent): void {
    const position = this.getDropPosition(e.clientY);
    const rows = this.rowEls().filter((row) => row.getAttribute('data-row-id') !== this.rowId);

    const beforeRowId: string | null = position.beforeEl
      ? position.beforeEl.getAttribute('data-row-id')
      : null;

    const beforeIndex = position.beforeEl ? rows.indexOf(position.beforeEl as HTMLElement) : -1;

    const afterRowId = position.endOf?.getAttribute('data-row-id') ?? this.resolveAfterRowId(position.beforeEl, rows, beforeIndex);
    const groupKey = groupKeyOf(position.beforeEl ?? position.endOf ?? rows.at(-1));

    if (groupKey === null) {
      this.onDrop({ rowId: this.rowId, beforeRowId, afterRowId });

      return;
    }
    const after = rows.find((row) => row.getAttribute('data-row-id') === afterRowId);

    // A neighbour across a group seam is not a neighbour in the row's new group.
    this.onDrop({
      rowId: this.rowId,
      beforeRowId,
      afterRowId: groupKeyOf(after) === groupKey ? afterRowId : null,
      groupKey,
      fromGroupKey: groupKeyOf(this.sourceRow) ?? '',
    });
  }

  private resolveAfterRowId(
    beforeEl: Element | null,
    rows: HTMLElement[],
    beforeIndex: number
  ): string | null {
    if (beforeEl) {
      return beforeIndex > 0 ? rows[beforeIndex - 1].getAttribute('data-row-id') : null;
    }

    return rows.length > 0 ? rows[rows.length - 1].getAttribute('data-row-id') : null;
  }
}
