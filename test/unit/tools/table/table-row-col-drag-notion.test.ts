import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TableRowColDrag } from '../../../../src/tools/table/table-row-col-drag';

const ROW_H = 40;
const COL_W = 100;

/** A grid whose rows and cells carry real offsets, so drop zones can be read. */
const createGrid = (rows: number, cols: number): HTMLDivElement => {
  const grid = document.createElement('div');

  Array.from({ length: rows }).forEach((_, rowIndex) => {
    const row = document.createElement('div');

    row.setAttribute('data-blok-table-row', '');

    Array.from({ length: cols }).forEach((__, colIndex) => {
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-row', String(rowIndex));
      cell.setAttribute('data-blok-table-cell-col', String(colIndex));
      const content = document.createElement('div');

      content.textContent = `r${rowIndex}c${colIndex}`;
      cell.appendChild(content);
      Object.defineProperty(cell, 'offsetWidth', { value: COL_W });
      Object.defineProperty(cell, 'offsetHeight', { value: ROW_H });
      row.appendChild(cell);
    });

    Object.defineProperty(row, 'offsetTop', { value: rowIndex * ROW_H });
    Object.defineProperty(row, 'offsetHeight', { value: ROW_H });
    grid.appendChild(row);
  });

  Object.defineProperty(grid, 'getBoundingClientRect', {
    value: () => ({ width: cols * COL_W, left: 0, right: cols * COL_W, top: 0, bottom: rows * ROW_H, height: rows * ROW_H, x: 0, y: 0, toJSON: () => ({}) }),
  });

  document.body.appendChild(grid);

  return grid;
};

const move = (x: number, y: number): void => {
  document.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y }));
};

const up = (x: number, y: number): void => {
  document.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: y }));
};

const ghost = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-blok-table-drag-ghost]');

const contentOf = (cell: HTMLElement): HTMLElement => {
  const content = cell.firstElementChild;

  if (!(content instanceof HTMLElement)) {
    throw new Error('cell has no content element');
  }

  return content;
};

const dropLine = (grid: HTMLElement): HTMLElement | null =>
  Array.from(grid.querySelectorAll<HTMLElement>(':scope > div')).find(el => el.style.zIndex === '5') ?? null;

describe('TableRowColDrag, Notion look and zones', () => {
  let grid: HTMLDivElement;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    grid?.remove();
    document.querySelectorAll('[data-blok-table-drag-ghost], [data-blok-table-drag-cursor]').forEach(el => el.remove());
    vi.restoreAllMocks();
  });

  it('starts the drag after 1px of movement', () => {
    grid = createGrid(3, 3);
    const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

    void drag.beginTracking('row', 0, 10, 20);
    move(10, 21);

    expect(ghost()).not.toBeNull();

    drag.cleanup();
  });

  it('still waits past 10px before it reports a refused row', () => {
    grid = createGrid(3, 3);
    const onDragRejected = vi.fn();
    const drag = new TableRowColDrag({ grid, onAction: vi.fn(), canDrag: () => false, onDragRejected });

    void drag.beginTracking('row', 0, 10, 20);
    move(10, 25);
    expect(onDragRejected).not.toHaveBeenCalled();

    move(10, 31);
    expect(onDragRejected).toHaveBeenCalledTimes(1);

    drag.cleanup();
  });

  it('hides the source row while it is carried and shows it again after', () => {
    grid = createGrid(3, 3);
    const drag = new TableRowColDrag({ grid, onAction: vi.fn() });
    const cells = Array.from(grid.querySelectorAll<HTMLElement>('[data-blok-table-cell-row="1"]'));

    void drag.beginTracking('row', 1, 10, 60);
    move(10, 62);

    // The cell itself stays, so its borders and fill keep the gap's shape.
    cells.forEach(cell => {
      expect(cell.style.visibility).toBe('');
      expect(contentOf(cell).style.visibility).toBe('hidden');
      expect(cell.style.opacity).toBe('');
      expect(cell.style.backgroundColor).toBe('');
    });

    drag.cleanup();

    cells.forEach(cell => expect(contentOf(cell).style.visibility).toBe(''));
  });

  it('hides the source column cells', () => {
    grid = createGrid(3, 3);
    const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

    void drag.beginTracking('col', 2, 250, 10);
    move(252, 10);

    grid.querySelectorAll<HTMLElement>('[data-blok-table-cell-col="2"]').forEach(cell => {
      expect(cell.style.visibility).toBe('');
      expect(contentOf(cell).style.visibility).toBe('hidden');
    });
    grid.querySelectorAll<HTMLElement>('[data-blok-table-cell-col="1"]').forEach(cell => {
      expect(contentOf(cell).style.visibility).toBe('');
    });

    drag.cleanup();
  });

  it('draws the ghost as an opaque card with a blue frame and a blue grip', () => {
    grid = createGrid(3, 3);
    const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

    void drag.beginTracking('row', 1, 10, 60);
    move(10, 62);

    const g = ghost();

    expect(g?.style.opacity).toBe('0.9');

    const card = g?.querySelector<HTMLElement>('[data-blok-table-drag-ghost-card]');

    expect(card?.style.backgroundColor).toBe('var(--blok-fill-page)');
    expect(card?.style.borderRadius).toBe('var(--blok-radius-mark)');
    expect(card?.style.boxShadow).toBe('var(--blok-shadow-outline-lg)');
    expect(card?.querySelectorAll('[data-blok-table-cell]')).toHaveLength(3);

    const frame = g?.querySelector<HTMLElement>('[data-blok-table-drag-ghost-frame]');

    expect(frame?.style.border).toBe('2px solid var(--blok-blue-line-accent)');

    const grip = g?.querySelector<HTMLElement>('[data-blok-table-drag-ghost-grip]');

    expect(grip?.style.backgroundColor).toBe('var(--blok-blue-line-accent)');
    expect(grip?.style.width).toBe('14px');
    expect(grip?.style.height).toBe('22px');
    expect(grip?.querySelector('svg')).not.toBeNull();

    drag.cleanup();
  });

  it('lays a column ghost grip across the top', () => {
    grid = createGrid(3, 3);
    const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

    void drag.beginTracking('col', 0, 50, 10);
    move(51, 10);

    const grip = ghost()?.querySelector<HTMLElement>('[data-blok-table-drag-ghost-grip]');

    expect(grip?.style.width).toBe('22px');
    expect(grip?.style.height).toBe('14px');

    drag.cleanup();
  });

  it('draws the drop line over the ghost card', () => {
    grid = createGrid(3, 3);
    const editor = document.createElement('div');

    editor.setAttribute('data-blok-editor', '');
    document.body.appendChild(editor);
    editor.appendChild(grid);

    const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

    void drag.beginTracking('row', 0, 10, 20);
    move(10, 85);

    const g = ghost();
    const line = dropLine(grid);

    // Same stacking context as the line: a body-level ghost sits over the whole editor.
    expect(g?.parentElement).toBe(editor);
    expect(Number(g?.style.zIndex)).toBeLessThan(Number(line?.style.zIndex));

    drag.cleanup();
    editor.remove();
  });

  it('draws a square drop line', () => {
    grid = createGrid(3, 3);
    const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

    void drag.beginTracking('row', 0, 10, 20);
    move(10, 21);

    expect(dropLine(grid)?.style.borderRadius).toBe('');

    drag.cleanup();
  });

  it('moving down, drops after the row under the pointer even near its top', () => {
    grid = createGrid(4, 3);
    const onAction = vi.fn();
    const drag = new TableRowColDrag({ grid, onAction });

    void drag.beginTracking('row', 0, 10, 20);
    // Row 2 spans 80..120; 85 is in its top quarter.
    move(10, 85);

    // Line on row 2's bottom edge, inside the row.
    expect(dropLine(grid)?.style.top).toBe(`${3 * ROW_H - 3}px`);

    up(10, 85);

    expect(onAction).toHaveBeenCalledWith({ type: 'move-row', fromIndex: 0, toIndex: 2 });
  });

  it('moving up, drops before the row under the pointer even near its bottom', () => {
    grid = createGrid(4, 3);
    const onAction = vi.fn();
    const drag = new TableRowColDrag({ grid, onAction });

    void drag.beginTracking('row', 3, 10, 140);
    // Row 1 spans 40..80; 75 is in its bottom quarter.
    move(10, 75);

    expect(dropLine(grid)?.style.top).toBe(`${ROW_H}px`);

    up(10, 75);

    expect(onAction).toHaveBeenCalledWith({ type: 'move-row', fromIndex: 3, toIndex: 1 });
  });

  it('over its own row, moves nothing', () => {
    grid = createGrid(4, 3);
    const onAction = vi.fn();
    const drag = new TableRowColDrag({ grid, onAction });

    void drag.beginTracking('row', 1, 10, 50);
    move(10, 78);
    up(10, 78);

    expect(onAction).not.toHaveBeenCalled();
  });

  it('below the table, drops after the last row', () => {
    grid = createGrid(3, 3);
    const onAction = vi.fn();
    const drag = new TableRowColDrag({ grid, onAction });

    void drag.beginTracking('row', 0, 10, 20);
    move(10, 400);
    up(10, 400);

    expect(onAction).toHaveBeenCalledWith({ type: 'move-row', fromIndex: 0, toIndex: 2 });
  });

  it('moving right, drops after the column under the pointer even near its start', () => {
    grid = createGrid(3, 3);
    const onAction = vi.fn();
    const drag = new TableRowColDrag({ grid, onAction });

    void drag.beginTracking('col', 0, 50, 10);
    // Column 2 spans 200..300.
    move(205, 10);

    expect(dropLine(grid)?.style.left).toBe(`${3 * COL_W - 3}px`);

    up(205, 10);

    expect(onAction).toHaveBeenCalledWith({ type: 'move-col', fromIndex: 0, toIndex: 2 });
  });

  it('moving left, drops before the column under the pointer', () => {
    grid = createGrid(3, 3);
    const onAction = vi.fn();
    const drag = new TableRowColDrag({ grid, onAction });

    void drag.beginTracking('col', 2, 250, 10);
    move(195, 10);
    up(195, 10);

    expect(onAction).toHaveBeenCalledWith({ type: 'move-col', fromIndex: 2, toIndex: 1 });
  });

  it('shows the grabbing cursor over every cell while dragging', () => {
    grid = createGrid(3, 3);
    const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

    void drag.beginTracking('row', 0, 10, 20);
    move(10, 21);

    const shield = document.querySelector<HTMLElement>('[data-blok-table-drag-cursor]');

    expect(shield?.style.cursor).toBe('grabbing');
    expect(shield?.style.position).toBe('fixed');
    expect(shield?.style.inset).toBe('0px');

    drag.cleanup();

    expect(document.querySelector('[data-blok-table-drag-cursor]')).toBeNull();
  });

  it('turns the cursor to not-allowed where the drop is refused', () => {
    grid = createGrid(4, 3);
    const drag = new TableRowColDrag({ grid, onAction: vi.fn(), canDrop: () => false });

    void drag.beginTracking('row', 0, 10, 20);
    move(10, 100);

    expect(document.querySelector<HTMLElement>('[data-blok-table-drag-cursor]')?.style.cursor).toBe('not-allowed');

    drag.cleanup();
  });

  it('keeps a row ghost between 8px above the table and 32px above its bottom', () => {
    grid = createGrid(3, 3);
    const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

    // Grab 20px into row 0; the grid is 120 tall, so the lowest ghost top is 88.
    void drag.beginTracking('row', 0, 10, 20);
    move(10, 140);
    expect(ghost()?.style.top).toBe('88px');

    move(10, 0);
    expect(ghost()?.style.top).toBe('-8px');

    move(10, 60);
    expect(ghost()?.style.top).toBe('40px');

    drag.cleanup();
  });

  it('lets a column ghost hang a third of its width past either table edge', () => {
    grid = createGrid(3, 3);
    const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

    // Columns are 100 wide in a 300 grid: left stays in [-33.33, 233.33].
    void drag.beginTracking('col', 0, 50, 10);
    move(400, 10);
    expect(parseFloat(ghost()?.style.left ?? '')).toBeCloseTo(233.33, 1);

    move(-100, 10);
    expect(parseFloat(ghost()?.style.left ?? '')).toBeCloseTo(-33.33, 1);

    move(150, 10);
    expect(ghost()?.style.left).toBe('100px');

    drag.cleanup();
  });

  it('keeps the heading look on the carried heading cells', () => {
    grid = createGrid(3, 3);
    grid.querySelector('[data-blok-table-row]')?.setAttribute('data-blok-table-heading', '');

    const headingLook = document.createElement('style');

    // Stands in for tables.css: the heading fill hangs off the row's mark.
    headingLook.textContent = '[data-blok-table-heading] [data-blok-table-cell] { background-color: rgb(1, 2, 3); font-weight: 500; }';
    document.head.appendChild(headingLook);

    const colDrag = new TableRowColDrag({ grid, onAction: vi.fn() });

    void colDrag.beginTracking('col', 0, 50, 10);
    move(60, 10);

    // Clones stay the card's own children; the heading cell keeps its fill and weight.
    const colClones = Array.from(ghost()?.querySelector('[data-blok-table-drag-ghost-card]')?.children ?? []) as HTMLElement[];

    expect(colClones.map(cell => cell.style.backgroundColor)).toEqual(['rgb(1, 2, 3)', '', '']);
    expect(colClones[0]?.style.fontWeight).toBe('500');
    colDrag.cleanup();
    headingLook.remove();

    const rowDrag = new TableRowColDrag({ grid, onAction: vi.fn() });

    void rowDrag.beginTracking('row', 0, 10, 20);
    move(10, 30);

    const rowClones = Array.from(ghost()?.querySelectorAll<HTMLElement>('[data-blok-table-cell]') ?? []);

    expect(rowClones.every(cell => cell.matches('[data-blok-table-heading] [data-blok-table-cell]'))).toBe(true);
    rowDrag.cleanup();
  });
});
