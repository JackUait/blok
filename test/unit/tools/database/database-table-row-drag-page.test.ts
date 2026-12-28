/**
 * A table row dragged out of its database onto the page becomes a page there
 * (dnd-decisions-2026-12-21 #12), as a board card does. Notion's line past the
 * table's end is the page's own: 720x4 (y880-move.hold).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CardPageDrop, CardPageSlot } from '../../../../src/tools/database/database-card-drag';
import { DatabaseTableRowDrag } from '../../../../src/tools/database/database-table-row-drag';
import { createTableState } from '../../../../src/tools/database/database-table-view';

const box = (el: HTMLElement, top: number): HTMLElement => {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 0, y: top, width: 600, height: 40 }));

  return el;
};

/** Rows a, b, c, 40 tall from y 0. */
const table = (): HTMLElement => {
  const grid = document.createElement('div');

  ['a', 'b', 'c'].forEach((id, i) => {
    const row = box(document.createElement('div'), i * 40);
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

const slot: CardPageSlot = { afterId: 'db', left: 375, width: 720, centerY: 300 };

const pointer = (type: string, y: number, target: EventTarget = document): void => {
  target.dispatchEvent(new PointerEvent(type, { clientX: 5, clientY: y, button: 0, bubbles: true }));
};

const pageLines = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-blok-database-drop-line]')]
  .filter((line) => line.style.opacity !== '0');

const gridLine = (): Element | null => document.querySelector('[data-blok-database-table-drop-line][data-visible]');

describe('a table row dragged onto the page', () => {
  const onDrop = vi.fn();
  const onPageDrop = vi.fn();
  const measure = vi.fn(() => (_x: number, y: number) => (y > 200 ? slot : null));

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  const start = (pageDrop: Partial<CardPageDrop> = {}, selected: string[] = []): DatabaseTableRowDrag => {
    const grid = table();
    const state = createTableState();

    if (selected.length > 0) state.selection = { kind: 'rows', rowIds: selected };
    const drag = new DatabaseTableRowDrag({ grid, state, onDrop, pageDrop: { measure, onDrop: onPageDrop, ...pageDrop } });
    const handle = grid.querySelector('[data-row-id="a"] [data-blok-database-table-row-handle]');

    if (handle === null) throw new Error('no handle');
    pointer('pointerdown', 10, handle);
    pointer('pointermove', 90);

    return drag;
  };

  it('shows the page line instead of the table line past the database', () => {
    const drag = start();

    expect(gridLine()).not.toBeNull();
    pointer('pointermove', 300);

    expect(gridLine()).toBeNull();
    expect(pageLines().map((line) => [line.style.left, line.style.top, line.style.width])).toEqual([['375px', '298px', '720px']]);
    drag.destroy();
  });

  it('hands the row to the page on release there, and moves nothing in the table', () => {
    const drag = start();

    pointer('pointermove', 300);
    pointer('pointerup', 300);

    expect(onPageDrop).toHaveBeenCalledWith('a', slot);
    expect(onDrop).not.toHaveBeenCalled();
    expect(pageLines()).toEqual([]);
    drag.destroy();
  });

  it('goes back to the table line and the table drop', () => {
    const drag = start();

    pointer('pointermove', 300);
    pointer('pointermove', 90);
    expect(pageLines()).toEqual([]);
    expect(gridLine()).not.toBeNull();
    pointer('pointerup', 90);

    expect(onPageDrop).not.toHaveBeenCalled();
    expect(onDrop).toHaveBeenCalledTimes(1);
    drag.destroy();
  });

  it('measures the page once per drag', () => {
    const drag = start();

    pointer('pointermove', 300);
    pointer('pointermove', 310);
    expect(measure).toHaveBeenCalledTimes(1);
    drag.destroy();
  });

  it('shows no page line for a row that has to stay, and says so on release', () => {
    const onRefused = vi.fn();
    const drag = start({ refuses: () => true, onRefused });

    pointer('pointermove', 300);
    expect(pageLines()).toEqual([]);
    pointer('pointerup', 300);

    expect(onRefused).toHaveBeenCalledWith('a');
    expect(onPageDrop).not.toHaveBeenCalled();
    drag.destroy();
  });

  it('keeps several rows in the table: they have no single page', () => {
    const drag = start({}, ['a', 'b']);

    expect(measure).not.toHaveBeenCalled();
    pointer('pointermove', 300);
    expect(pageLines()).toEqual([]);
    drag.destroy();
  });

  it('Escape over the page drops nothing', () => {
    const drag = start();

    pointer('pointermove', 300);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    pointer('pointerup', 300);

    expect(onPageDrop).not.toHaveBeenCalled();
    expect(pageLines()).toEqual([]);
    drag.destroy();
  });
});
