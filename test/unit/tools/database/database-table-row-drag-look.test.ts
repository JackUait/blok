import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DatabaseTableRowDrag } from '../../../../src/tools/database/database-table-row-drag';
import { createTableState } from '../../../../src/tools/database/database-table-view';

/**
 * research/verify/db1.json, db-table-row-reorder and db-table-row-between-groups:
 * mid-drag Notion shows no row gutter, copies the row before it selects it, and shows
 * the target group's ⋯/+ beside its name.
 */

const box = (el: HTMLElement, top: number): HTMLElement => {
  Object.defineProperty(el, 'getBoundingClientRect', {
    value: () => ({ left: 0, top, right: 600, bottom: top + 37, width: 600, height: 37, x: 0, y: top, toJSON: () => ({}) }),
    configurable: true,
  });

  return el;
};

/** Two groups: g1 holds a and b, g2 holds c and d. Rows are 37 tall. */
const table = (): HTMLElement => {
  const grid = document.createElement('div');

  [['g1', ['a', 'b']], ['g2', ['c', 'd']]].forEach(([key, ids], g) => {
    const section = document.createElement('div');
    const header = document.createElement('div');

    section.setAttribute('data-blok-database-table-group', '');
    section.setAttribute('data-group-key', key as string);
    header.setAttribute('data-blok-database-table-group-header', '');
    section.appendChild(header);
    (ids as string[]).forEach((id, i) => {
      const row = box(document.createElement('div'), (g * 2 + i) * 37);
      const handle = document.createElement('div');

      row.setAttribute('data-blok-database-table-row', '');
      row.setAttribute('data-row-id', id);
      row.setAttribute('data-group-key', key as string);
      handle.setAttribute('data-blok-database-table-row-handle', '');
      row.appendChild(handle);
      section.appendChild(row);
    });
    grid.appendChild(section);
  });
  document.body.appendChild(grid);

  return grid;
};

const pointer = (type: string, y: number, target: EventTarget = document): void => {
  target.dispatchEvent(new PointerEvent(type, { clientX: 5, clientY: y, button: 0, bubbles: true }));
};

const handleOf = (grid: HTMLElement, id: string): Element => {
  const handle = grid.querySelector(`[data-row-id="${id}"] [data-blok-database-table-row-handle]`);

  if (handle === null) throw new Error(`no handle for ${id}`);

  return handle;
};

const header = (grid: HTMLElement, key: string): Element | null => grid.querySelector(`[data-group-key="${key}"] > [data-blok-database-table-group-header]`);

describe('table row drag look', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('marks the grid while a row drags, so no row shows its gutter, and clears it after', () => {
    const grid = table();
    const drag = new DatabaseTableRowDrag({ grid, state: createTableState(), onDrop: vi.fn() });

    pointer('pointerdown', 10, handleOf(grid, 'a'));
    pointer('pointermove', 60);
    expect(grid.hasAttribute('data-row-dragging')).toBe(true);
    pointer('pointerup', 60);
    expect(grid.hasAttribute('data-row-dragging')).toBe(false);
    drag.destroy();
  });

  it('copies the row as it was before the drag selected it', () => {
    const grid = table();
    const onPress = vi.fn((id: string) => grid.querySelector(`[data-row-id="${id}"]`)?.setAttribute('aria-selected', 'true'));
    const drag = new DatabaseTableRowDrag({ grid, state: createTableState(), onDrop: vi.fn(), onPress });

    pointer('pointerdown', 10, handleOf(grid, 'a'));
    pointer('pointermove', 60);
    expect(onPress).toHaveBeenCalledWith('a');
    expect(document.querySelector('[data-blok-database-table-row-ghost]')?.hasAttribute('aria-selected')).toBe(false);
    pointer('pointerup', 60);
    drag.destroy();
  });

  it('shows the target group header controls while a row is over that group', () => {
    const grid = table();
    const drag = new DatabaseTableRowDrag({ grid, state: createTableState(), onDrop: vi.fn() });

    pointer('pointerdown', 10, handleOf(grid, 'a'));
    pointer('pointermove', 30);
    // Over c's top half: the slot is in g2.
    pointer('pointermove', 80);
    expect(header(grid, 'g2')?.hasAttribute('data-drop-target')).toBe(true);
    expect(header(grid, 'g1')?.hasAttribute('data-drop-target')).toBe(false);
    pointer('pointerup', 80);
    expect(grid.querySelector('[data-drop-target]')).toBeNull();
    drag.destroy();
  });
});
