import type { AutoScroll } from '../../components/modules/drag/utils/AutoScroll';
import { copyGhostContext, mountGhost } from './copy-ghost-radius';
import { createDatabaseAutoScroll, rowAutoScrollSpeed } from './database-auto-scroll';
import { prefersReducedMotion } from '../../components/utils/reduced-motion';
import { drawPictures } from '../../components/utils/picture-when-shown';
import { DatabaseDropLine, DROP_LINE_FADE_MS } from './database-drop-line';
import { PageDropCursor } from './database-card-drag';
import type { CardPageDrop, CardPageSlot } from './database-card-drag';
import type { TableState } from './database-table-grid';

/** Notion starts a row drag once the pointer is more than 6px away. */
const THRESHOLD = 6;

export interface TableRowDropResult {
  rowId: string;
  /** Every row the drag carries, in table order, when the pressed row was one of several selected. */
  rowIds?: string[];
  /** Row now below the dropped one, or null at the end. */
  beforeRowId: string | null;
  /** Row now above the dropped one, or null at the start. */
  afterRowId: string | null;
  /** Group the row was dropped into ('' when ungrouped). */
  groupKey: string;
  /** Group the row came from. */
  fromGroupKey: string;
  /** Sub-items nested in the table: the row the dropped one becomes a sub-item of, or null for top level. */
  parentId?: string | null;
}

export interface TableRowDragOptions {
  grid: HTMLElement;
  state: TableState;
  /** A press on ⋮⋮, before any move. */
  onPress?: (rowId: string) => void;
  onDrop: (result: TableRowDropResult) => void;
  /** Escape during a drag: Notion also drops the row selection. */
  onCancel?: () => void;
  /** Lets one row leave the table for the page around its database, as a board card. */
  pageDrop?: CardPageDrop;
}

/**
 * Row drag from the ⋮⋮ handle, Notion's model (research/08): a ghost row at
 * opacity 0.4 that follows the pointer both ways, a 4px drop line between rows, no reflow animation. A press
 * that never moves stays a click, which opens the row menu.
 */
export class DatabaseTableRowDrag {
  private readonly grid: HTMLElement;
  private readonly state: TableState;
  private readonly onDrop: (result: TableRowDropResult) => void;
  private readonly onPress: ((rowId: string) => void) | undefined;
  private readonly onCancel: (() => void) | undefined;
  private readonly pageDrop: CardPageDrop | undefined;
  private readonly pageLine: DatabaseDropLine;
  private readonly pageCursor: PageDropCursor;
  private pageSlotFinder: ReturnType<CardPageDrop['measure']> = null;
  private pageRefuses = false;
  /** Where on the page the row would land, while the pointer is off the database. */
  private pageSlot: CardPageSlot | null = null;
  private press: { finger: boolean; rowEl: HTMLElement; x: number; y: number; offsetX: number; offsetY: number } | null = null;
  private ghost: HTMLElement | null = null;
  /** The rows the drag carries: the pressed one, or every selected row when it is one of them. */
  private moving: HTMLElement[] = [];
  /** A copy for each carried row, with its offset from the pressed row. */
  private copies: Array<{ el: HTMLElement; dy: number }> = [];
  private line: HTMLElement | null = null;
  /** The row the line sits above, or null at the end. */
  private lineSlot: HTMLElement | null = null;
  /** Lines fading out after a slot change, each with the timer that removes it. */
  private readonly leaving = new Map<HTMLElement, number>();
  private target: { before: HTMLElement | null; after: HTMLElement | null; groupKey: string; parentId?: string | null } | null = null;
  /** The carried rows with their sub-items: none of them is a slot. */
  private excluded = new Set<HTMLElement>();
  /** Sub-items are nested in this table: a drop names its parent. */
  private nested = false;
  /**
   * Open groups with no rows, measured from the grid's top at the start: Notion's slot runs from the
   * group's title row down, and its line sits at the top of the group's body.
   */
  private emptyGroups: Array<{ section: HTMLElement; key: string; top: number; bottom: number; line: number }> = [];
  private autoScroll: AutoScroll | null = null;
  private lastX = 0;
  private lastY = 0;

  constructor(options: TableRowDragOptions) {
    this.grid = options.grid;
    this.state = options.state;
    this.onDrop = options.onDrop;
    this.onPress = options.onPress;
    this.onCancel = options.onCancel;
    this.pageDrop = options.pageDrop;
    this.pageLine = new DatabaseDropLine(this.grid);
    this.pageCursor = new PageDropCursor(this.grid);
    this.grid.addEventListener('pointerdown', this.handleDown);
  }

  destroy(): void {
    this.grid.removeEventListener('pointerdown', this.handleDown);
    this.stop();
  }

  private readonly handleDown = (event: PointerEvent): void => {
    const handle = event.target instanceof Element ? event.target.closest('[data-blok-database-table-row-handle]') : null;
    const rowEl = handle?.closest<HTMLElement>('[data-blok-database-table-row]');

    if (rowEl === null || rowEl === undefined || event.button !== 0) {
      return;
    }
    // No mousedown follows, so core's text drag never starts. The handle press
    // moves no caret, and core would anchor on a caret left in another block.
    event.preventDefault();
    const rect = rowEl.getBoundingClientRect();

    this.press = { finger: event.pointerType === 'touch', rowEl, x: event.clientX, y: event.clientY, offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top };
    document.addEventListener('pointermove', this.handleMove);
    document.addEventListener('pointerup', this.handleUp);
    document.addEventListener('pointercancel', this.handleCancel);
    // Window capture runs before Blok's own keydown capture on document, so its Escape never enters navigation mode.
    window.addEventListener('keydown', this.handleKey, true);
  };

  private readonly handleMove = (event: PointerEvent): void => {
    const press = this.press;

    if (press === null) {
      return;
    }
    if (this.ghost === null) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) <= THRESHOLD) {
        return;
      }
      this.start(press.rowEl);
      // Notion selects the row when the drag starts, after it copied the row: a lone copy shows no check.
      this.onPress?.(press.rowEl.getAttribute('data-row-id') ?? '');
    }
    event.preventDefault();
    this.copies.forEach((copy) => {
      Object.assign(copy.el.style, { left: `${event.clientX - press.offsetX}px`, top: `${event.clientY - press.offsetY + copy.dy}px` });
    });
    this.lastX = event.clientX;
    this.lastY = event.clientY;
    this.track(event.clientX, event.clientY);
    if (this.pageSlot !== null && !this.pageRefuses) this.pageCursor.follow(event);
    this.autoScroll?.start(event.clientY);
  };

  private start(rowEl: HTMLElement): void {
    const top = rowEl.getBoundingClientRect().top;
    const selection = this.state.selection;
    const pressedId = rowEl.getAttribute('data-row-id') ?? '';
    const selected = selection?.kind === 'rows' && selection.rowIds.length > 1 && selection.rowIds.includes(pressedId)
      ? this.rowEls().filter((el) => selection.rowIds.includes(el.getAttribute('data-row-id') ?? ''))
      : [];

    // Notion carries every checked row, one copy each, spaced as they sat, with no badge.
    this.moving = selected.length > 1 ? selected : [rowEl];
    this.copies = this.moving.map((el) => {
      const rect = el.getBoundingClientRect();
      drawPictures(el);
      const ghost = el.cloneNode(true) as HTMLElement;

      ghost.removeAttribute('data-blok-database-table-row');
      ghost.removeAttribute('role');
      ghost.setAttribute('data-blok-database-table-row-ghost', '');
      ghost.setAttribute('aria-hidden', 'true');
      ghost.style.position = 'fixed';
      ghost.style.left = `${rect.left}px`;
      ghost.style.top = `${rect.top}px`;
      ghost.style.width = `${rect.width}px`;
      if (el === rowEl) {
        ghost.setAttribute('data-held', '');
      }
      copyGhostContext(el, el.closest('[data-blok-database-table-grid]'), ghost, { attributes: ['data-vertical-lines'] });
      mountGhost(el, ghost);
      el.setAttribute('data-dragging', '');

      return { el: ghost, dy: rect.top - top };
    });
    this.ghost = this.copies[this.moving.indexOf(rowEl)]?.el ?? null;

    this.line = this.createLine();
    this.emptyGroups = this.measureEmptyGroups();
    this.nested = this.grid.querySelector('[data-subitem-depth]') !== null;
    this.excluded = this.nested ? this.subtreesOf(this.moving) : new Set(this.moving);
    // Notion hides every row's + ⋮⋮ and checkbox while a row drags; the copies keep theirs.
    this.grid.setAttribute('data-row-dragging', '');
    this.state.busy = true;
    this.autoScroll = createDatabaseAutoScroll(this.grid, 'y', rowAutoScrollSpeed, () => this.track(this.lastX, this.lastY));
    // Several rows have no single page. A finger that slips off the table must not take the row out of it.
    this.pageSlotFinder = this.moving.length > 1 || this.press?.finger === true ? null : this.pageDrop?.measure() ?? null;
    this.pageRefuses = this.pageSlotFinder !== null && this.pageDrop?.refuses?.(pressedId) === true;
  }

  private measureEmptyGroups(): Array<{ section: HTMLElement; key: string; top: number; bottom: number; line: number }> {
    const gridTop = this.grid.getBoundingClientRect().top;
    const sections = [...this.grid.querySelectorAll<HTMLElement>('[data-blok-database-table-group]')];
    const headerTop = (section: HTMLElement | undefined): number | undefined =>
      section?.querySelector(':scope > [data-blok-database-table-group-header]')?.getBoundingClientRect().top;

    return sections
      .filter((section) => !section.hasAttribute('data-collapsed') && section.querySelector('[data-blok-database-table-row]') === null)
      .flatMap((section) => {
        const top = headerTop(section);
        const body = section.querySelector('[data-blok-database-table-add-row]') ?? section.querySelector('[data-blok-database-table-body]');
        // The next group's title row belongs to that group, so the empty group ends there.
        const next = headerTop(sections[sections.indexOf(section) + 1]);

        return top === undefined || body === null ? [] : [{
          section,
          key: section.getAttribute('data-group-key') ?? '',
          top: top - gridTop,
          bottom: next === undefined ? Infinity : next - gridTop,
          line: body.getBoundingClientRect().top - gridTop,
        }];
      });
  }

  private rowEls(): HTMLElement[] {
    return [...this.grid.querySelectorAll<HTMLElement>('[data-blok-database-table-row]')];
  }

  /** Off the database the page's own line shows instead of the table's. */
  private trackPage(clientX: number, clientY: number): boolean {
    const slot = this.pageSlotFinder?.(clientX, clientY) ?? null;

    this.pageSlot = slot;
    if (slot === null) {
      this.pageLine.hide();
      this.pageCursor.clear();

      return false;
    }
    this.target = null;
    this.lineSlot = null;
    this.line?.removeAttribute('data-visible');
    if (!this.pageRefuses) {
      this.pageLine.showHorizontal({ left: slot.left, centerY: slot.centerY, width: slot.width, slot: `page:${slot.afterId ?? ''}` });
    }

    return true;
  }

  private track(clientX: number, clientY: number): void {
    if (this.trackPage(clientX, clientY)) return;
    // Rows and "+ New sub-item" lines, in table order; the carried rows' own sub-items move with them.
    const slots = this.slotEls().filter((el) => !this.excluded.has(el));
    const slot = slots.find((el) => {
      const rect = el.getBoundingClientRect();

      return clientY < rect.top + rect.height / 2;
    }) ?? null;
    const index = slot === null ? slots.length : slots.indexOf(slot);
    const isRow = (el: HTMLElement): boolean => el.hasAttribute('data-blok-database-table-row');
    const before = slots.slice(index).find(isRow) ?? null;
    const after = slots.slice(0, index).reverse().find(isRow) ?? null;
    const gridRect = this.grid.getBoundingClientRect();
    const empty = this.emptyGroupAt(clientY - gridRect.top, before, after);
    const groupKey = empty?.key ?? (before ?? after)?.getAttribute('data-group-key') ?? '';
    const parentId = this.nested ? this.parentAt(slot) : undefined;

    this.target = empty === undefined
      ? { before, after, groupKey, ...(parentId !== undefined ? { parentId } : {}) }
      : { before: null, after: null, groupKey };

    this.crossfade(empty?.section ?? slot);
    const line = this.line;

    if (line === null) {
      return;
    }
    const slotTop = slot !== null ? slot.getBoundingClientRect().top : after?.getBoundingClientRect().bottom ?? gridRect.top;
    const edge = empty !== undefined ? gridRect.top + empty.line : slotTop;

    // notion-motion.md Round 9: the line's top sits on the boundary, not centred on it.
    line.style.top = `${edge - gridRect.top}px`;
    line.setAttribute('data-visible', '');
  }

  private slotEls(): HTMLElement[] {
    return [...this.grid.querySelectorAll<HTMLElement>('[data-blok-database-table-row], [data-blok-database-add-subitem]')];
  }

  /**
   * r14 db-table-subitem-row-drag: the slot's own parent. A "+ New sub-item" line names it; a row's
   * parent is the nearest row above it one level up; the end of the table is top level.
   */
  private parentAt(slot: HTMLElement | null): string | null {
    if (slot === null) return null;
    if (slot.hasAttribute('data-blok-database-add-subitem')) return slot.getAttribute('data-parent-id');
    const depth = Number(slot.getAttribute('data-subitem-depth') ?? 0);

    if (depth === 0) return null;
    const rows = this.rowEls();
    const above = rows.slice(0, rows.indexOf(slot)).reverse()
      .find((el) => Number(el.getAttribute('data-subitem-depth') ?? 0) === depth - 1);

    return above?.getAttribute('data-row-id') ?? null;
  }

  /** The carried rows and, below each, its sub-items and their "+ New sub-item" lines (a line sits one level in). */
  private subtreesOf(moving: HTMLElement[]): Set<HTMLElement> {
    const all = this.slotEls();
    const depthOf = (el: HTMLElement): number =>
      Number(el.getAttribute('data-subitem-depth') ?? (el.style.getPropertyValue('--blok-database-subitem-depth') || 0));
    const out = new Set<HTMLElement>(moving);

    moving.forEach((row) => {
      const depth = depthOf(row);
      const rest = all.slice(all.indexOf(row) + 1);
      const end = rest.findIndex((el) => depthOf(el) <= depth);

      (end === -1 ? rest : rest.slice(0, end)).forEach((el) => out.add(el));
    });

    return out;
  }

  /** The last empty group between the two rows whose title row the pointer has reached, above the next group's title row. */
  private emptyGroupAt(y: number, before: HTMLElement | null, after: HTMLElement | null): { section: HTMLElement; key: string; line: number } | undefined {
    return this.emptyGroups
      .filter(({ section, top, bottom }) => y >= top && y < bottom
        && (after === null || (after.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0)
        && (before === null || (before.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_PRECEDING) !== 0))
      .at(-1);
  }

  private createLine(): HTMLElement {
    const line = document.createElement('div');

    line.setAttribute('data-blok-database-table-drop-line', '');
    line.setAttribute('aria-hidden', 'true');
    this.grid.appendChild(line);

    return line;
  }

  /**
   * notion-live/motion-rowdrag.json 4536/4546: when the line changes slot the old one fades 1→0 where it was
   * and a new one fades 0→1 at the new slot.
   */
  private crossfade(slot: HTMLElement | null): void {
    const old = this.line;
    const changed = slot !== this.lineSlot;

    this.lineSlot = slot;
    if (old === null || !changed || !old.hasAttribute('data-visible') || prefersReducedMotion()) {
      return;
    }
    old.removeAttribute('data-visible');
    this.leaving.set(old, window.setTimeout(() => {
      old.remove();
      this.leaving.delete(old);
    }, DROP_LINE_FADE_MS));
    this.line = this.createLine();
  }

  private readonly handleUp = (): void => {
    const press = this.press;
    const target = this.target;
    const dragged = this.ghost !== null;
    const moving = this.moving;
    const { pageSlot, pageRefuses } = this;

    this.fadeLine();
    this.stop();
    if (!dragged && press !== null) {
      // A click selects the row before its menu opens.
      this.onPress?.(press.rowEl.getAttribute('data-row-id') ?? '');
    }
    if (!dragged || press === null || (target === null && pageSlot === null)) {
      return;
    }
    // A drag is not a click: the handle must not open its menu on release.
    // On the document: the drop redraws the table, so the click lands in new DOM.
    document.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => document.removeEventListener('click', swallow, { capture: true }), 0);

    const rowId = press.rowEl.getAttribute('data-row-id') ?? '';

    if (pageSlot !== null && pageRefuses) this.pageDrop?.onRefused?.(rowId);
    else if (pageSlot !== null) this.pageDrop?.onDrop(rowId, pageSlot);
    if (target === null) return;
    const rowIds = moving.length > 1 ? moving.map((el) => el.getAttribute('data-row-id') ?? '') : undefined;
    const beforeRowId = target.before?.getAttribute('data-row-id') ?? null;
    const afterRowId = target.after?.getAttribute('data-row-id') ?? null;

    if (beforeRowId === rowId || afterRowId === rowId) {
      return;
    }
    this.onDrop({
      rowId,
      ...(rowIds !== undefined ? { rowIds } : {}),
      beforeRowId: target.before?.getAttribute('data-group-key') === target.groupKey ? beforeRowId : null,
      afterRowId: target.after?.getAttribute('data-group-key') === target.groupKey ? afterRowId : null,
      groupKey: target.groupKey,
      fromGroupKey: press.rowEl.getAttribute('data-group-key') ?? '',
      ...(target.parentId !== undefined ? { parentId: target.parentId } : {}),
    });
  };

  private readonly handleCancel = (): void => {
    this.stop();
  };

  private readonly handleKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && this.ghost !== null) {
      event.preventDefault();
      event.stopPropagation();
      this.stop();
      this.onCancel?.();
    }
  };

  /**
   * notion-motion.md Round 40 §1: on a drop the line fades out where it was.
   * The drop redraws the grid, so a copy on the page does the fade.
   */
  private fadeLine(): void {
    const line = this.line;

    if (line === null || !line.hasAttribute('data-visible')) return;
    const box = line.getBoundingClientRect();
    const scroller = this.grid.closest('[data-blok-database-table-scroller]')?.getBoundingClientRect() ?? box;
    const left = Math.max(box.left, scroller.left);
    const copy = new DatabaseDropLine(this.grid, this.grid.closest('dialog') ?? undefined);

    copy.showHorizontal({ left, centerY: box.top + box.height / 2, width: Math.max(0, Math.min(box.right, scroller.right) - left) });
    // Resolve the new line's style first, or the fade has no start.
    void this.grid.getBoundingClientRect();
    copy.hide();
  }

  private stop(): void {
    document.removeEventListener('pointermove', this.handleMove);
    document.removeEventListener('pointerup', this.handleUp);
    document.removeEventListener('pointercancel', this.handleCancel);
    window.removeEventListener('keydown', this.handleKey, true);
    this.autoScroll?.destroy();
    this.autoScroll = null;
    this.press?.rowEl.removeAttribute('data-dragging');
    this.moving.forEach((el) => el.removeAttribute('data-dragging'));
    this.grid.removeAttribute('data-row-dragging');
    this.pageLine.hide();
    this.pageCursor.clear();
    this.pageSlotFinder = null;
    this.pageRefuses = false;
    this.pageSlot = null;
    this.copies.forEach(({ el }) => el.remove());
    this.moving = [];
    this.copies = [];
    this.emptyGroups = [];
    this.excluded = new Set();
    this.nested = false;
    this.line?.remove();
    this.leaving.forEach((timer, el) => {
      window.clearTimeout(timer);
      el.remove();
    });
    this.leaving.clear();
    this.lineSlot = null;
    if (this.ghost !== null) {
      this.state.busy = false;
    }
    this.ghost = null;
    this.line = null;
    this.press = null;
    this.target = null;
  }
}

const swallow = (event: Event): void => {
  event.stopPropagation();
  event.preventDefault();
};
