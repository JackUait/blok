import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DatabaseCardDrag } from '../../../../src/tools/database/database-card-drag';
import { DatabaseColumnDrag } from '../../../../src/tools/database/database-column-drag';
import { DatabaseListRowDrag } from '../../../../src/tools/database/database-list-row-drag';
import { DatabaseTableColumnDrag } from '../../../../src/tools/database/database-table-column-drag';
import { DatabaseTableRowDrag } from '../../../../src/tools/database/database-table-row-drag';
import { createTableState } from '../../../../src/tools/database/database-table-view';

/**
 * Notion's start distances (research/live-db-views-1.md): a card, list row or
 * table row drag starts once the pointer is more than 6px away (first seen at 7);
 * a board column or table column reorder starts at 6.
 */

const box = (el: HTMLElement, left: number, top: number, width: number, height: number): HTMLElement => {
  Object.defineProperty(el, 'getBoundingClientRect', {
    value: () => ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top, toJSON: () => ({}) }),
    configurable: true,
  });

  return el;
};

const stack = (attr: string, ids: string[], axis: 'x' | 'y'): HTMLElement => {
  const wrapper = document.createElement('div');

  ids.forEach((id, i) => {
    const el = document.createElement('div');

    el.setAttribute(attr, '');
    el.setAttribute(axis === 'y' ? 'data-row-id' : 'data-option-id', id);
    el.setAttribute('data-property-id', id);
    wrapper.appendChild(box(el, axis === 'x' ? i * 200 : 0, axis === 'y' ? i * 40 : 0, 200, 40));
  });
  document.body.appendChild(wrapper);

  return wrapper;
};

const pointer = (type: string, x: number, y: number, target: EventTarget = document): void => {
  target.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true }));
};

describe('database drags start at Notion\'s distance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('board card: 6px is still a press, 7px starts the drag', () => {
    const wrapper = stack('data-blok-database-card', ['a', 'b', 'c'], 'y');
    const drag = new DatabaseCardDrag({ wrapper, onDrop: vi.fn() });

    drag.beginTracking('a', 10, 10);
    pointer('pointermove', 10, 16);
    expect(drag.active).toBe(false);
    pointer('pointermove', 10, 17);
    expect(drag.active).toBe(true);
    drag.destroy();
  });

  it('list row: 6px is still a press, 7px starts the drag', () => {
    const wrapper = stack('data-blok-database-list-row', ['a', 'b', 'c'], 'y');
    const drag = new DatabaseListRowDrag({ wrapper, onDrop: vi.fn() });

    drag.beginTracking('a', 10, 10);
    pointer('pointermove', 10, 16);
    expect(drag.active).toBe(false);
    pointer('pointermove', 10, 17);
    expect(drag.active).toBe(true);
    drag.destroy();
  });

  it('board column: 5px is still a press, 6px starts the reorder', () => {
    const wrapper = stack('data-blok-database-column', ['a', 'b', 'c'], 'x');
    const drag = new DatabaseColumnDrag({ wrapper, onDrop: vi.fn() });
    const ghost = (): Element | null => document.querySelector('[data-blok-database-column-ghost]');

    drag.beginTracking('a', 50, 10);
    pointer('pointermove', 55, 10);
    expect(ghost()).toBeNull();
    pointer('pointermove', 56, 10);
    expect(ghost()).not.toBeNull();
    drag.destroy();
  });

  it('table row: 6px is still a press, 7px starts the drag', () => {
    const grid = stack('data-blok-database-table-row', ['a', 'b', 'c'], 'y');
    const handle = document.createElement('div');

    handle.setAttribute('data-blok-database-table-row-handle', '');
    grid.firstElementChild?.appendChild(handle);
    const drag = new DatabaseTableRowDrag({ grid, state: createTableState(), onDrop: vi.fn() });
    const ghost = (): Element | null => document.querySelector('[data-blok-database-table-row-ghost]');

    pointer('pointerdown', 10, 10, handle);
    pointer('pointermove', 10, 16);
    expect(ghost()).toBeNull();
    pointer('pointermove', 10, 17);
    expect(ghost()).not.toBeNull();
    drag.destroy();
  });

  it('table row: the row is selected when the drag starts, not on the press', () => {
    const grid = stack('data-blok-database-table-row', ['a', 'b', 'c'], 'y');
    const handle = document.createElement('div');
    const onPress = vi.fn();

    handle.setAttribute('data-blok-database-table-row-handle', '');
    grid.firstElementChild?.appendChild(handle);
    const drag = new DatabaseTableRowDrag({ grid, state: createTableState(), onPress, onDrop: vi.fn() });

    pointer('pointerdown', 10, 10, handle);
    expect(onPress).not.toHaveBeenCalled();
    pointer('pointermove', 10, 17);
    expect(onPress).toHaveBeenCalledWith('a');
    drag.destroy();
  });

  it('table row: a click on the handle still selects the row', () => {
    const grid = stack('data-blok-database-table-row', ['a', 'b', 'c'], 'y');
    const handle = document.createElement('div');
    const onPress = vi.fn();

    handle.setAttribute('data-blok-database-table-row-handle', '');
    grid.firstElementChild?.appendChild(handle);
    const drag = new DatabaseTableRowDrag({ grid, state: createTableState(), onPress, onDrop: vi.fn() });

    pointer('pointerdown', 10, 10, handle);
    pointer('pointerup', 10, 10);
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenCalledWith('a');
    drag.destroy();
  });

  it('table column: 5px is still a press, 6px starts the reorder', () => {
    const grid = stack('data-blok-database-table-column-header', ['a', 'b', 'c'], 'x');
    const header = grid.firstElementChild;
    const drag = new DatabaseTableColumnDrag({ grid, state: createTableState(), onDrop: vi.fn() });
    const ghost = (): Element | null => document.querySelector('[data-blok-database-table-column-ghost]');

    if (header === null) throw new Error('no header');
    pointer('pointerdown', 50, 20, header);
    pointer('pointermove', 55, 20);
    expect(ghost()).toBeNull();
    pointer('pointermove', 56, 20);
    expect(ghost()).not.toBeNull();
    drag.destroy();
  });
});
