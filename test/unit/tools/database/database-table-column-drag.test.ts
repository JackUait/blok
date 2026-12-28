import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DatabaseTableColumnDrag } from '../../../../src/tools/database/database-table-column-drag';
import { createTableState } from '../../../../src/tools/database/database-table-view';

/**
 * Notion's column reorder (research/live-db-views-1.md, db-table-column-reorder):
 * the header moves only sideways and stays inside the header row; the swap is
 * driven by where the header is, at a full neighbour width, not by the pointer.
 */

const box = (el: HTMLElement, left: number, top: number, width: number, height: number): HTMLElement => {
  Object.defineProperty(el, 'getBoundingClientRect', {
    value: () => ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top, toJSON: () => ({}) }),
    configurable: true,
  });

  return el;
};

/** Three 200-wide headers at x 0, 200, 400. */
const headerRow = (): HTMLElement => {
  const grid = document.createElement('div');

  ['a', 'b', 'c'].forEach((id, i) => {
    const el = document.createElement('div');

    el.setAttribute('data-blok-database-table-column-header', '');
    el.setAttribute('data-property-id', id);
    el.innerHTML = '<span>name</span>';
    grid.appendChild(box(el, i * 200, 100, 200, 36));
  });
  document.body.appendChild(grid);

  return grid;
};

const pointer = (type: string, x: number, y: number, target: EventTarget = document): void => {
  target.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true }));
};

const ghost = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-blok-database-table-column-ghost]');

describe('DatabaseTableColumnDrag, Notion model', () => {
  let grid: HTMLElement;
  let onDrop: ReturnType<typeof vi.fn<(propertyId: string, beforeId: string | null) => void>>;
  let drag: DatabaseTableColumnDrag;

  beforeEach(() => {
    vi.clearAllMocks();
    grid = headerRow();
    onDrop = vi.fn<(propertyId: string, beforeId: string | null) => void>();
    drag = new DatabaseTableColumnDrag({ grid, state: createTableState(), onDrop });
  });

  afterEach(() => {
    drag.destroy();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('does not swap before the header has travelled a full neighbour width', () => {
    pointer('pointerdown', 50, 118, grid.children[0]);
    pointer('pointermove', 225, 118);
    pointer('pointerup', 225, 118);

    expect(onDrop).not.toHaveBeenCalled();
  });

  it('swaps once the header has travelled the neighbour\'s full width', () => {
    pointer('pointerdown', 50, 118, grid.children[0]);
    pointer('pointermove', 250, 118);
    pointer('pointerup', 250, 118);

    expect(onDrop).toHaveBeenCalledWith('a', 'c');
  });

  // r19 db-table-column-reorder: Notion shows no block + and grip while a header slides.
  it('gives the sliding copy its own controls, so the block gutter goes', () => {
    pointer('pointerdown', 250, 118, grid.children[1]);
    pointer('pointermove', 450, 118);

    expect(ghost()?.hasAttribute('data-blok-own-controls')).toBe(true);
    expect(ghost()?.hasAttribute('data-held')).toBe(false);
  });

  it('keeps the header inside the header row, however far the pointer goes', () => {
    pointer('pointerdown', 50, 118, grid.children[0]);
    pointer('pointermove', 2000, 118);
    expect(ghost()?.style.left).toBe('400px');
    pointer('pointermove', -900, 118);
    expect(ghost()?.style.left).toBe('0px');
  });

  it('moves only sideways', () => {
    pointer('pointerdown', 50, 118, grid.children[0]);
    pointer('pointermove', 150, 118);
    const top = ghost()?.style.top;

    pointer('pointermove', 150, 400);
    expect(ghost()?.style.top).toBe(top);
    expect(top).toBe('100px');
  });

  it('moves left past a full neighbour width too', () => {
    pointer('pointerdown', 450, 118, grid.children[2]);
    pointer('pointermove', 260, 118);
    pointer('pointerup', 260, 118);
    expect(onDrop).not.toHaveBeenCalled();

    pointer('pointerdown', 450, 118, grid.children[2]);
    pointer('pointermove', 250, 118);
    pointer('pointerup', 250, 118);
    expect(onDrop).toHaveBeenCalledWith('c', 'b');
  });
});

/**
 * r14 db-table-column-reorder-frozen: with frozen columns Notion stops sliding headers. The header
 * under the pointer takes a 4px inset edge on the side the column lands: its start when it is before
 * the dragged column, its end when after. Over the dragged column's own slot there is no edge.
 */
describe('DatabaseTableColumnDrag with frozen columns', () => {
  let grid: HTMLElement;
  let onDrop: ReturnType<typeof vi.fn<(propertyId: string, beforeId: string | null) => void>>;
  let drag: DatabaseTableColumnDrag;
  const edgeOf = (id: string): string | null =>
    grid.querySelector(`[data-property-id="${id}"]`)?.getAttribute('data-drop-edge') ?? null;

  beforeEach(() => {
    vi.clearAllMocks();
    grid = headerRow();
    onDrop = vi.fn<(propertyId: string, beforeId: string | null) => void>();
    drag = new DatabaseTableColumnDrag({ grid, state: createTableState(), onDrop, frozen: () => 1 });
  });

  afterEach(() => {
    drag.destroy();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('slides no header and keeps the dragged header in place', () => {
    pointer('pointerdown', 250, 118, grid.children[1]);
    pointer('pointermove', 450, 118);

    expect([...grid.children].map((el) => (el as HTMLElement).style.transform)).toEqual(['', '', '']);
    expect(grid.children[1].hasAttribute('data-dragging')).toBe(false);
    expect(grid.children[1].hasAttribute('data-drag-held')).toBe(true);
  });

  it('marks the end of a header after the dragged one, anywhere on it, and drops after it', () => {
    pointer('pointerdown', 250, 118, grid.children[1]);
    pointer('pointermove', 410, 118);

    expect(edgeOf('c')).toBe('end');
    pointer('pointerup', 410, 118);
    expect(onDrop).toHaveBeenCalledWith('b', null);
  });

  it('marks the start of a header before the dragged one and drops before it', () => {
    pointer('pointerdown', 250, 118, grid.children[1]);
    pointer('pointermove', 190, 118);

    expect(edgeOf('a')).toBe('start');
    pointer('pointerup', 190, 118);
    expect(onDrop).toHaveBeenCalledWith('b', 'a');
  });

  it('marks the copy as held, so CSS draws it faint', () => {
    pointer('pointerdown', 250, 118, grid.children[1]);
    pointer('pointermove', 450, 118);

    expect(ghost()?.hasAttribute('data-held')).toBe(true);
    // Notion keeps the block's + and grip here, unlike in the sliding mode.
    expect(ghost()?.hasAttribute('data-blok-own-controls')).toBe(false);
  });

  it('shows no edge over the dragged column\'s own slot, and a drop there moves nothing', () => {
    pointer('pointerdown', 250, 118, grid.children[1]);
    pointer('pointermove', 450, 118);
    pointer('pointermove', 300, 118);

    expect(['a', 'b', 'c'].map(edgeOf)).toEqual([null, null, null]);
    pointer('pointerup', 300, 118);
    expect(onDrop).not.toHaveBeenCalled();
  });
});
