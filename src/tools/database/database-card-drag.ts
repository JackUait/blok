import type { AutoScroll } from '../../components/modules/drag/utils/AutoScroll';
import { copyGhostContext, copyGhostRadius, mountGhost } from './copy-ghost-radius';
import { cardAutoScrollSpeed, cardVerticalAutoScrollSpeed, createDatabaseAutoScroll } from './database-auto-scroll';
import { DatabaseDropLine } from './database-drop-line';
import { swallowClickAfterCancel, swallowReleaseClick } from './drag-click-guard';

/** Notion starts a card drag once the pointer is more than 6px away. */
const DRAG_THRESHOLD = 6;

/**
 * Notion's slot flip on a board card (research/live-db-views-1.md, db-board-card-flip-grab-offset):
 * the line moves below a card at 68% of it walking down and comes back at 65% walking up,
 * wherever the card was grabbed.
 */
const FLIP_DOWN = 0.68;
const FLIP_UP = 0.65;

/** Half the 8px gap between cards, so the line sits in the gap. */
const HALF_GAP = 4;

export interface CardDragResult {
  rowId: string;
  toOptionId: string;
  /** The sub-group lane dropped in, on a sub-grouped board. */
  toSubGroup?: string;
  beforeRowId: string | null;
  afterRowId: string | null;
}

export interface CardDragOptions {
  wrapper: HTMLElement;
  onDrop: (result: CardDragResult) => void;
}

/**
 * Handles pointer-based drag-and-drop for kanban cards.
 * Supports 2D movement: across columns (horizontal) and within columns (vertical).
 */
export class DatabaseCardDrag {
  private readonly wrapper: HTMLElement;
  private readonly onDrop: (result: CardDragResult) => void;

  private isDragging = false;
  private rowId = '';
  private startX = 0;
  private startY = 0;
  private ghostEl: HTMLElement | null = null;
  private sourceCard: HTMLElement | null = null;
  private ghostOffsetX = 0;
  private ghostOffsetY = 0;
  /** Where the card sat when the drag began, as a drop would describe it. */
  private origin: Omit<CardDragResult, 'rowId'> | null = null;
  private readonly dropLine: DatabaseDropLine;
  private autoScroll: AutoScroll | null = null;
  private pageAutoScroll: AutoScroll | null = null;
  private lastPointer: PointerEvent | null = null;
  /** The card the pointer last passed, so the flip back up waits for FLIP_UP. */
  private passed: HTMLElement | null = null;

  private readonly boundPointerMove: (e: PointerEvent) => void;
  private readonly boundPointerUp: (e: PointerEvent) => void;
  private readonly boundPointerCancel: () => void;
  private readonly boundKeyDown: (e: KeyboardEvent) => void;

  constructor(options: CardDragOptions) {
    this.wrapper = options.wrapper;
    this.onDrop = options.onDrop;
    this.dropLine = new DatabaseDropLine(options.wrapper);

    this.boundPointerMove = this.handlePointerMove.bind(this);
    this.boundPointerUp = this.handlePointerUp.bind(this);
    this.boundPointerCancel = this.handlePointerCancel.bind(this);
    this.boundKeyDown = this.handleKeyDown.bind(this);
  }

  /**
   * Start tracking pointer after a pointerdown on a card.
   * A multiSelect board draws one card per option, so pass the pressed card.
   */
  public beginTracking(rowId: string, startX: number, startY: number, sourceCard?: HTMLElement): void {
    this.cleanup();
    this.rowId = rowId;
    this.startX = startX;
    this.startY = startY;
    this.isDragging = false;
    this.sourceCard = sourceCard ?? this.wrapper.querySelector(`[data-row-id="${rowId}"]`);

    document.addEventListener('pointermove', this.boundPointerMove);
    document.addEventListener('pointerup', this.boundPointerUp);
    document.addEventListener('pointercancel', this.boundPointerCancel);
    // Window capture runs before Blok's own keydown capture on document, so its Escape never enters navigation mode.
    window.addEventListener('keydown', this.boundKeyDown, true);
  }

  public cleanup(): void {
    document.removeEventListener('pointermove', this.boundPointerMove);
    document.removeEventListener('pointerup', this.boundPointerUp);
    document.removeEventListener('pointercancel', this.boundPointerCancel);
    window.removeEventListener('keydown', this.boundKeyDown, true);

    this.autoScroll?.destroy();
    this.autoScroll = null;
    this.pageAutoScroll?.destroy();
    this.pageAutoScroll = null;
    this.lastPointer = null;
    this.passed = null;

    this.ghostEl?.remove();
    this.ghostEl = null;

    this.dropLine.hide();
    this.wrapper.removeAttribute('data-blok-database-dragging');

    if (this.sourceCard) {
      this.sourceCard.removeAttribute('data-blok-database-drag-source');
      this.sourceCard = null;
    }

    this.isDragging = false;
    this.rowId = '';
    this.ghostOffsetX = 0;
    this.ghostOffsetY = 0;
    this.origin = null;
  }

  /** True while a drag has passed the threshold and not yet dropped. */
  public get active(): boolean {
    return this.isDragging;
  }

  /** A drop rebuilds the board and tears this down before the line fades, so the line is hidden, not destroyed. */
  public destroy(): void {
    this.cleanup();
  }

  private handlePointerMove(e: PointerEvent): void {
    const dx = Math.abs(e.clientX - this.startX);
    const dy = Math.abs(e.clientY - this.startY);

    if (!this.isDragging && (dx > DRAG_THRESHOLD || dy > DRAG_THRESHOLD)) {
      this.isDragging = true;
      this.startActiveDrag(e);
    }

    if (this.isDragging) {
      this.lastPointer = e;
      this.updateGhostPosition(e);
      this.updateDropIndicator(e);
      this.autoScroll?.start(e.clientX);
      this.pageAutoScroll?.start(e.clientY);
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    if (this.isDragging) {
      // A drag is not a click: a card dropped back stays in the DOM and would open its page.
      swallowReleaseClick();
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
    if (this.isDragging) {
      e.preventDefault();
      e.stopPropagation();
      swallowClickAfterCancel();
    }
    this.cleanup();
  }

  private startActiveDrag(e: PointerEvent): void {
    if (this.sourceCard) {
      const rect = this.sourceCard.getBoundingClientRect();

      this.ghostOffsetX = this.startX - rect.left;
      this.ghostOffsetY = this.startY - rect.top;
      this.sourceCard.setAttribute('data-blok-database-drag-source', '');
      this.origin = this.placeOf(this.sourceCard);
    }

    this.wrapper.setAttribute('data-blok-database-dragging', '');
    this.createGhost(e);
    const follow = (): void => {
      if (this.lastPointer !== null) {
        this.updateDropIndicator(this.lastPointer);
      }
    };

    this.autoScroll = createDatabaseAutoScroll(this.sourceCard ?? this.wrapper, 'x', cardAutoScrollSpeed, follow);
    this.pageAutoScroll = createDatabaseAutoScroll(this.sourceCard ?? this.wrapper, 'y', cardVerticalAutoScrollSpeed, follow);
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

    if (this.sourceCard) {
      const clone = this.sourceCard.cloneNode(true) as HTMLElement;

      clone.style.opacity = '';
      clone.removeAttribute('data-blok-database-drag-source');
      ghost.appendChild(clone);

      copyGhostRadius(this.sourceCard, ghost);
      copyGhostContext(this.sourceCard, this.sourceCard.closest('[data-blok-database-board]'), ghost, {
        properties: ['--blok-database-card-preview-height', '--_blok-group-tint', '--_blok-group-ring', '--_blok-group-accent'],
        attributes: ['data-fit-image'],
      });

      const rect = this.sourceCard.getBoundingClientRect();

      style.left = `${e.clientX - this.ghostOffsetX}px`;
      style.top = `${e.clientY - this.ghostOffsetY}px`;
      style.width = `${rect.width}px`;
    } else {
      style.left = `${e.clientX}px`;
      style.top = `${e.clientY}px`;
    }

    mountGhost(this.sourceCard ?? this.wrapper, ghost);
    this.ghostEl = ghost;
  }

  private updateGhostPosition(e: PointerEvent): void {
    if (!this.ghostEl) {
      return;
    }

    this.ghostEl.style.left = `${e.clientX - this.ghostOffsetX}px`;
    this.ghostEl.style.top = `${e.clientY - this.ghostOffsetY}px`;
  }

  private updateDropIndicator(e: PointerEvent): void {
    const targetColumn = this.findTargetColumn(e.clientX, e.clientY);

    if (!targetColumn) {
      this.dropLine.hide();

      return;
    }

    const beforeEl = this.getDropPosition(targetColumn, e.clientY).beforeEl;
    // The source card stays in place, so it counts as a neighbour for the line.
    const visible = Array.from(targetColumn.querySelectorAll<HTMLElement>('[data-blok-database-card]'));

    if (beforeEl instanceof HTMLElement) {
      const rect = beforeEl.getBoundingClientRect();
      const above = visible[visible.indexOf(beforeEl) - 1];
      const centerY = above === undefined ? rect.top - HALF_GAP : (above.getBoundingClientRect().bottom + rect.top) / 2;

      this.dropLine.showHorizontal({ left: rect.left, centerY, width: rect.width, slot: beforeEl });

      return;
    }

    const last = visible.at(-1);

    if (last !== undefined) {
      const rect = last.getBoundingClientRect();

      this.dropLine.showHorizontal({ left: rect.left, centerY: rect.bottom + HALF_GAP, width: rect.width, slot: targetColumn });

      return;
    }

    const cardsContainer = targetColumn.querySelector<HTMLElement>('[data-blok-database-cards]');

    if (!cardsContainer) {
      this.dropLine.hide();

      return;
    }

    const rect = cardsContainer.getBoundingClientRect();

    this.dropLine.showHorizontal({ left: rect.left, centerY: rect.top + 2, width: rect.width, slot: cardsContainer });
  }

  /** The column under the pointer. Sub-group lanes stack columns, so the row of the pointer picks among them. */
  private findTargetColumn(clientX: number, clientY: number): HTMLElement | null {
    const columns = Array.from(this.wrapper.querySelectorAll<HTMLElement>('[data-blok-database-column]'))
      .filter((col) => {
        const rect = col.getBoundingClientRect();

        return clientX >= rect.left && clientX <= rect.right;
      });

    return columns.find((col) => {
      const rect = col.getBoundingClientRect();

      return clientY >= rect.top && clientY <= rect.bottom;
    }) ?? columns[0] ?? null;
  }

  private getDropPosition(column: HTMLElement, clientY: number): { beforeEl: Element | null } {
    const cards = Array.from(column.querySelectorAll<HTMLElement>('[data-blok-database-card]'))
      .filter((card) => card.getAttribute('data-row-id') !== this.rowId);

    for (const card of cards) {
      const rect = card.getBoundingClientRect();
      const flip = rect.top + rect.height * (card === this.passed ? FLIP_UP : FLIP_DOWN);

      if (clientY < flip) {
        this.passed = cards[cards.indexOf(card) - 1] ?? null;

        return { beforeEl: card };
      }
    }
    this.passed = cards.at(-1) ?? null;

    return { beforeEl: null };
  }

  private resolveAfterRowId(
    beforeEl: Element | null,
    cards: HTMLElement[],
    beforeIndex: number
  ): string | null {
    if (beforeEl) {
      return beforeIndex > 0 ? cards[beforeIndex - 1].getAttribute('data-row-id') : null;
    }

    return cards.length > 0 ? cards[cards.length - 1].getAttribute('data-row-id') : null;
  }

  private commitDrop(e: PointerEvent): void {
    const targetColumn = this.findTargetColumn(e.clientX, e.clientY);

    if (!targetColumn) {
      return;
    }

    const toOptionId = targetColumn.getAttribute('data-option-id') ?? '';
    const position = this.getDropPosition(targetColumn, e.clientY);
    const cards = Array.from(targetColumn.querySelectorAll<HTMLElement>('[data-blok-database-card]'))
      .filter((card) => card.getAttribute('data-row-id') !== this.rowId);

    const beforeRowId: string | null = position.beforeEl
      ? position.beforeEl.getAttribute('data-row-id')
      : null;

    const beforeIndex = position.beforeEl ? cards.indexOf(position.beforeEl as HTMLElement) : -1;

    const afterRowId = this.resolveAfterRowId(position.beforeEl, cards, beforeIndex);

    const toSubGroup = targetColumn.getAttribute('data-sub-group');
    const origin = this.origin;

    if (origin !== null && origin.toOptionId === toOptionId && origin.toSubGroup === (toSubGroup ?? undefined)
      && origin.beforeRowId === beforeRowId && origin.afterRowId === afterRowId) {
      return;
    }

    this.onDrop({ rowId: this.rowId, toOptionId, ...(toSubGroup !== null ? { toSubGroup } : {}), beforeRowId, afterRowId });
  }

  private placeOf(card: HTMLElement): Omit<CardDragResult, 'rowId'> | null {
    const column = card.closest<HTMLElement>('[data-blok-database-column]');

    if (column === null) {
      return null;
    }

    const cards = Array.from(column.querySelectorAll<HTMLElement>('[data-blok-database-card]'));
    const index = cards.indexOf(card);
    const subGroup = column.getAttribute('data-sub-group');

    return {
      toOptionId: column.getAttribute('data-option-id') ?? '',
      ...(subGroup !== null ? { toSubGroup: subGroup } : {}),
      beforeRowId: cards[index + 1]?.getAttribute('data-row-id') ?? null,
      afterRowId: cards[index - 1]?.getAttribute('data-row-id') ?? null,
    };
  }
}
