import type { AutoScroll } from '../../components/modules/drag/utils/AutoScroll';
import { copyGhostContext, mountGhost } from './copy-ghost-radius';
import { createDatabaseAutoScroll, rowAutoScrollSpeed } from './database-auto-scroll';
import { prefersReducedMotion } from '../../components/utils/reduced-motion';
import { DatabaseDropLine, DROP_LINE_FADE_MS } from './database-drop-line';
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
}

export interface TableRowDragOptions {
  grid: HTMLElement;
  state: TableState;
  /** A press on ⋮⋮, before any move. */
  onPress?: (rowId: string) => void;
  onDrop: (result: TableRowDropResult) => void;
  /** Escape during a drag: Notion also drops the row selection. */
  onCancel?: () => void;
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
  private press: { rowEl: HTMLElement; x: number; y: number; offsetX: number; offsetY: number } | null = null;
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
  private target: { before: HTMLElement | null; after: HTMLElement | null; groupKey: string } | null = null;
  private targetHeader: HTMLElement | null = null;
  private autoScroll: AutoScroll | null = null;
  private lastY = 0;

  constructor(options: TableRowDragOptions) {
    this.grid = options.grid;
    this.state = options.state;
    this.onDrop = options.onDrop;
    this.onPress = options.onPress;
    this.onCancel = options.onCancel;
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

    this.press = { rowEl, x: event.clientX, y: event.clientY, offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top };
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
    this.lastY = event.clientY;
    this.track(event.clientY);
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
    // Notion hides every row's + ⋮⋮ and checkbox while a row drags; the copies keep theirs.
    this.grid.setAttribute('data-row-dragging', '');
    this.state.busy = true;
    this.autoScroll = createDatabaseAutoScroll(this.grid, 'y', rowAutoScrollSpeed, () => this.track(this.lastY));
  }

  private rowEls(): HTMLElement[] {
    return [...this.grid.querySelectorAll<HTMLElement>('[data-blok-database-table-row]')];
  }

  private track(clientY: number): void {
    const rows = this.rowEls().filter((el) => !this.moving.includes(el));
    const before = rows.find((el) => {
      const rect = el.getBoundingClientRect();

      return clientY < rect.top + rect.height / 2;
    }) ?? null;
    const index = before === null ? rows.length : rows.indexOf(before);
    const after = index > 0 ? rows[index - 1] : null;
    const groupKey = (before ?? after)?.getAttribute('data-group-key') ?? '';

    this.target = { before, after, groupKey };
    this.markTargetGroup(groupKey);

    this.crossfade(before);
    const line = this.line;

    if (line === null) {
      return;
    }
    const gridRect = this.grid.getBoundingClientRect();
    const edge = before !== null ? before.getBoundingClientRect().top : after?.getBoundingClientRect().bottom ?? gridRect.top;

    // notion-motion.md Round 9: the line's top sits on the boundary, not centred on it.
    line.style.top = `${edge - gridRect.top}px`;
    line.setAttribute('data-visible', '');
  }

  /** Notion shows the ⋯ and + of the group a row would land in. Written only when the group changes. */
  private markTargetGroup(groupKey: string | null): void {
    const header = groupKey === null || groupKey === ''
      ? null
      : [...this.grid.querySelectorAll<HTMLElement>('[data-blok-database-table-group][data-group-key]')]
        .find((section) => section.getAttribute('data-group-key') === groupKey)
        ?.querySelector<HTMLElement>(':scope > [data-blok-database-table-group-header]') ?? null;

    if (header === this.targetHeader) {
      return;
    }
    this.targetHeader?.removeAttribute('data-drop-target');
    header?.setAttribute('data-drop-target', '');
    this.targetHeader = header;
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

    this.fadeLine();
    this.stop();
    if (!dragged && press !== null) {
      // A click selects the row before its menu opens.
      this.onPress?.(press.rowEl.getAttribute('data-row-id') ?? '');
    }
    if (!dragged || press === null || target === null) {
      return;
    }
    // A drag is not a click: the handle must not open its menu on release.
    // On the document: the drop redraws the table, so the click lands in new DOM.
    document.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => document.removeEventListener('click', swallow, { capture: true }), 0);

    const rowId = press.rowEl.getAttribute('data-row-id') ?? '';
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
    this.markTargetGroup(null);
    this.copies.forEach(({ el }) => el.remove());
    this.moving = [];
    this.copies = [];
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
