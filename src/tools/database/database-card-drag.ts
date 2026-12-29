import type { AutoScroll } from '../../components/modules/drag/utils/AutoScroll';
import { DragCursor } from '../../components/modules/drag/utils/dragCursor';
import { holdGutter, releaseGutter } from '../../components/utils/gutter-hold';
import { TouchHold } from '../../components/utils/touch-hold';
import { drawPictures } from '../../components/utils/picture-when-shown';
import type { HeldPoint } from '../../components/utils/touch-hold';
import { cloneForGhost, copyGhostContext, copyGhostRadius, mountGhost } from './copy-ghost-radius';
import { cardAutoScrollSpeed, cardVerticalAutoScrollSpeed, createDatabaseAutoScroll } from './database-auto-scroll';
import { DatabaseDropLine } from './database-drop-line';
import { swallowClickAfterCancel, swallowReleaseClick } from './drag-click-guard';
import { holdTintUntilPress } from './rest-after-drop';

/** Notion starts a card drag once the pointer is more than 6px away. */
const DRAG_THRESHOLD = 6;

/**
 * Notion's slot flip on a board card (research/live-db-views-1.md, db-board-card-flip-grab-offset,
 * walked skipping fading lines): the line moves below a card at 66% of it walking down and comes back
 * at 64% walking up, wherever the card was grabbed.
 */
const FLIP_DOWN = 0.66;
const FLIP_UP = 0.64;

/** By a finger the page takes a card only this far outside the database: a finger is not that exact. */
const PAGE_CLEAR = 24;

/** And only after this long there, so a finger that slips out and lets go keeps the card in the board. */
const PAGE_REST_MS = 300;

/** The most time one scroll step makes up for under a finger. */
const LONGEST_STEP_MS = 50;

/** What a card takes from its board and column; its copy leaves both. */
const CARD_CONTEXT = ['--blok-database-card-preview-height', '--_blok-group-tint', '--_blok-group-card', '--_blok-group-ring', '--_blok-group-accent'];

/** Half the 8px gap between cards, so the line sits in the gap. */
const HALF_GAP = 4;

export interface CardDragResult {
  rowId: string;
  /** Every card the drag carries, in board order, when the dragged card was one of several selected. */
  rowIds?: string[];
  toOptionId: string;
  /** The sub-group lane dropped in, on a sub-grouped board. */
  toSubGroup?: string;
  beforeRowId: string | null;
  afterRowId: string | null;
}

/** A place between the page's own blocks, and the line that marks it, in client px. */
export interface CardPageSlot {
  /** The page block the row lands after; null lands it first. */
  afterId: string | null;
  left: number;
  width: number;
  centerY: number;
}

/** A page block's box: top and bottom from the page's top, left and width in client px. */
export interface PageBlockBox {
  id: string;
  top: number;
  bottom: number;
  left: number;
  width: number;
}

/** The point moved toward the database by the clear band, and into the database when it is in that band. */
const towardDatabase = (database: PageBlockBox | undefined, y: number, clear: number): number => {
  if (database === undefined || (y >= database.top && y < database.bottom)) {
    return y;
  }

  return y < database.top ? Math.min(database.top, y + clear) : Math.max(database.bottom - 1, y - clear);
};

/**
 * The page slot at `y` (from the page's top), or null over the database.
 * Notion's page line sits on the seam between two blocks, or on the edge
 * of the first or last one.
 * @param clear - a band around the database that has no slot; the slots start behind it
 */
export const pageSlotAt = (boxes: PageBlockBox[], databaseId: string, pointerY: number, clear = 0): CardPageSlot | null => {
  const y = towardDatabase(boxes.find((box) => box.id === databaseId), pointerY, clear);
  const index = boxes.findIndex((box) => y < box.bottom);
  const at = index === -1 ? boxes.length - 1 : index;
  const box = boxes[at];

  if (box === undefined || box.id === databaseId && index !== -1 && y >= box.top) {
    return null;
  }
  const before = index !== -1 && y < (box.top + box.bottom) / 2;
  const above = before ? boxes[at - 1] : box;
  const below = before ? box : boxes[at + 1];

  if (above === undefined) {
    return { afterId: null, left: box.left, width: box.width, centerY: box.top };
  }
  const centerY = below === undefined ? above.bottom : (above.bottom + below.top) / 2;

  return { afterId: above.id, left: box.left, width: box.width, centerY };
};

type PageSlotFinder = (clientX: number, clientY: number, clear?: number) => CardPageSlot | null;

/** Lets a card leave the board for the page around its database. */
export interface CardPageDrop {
  /** Measures the page once, at drag start: the slot at a client point, or null, also closer to the database than `clear`. */
  measure: () => PageSlotFinder | null;
  /** True for a row that must stay in its database. Its drag shows no line on the page. */
  refuses?: (rowId: string) => boolean;
  /** A card that `refuses` holds back was let go over the page. */
  onRefused?: (rowId: string) => void;
  onDrop: (rowId: string, slot: CardPageSlot) => void;
}

/**
 * Shows `grabbing` over the page while a row dragged out of its database has a place there. Inside the
 * database Notion keeps the cursor of whatever is under the pointer.
 */
export class PageDropCursor {
  private cursor: DragCursor | null = null;

  constructor(private readonly database: HTMLElement) {}

  /** @param event - the drag's last move; its target is what the pointer is over */
  public follow(event: PointerEvent): void {
    this.cursor ??= this.create();
    this.cursor?.moveTo(event.target instanceof Element ? event.target : null, { x: event.clientX, y: event.clientY });
  }

  public clear(): void {
    this.cursor?.clear();
    this.cursor = null;
  }

  private create(): DragCursor | null {
    const editor = this.database.closest<HTMLElement>('[data-blok-interface=blok]');
    const redactor = editor?.querySelector<HTMLElement>('[data-blok-redactor]') ?? null;

    return editor === null || redactor === null ? null : new DragCursor(editor, redactor);
  }
}

export interface CardDragOptions {
  wrapper: HTMLElement;
  onDrop: (result: CardDragResult) => void;
  pageDrop?: CardPageDrop;
}

/**
 * Handles pointer-based drag-and-drop for kanban cards.
 * Supports 2D movement: across columns (horizontal) and within columns (vertical).
 */
export class DatabaseCardDrag {
  private readonly wrapper: HTMLElement;
  private readonly onDrop: (result: CardDragResult) => void;
  private readonly pageDrop: CardPageDrop | undefined;
  private pageSlotFinder: PageSlotFinder | null = null;
  private pageRefuses = false;
  private byFinger = false;
  /** Runs while a finger waits outside the database, and stays set once the page may take the card. */
  private pageRest: { timer: number; over: boolean } | null = null;

  private isDragging = false;
  private rowId = '';
  private startX = 0;
  private startY = 0;
  private ghostEl: HTMLElement | null = null;
  /** Copies of the other selected cards the drag carries, each with its offset from the dragged card. */
  private extraGhosts: Array<{ el: HTMLElement; dx: number; dy: number }> = [];
  /** Row ids the drag carries when several cards are selected, in board order. */
  private carried: string[] = [];
  private sourceCard: HTMLElement | null = null;
  private ghostOffsetX = 0;
  private dropTargets: HTMLElement[] = [];
  private ghostOffsetY = 0;
  /** Where the card sat when the drag began, as a drop would describe it. */
  private origin: Omit<CardDragResult, 'rowId'> | null = null;
  private readonly dropLine: DatabaseDropLine;
  private readonly pageCursor: PageDropCursor;
  private autoScroll: AutoScroll | null = null;
  private pageAutoScroll: AutoScroll | null = null;
  private lastPointer: HeldPoint | null = null;
  private readonly touchHold = new TouchHold();
  /** The card the pointer last passed, so the flip back up waits for FLIP_UP. */
  private passed: HTMLElement | null = null;

  private readonly boundPointerMove: (e: PointerEvent) => void;
  private readonly boundPointerUp: (e: PointerEvent) => void;
  private readonly boundPointerCancel: () => void;
  private readonly boundKeyDown: (e: KeyboardEvent) => void;

  constructor(options: CardDragOptions) {
    this.wrapper = options.wrapper;
    this.onDrop = options.onDrop;
    this.pageDrop = options.pageDrop;
    this.dropLine = new DatabaseDropLine(options.wrapper);
    this.pageCursor = new PageDropCursor(options.wrapper);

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
    this.track(rowId, startX, startY, sourceCard);

    document.addEventListener('pointermove', this.boundPointerMove);
    document.addEventListener('pointerup', this.boundPointerUp);
    document.addEventListener('pointercancel', this.boundPointerCancel);
  }

  /**
   * Start a drag by touch: a held card lifts and follows the finger, a finger that moves first scrolls.
   * @param onHeldInPlace - the card was held and let go where it was
   */
  public beginTouch(event: TouchEvent, rowId: string, sourceCard: HTMLElement, onHeldInPlace: (point: HeldPoint) => void): void {
    this.touchHold.begin(event, {
      onHold: (point) => {
        this.track(rowId, point.clientX, point.clientY, sourceCard);
        this.byFinger = true;
        this.startActiveDrag(point);
      },
      onMove: (point) => this.handlePointerMove(point),
      onRelease: (point, release) => {
        const moved = this.isDragging;

        // The browser may make a click of this release, which would open the card.
        release.preventDefault();
        if (moved) {
          this.commitDrop(point);
        }
        this.cleanup();
        if (!moved) {
          onHeldInPlace(point);
        }
      },
      onCancel: () => this.cleanup(),
    }, { ownMenu: true });
  }

  /** Forget the last drag and remember this one's card and start. */
  private track(rowId: string, startX: number, startY: number, sourceCard?: HTMLElement): void {
    this.cleanup();
    this.rowId = rowId;
    this.startX = startX;
    this.startY = startY;
    this.sourceCard = sourceCard ?? this.wrapper.querySelector(`[data-row-id="${rowId}"]`);

    // Window capture runs before Blok's own keydown capture on document, so its Escape never enters navigation mode.
    window.addEventListener('keydown', this.boundKeyDown, true);
  }

  public cleanup(): void {
    const rest = this.isDragging ? this.lastPointer : null;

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
    this.pageSlotFinder = null;
    this.stopPageRest();
    this.byFinger = false;

    this.ghostEl?.remove();
    this.ghostEl = null;
    this.extraGhosts.forEach(({ el }) => el.remove());
    this.extraGhosts = [];
    this.carried = [];

    this.dropLine.hide();
    this.pageCursor.clear();
    this.markDropTargets(null);
    this.wrapper.removeAttribute('data-blok-database-dragging');

    if (this.sourceCard) {
      this.sourceCard.removeAttribute('data-blok-database-drag-source');
      this.sourceCard = null;
    }

    if (this.isDragging) {
      releaseGutter(rest === null ? undefined : { x: rest.clientX, y: rest.clientY });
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
    this.touchHold.cancel();
    this.cleanup();
  }

  private handlePointerMove(e: HeldPoint): void {
    const dx = Math.abs(e.clientX - this.startX);
    const dy = Math.abs(e.clientY - this.startY);

    if (!this.isDragging && (dx > DRAG_THRESHOLD || dy > DRAG_THRESHOLD)) {
      this.isDragging = true;
      // A held card is lifted before it moves.
      if (this.ghostEl === null) {
        this.startActiveDrag(e);
      }
    }

    if (this.isDragging) {
      this.lastPointer = e;
      this.updateGhostPosition(e);
      // A finger has no cursor.
      if (this.updateDropIndicator(e) && e instanceof PointerEvent) this.pageCursor.follow(e);
      this.autoScroll?.start(e.clientX);
      this.pageAutoScroll?.start(e.clientY);
    }
  }

  private handlePointerUp(e: HeldPoint): void {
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
      holdTintUntilPress(this.sourceCard);
    }
    this.touchHold.cancel();
    this.cleanup();
  }

  private startActiveDrag(e: HeldPoint): void {
    if (this.sourceCard) {
      const rect = this.sourceCard.getBoundingClientRect();

      this.ghostOffsetX = this.startX - rect.left;
      this.ghostOffsetY = this.startY - rect.top;
      this.sourceCard.setAttribute('data-blok-database-drag-source', '');
      this.origin = this.placeOf(this.sourceCard);
    }

    this.wrapper.setAttribute('data-blok-database-dragging', '');
    holdGutter();
    this.createGhost(e);
    this.carrySelected(e);
    // Several cards have no single page to become.
    this.pageSlotFinder = this.carried.length > 1 ? null : this.pageDrop?.measure() ?? null;
    this.pageRefuses = this.pageSlotFinder !== null && this.pageDrop?.refuses?.(this.rowId) === true;
    const follow = (): void => {
      if (this.lastPointer !== null) {
        this.updateDropIndicator(this.lastPointer);
      }
    };

    // While the board scrolls sideways the finger aims at a column, wherever it slips.
    const followSideways = (): void => {
      this.stopPageRest();
      follow();
    };
    const longestStep = this.byFinger ? LONGEST_STEP_MS : undefined;

    this.autoScroll = createDatabaseAutoScroll(this.sourceCard ?? this.wrapper, 'x', cardAutoScrollSpeed, followSideways, longestStep);
    this.pageAutoScroll = createDatabaseAutoScroll(this.sourceCard ?? this.wrapper, 'y', cardVerticalAutoScrollSpeed, follow, longestStep);
  }

  private createGhost(e: HeldPoint): void {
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
      drawPictures(this.sourceCard);
      const clone = cloneForGhost(this.sourceCard);

      clone.style.opacity = '';
      ghost.appendChild(clone);

      copyGhostRadius(this.sourceCard, ghost);
      copyGhostContext(this.sourceCard, this.sourceCard.closest('[data-blok-database-board]'), ghost, {
        properties: CARD_CONTEXT,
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

  /**
   * Notion moves every box-selected card with the dragged one: one copy each, spaced as they sat, no badge.
   * A card that is not selected moves alone.
   */
  private carrySelected(e: HeldPoint): void {
    const source = this.sourceCard;

    if (source === null || !source.hasAttribute('data-blok-database-row-selected')) {
      return;
    }
    const selected = Array.from(this.wrapper.querySelectorAll<HTMLElement>('[data-blok-database-card][data-blok-database-row-selected]'));
    const ids = [...new Set(selected.map((card) => card.getAttribute('data-row-id') ?? ''))];

    if (ids.length < 2) {
      return;
    }
    this.carried = ids;
    const origin = source.getBoundingClientRect();

    selected.filter((card) => card !== source && card.getAttribute('data-row-id') !== this.rowId).forEach((card) => {
      const rect = card.getBoundingClientRect();
      const ghost = this.ghostEl?.cloneNode(false) as HTMLElement | undefined;

      if (ghost === undefined) {
        return;
      }
      drawPictures(card);
      ghost.setAttribute('data-carried', '');
      ghost.appendChild(cloneForGhost(card));
      copyGhostContext(card, null, ghost, { properties: CARD_CONTEXT });
      ghost.style.width = `${rect.width}px`;
      mountGhost(card, ghost);
      this.extraGhosts.push({ el: ghost, dx: rect.left - origin.left, dy: rect.top - origin.top });
    });
    this.updateGhostPosition(e);
  }

  private updateGhostPosition(e: HeldPoint): void {
    if (!this.ghostEl) {
      return;
    }
    const left = e.clientX - this.ghostOffsetX;
    const top = e.clientY - this.ghostOffsetY;

    this.ghostEl.style.left = `${left}px`;
    this.ghostEl.style.top = `${top}px`;
    this.extraGhosts.forEach((copy) => {
      Object.assign(copy.el.style, { left: `${left + copy.dx}px`, top: `${top + copy.dy}px` });
    });
  }

  /** Notion shows the ⋯ and + of the lane and column head a card would land in. Written only when they change. */
  private markDropTargets(column: HTMLElement | null): void {
    const lane = column?.closest('[data-blok-database-board-lane]');
    const optionId = column?.getAttribute('data-option-id');
    const next = lane === null || lane === undefined || optionId === null || optionId === undefined
      ? []
      : [
        lane.querySelector<HTMLElement>(':scope > [data-blok-database-board-lane-header]'),
        this.wrapper.querySelector<HTMLElement>(`[data-blok-database-board-column-head][data-option-id="${CSS.escape(optionId)}"] > [data-blok-database-column-header]`),
      ].filter((el): el is HTMLElement => el !== null);

    if (next.length === this.dropTargets.length && next.every((el, i) => el === this.dropTargets[i])) {
      return;
    }
    this.dropTargets.forEach((el) => el.removeAttribute('data-drop-target'));
    next.forEach((el) => el.setAttribute('data-drop-target', ''));
    this.dropTargets = next;
  }

  private pageSlot(e: HeldPoint): CardPageSlot | null {
    if (!this.byFinger) {
      return this.pageSlotFinder?.(e.clientX, e.clientY) ?? null;
    }

    return this.pageRest?.over === true ? this.pageSlotFinder?.(e.clientX, e.clientY, PAGE_CLEAR) ?? null : null;
  }

  /** The page takes a card from a finger only after a wait clearly outside, and shows its line first. */
  private waitForPage(e: HeldPoint): void {
    if (!this.byFinger || (this.pageSlotFinder?.(e.clientX, e.clientY, PAGE_CLEAR) ?? null) === null) {
      this.stopPageRest();

      return;
    }
    this.pageRest ??= {
      over: false,
      timer: window.setTimeout(() => {
        if (this.pageRest !== null && this.lastPointer !== null) {
          this.pageRest.over = true;
          this.updateDropIndicator(this.lastPointer);
        }
      }, PAGE_REST_MS),
    };
  }

  private stopPageRest(): void {
    if (this.pageRest !== null) {
      window.clearTimeout(this.pageRest.timer);
      this.pageRest = null;
    }
  }

  /** Returns true when the page takes the card. */
  private updateDropIndicator(e: HeldPoint): boolean {
    this.waitForPage(e);
    const slot = this.pageRefuses ? null : this.pageSlot(e);

    if (slot !== null) {
      this.markDropTargets(null);
      this.dropLine.showHorizontal({ left: slot.left, centerY: slot.centerY, width: slot.width, slot: `page:${slot.afterId ?? ''}` });

      return true;
    }
    this.pageCursor.clear();
    this.showBoardLine(e);

    return false;
  }

  private showBoardLine(e: HeldPoint): void {
    const targetColumn = this.findTargetColumn(e.clientX, e.clientY);

    this.markDropTargets(targetColumn);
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
    const all = Array.from(this.wrapper.querySelectorAll<HTMLElement>('[data-blok-database-column]'));
    const x = this.byFinger ? this.outOfGap(all, clientX) : clientX;
    const columns = all.filter((col) => {
      const rect = col.getBoundingClientRect();

      return x >= rect.left && x <= rect.right;
    });

    return columns.find((col) => {
      const rect = col.getBoundingClientRect();

      return clientY >= rect.top && clientY <= rect.bottom;
    }) ?? columns[0] ?? null;
  }

  /** A finger cannot aim at a gap: between two columns it means the nearer one. */
  private outOfGap(columns: HTMLElement[], x: number): number {
    const rects = columns.map((col) => col.getBoundingClientRect());
    const before = Math.max(...rects.map(({ right }) => right).filter((right) => right < x));
    const after = Math.min(...rects.map(({ left }) => left).filter((left) => left > x));

    if (!Number.isFinite(before) || !Number.isFinite(after) || rects.some(({ left, right }) => x >= left && x <= right)) {
      return x;
    }

    return x - before <= after - x ? before : after;
  }

  private getDropPosition(column: HTMLElement, clientY: number): { beforeEl: Element | null } {
    const cards = Array.from(column.querySelectorAll<HTMLElement>('[data-blok-database-card]'))
      .filter((card) => !this.isCarried(card));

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

  private commitDrop(e: HeldPoint): void {
    const slot = this.pageSlot(e);

    if (slot !== null && !this.pageRefuses) {
      // Before onDrop, which can redraw the board and end this drag: with no resting point the + and ⋮⋮ wait for a move, as in Notion.
      this.lastPointer = null;
      this.pageDrop?.onDrop(this.rowId, slot);

      return;
    }
    if (slot !== null) {
      this.pageDrop?.onRefused?.(this.rowId);
    }
    const targetColumn = this.findTargetColumn(e.clientX, e.clientY);

    if (!targetColumn) {
      return;
    }

    const toOptionId = targetColumn.getAttribute('data-option-id') ?? '';
    const position = this.getDropPosition(targetColumn, e.clientY);
    const cards = Array.from(targetColumn.querySelectorAll<HTMLElement>('[data-blok-database-card]'))
      .filter((card) => !this.isCarried(card));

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

    this.onDrop({ rowId: this.rowId, ...(this.carried.length > 1 ? { rowIds: this.carried } : {}), toOptionId, ...(toSubGroup !== null ? { toSubGroup } : {}), beforeRowId, afterRowId });
  }

  private isCarried(card: HTMLElement): boolean {
    const id = card.getAttribute('data-row-id');

    return id === this.rowId || (id !== null && this.carried.includes(id));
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
