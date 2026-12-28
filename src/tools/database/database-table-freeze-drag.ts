import { hide as hideTooltip, onHover, offHover, showReadout } from '../../components/utils/tooltip';
import type { TableState } from './database-table-grid';

export interface FreezeDragOptions {
  grid: HTMLElement;
  state: TableState;
  /** Columns frozen now. */
  frozen: () => number;
  onCommit: (count: number) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

/** r6-notion-b item 16: the 8px grab area ends 3px inside the last frozen column's edge. */
const HANDLE_WIDTH = 8;
const HANDLE_INSET = 11;
/** The 1px snap line sits 8px left of the column's border, which is the box's last pixel (Notion: r9-audit-db). */
const SNAP_INSET = 9;
/** The gray line and the blue pill keep these offsets from the pointer while dragged. */
const LINE_SHIFT = 3;
const PILL_SHIFT = 4;
const PILL_HALF = 14;

const part = (name: string): HTMLElement => {
  const el = document.createElement('div');

  el.setAttribute(name, '');
  el.setAttribute('aria-hidden', 'true');

  return el;
};

const place = (el: HTMLElement, left: number, top: number, width: number, height: number): void => {
  Object.assign(el.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
};

/**
 * Moves a table's freeze by dragging its divider, as in Notion: a gray line follows
 * the pointer, a 1px blue line marks the column boundary it snaps to, and the
 * release freezes the columns up to there. Fixed in client coordinates.
 */
export class DatabaseTableFreezeDrag {
  private handle: HTMLElement | null = null;
  private drag: { target: number; line: HTMLElement; snap: HTMLElement | null } | null = null;

  /** The row the handle covers, with its top and bottom in the window. A scroll makes them stale. */
  private under: { row: HTMLElement; top: number; bottom: number } | null = null;

  /** Where the pointer was last, for a scroll that moves the rows under it. */
  private pointer: { clientX: number; clientY: number } | null = null;

  constructor(private readonly options: FreezeDragOptions) {
    options.grid.addEventListener('pointermove', this.handleHover);
  }

  destroy(): void {
    this.options.grid.removeEventListener('pointermove', this.handleHover);
    this.stop();
    this.removeHandle();
  }

  private headers(): HTMLElement[] {
    const header = this.options.grid.querySelector('[data-blok-database-table-header]');

    return [...header?.querySelectorAll<HTMLElement>('[data-blok-database-table-column-header][data-property-id]') ?? []];
  }

  private readonly handleHover = (event: PointerEvent): void => {
    if (this.drag !== null || this.options.state.busy) return;
    if (this.options.frozen() === 0) {
      this.removeHandle();

      return;
    }
    const edge = this.options.grid.querySelector('[data-blok-database-table-header] [data-blok-database-table-column-header][data-frozen-edge]');
    const header = this.options.grid.querySelector('[data-blok-database-table-header]')?.getBoundingClientRect();

    if (edge === null || header === undefined) {
      this.removeHandle();

      return;
    }
    const right = edge.getBoundingClientRect().right;
    const body = this.options.grid.getBoundingClientRect();
    const left = right - HANDLE_INSET;

    if (event.clientY < header.bottom || event.clientY > body.bottom || event.clientX < left || event.clientX > left + HANDLE_WIDTH) {
      return;
    }
    if (this.handle === null) {
      this.handle = part('data-blok-database-table-freeze-handle');
      this.handle.append(part('data-blok-database-table-freeze-line'), part('data-blok-database-table-freeze-pill'));
      this.handle.addEventListener('pointerdown', this.start);
      this.handle.addEventListener('pointermove', this.movePill);
      this.handle.addEventListener('pointerleave', () => {
        if (this.drag === null) this.removeHandle();
      });
      const pill = this.handle.querySelector<HTMLElement>('[data-blok-database-table-freeze-pill]');

      // By the pointer, not under the tall strip (Notion: 17px right of the pointer).
      onHover(this.handle, this.options.t('tools.database.tableFreezeDragHint'), { placement: 'right', gap: 13, ...(pill !== null ? { anchor: () => pill } : {}) });
      this.options.grid.appendChild(this.handle);
      // Capture: scroll does not bubble, and any ancestor can be the scroller.
      document.addEventListener('scroll', this.handleScroll, { capture: true, passive: true });
    }
    place(this.handle, left, header.bottom, HANDLE_WIDTH, body.bottom - header.bottom);
    this.movePill(event);
  };

  private readonly movePill = (event: PointerEvent): void => {
    const pill = this.handle?.querySelector<HTMLElement>('[data-blok-database-table-freeze-pill]');
    const top = this.handle?.getBoundingClientRect().top ?? 0;

    if (pill !== null && pill !== undefined) pill.style.top = `${event.clientY - PILL_HALF - top}px`;
    this.markUnder(event);
  };

  /** The handle takes the row's hover, and Notion's row keeps its Open pill. Looks again only past the row's edges. */
  private markUnder({ clientX, clientY }: PointerEvent): void {
    this.pointer = { clientX, clientY };
    if (this.under?.row.isConnected === true && clientY >= this.under.top && clientY < this.under.bottom) return;
    this.findUnder(clientX, clientY);
  }

  private readonly handleScroll = (): void => {
    if (this.pointer !== null) this.findUnder(this.pointer.clientX, this.pointer.clientY);
  };

  private findUnder(clientX: number, clientY: number): void {
    // jsdom has no elementsFromPoint.
    const hit = typeof document.elementsFromPoint === 'function' ? document.elementsFromPoint(clientX, clientY) : [];
    const row = hit.find((el): el is HTMLElement => el instanceof HTMLElement && el.hasAttribute('data-blok-database-table-row'));

    if (row !== this.under?.row) this.unmark();
    if (row === undefined) return;
    const { top, bottom } = row.getBoundingClientRect();

    if (row !== this.under?.row) row.setAttribute('data-under-freeze', '');
    this.under = { row, top, bottom };
  }

  private unmark(): void {
    this.under?.row.removeAttribute('data-under-freeze');
    this.under = null;
  }

  private removeHandle(): void {
    this.unmark();
    this.pointer = null;
    if (this.handle === null) return;
    document.removeEventListener('scroll', this.handleScroll, { capture: true });
    offHover(this.handle);
    this.handle.remove();
    this.handle = null;
  }

  private readonly start = (event: PointerEvent): void => {
    if (event.button !== 0 || this.handle === null) return;
    event.preventDefault();
    event.stopPropagation();
    // The handle rides the pointer, so its hover hint would come back over the readout.
    offHover(this.handle);
    hideTooltip();
    const line = part('data-blok-database-table-freeze-drag-line');

    this.options.grid.appendChild(line);
    this.drag = { target: this.options.frozen(), line, snap: null };
    this.options.state.busy = true;
    this.options.grid.setAttribute('data-freezing', '');
    document.addEventListener('pointermove', this.move);
    document.addEventListener('pointerup', this.end);
    document.addEventListener('pointercancel', this.cancel);
    document.addEventListener('keydown', this.handleKey);
    this.move(event);
  };

  private readonly move = (event: PointerEvent): void => {
    const drag = this.drag;

    if (drag === null) return;
    const x = event.clientX;
    const grid = this.options.grid.getBoundingClientRect();
    const boxes = this.headers().map((el) => el.getBoundingClientRect());
    // Notion's target changes at each column's middle.
    const target = boxes.filter((b) => b.left + b.width / 2 < x).length;

    place(drag.line, x - LINE_SHIFT, grid.top, 2, grid.height);
    const pill = this.handle?.querySelector<HTMLElement>('[data-blok-database-table-freeze-pill]');

    if (pill !== null && pill !== undefined && this.handle !== null) {
      this.handle.style.left = `${x - PILL_SHIFT}px`;
      pill.style.top = `${event.clientY - PILL_HALF - (this.handle.getBoundingClientRect().top)}px`;
    }
    drag.target = target;
    if (target === 0) {
      drag.snap?.remove();
      drag.snap = null;
    } else {
      drag.snap ??= this.options.grid.appendChild(part('data-blok-database-table-freeze-snap'));
      place(drag.snap, boxes[target - 1].right - SNAP_INSET, grid.top, 1, grid.height);
    }
    this.markUnder(event);
    const anchor = pill ?? drag.line;
    const text = target === this.options.frozen()
      ? this.options.t('tools.database.tableFreezeDragHint')
      : this.options.t('tools.database.tableFreezeColumns', { count: target });

    showReadout(anchor, text, { placement: 'right', gap: 13 });
  };

  private readonly end = (): void => {
    const target = this.drag?.target;

    this.stop();
    this.removeHandle();
    if (target !== undefined && target !== this.options.frozen()) this.options.onCommit(target);
  };

  private readonly cancel = (): void => {
    this.stop();
    this.removeHandle();
  };

  private readonly handleKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    this.cancel();
  };

  private stop(): void {
    if (this.drag === null) return;
    this.drag.line.remove();
    this.drag.snap?.remove();
    this.drag = null;
    this.options.state.busy = false;
    this.options.grid.removeAttribute('data-freezing');
    hideTooltip();
    document.removeEventListener('pointermove', this.move);
    document.removeEventListener('pointerup', this.end);
    document.removeEventListener('pointercancel', this.cancel);
    document.removeEventListener('keydown', this.handleKey);
  }
}
