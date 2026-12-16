import { copyGhostContext, mountGhost } from './copy-ghost-radius';
import { disarm, swallowClickAfterCancel, swallowReleaseClick } from './drag-click-guard';
import type { TableState } from './database-table-grid';

/** Notion's column reorder starts at 6px. */
const THRESHOLD = 6;

const preventDefault = (event: Event): void => event.preventDefault();

export interface TableColumnDragOptions {
  grid: HTMLElement;
  state: TableState;
  /** `beforeId` is the column now after the moved one, or null for the end. */
  onDrop: (propertyId: string, beforeId: string | null) => void;
}

/**
 * Column reorder by dragging a header left or right, Notion's model
 * (notion-motion.md "Column header drag", research/live-db-views-1.md): a
 * pressed-fill copy of the header moves only sideways and stays inside the
 * header row. Its slot stays empty, and a neighbour slides aside once the
 * copy has travelled that neighbour's full width. Body cells stay put until
 * the drop. A press that never moves stays a click, which opens the header menu.
 */
export class DatabaseTableColumnDrag {
  private readonly grid: HTMLElement;
  private readonly state: TableState;
  private readonly onDrop: (propertyId: string, beforeId: string | null) => void;
  private press: { header: HTMLElement; x: number; y: number; offsetX: number } | null = null;
  private ghost: HTMLElement | null = null;
  /** Header boxes at the start: the slid headers' live boxes would move the target under the pointer. */
  private slots: Array<{ el: HTMLElement; rect: DOMRect }> = [];
  private beforeId: string | null | undefined = undefined;

  constructor(options: TableColumnDragOptions) {
    this.grid = options.grid;
    this.state = options.state;
    this.onDrop = options.onDrop;
    this.grid.addEventListener('pointerdown', this.handleDown);
  }

  destroy(): void {
    this.grid.removeEventListener('pointerdown', this.handleDown);
    this.stop();
    disarm();
  }

  /** The pressed header's own row: a grouped table repeats the header row per group. */
  private headers(): HTMLElement[] {
    const row = this.press?.header.parentElement ?? this.grid;

    return [...row.querySelectorAll<HTMLElement>(':scope > [data-blok-database-table-column-header]')];
  }

  private readonly handleDown = (event: PointerEvent): void => {
    const target = event.target instanceof Element ? event.target : null;
    const header = target?.closest<HTMLElement>('[data-blok-database-table-column-header]');

    if (header === null || header === undefined || target?.closest('[data-blok-database-table-resize]') !== null || event.button !== 0) {
      return;
    }
    this.press = { header, x: event.clientX, y: event.clientY, offsetX: event.clientX - header.getBoundingClientRect().left };
    document.addEventListener('pointermove', this.handleMove);
    document.addEventListener('pointerup', this.handleUp);
    document.addEventListener('pointercancel', this.handleCancel);
  };

  private readonly handleMove = (event: PointerEvent): void => {
    const press = this.press;

    if (press === null) {
      return;
    }
    if (this.ghost === null) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < THRESHOLD) {
        return;
      }
      this.start(press.header);
    }
    event.preventDefault();
    this.track(this.place(event.clientX - press.offsetX));
  };

  /** Puts the copy at `left`, kept inside the header row, and returns where it went. */
  private place(left: number): number {
    const source = this.slots.find((slot) => slot.el === this.press?.header);
    const first = this.slots[0]?.rect;
    const last = this.slots.at(-1)?.rect;

    if (source === undefined || first === undefined || last === undefined) {
      return left;
    }
    const start = Math.min(first.left, last.left);
    const end = Math.max(first.right, last.right) - source.rect.width;
    const clamped = Math.min(Math.max(left, start), end);

    if (this.ghost !== null) {
      this.ghost.style.left = `${clamped}px`;
    }

    return clamped;
  }

  private start(header: HTMLElement): void {
    const rect = header.getBoundingClientRect();
    const ghost = header.cloneNode(true) as HTMLElement;

    ghost.removeAttribute('data-blok-database-table-column-header');
    ghost.removeAttribute('role');
    ghost.setAttribute('data-blok-database-table-column-ghost', '');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.position = 'fixed';
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    ghost.style.width = `${rect.width}px`;
    ghost.style.height = `${rect.height}px`;
    copyGhostContext(header, this.grid, ghost, { attributes: ['data-vertical-lines'] });
    mountGhost(header, ghost);
    this.ghost = ghost;
    this.slots = this.headers().map((el) => ({ el, rect: el.getBoundingClientRect() }));
    // Window capture runs before Blok's own keydown capture on document, so its Escape never enters navigation mode.
    window.addEventListener('keydown', this.handleKey, true);
    // The copy takes the pointer, so the press's text selection would run on into it and the page below.
    document.addEventListener('selectstart', preventDefault);
    window.getSelection()?.removeAllRanges();
    header.setAttribute('data-dragging', '');
    this.grid.setAttribute('data-column-dragging', '');
    this.state.busy = true;
  }

  /** `left` is the copy's left edge. A neighbour swaps once the copy has travelled its whole width. */
  private track(left: number): void {
    const source = this.press?.header;
    const sourceIndex = this.slots.findIndex((slot) => slot.el === source);
    const others = this.slots.filter((slot) => slot.el !== source);
    const rtl = getComputedStyle(this.grid).direction === 'rtl';
    const width = this.slots[sourceIndex]?.rect.width ?? 0;
    const origin = this.slots[sourceIndex]?.rect.left ?? left;
    // Travel toward the end of the row; in RTL the end is on the left.
    const travel = (left - origin) * (rtl ? -1 : 1);
    // How many neighbours on one side the copy has fully travelled past.
    const passed = (step: number): number => {
      const side = step > 0 ? this.slots.slice(sourceIndex + 1) : this.slots.slice(0, sourceIndex).reverse();
      const widths = side.map((slot) => slot.rect.width);
      const reached = widths.findIndex((_, i) => widths.slice(0, i + 1).reduce((sum, w) => sum + w, 0) > Math.abs(travel));

      return reached === -1 ? widths.length : reached;
    };
    const target = travel >= 0 ? sourceIndex + passed(1) : sourceIndex - passed(-1);

    this.beforeId = others[target]?.el.getAttribute('data-property-id') ?? null;
    others.forEach(({ el }, index) => {
      // A header before the source moves one slot toward the end when the target is at or before it; one after moves back when the target is past it.
      const shift = (index < sourceIndex && index >= target ? 1 : 0) - (index >= sourceIndex && index < target ? 1 : 0);

      el.style.setProperty('transform', shift === 0 ? '' : `translateX(${shift * width * (rtl ? -1 : 1)}px)`);
    });
  }

  private readonly handleUp = (): void => {
    const press = this.press;
    const dragged = this.ghost !== null;
    const beforeId = this.beforeId;

    this.stop();
    if (!dragged || press === null || beforeId === undefined) {
      return;
    }
    // A drag is not a click: the header must not open its menu on release.
    // On the document: the drop redraws the table, so the click lands in new DOM.
    swallowReleaseClick();

    const propertyId = press.header.getAttribute('data-property-id') ?? '';
    const headers = [...press.header.parentElement?.querySelectorAll<HTMLElement>(':scope > [data-blok-database-table-column-header]') ?? []];
    const next = headers[headers.indexOf(press.header) + 1]?.getAttribute('data-property-id') ?? null;

    if (beforeId !== propertyId && beforeId !== next) {
      this.onDrop(propertyId, beforeId);
    }
  };

  private readonly handleCancel = (): void => {
    this.stop();
  };

  /** notion-motion.md Round 27 §3 "Column drag": Escape cancels; the release after it moves nothing and opens no menu. */
  private readonly handleKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.stop();
    swallowClickAfterCancel();
  };

  private stop(): void {
    document.removeEventListener('pointermove', this.handleMove);
    document.removeEventListener('pointerup', this.handleUp);
    document.removeEventListener('pointercancel', this.handleCancel);
    window.removeEventListener('keydown', this.handleKey, true);
    document.removeEventListener('selectstart', preventDefault);
    this.ghost?.remove();
    // The slide transition goes first, so the headers jump back instead of sliding.
    this.grid.removeAttribute('data-column-dragging');
    this.slots.forEach(({ el }) => el.style.removeProperty('transform'));
    this.press?.header.removeAttribute('data-dragging');
    if (this.ghost !== null) {
      this.state.busy = false;
    }
    this.ghost = null;
    this.slots = [];
    this.press = null;
    this.beforeId = undefined;
  }
}
