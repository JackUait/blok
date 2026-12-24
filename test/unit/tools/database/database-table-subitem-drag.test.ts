import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DatabaseTableRowDrag, type TableRowDropResult } from '../../../../src/tools/database/database-table-row-drag';
import { createTableState } from '../../../../src/tools/database/database-table-view';

/**
 * r14 db-table-subitem-row-drag (Notion, Sub-items nested in toggle): the line at the top of an open
 * parent's child area makes the row a sub-item of that parent; a slot whose row below is top level
 * makes it top level. A row never lands inside its own sub-items.
 */

const box = (el: HTMLElement, top: number, height = 37): HTMLElement => {
  Object.defineProperty(el, 'getBoundingClientRect', {
    value: () => DOMRect.fromRect({ x: 0, y: top, width: 600, height }),
    configurable: true,
  });

  return el;
};

const pointer = (type: string, y: number, target: EventTarget = document): void => {
  target.dispatchEvent(new PointerEvent(type, { clientX: 5, clientY: y, button: 0, bubbles: true }));
};

/** p (0) with child c1 (37) and its "+ New sub-item" line (74); q (107) open and empty, line at 144; r (177). */
const table = (): HTMLElement => {
  const grid = box(document.createElement('div'), 0, 400);
  const row = (id: string, depth: number, top: number): void => {
    const el = box(document.createElement('div'), top);
    const handle = document.createElement('div');

    el.setAttribute('data-blok-database-table-row', '');
    el.setAttribute('data-row-id', id);
    el.setAttribute('data-group-key', '');
    el.setAttribute('data-subitem-depth', String(depth));
    handle.setAttribute('data-blok-database-table-row-handle', '');
    el.appendChild(handle);
    grid.appendChild(el);
  };
  const add = (parentId: string, top: number, depth = 1): void => {
    const el = box(document.createElement('div'), top, 33);

    el.style.setProperty('--blok-database-subitem-depth', String(depth));
    el.setAttribute('data-blok-database-add-subitem', '');
    el.setAttribute('data-parent-id', parentId);
    grid.appendChild(el);
  };

  row('p', 0, 0);
  row('c1', 1, 37);
  add('p', 74);
  row('q', 0, 107);
  add('q', 144);
  row('r', 0, 177);
  document.body.appendChild(grid);

  return grid;
};

describe('table row drag with sub-items', () => {
  let grid: HTMLElement;
  let onDrop: ReturnType<typeof vi.fn<(result: TableRowDropResult) => void>>;
  let drag: DatabaseTableRowDrag;

  beforeEach(() => {
    vi.clearAllMocks();
    grid = table();
    onDrop = vi.fn<(result: TableRowDropResult) => void>();
    drag = new DatabaseTableRowDrag({ grid, state: createTableState(), onDrop });
  });

  afterEach(() => {
    drag.destroy();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  const dragTo = (id: string, from: number, to: number): void => {
    const handle = grid.querySelector(`[data-row-id="${id}"] [data-blok-database-table-row-handle]`);

    if (handle === null) throw new Error(`no handle ${id}`);
    pointer('pointerdown', from, handle);
    pointer('pointermove', from + 20);
    pointer('pointermove', to);
    pointer('pointerup', to);
  };

  it('makes the row a sub-item of an open parent when dropped at the top of its child area', () => {
    dragTo('r', 190, 150);

    expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ rowId: 'r', parentId: 'q', afterRowId: 'q', beforeRowId: null }));
  });

  it('puts the line at the top of the child area', () => {
    const handle = grid.querySelector('[data-row-id="r"] [data-blok-database-table-row-handle]');

    if (handle === null) throw new Error('no handle');
    pointer('pointerdown', 190, handle);
    pointer('pointermove', 210);
    pointer('pointermove', 150);

    expect(grid.querySelector<HTMLElement>('[data-blok-database-table-drop-line][data-visible]')?.style.top).toBe('144px');
    pointer('pointerup', 150);
  });

  it('makes a sub-item top level when the row below the line is top level', () => {
    dragTo('c1', 45, 5);

    expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ rowId: 'c1', parentId: null, beforeRowId: 'p' }));
  });

  it('makes the row a sub-item when the row below the line is a sub-item', () => {
    dragTo('r', 190, 30);

    expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ rowId: 'r', parentId: 'p', afterRowId: 'p', beforeRowId: 'c1' }));
  });

  it('drops last under a parent on its "+ New sub-item" line', () => {
    dragTo('r', 190, 80);

    expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ rowId: 'r', parentId: 'p', afterRowId: 'c1', beforeRowId: 'q' }));
  });

  it('never drops a parent into its own sub-items', () => {
    dragTo('p', 10, 60);

    expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ rowId: 'p', parentId: null, beforeRowId: 'q' }));
  });
});
