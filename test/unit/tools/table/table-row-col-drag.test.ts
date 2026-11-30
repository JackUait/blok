import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getCumulativeColEdges, TableRowColDrag } from '../../../../src/tools/table/table-row-col-drag';
import { isGridBusy } from '../../../../src/tools/table/table-grid-busy';

const DRAG_THRESHOLD = 10;

/**
 * Creates a grid with the given number of rows and columns.
 * Each cell has the data-blok-table-cell attribute.
 */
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
      cell.style.width = '100px';
      Object.defineProperty(cell, 'offsetWidth', { value: 100 });
      Object.defineProperty(cell, 'offsetHeight', { value: 40 });
      row.appendChild(cell);
    });

    Object.defineProperty(row, 'offsetTop', { value: 0 });
    Object.defineProperty(row, 'offsetHeight', { value: 40 });
    grid.appendChild(row);
  });

  Object.defineProperty(grid, 'getBoundingClientRect', {
    value: () => ({ width: cols * 100, left: 0, right: cols * 100, top: 0, bottom: rows * 40, height: rows * 40, x: 0, y: 0, toJSON: () => ({}) }),
  });

  document.body.appendChild(grid);

  return grid;
};

/**
 * Simulate a full drag sequence: pointerdown via beginTracking, then pointermove past threshold.
 */
const startDrag = (
  drag: TableRowColDrag,
  type: 'row' | 'col',
  index: number,
  startX: number,
  startY: number
): void => {
  void drag.beginTracking(type, index, startX, startY);

  // Move past the drag threshold to trigger startDrag
  document.dispatchEvent(new PointerEvent('pointermove', {
    clientX: startX + DRAG_THRESHOLD + 1,
    clientY: startY + DRAG_THRESHOLD + 1,
  }));
};

/**
 * Returns all cells in a given row index from the grid.
 */
const getCellsInRow = (grid: HTMLElement, rowIndex: number): HTMLElement[] => {
  const rows = grid.querySelectorAll('[data-blok-table-row]');
  const row = rows[rowIndex];

  if (!row) {
    return [];
  }

  return Array.from(row.querySelectorAll('[data-blok-table-cell]'));
};

/**
 * Returns all cells in a given column index from the grid.
 */
const getCellsInColumn = (grid: HTMLElement, colIndex: number): HTMLElement[] => {
  const rows = grid.querySelectorAll('[data-blok-table-row]');

  return Array.from(rows).map(row => {
    const cells = row.querySelectorAll('[data-blok-table-cell]');

    return cells[colIndex] as HTMLElement;
  }).filter(Boolean);
};

describe('TableRowColDrag', () => {
  let grid: HTMLDivElement;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    grid?.remove();
  });

  describe('drag state notification', () => {
    it('reports the dragged row index when a row drag starts', () => {
      grid = createGrid(3, 3);
      const onDragStateChange = vi.fn();
      const drag = new TableRowColDrag({ grid, onAction: vi.fn(), onDragStateChange });

      startDrag(drag, 'row', 1, 50, 50);

      expect(onDragStateChange).toHaveBeenCalledWith(true, 'row', 1);

      drag.cleanup();
    });

    it('reports the dragged column index when a column drag starts', () => {
      grid = createGrid(3, 3);
      const onDragStateChange = vi.fn();
      const drag = new TableRowColDrag({ grid, onAction: vi.fn(), onDragStateChange });

      startDrag(drag, 'col', 2, 250, 20);

      expect(onDragStateChange).toHaveBeenCalledWith(true, 'col', 2);

      drag.cleanup();
    });
  });

  describe('source cell highlighting during row drag', () => {
    it('applies gray background to dragged row cells', () => {
      grid = createGrid(3, 3);
      const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

      startDrag(drag, 'row', 1, 50, 50);

      const cells = getCellsInRow(grid, 1);

      cells.forEach(cell => {
        expect(cell.style.backgroundColor).toBe('rgb(243, 244, 246)');
      });

      drag.cleanup();
    });

    it('sets opacity to 0.7 on dragged row cells', () => {
      grid = createGrid(3, 3);
      const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

      startDrag(drag, 'row', 1, 50, 50);

      const cells = getCellsInRow(grid, 1);

      cells.forEach(cell => {
        expect(cell.style.opacity).toBe('0.7');
      });

      drag.cleanup();
    });

    it('does not highlight cells in other rows', () => {
      grid = createGrid(3, 3);
      const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

      startDrag(drag, 'row', 1, 50, 50);

      const row0Cells = getCellsInRow(grid, 0);
      const row2Cells = getCellsInRow(grid, 2);

      [...row0Cells, ...row2Cells].forEach(cell => {
        expect(cell.style.backgroundColor).toBe('');
        expect(cell.style.opacity).toBe('');
      });

      drag.cleanup();
    });
  });

  describe('drag ghost CSS scope', () => {
    /**
     * The ghost is appended to document.body and clones table cells that carry
     * Tailwind utility classes (`py-1 px-2 text-sm …` from CELL_CLASSES).
     * Compiled utilities are scoped to `[data-blok-interface]`/`[data-blok-popover]`
     * roots, so without a bare scope attribute the ghost's cells render
     * unstyled in consumer apps. See body-mount-scope-law.test.ts.
     */
    it('carries a bare scope attribute so cloned cell utilities apply outside the editor', () => {
      grid = createGrid(3, 3);
      const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

      startDrag(drag, 'row', 1, 50, 50);

      const ghost = document.querySelector('[data-blok-table-drag-ghost]');

      expect(ghost).not.toBeNull();
      expect(ghost?.matches('[data-blok-interface], [data-blok-popover]')).toBe(true);

      drag.cleanup();
    });

    // Body-mounted, the ghost would set its text in the page font and wrap it unlike the row.
    it('sets its text in the grid font, not the page font', () => {
      grid = createGrid(3, 3);
      grid.style.fontFamily = 'Inter, sans-serif';
      document.body.style.fontFamily = 'serif';
      const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

      startDrag(drag, 'row', 1, 50, 50);

      const ghost = document.querySelector<HTMLElement>('[data-blok-table-drag-ghost]');

      expect(ghost?.style.fontFamily).toBe('Inter, sans-serif');

      drag.cleanup();
      document.body.style.fontFamily = '';
    });
  });

  describe('source cell highlighting during column drag', () => {
    it('applies gray background to dragged column cells', () => {
      grid = createGrid(3, 3);
      const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

      startDrag(drag, 'col', 1, 150, 20);

      const cells = getCellsInColumn(grid, 1);

      cells.forEach(cell => {
        expect(cell.style.backgroundColor).toBe('rgb(243, 244, 246)');
      });

      drag.cleanup();
    });

    it('sets opacity to 0.7 on dragged column cells', () => {
      grid = createGrid(3, 3);
      const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

      startDrag(drag, 'col', 1, 150, 20);

      const cells = getCellsInColumn(grid, 1);

      cells.forEach(cell => {
        expect(cell.style.opacity).toBe('0.7');
      });

      drag.cleanup();
    });
  });

  describe('cleanup resets highlight styles', () => {
    it('clears background and opacity from row cells after cleanup', () => {
      grid = createGrid(3, 3);
      const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

      startDrag(drag, 'row', 0, 50, 10);

      drag.cleanup();

      const cells = getCellsInRow(grid, 0);

      cells.forEach(cell => {
        expect(cell.style.backgroundColor).toBe('');
        expect(cell.style.opacity).toBe('');
      });
    });

    it('clears background and opacity from column cells after cleanup', () => {
      grid = createGrid(3, 3);
      const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

      startDrag(drag, 'col', 2, 250, 20);

      drag.cleanup();

      const cells = getCellsInColumn(grid, 2);

      cells.forEach(cell => {
        expect(cell.style.backgroundColor).toBe('');
        expect(cell.style.opacity).toBe('');
      });
    });
  });

  describe('pointercancel triggers cleanup', () => {
    it('removes ghost element from document.body on pointercancel', () => {
      grid = createGrid(3, 3);
      const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

      startDrag(drag, 'row', 1, 50, 50);

      const ghost = document.querySelector('[data-blok-table-drag-ghost]');

      expect(ghost).not.toBeNull();

      document.dispatchEvent(new PointerEvent('pointercancel'));

      const ghostAfter = document.querySelector('[data-blok-table-drag-ghost]');

      expect(ghostAfter).toBeNull();
    });

    it('resets document.body.style.cursor on pointercancel', () => {
      grid = createGrid(3, 3);
      const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

      startDrag(drag, 'row', 1, 50, 50);

      expect(document.body.style.cursor).toBe('grabbing');

      document.dispatchEvent(new PointerEvent('pointercancel'));

      expect(document.body.style.cursor).toBe('');
    });

    it('blocks text selection and marks the grid busy until pointercancel', () => {
      grid = createGrid(3, 3);
      const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

      startDrag(drag, 'row', 1, 50, 50);

      const during = new Event('selectstart', { bubbles: true, cancelable: true });

      grid.dispatchEvent(during);

      expect(during.defaultPrevented).toBe(true);
      expect(isGridBusy(grid)).toBe(true);

      document.dispatchEvent(new PointerEvent('pointercancel'));

      const after = new Event('selectstart', { bubbles: true, cancelable: true });

      grid.dispatchEvent(after);

      expect(after.defaultPrevented).toBe(false);
      expect(isGridBusy(grid)).toBe(false);
    });

    it('never writes user-select on the grid, which every cell inherits', () => {
      grid = createGrid(3, 3);
      const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

      startDrag(drag, 'row', 1, 50, 50);

      expect(grid.style.userSelect).toBe('');
    });

    it('clears overlay cell styles on pointercancel', () => {
      grid = createGrid(3, 3);
      const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

      startDrag(drag, 'row', 1, 50, 50);

      const cells = getCellsInRow(grid, 1);

      cells.forEach(cell => {
        expect(cell.style.backgroundColor).toBe('rgb(243, 244, 246)');
      });

      document.dispatchEvent(new PointerEvent('pointercancel'));

      cells.forEach(cell => {
        expect(cell.style.backgroundColor).toBe('');
        expect(cell.style.opacity).toBe('');
      });
    });

    it('does not call onAction on pointercancel (drag is aborted)', () => {
      grid = createGrid(3, 3);
      const onAction = vi.fn();
      const drag = new TableRowColDrag({ grid, onAction });

      startDrag(drag, 'row', 1, 50, 50);

      document.dispatchEvent(new PointerEvent('pointercancel', {
        clientX: 50,
        clientY: 200,
      }));

      expect(onAction).not.toHaveBeenCalled();
    });

    it('resolves the tracking promise on pointercancel', async () => {
      grid = createGrid(3, 3);
      const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

      const trackingPromise = drag.beginTracking('row', 1, 50, 50);

      // Move past threshold to start dragging
      document.dispatchEvent(new PointerEvent('pointermove', {
        clientX: 50 + DRAG_THRESHOLD + 1,
        clientY: 50 + DRAG_THRESHOLD + 1,
      }));

      document.dispatchEvent(new PointerEvent('pointercancel'));

      const wasDrag = await trackingPromise;

      expect(wasDrag).toBe(true);
    });

    it('removes document pointermove and pointerup listeners on pointercancel', () => {
      grid = createGrid(3, 3);
      const drag = new TableRowColDrag({ grid, onAction: vi.fn() });

      startDrag(drag, 'row', 1, 50, 50);

      const removeSpy = vi.spyOn(document, 'removeEventListener');

      document.dispatchEvent(new PointerEvent('pointercancel'));

      const removedTypes = removeSpy.mock.calls.map(call => call[0]);

      expect(removedTypes).toContain('pointermove');
      expect(removedTypes).toContain('pointerup');

      removeSpy.mockRestore();
    });

    it('notifies drag state change callback on pointercancel', () => {
      grid = createGrid(3, 3);
      const onDragStateChange = vi.fn();
      const drag = new TableRowColDrag({ grid, onAction: vi.fn(), onDragStateChange });

      startDrag(drag, 'row', 1, 50, 50);

      onDragStateChange.mockClear();

      document.dispatchEvent(new PointerEvent('pointercancel'));

      expect(onDragStateChange).toHaveBeenCalledWith(false, null, -1);
    });

    it('cleans up column drag on pointercancel', () => {
      grid = createGrid(3, 3);
      const onAction = vi.fn();
      const drag = new TableRowColDrag({ grid, onAction });

      startDrag(drag, 'col', 1, 150, 20);

      expect(document.body.style.cursor).toBe('grabbing');

      const ghost = document.querySelector('[data-blok-table-drag-ghost]');

      expect(ghost).not.toBeNull();

      document.dispatchEvent(new PointerEvent('pointercancel'));

      expect(document.body.style.cursor).toBe('');
      expect(document.querySelector('[data-blok-table-drag-ghost]')).toBeNull();
      expect(onAction).not.toHaveBeenCalled();
    });
  });
});

describe('getCumulativeColEdges with colgroup', () => {
  it('reads column widths from col elements instead of cells', () => {
    const table = document.createElement('table');
    const colgroup = document.createElement('colgroup');

    [100, 200, 150].forEach(w => {
      const col = document.createElement('col');

      col.style.width = `${w}px`;
      Object.defineProperty(col, 'offsetWidth', { value: w });
      colgroup.appendChild(col);
    });
    table.appendChild(colgroup);

    const tbody = document.createElement('tbody');
    const row = document.createElement('tr');

    row.setAttribute('data-blok-table-row', '');

    // Only 2 physical cells (first has colspan=2) — simulates merged cell
    const td0 = document.createElement('td');

    td0.setAttribute('data-blok-table-cell', '');
    td0.colSpan = 2;
    Object.defineProperty(td0, 'offsetWidth', { value: 300 });
    row.appendChild(td0);

    const td2 = document.createElement('td');

    td2.setAttribute('data-blok-table-cell', '');
    Object.defineProperty(td2, 'offsetWidth', { value: 150 });
    row.appendChild(td2);

    tbody.appendChild(row);
    table.appendChild(tbody);
    document.body.appendChild(table);

    const edges = getCumulativeColEdges(table);

    // Should be [0, 100, 300, 450] — from 3 col elements, not 2 cells
    expect(edges).toEqual([0, 100, 300, 450]);

    document.body.removeChild(table);
  });
});
