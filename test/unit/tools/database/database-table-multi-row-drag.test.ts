import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DatabaseTableRowDrag } from '../../../../src/tools/database/database-table-row-drag';
import { createTableState } from '../../../../src/tools/database/database-table-view';

/**
 * Notion drags every checked row together (research/live-db-views-1.md,
 * db-table-multi-row-drag): one 0.4 copy per row, spaced as the rows sat, no
 * badge, and all of them land in the slot, in their table order.
 */

const box = (el: HTMLElement, top: number): HTMLElement => {
  Object.defineProperty(el, 'getBoundingClientRect', {
    value: () => ({ left: 0, top, right: 600, bottom: top + 37, width: 600, height: 37, x: 0, y: top, toJSON: () => ({}) }),
    configurable: true,
  });

  return el;
};

/** Rows a..e, 37 tall, each with a handle. */
const table = (): HTMLElement => {
  const grid = document.createElement('div');

  ['a', 'b', 'c', 'd', 'e'].forEach((id, i) => {
    const row = box(document.createElement('div'), i * 37);
    const handle = document.createElement('div');

    row.setAttribute('data-blok-database-table-row', '');
    row.setAttribute('data-row-id', id);
    row.setAttribute('data-group-key', '');
    handle.setAttribute('data-blok-database-table-row-handle', '');
    row.appendChild(handle);
    grid.appendChild(row);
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

describe('table row drag with several rows selected', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('moves every selected row, in table order, into the slot', () => {
    const grid = table();
    const state = createTableState();
    const onDrop = vi.fn();

    state.selection = { kind: 'rows', rowIds: ['b', 'a'] };
    const drag = new DatabaseTableRowDrag({ grid, state, onDrop });

    // Press b, drop between d and e (e's top half).
    pointer('pointerdown', 50, handleOf(grid, 'b'));
    pointer('pointermove', 100);
    pointer('pointermove', 152);
    pointer('pointerup', 152);

    expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ rowId: 'b', rowIds: ['a', 'b'], afterRowId: 'd', beforeRowId: 'e' }));
    drag.destroy();
  });

  it('draws one copy per selected row, spaced as the rows sat', () => {
    const grid = table();
    const state = createTableState();

    state.selection = { kind: 'rows', rowIds: ['a', 'c'] };
    const drag = new DatabaseTableRowDrag({ grid, state, onDrop: vi.fn() });

    pointer('pointerdown', 10, handleOf(grid, 'a'));
    pointer('pointermove', 60);
    const ghosts = [...document.querySelectorAll<HTMLElement>('[data-blok-database-table-row-ghost]')];

    expect(ghosts).toHaveLength(2);
    expect(ghosts.map((g) => parseFloat(g.style.top))).toEqual([50, 124]);
    drag.destroy();
  });

  // Notion shows OPEN only on the copy of the pressed row.
  it('marks only the pressed row copy as held', () => {
    const grid = table();
    const state = createTableState();

    state.selection = { kind: 'rows', rowIds: ['a', 'c'] };
    const drag = new DatabaseTableRowDrag({ grid, state, onDrop: vi.fn() });

    pointer('pointerdown', 84, handleOf(grid, 'c'));
    pointer('pointermove', 130);
    const ghosts = [...document.querySelectorAll<HTMLElement>('[data-blok-database-table-row-ghost]')];

    expect(ghosts.map((g) => [g.getAttribute('data-row-id'), g.hasAttribute('data-held')])).toEqual([['a', false], ['c', true]]);
    drag.destroy();
  });

  it('moves only the pressed row when it is not in the selection', () => {
    const grid = table();
    const state = createTableState();
    const onDrop = vi.fn();

    state.selection = { kind: 'rows', rowIds: ['a', 'c'] };
    const drag = new DatabaseTableRowDrag({ grid, state, onDrop });

    pointer('pointerdown', 120, handleOf(grid, 'd'));
    pointer('pointermove', 130);
    pointer('pointermove', 165);
    pointer('pointerup', 165);

    expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ rowId: 'd' }));
    expect(onDrop.mock.calls[0][0].rowIds).toBeUndefined();
    drag.destroy();
  });
});
