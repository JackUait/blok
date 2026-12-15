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
