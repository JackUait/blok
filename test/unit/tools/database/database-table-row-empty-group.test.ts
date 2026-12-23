import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DatabaseTableRowDrag } from '../../../../src/tools/database/database-table-row-drag';
import { createTableState } from '../../../../src/tools/database/database-table-view';

/**
 * r14 db-table-row-into-empty-or-collapsed-group: over an empty open group, from its
 * title row down, Notion's line sits at the top of the group's body (its New page row)
 * and the drop moves the row into that group. A folded group is never a target.
 */

const box = (el: HTMLElement, top: number, height = 37): HTMLElement => {
  Object.defineProperty(el, 'getBoundingClientRect', {
    value: () => DOMRect.fromRect({ x: 0, y: top, width: 600, height }),
    configurable: true,
  });

  return el;
};

const section = (grid: HTMLElement, key: string, top: number, rows: string[], collapsed = false): HTMLElement => {
  const group = box(document.createElement('div'), top, 0);
  const header = box(document.createElement('div'), top, 44);
  const content = document.createElement('div');
  const body = document.createElement('div');

  group.setAttribute('data-blok-database-table-group', '');
  group.setAttribute('data-group-key', key);
  group.toggleAttribute('data-collapsed', collapsed);
  header.setAttribute('data-blok-database-table-group-header', '');
  content.setAttribute('data-blok-database-table-group-content', '');
  body.setAttribute('data-blok-database-table-body', '');
  group.append(header, content);
  if (!collapsed) {
    content.appendChild(body);
    rows.forEach((id, i) => {
      const row = box(document.createElement('div'), top + 80 + i * 37);
      const handle = document.createElement('div');

      row.setAttribute('data-blok-database-table-row', '');
      row.setAttribute('data-row-id', id);
      row.setAttribute('data-group-key', key);
      handle.setAttribute('data-blok-database-table-row-handle', '');
      row.appendChild(handle);
      body.appendChild(row);
    });
    const add = box(document.createElement('button'), top + 80 + rows.length * 37, 33);

    add.setAttribute('data-blok-database-table-add-row', '');
    add.setAttribute('data-group-key', key);
    content.appendChild(add);
  }
  grid.appendChild(group);

  return group;
};

const pointer = (type: string, y: number, target: EventTarget = document): void => {
  target.dispatchEvent(new PointerEvent(type, { clientX: 5, clientY: y, button: 0, bubbles: true }));
};

describe('table row drag into an empty group', () => {
  let grid: HTMLElement;

  beforeEach(() => {
    vi.clearAllMocks();
    grid = box(document.createElement('div'), 0, 800);
    grid.setAttribute('data-blok-database-table-grid', '');
    document.body.appendChild(grid);
    // a: rows a1 (80-117), a2 (117-154), add 154. done: empty, header at 200, add at 280. b: header 330, row b1 410.
    section(grid, 'a', 0, ['a1', 'a2']);
    section(grid, 'done', 200, []);
    section(grid, 'b', 330, ['b1']);
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  const press = (): void => {
    const handle = grid.querySelector('[data-row-id="a1"] [data-blok-database-table-row-handle]');

    if (handle === null) throw new Error('no handle');
    pointer('pointerdown', 90, handle);
    pointer('pointermove', 120);
  };

  it('drops into the empty group from its title row down, with no neighbours', () => {
    const onDrop = vi.fn();
    const drag = new DatabaseTableRowDrag({ grid, state: createTableState(), onDrop });

    press();
    pointer('pointermove', 210);
    pointer('pointerup', 210);

    expect(onDrop).toHaveBeenCalledWith({ rowId: 'a1', beforeRowId: null, afterRowId: null, groupKey: 'done', fromGroupKey: 'a' });
    drag.destroy();
  });

  it('puts the line at the top of the empty group\'s body', () => {
    const drag = new DatabaseTableRowDrag({ grid, state: createTableState(), onDrop: vi.fn() });

    press();
    pointer('pointermove', 250);

    expect(grid.querySelector<HTMLElement>('[data-blok-database-table-drop-line][data-visible]')?.style.top).toBe('280px');
    drag.destroy();
  });

  it('keeps the row in its own group above the empty group\'s title', () => {
    const onDrop = vi.fn();
    const drag = new DatabaseTableRowDrag({ grid, state: createTableState(), onDrop });

    press();
    pointer('pointermove', 190);
    pointer('pointerup', 190);

    expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ groupKey: 'b' }));
    drag.destroy();
  });

  it.each([340, 380, 415])('drops into the next group, not the empty one above it, at y %i', (y) => {
    const onDrop = vi.fn();
    const drag = new DatabaseTableRowDrag({ grid, state: createTableState(), onDrop });

    press();
    pointer('pointermove', y);

    expect(grid.querySelector<HTMLElement>('[data-blok-database-table-drop-line][data-visible]')?.style.top).toBe('410px');
    pointer('pointerup', y);

    expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ groupKey: 'b', beforeRowId: 'b1' }));
    drag.destroy();
  });

  it('never targets a folded group', () => {
    grid.replaceChildren();
    section(grid, 'a', 0, ['a1', 'a2']);
    section(grid, 'done', 200, [], true);
    const onDrop = vi.fn();
    const drag = new DatabaseTableRowDrag({ grid, state: createTableState(), onDrop });

    press();
    pointer('pointermove', 260);
    pointer('pointerup', 260);

    expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ groupKey: 'a', afterRowId: 'a2' }));
    drag.destroy();
  });
});
