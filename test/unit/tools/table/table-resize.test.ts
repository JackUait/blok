import { describe, it, expect, vi, afterEach } from 'vitest';
import { TableResize } from '../../../../src/tools/table/table-resize';
import { isGridBusy } from '../../../../src/tools/table/table-grid-busy';

const MIN_COL_WIDTH = 35;

/**
 * Simulate pointer entering an element (hover).
 * Wraps dispatchEvent in a semantic helper to express user intent.
 */
const simulateHover = (element: HTMLElement): void => {
  const event = new MouseEvent('mouseenter');

  element.dispatchEvent(event);
};

/**
 * Simulate pointer leaving an element (unhover).
 * Wraps dispatchEvent in a semantic helper to express user intent.
 */
const simulateUnhover = (element: HTMLElement): void => {
  const event = new MouseEvent('mouseleave');

  element.dispatchEvent(event);
};

/**
 * Creates a table element with <colgroup>/<col>/<tbody>/<tr>/<td> at given pixel widths.
 * Mocks getBoundingClientRect on the table to return the sum.
 */
const createGrid = (colWidthsPx: number[]): HTMLTableElement => {
  const totalWidth = colWidthsPx.reduce((sum, w) => sum + w, 0);
  const container = document.createElement('div');

  Object.defineProperty(container, 'getBoundingClientRect', {
    value: () => ({ width: 1000, left: 0, right: 1000, top: 0, bottom: 100, height: 100, x: 0, y: 0, toJSON: () => ({}) }),
  });

  const table = document.createElement('table');
  const colgroup = document.createElement('colgroup');

  colWidthsPx.forEach((w) => {
    const col = document.createElement('col');

    col.style.width = `${w}px`;
    colgroup.appendChild(col);
  });

  table.appendChild(colgroup);

  const tbody = document.createElement('tbody');
  const row = document.createElement('tr');

  row.setAttribute('data-blok-table-row', '');

  colWidthsPx.forEach(() => {
    const td = document.createElement('td');

    td.setAttribute('data-blok-table-cell', '');
    row.appendChild(td);
  });

  tbody.appendChild(row);
  table.appendChild(tbody);
  container.appendChild(table);
  document.body.appendChild(container);

  Object.defineProperty(table, 'getBoundingClientRect', {
    value: () => ({ width: totalWidth, left: 0, right: totalWidth, top: 0, bottom: 100, height: 100, x: 0, y: 0, toJSON: () => ({}) }),
  });

  return table;
};

const createMultiRowGrid = (rows: number, colWidthsPx: number[]): HTMLTableElement => {
  const totalWidth = colWidthsPx.reduce((sum, w) => sum + w, 0);
  const container = document.createElement('div');

  Object.defineProperty(container, 'getBoundingClientRect', {
    value: () => ({ width: 1000, left: 0, right: 1000, top: 0, bottom: 300, height: 300, x: 0, y: 0, toJSON: () => ({}) }),
  });

  const table = document.createElement('table');
  const colgroup = document.createElement('colgroup');

  colWidthsPx.forEach((w) => {
    const col = document.createElement('col');

    col.style.width = `${w}px`;
    colgroup.appendChild(col);
  });

  table.appendChild(colgroup);

  const tbody = document.createElement('tbody');

  Array.from({ length: rows }).forEach(() => {
    const row = document.createElement('tr');

    row.setAttribute('data-blok-table-row', '');

    colWidthsPx.forEach(() => {
      const td = document.createElement('td');

      td.setAttribute('data-blok-table-cell', '');
      row.appendChild(td);
    });

    tbody.appendChild(row);
  });

  table.appendChild(tbody);
  container.appendChild(table);
  document.body.appendChild(container);

  Object.defineProperty(table, 'getBoundingClientRect', {
    value: () => ({ width: totalWidth, left: 0, right: totalWidth, top: 0, bottom: 300, height: 300, x: 0, y: 0, toJSON: () => ({}) }),
  });

  return table;
};

describe('TableResize', () => {
  let grid: HTMLTableElement;

  afterEach(() => {
    vi.restoreAllMocks();
    grid?.parentElement?.remove();
  });

  describe('handle creation', () => {
    it('creates N handles for N columns', () => {
      grid = createGrid([333, 333, 334]);
      new TableResize(grid, [333, 333, 334], vi.fn());

      const handles = grid.querySelectorAll('[data-blok-table-resize]');

      expect(handles).toHaveLength(3);
    });

    it('does not create handles for single-column grid', () => {
      grid = createGrid([1000]);
      new TableResize(grid, [1000], vi.fn());

      const handles = grid.querySelectorAll('[data-blok-table-resize]');

      expect(handles).toHaveLength(0);
    });

    /**
     * A double-click is two press-release cycles on the same handle with no
     * drag between them. The pointerdown preventDefault suppresses the native
     * dblclick, so the reset is detected from the pointer sequence instead.
     */
    const doubleClickHandle = (handle: HTMLElement): void => {
      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointerup', {}));
      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, bubbles: true }));
    };

    it('double-clicking a resize handle triggers the width reset (Notion "Fit to page width")', () => {
      grid = createGrid([300, 700]);
      const onResetWidths = vi.fn();

      new TableResize(grid, [300, 700], vi.fn(), undefined, undefined, false, onResetWidths);

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      doubleClickHandle(handle);

      expect(onResetWidths).toHaveBeenCalledTimes(1);
    });

    it('a single press-release on a handle does NOT reset widths', () => {
      grid = createGrid([300, 700]);
      const onResetWidths = vi.fn();

      new TableResize(grid, [300, 700], vi.fn(), undefined, undefined, false, onResetWidths);

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointerup', {}));

      expect(onResetWidths).not.toHaveBeenCalled();
    });

    it('a drag followed by a press does NOT reset widths (only a clean double-click does)', () => {
      grid = createGrid([300, 700]);
      const onResetWidths = vi.fn();

      new TableResize(grid, [300, 700], vi.fn(), undefined, undefined, false, onResetWidths);

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      // First cycle MOVES (a real resize), so the following press is not a dbl-click.
      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 360 }));
      document.dispatchEvent(new PointerEvent('pointerup', {}));
      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 360, bubbles: true }));

      expect(onResetWidths).not.toHaveBeenCalled();
    });

    it('positions handles as direct children of the grid', () => {
      grid = createGrid([500, 500]);
      new TableResize(grid, [500, 500], vi.fn());

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      expect(handle.parentElement).toBe(grid);
    });

    it('handles span full table height including the top border', () => {
      grid = createMultiRowGrid(3, [500, 500]);
      new TableResize(grid, [500, 500], vi.fn());

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      // Negative top offset so the handle covers the grid top border
      expect(handle.style.top).toBe('-1px');
      expect(handle.style.bottom).toBe('0px');
      expect(handle.style.position).toBe('absolute');
    });

    it('sets grid to position relative for handle positioning', () => {
      grid = createGrid([500, 500]);
      new TableResize(grid, [500, 500], vi.fn());

      expect(grid.style.position).toBe('relative');
    });

    it('positions first handle at cumulative pixel offset of first column', () => {
      grid = createGrid([300, 700]);
      new TableResize(grid, [300, 700], vi.fn());

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      // Handle left = column width (300px) minus half the 1px border minus half the 3px hit width = 298px
      expect(handle.style.left).toBe('298px');
    });

    it('sets grid width to sum of column widths plus left border', () => {
      grid = createGrid([300, 400]);
      new TableResize(grid, [300, 400], vi.fn());

      // 300 + 400 = 700, plus 1px for the grid left border
      expect(grid.style.width).toBe('701px');
    });
  });

  describe('single-column drag', () => {
    it('dragging handle changes only the column to its left', () => {
      grid = createGrid([300, 300]);
      const onChange = vi.fn();

      new TableResize(grid, [300, 300], onChange);

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 400 }));
      document.dispatchEvent(new PointerEvent('pointerup', {}));

      expect(onChange).toHaveBeenCalledTimes(1);

      const newWidths = onChange.mock.calls[0][0] as number[];

      // First column grew by 100px
      expect(newWidths[0]).toBe(400);
      // Second column unchanged
      expect(newWidths[1]).toBe(300);
    });

    it('dragging left shrinks the column and table', () => {
      grid = createGrid([500, 500]);
      const onChange = vi.fn();

      new TableResize(grid, [500, 500], onChange);

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 500, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 400 }));
      document.dispatchEvent(new PointerEvent('pointerup', {}));

      const newWidths = onChange.mock.calls[0][0] as number[];

      // First column shrank by 100px
      expect(newWidths[0]).toBe(400);
      // Second column unchanged
      expect(newWidths[1]).toBe(500);
    });

    it('updates grid width to sum of columns plus left border during drag', () => {
      grid = createGrid([300, 300]);

      new TableResize(grid, [300, 300], vi.fn());

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 400 }));

      // Grid width should now be 400 + 300 = 700, plus 1px for left border
      expect(grid.style.width).toBe('701px');

      document.dispatchEvent(new PointerEvent('pointerup', {}));
    });

    it('updates col widths during drag', () => {
      grid = createMultiRowGrid(3, [300, 300]);

      new TableResize(grid, [300, 300], vi.fn());

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 400 }));

      const cols = grid.querySelectorAll('colgroup col');
      const firstCol = cols[0] as HTMLElement;

      expect(firstCol.style.width).toBe('400px');

      document.dispatchEvent(new PointerEvent('pointerup', {}));
    });
  });

  describe('Escape during a drag', () => {
    it('puts the column back, ignores later moves and saves nothing on release, as Notion', () => {
      grid = createGrid([300, 300]);
      const onChange = vi.fn();

      new TableResize(grid, [300, 300], onChange);

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;
      const firstCol = grid.querySelector('colgroup col') as HTMLElement;

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 380 }));
      expect(firstCol.style.width).toBe('380px');

      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

      expect(firstCol.style.width).toBe('300px');
      expect(grid.style.width).toBe('601px');
      // The blue line goes at once, not at the release.
      expect(handle.style.opacity).toBe('0');

      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 340 }));
      document.dispatchEvent(new PointerEvent('pointerup', {}));

      expect(firstCol.style.width).toBe('300px');
      expect(onChange).not.toHaveBeenCalled();
      expect(isGridBusy(grid)).toBe(false);
    });

    it('starts the next drag from the saved width', () => {
      grid = createGrid([300, 300]);
      const onChange = vi.fn();

      new TableResize(grid, [300, 300], onChange);

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 380 }));
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointerup', {}));

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 310 }));
      document.dispatchEvent(new PointerEvent('pointerup', {}));

      expect(onChange).toHaveBeenCalledWith([310, 300]);
    });
  });

  describe('clamping', () => {
    it('clamps column to 35px minimum', () => {
      grid = createGrid([100, 500]);
      const onChange = vi.fn();

      new TableResize(grid, [100, 500], onChange);

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      // Try to drag left by 200px, would make column -100px
      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 100, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: -100 }));
      document.dispatchEvent(new PointerEvent('pointerup', {}));

      const newWidths = onChange.mock.calls[0][0] as number[];

      expect(newWidths[0]).toBe(MIN_COL_WIDTH);
      expect(newWidths[1]).toBe(500);
    });

    it('allows column to exceed container width for horizontal scrolling', () => {
      grid = createGrid([400, 400]);
      const onChange = vi.fn();

      // Container is 1000px, columns total 800px
      new TableResize(grid, [400, 400], onChange);

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      // Grow first column by 800px, table becomes 1600px > 1000px container
      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 400, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 1200 }));
      document.dispatchEvent(new PointerEvent('pointerup', {}));

      const newWidths = onChange.mock.calls[0][0] as number[];

      // Column should grow to full requested width, no clamping
      expect(newWidths[0]).toBe(1200);
      expect(newWidths[1]).toBe(400);
    });
  });

  describe('three-column table', () => {
    it('dragging middle handle only changes middle column', () => {
      grid = createGrid([200, 300, 200]);
      const onChange = vi.fn();

      new TableResize(grid, [200, 300, 200], onChange);

      // Get second handle (index 1, controls column 1)
      const handles = grid.querySelectorAll('[data-blok-table-resize]');
      const middleHandle = handles[1] as HTMLElement;

      middleHandle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 500, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 550 }));
      document.dispatchEvent(new PointerEvent('pointerup', {}));

      const newWidths = onChange.mock.calls[0][0] as number[];

      expect(newWidths[0]).toBe(200);  // unchanged
      expect(newWidths[1]).toBe(350);  // grew by 50
      expect(newWidths[2]).toBe(200);  // unchanged
    });

    it('dragging last handle controls last column', () => {
      grid = createGrid([300, 300, 400]);
      const onChange = vi.fn();

      new TableResize(grid, [300, 300, 400], onChange);

      const handles = grid.querySelectorAll('[data-blok-table-resize]');
      const lastHandle = handles[2] as HTMLElement;

      lastHandle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 1000, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 900 }));
      document.dispatchEvent(new PointerEvent('pointerup', {}));

      const newWidths = onChange.mock.calls[0][0] as number[];

      expect(newWidths[0]).toBe(300);  // unchanged
      expect(newWidths[1]).toBe(300);  // unchanged
      expect(newWidths[2]).toBe(300);  // shrank by 100
    });
  });

  describe('handle appear animation', () => {
    it('handles start invisible with transition for smooth animation', () => {
      grid = createGrid([300, 300]);
      new TableResize(grid, [300, 300], vi.fn());

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      expect(handle.style.opacity).toBe('0');
      expect(handle.style.transition).toContain('opacity');
    });

    it('handles always have the gradient background set', () => {
      grid = createGrid([300, 300]);
      new TableResize(grid, [300, 300], vi.fn());

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      expect(handle.style.background).toContain('linear-gradient');
    });

    it('handle becomes visible on mouseenter', () => {
      grid = createGrid([300, 300]);
      new TableResize(grid, [300, 300], vi.fn());

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      simulateHover(handle);

      expect(handle.style.opacity).toBe('1');
    });

    it('handle becomes invisible on mouseleave', () => {
      grid = createGrid([300, 300]);
      new TableResize(grid, [300, 300], vi.fn());

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      simulateHover(handle);
      simulateUnhover(handle);

      expect(handle.style.opacity).toBe('0');
    });

    it('handle stays visible during drag even after mouseleave', () => {
      grid = createGrid([300, 300]);
      new TableResize(grid, [300, 300], vi.fn());

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, bubbles: true }));
      simulateUnhover(handle);

      expect(handle.style.opacity).toBe('1');
    });

    it('handle becomes invisible after drag ends', () => {
      grid = createGrid([300, 300]);
      new TableResize(grid, [300, 300], vi.fn());

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointerup', {}));

      expect(handle.style.opacity).toBe('0');
    });
  });

  describe('onDrag callback', () => {
    it('calls onDrag on each pointermove during drag', () => {
      grid = createGrid([300, 300]);
      const onDrag = vi.fn();

      new TableResize(grid, [300, 300], vi.fn(), undefined, onDrag);

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 350 }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 400 }));

      expect(onDrag).toHaveBeenCalledTimes(2);

      const firstCol = grid.querySelector('colgroup col') as HTMLElement;

      expect(firstCol.style.width).toBe('400px');

      document.dispatchEvent(new PointerEvent('pointerup', {}));
    });

    it('does not call onDrag when not dragging', () => {
      grid = createGrid([300, 300]);
      const onDrag = vi.fn();

      new TableResize(grid, [300, 300], vi.fn(), undefined, onDrag);

      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 400 }));

      expect(onDrag).not.toHaveBeenCalled();
    });
  });

  describe('performance', () => {
    it('avoids repeated colgroup querying on each pointermove in one drag', () => {
      grid = createMultiRowGrid(3, [300, 300]);
      new TableResize(grid, [300, 300], vi.fn());

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;
      const colgroup = grid.querySelector('colgroup') as HTMLElement;

      const gridQuerySpy = vi.spyOn(grid, 'querySelector');
      const colgroupQueryAllSpy = vi.spyOn(colgroup, 'querySelectorAll');

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 350 }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 400 }));
      document.dispatchEvent(new PointerEvent('pointerup', {}));

      const colgroupQueryCount = gridQuerySpy.mock.calls
        .filter(([selector]) => selector === 'colgroup')
        .length;
      const colQueryCount = colgroupQueryAllSpy.mock.calls
        .filter(([selector]) => selector === 'col')
        .length;

      expect(colgroupQueryCount).toBeLessThanOrEqual(1);
      expect(colQueryCount).toBeLessThanOrEqual(1);

      gridQuerySpy.mockRestore();
      colgroupQueryAllSpy.mockRestore();
    });
  });

  describe('destroy', () => {
    it('removes event listeners on destroy', () => {
      grid = createGrid([300, 300]);
      const onChange = vi.fn();
      const resize = new TableResize(grid, [300, 300], onChange);

      // Grab handle reference before destroy removes it from DOM
      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      resize.destroy();

      // Re-add the handle to the grid to dispatch events on it
      grid.appendChild(handle);

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 400 }));
      document.dispatchEvent(new PointerEvent('pointerup', {}));

      expect(onChange).not.toHaveBeenCalled();
    });

    it('removes handle elements from the grid on destroy', () => {
      grid = createGrid([300, 300]);
      const resize = new TableResize(grid, [300, 300], vi.fn());

      expect(grid.querySelectorAll('[data-blok-table-resize]')).toHaveLength(2);

      resize.destroy();

      expect(grid.querySelectorAll('[data-blok-table-resize]')).toHaveLength(0);
    });
  });

  describe('skipInitialApply', () => {
    /**
     * Helper: creates a table with percentage-width cols (like a newly inserted table).
     */
    const createPercentGrid = (cols: number): HTMLTableElement => {
      const container = document.createElement('div');
      const table = document.createElement('table');
      const colgroup = document.createElement('colgroup');
      const pctWidth = `${Math.round((100 / cols) * 100) / 100}%`;

      Array.from({ length: cols }).forEach(() => {
        const col = document.createElement('col');

        col.style.width = pctWidth;
        colgroup.appendChild(col);
      });

      table.appendChild(colgroup);

      const tbody = document.createElement('tbody');
      const row = document.createElement('tr');

      row.setAttribute('data-blok-table-row', '');

      Array.from({ length: cols }).forEach(() => {
        const td = document.createElement('td');

        td.setAttribute('data-blok-table-cell', '');
        row.appendChild(td);
      });

      tbody.appendChild(row);
      table.appendChild(tbody);
      container.appendChild(table);
      document.body.appendChild(container);

      return table;
    };

    it('does not apply pixel widths to cols when skipInitialApply is true', () => {
      grid = createPercentGrid(3);

      new TableResize(grid, [200, 200, 200], vi.fn(), undefined, undefined, true);

      const cols = grid.querySelectorAll('colgroup col');

      cols.forEach(col => {
        expect((col as HTMLElement).style.width).toBe('33.33%');
      });
    });

    it('does not set explicit width on grid when skipInitialApply is true', () => {
      grid = createPercentGrid(3);

      new TableResize(grid, [200, 200, 200], vi.fn(), undefined, undefined, true);

      expect(grid.style.width).toBe('');
    });

    it('still creates handles when skipInitialApply is true', () => {
      grid = createPercentGrid(3);

      new TableResize(grid, [200, 200, 200], vi.fn(), undefined, undefined, true);

      expect(grid.querySelectorAll('[data-blok-table-resize]')).toHaveLength(3);
    });

    it('puts the percent widths back when torn down mid-drag', () => {
      grid = createPercentGrid(3);
      const onChange = vi.fn();
      const resize = new TableResize(grid, [200, 200, 200], onChange, undefined, undefined, true);
      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 200, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 300 }));
      resize.destroy();

      expect(onChange).not.toHaveBeenCalled();
      expect(grid.style.width).toBe('');
      grid.querySelectorAll<HTMLElement>('colgroup col').forEach(col => {
        expect(col.style.width).toBe('33.33%');
      });
    });

    it('applies pixel widths on first pointer down', () => {
      grid = createPercentGrid(3);

      new TableResize(grid, [200, 200, 200], vi.fn(), undefined, undefined, true);

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 200, bubbles: true }));

      // Grid should now have explicit pixel width: 200+200+200 + 1px border
      expect(grid.style.width).toBe('601px');

      const cols = grid.querySelectorAll('colgroup col');

      cols.forEach(col => {
        expect((col as HTMLElement).style.width).toBe('200px');
      });

      document.dispatchEvent(new PointerEvent('pointerup', {}));
    });

    it('allows normal drag after initial apply', () => {
      grid = createPercentGrid(2);
      const onChange = vi.fn();

      new TableResize(grid, [300, 300], onChange, undefined, undefined, true);

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 400 }));
      document.dispatchEvent(new PointerEvent('pointerup', {}));

      const newWidths = onChange.mock.calls[0][0] as number[];

      expect(newWidths[0]).toBe(400);
      expect(newWidths[1]).toBe(300);
    });
  });

  describe('pointercancel', () => {
    /**
     * With pointer capture set, the browser fires `pointercancel` INSTEAD of
     * `pointerup` when the gesture is taken over (touch pan, browser gesture,
     * device disruption). The mid-drag widths are already painted into the DOM,
     * so the drag must COMMIT them — otherwise the model keeps the old widths
     * while the DOM shows the new ones, and the next render silently reverts.
     */
    it('commits the mid-drag widths when the gesture is cancelled', () => {
      grid = createGrid([300, 300]);
      const onChange = vi.fn();

      new TableResize(grid, [300, 300], onChange);

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300,
        bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 400 }));
      document.dispatchEvent(new PointerEvent('pointercancel', {}));

      expect(onChange).toHaveBeenCalledTimes(1);

      const newWidths = onChange.mock.calls[0][0] as number[];

      expect(newWidths[0]).toBe(400);
      expect(newWidths[1]).toBe(300);
    });

    // A paste, an undo or a remote change rebuilds the resizer while the user
    // drags. The rebuild may have just set new widths, so the drag must not commit.
    it('puts the widths back, without committing, when torn down mid-drag', () => {
      grid = createGrid([300, 300]);
      const onChange = vi.fn();
      const resize = new TableResize(grid, [300, 300], onChange);
      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;
      const widthBefore = grid.style.width;

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300,
        bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 400 }));
      resize.destroy();

      expect(onChange).not.toHaveBeenCalled();
      expect((grid.querySelector('colgroup col') as HTMLElement).style.width).toBe('300px');
      expect(grid.style.width).toBe(widthBefore);
    });

    it('commits nothing when torn down with no drag running', () => {
      grid = createGrid([300, 300]);
      const onChange = vi.fn();
      const resize = new TableResize(grid, [300, 300], onChange);

      resize.destroy();

      expect(onChange).not.toHaveBeenCalled();
    });

    it('ends the drag on pointercancel — later pointermoves are ignored', () => {
      grid = createGrid([300, 300]);
      const onDrag = vi.fn();

      new TableResize(grid, [300, 300], vi.fn(), undefined, onDrag);

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300,
        bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 400 }));
      document.dispatchEvent(new PointerEvent('pointercancel', {}));

      onDrag.mockClear();
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 900 }));

      expect(onDrag).not.toHaveBeenCalled();

      const firstCol = grid.querySelector('colgroup col') as HTMLElement;

      expect(firstCol.style.width).toBe('400px');
    });

    it('restores the grid chrome on pointercancel', () => {
      grid = createGrid([300, 300]);

      new TableResize(grid, [300, 300], vi.fn());

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300,
        bubbles: true }));

      const during = new Event('selectstart', { bubbles: true, cancelable: true });

      grid.dispatchEvent(during);

      expect(during.defaultPrevented).toBe(true);

      document.dispatchEvent(new PointerEvent('pointercancel', {}));

      const after = new Event('selectstart', { bubbles: true, cancelable: true });

      grid.dispatchEvent(after);

      expect(after.defaultPrevented).toBe(false);
      expect(handle.style.opacity).toBe('0');
    });

    it('marks the grid busy for the length of a drag', () => {
      grid = createGrid([300, 300]);

      new TableResize(grid, [300, 300], vi.fn());

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300,
        bubbles: true }));

      expect(isGridBusy(grid)).toBe(true);

      document.dispatchEvent(new PointerEvent('pointercancel', {}));

      expect(isGridBusy(grid)).toBe(false);
    });

    it('never writes user-select on the grid, which every cell inherits', () => {
      grid = createGrid([300, 300]);

      new TableResize(grid, [300, 300], vi.fn());

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;
      const before = grid.style.userSelect;

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300,
        bubbles: true }));

      expect(grid.style.userSelect).toBe(before);

      document.dispatchEvent(new PointerEvent('pointerup', {}));

      expect(grid.style.userSelect).toBe(before);
    });
  });

  describe('model-first width authority', () => {
    it('reports final widths through onChange that match applied DOM state', () => {
      grid = createGrid([300, 300]);
      const onChange = vi.fn();

      new TableResize(grid, [300, 300], onChange);

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 350 }));
      document.dispatchEvent(new PointerEvent('pointerup', {}));

      const reportedWidths = onChange.mock.calls[0][0] as number[];
      const cols = grid.querySelectorAll('colgroup col');
      const domWidths = Array.from(cols).map(col => parseInt((col as HTMLElement).style.width, 10));

      expect(reportedWidths).toEqual(domWidths);
    });

    it('constructor widths override existing DOM col widths', () => {
      grid = createGrid([300, 300]);

      new TableResize(grid, [200, 400], vi.fn());

      const cols = grid.querySelectorAll('colgroup col');
      const firstCol = cols[0] as HTMLElement;
      const secondCol = cols[1] as HTMLElement;

      expect(firstCol.style.width).toBe('200px');
      expect(secondCol.style.width).toBe('400px');
    });

    it('does not read from DOM during drag — uses internal state', () => {
      grid = createGrid([300, 300]);
      const onChange = vi.fn();

      new TableResize(grid, [300, 300], onChange);

      const handle = grid.querySelector('[data-blok-table-resize]') as HTMLElement;

      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, bubbles: true }));

      // Externally mutate DOM col width to something unexpected during drag
      const cols = grid.querySelectorAll('colgroup col');

      (cols[0] as HTMLElement).style.width = '999px';

      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 350 }));
      document.dispatchEvent(new PointerEvent('pointerup', {}));

      const reportedWidths = onChange.mock.calls[0][0] as number[];

      // Should be 300+50=350, not 999+50=1049 — proving internal state is used
      expect(reportedWidths[0]).toBe(350);
      expect(reportedWidths[1]).toBe(300);
    });
  });

  /**
   * The grid lives inside an `overflow-x: auto` scroll container, so ANY
   * absolutely-positioned child that pokes past the grid's right edge becomes
   * scrollable overflow — a table that fits its container would grow a
   * scrollbar and a right-edge haze. The last column's handle sits on the
   * table's own right border, so it is the one at risk.
   */
  describe('handle overhang (scroll overflow)', () => {
    const HANDLE_HIT_WIDTH = 3;

    const handleRightEdges = (gridEl: HTMLElement): number[] =>
      Array.from(gridEl.querySelectorAll<HTMLElement>('[data-blok-table-resize]'))
        .map(handle => parseFloat(handle.style.left) + HANDLE_HIT_WIDTH);

    it('no handle extends past the grid right edge', () => {
      const widths = [200, 300, 200];

      grid = createGrid(widths);
      new TableResize(grid, widths, vi.fn());

      const total = widths.reduce((sum, w) => sum + w, 0);

      handleRightEdges(grid).forEach((right) => {
        expect(right).toBeLessThanOrEqual(total);
      });
    });

    it('the last handle still reaches the grid right border (stays grabbable)', () => {
      const widths = [200, 300, 200];

      grid = createGrid(widths);
      new TableResize(grid, widths, vi.fn());

      const total = widths.reduce((sum, w) => sum + w, 0);
      const edges = handleRightEdges(grid);

      expect(edges[edges.length - 1]).toBe(total);
    });

    it('interior handles stay centred on their column border', () => {
      const widths = [200, 300, 200];

      grid = createGrid(widths);
      new TableResize(grid, widths, vi.fn());

      const handles = grid.querySelectorAll<HTMLElement>('[data-blok-table-resize]');

      expect(parseFloat(handles[0].style.left)).toBe(200 - 0.5 - HANDLE_HIT_WIDTH / 2);
      expect(parseFloat(handles[1].style.left)).toBe(500 - 0.5 - HANDLE_HIT_WIDTH / 2);
    });

    it('keeps the last handle inside the grid after a resize drag', () => {
      const widths = [200, 300, 200];

      grid = createGrid(widths);
      new TableResize(grid, widths, vi.fn());

      const handles = grid.querySelectorAll<HTMLElement>('[data-blok-table-resize]');
      const lastHandle = handles[2];

      lastHandle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 700, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 800 }));
      document.dispatchEvent(new PointerEvent('pointerup', {}));

      const total = 200 + 300 + 300;
      const edges = handleRightEdges(grid);

      expect(edges[edges.length - 1]).toBe(total);
      edges.forEach((right) => {
        expect(right).toBeLessThanOrEqual(total);
      });
    });
  });
  describe('selected cell edge', () => {
    const rect = (left: number, top: number, width: number, height: number): DOMRect =>
      ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) });

    /**
     * The cell selection draws its box as an overlay in the grid. Its rect
     * stands for the selected cell spanning x 0..301, y 100..200.
     */
    const addSelectionOverlay = (gridEl: HTMLElement): HTMLElement => {
      const overlay = document.createElement('div');

      overlay.setAttribute('data-blok-table-selection-overlay', '');
      Object.defineProperty(overlay, 'getBoundingClientRect', { value: () => rect(0, 100, 301, 100) });
      gridEl.appendChild(overlay);

      return overlay;
    };

    const setup = (): HTMLElement[] => {
      grid = createMultiRowGrid(3, [300, 300]);
      new TableResize(grid, [300, 300], vi.fn());

      const handles = Array.from(grid.querySelectorAll<HTMLElement>('[data-blok-table-resize]'));

      Object.defineProperty(handles[0], 'getBoundingClientRect', { value: () => rect(292, 0, 16, 300) });
      Object.defineProperty(handles[1], 'getBoundingClientRect', { value: () => rect(584, 0, 16, 300) });

      return handles;
    };

    it('hides the resize line while hovering the selected cell\'s inline-end border', () => {
      const [handle] = setup();

      addSelectionOverlay(grid);
      handle.dispatchEvent(new MouseEvent('mouseenter', { clientX: 300, clientY: 150 }));

      expect(handle.style.opacity).toBe('0');
    });

    it('shows the line on the same border outside the selected cell', () => {
      const [handle] = setup();

      addSelectionOverlay(grid);
      handle.dispatchEvent(new MouseEvent('mouseenter', { clientX: 300, clientY: 250 }));

      expect(handle.style.opacity).toBe('1');
    });

    it('shows the line on a border the selection does not end on', () => {
      const handles = setup();

      addSelectionOverlay(grid);
      handles[1].dispatchEvent(new MouseEvent('mouseenter', { clientX: 600, clientY: 150 }));

      expect(handles[1].style.opacity).toBe('1');
    });

    it('hides the line when the pointer moves along the border into the selected cell', () => {
      const [handle] = setup();

      addSelectionOverlay(grid);
      handle.dispatchEvent(new MouseEvent('mouseenter', { clientX: 300, clientY: 50 }));
      expect(handle.style.opacity).toBe('1');

      handle.dispatchEvent(new MouseEvent('mousemove', { clientX: 300, clientY: 150 }));

      expect(handle.style.opacity).toBe('0');
    });

    it('keeps the line hidden after a resize released on the selected cell\'s border', () => {
      const [handle] = setup();

      addSelectionOverlay(grid);
      handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, clientY: 150, bubbles: true }));
      vi.spyOn(handle, 'matches').mockReturnValue(true);
      document.dispatchEvent(new PointerEvent('pointerup', { clientX: 300, clientY: 150 }));

      expect(handle.style.opacity).toBe('0');
    });

    it('shows the line on hover when nothing is selected', () => {
      const [handle] = setup();

      handle.dispatchEvent(new MouseEvent('mouseenter', { clientX: 300, clientY: 150 }));

      expect(handle.style.opacity).toBe('1');
    });
  });

  describe('outer edge rounding', () => {
    it('rounds the inline-end corners of the last handle to the table radius', () => {
      grid = createGrid([200, 300, 200]);
      new TableResize(grid, [200, 300, 200], vi.fn());

      const handles = grid.querySelectorAll<HTMLElement>('[data-blok-table-resize]');
      const last = handles[2];

      expect(last.style.borderTopRightRadius).toBe('var(--blok-radius-table)');
      expect(last.style.borderBottomRightRadius).toBe('var(--blok-radius-table)');
      expect(last.style.borderTopLeftRadius).toBe('');
      expect(last.style.borderBottomLeftRadius).toBe('');
    });

    it('leaves interior handles square', () => {
      grid = createGrid([200, 300, 200]);
      new TableResize(grid, [200, 300, 200], vi.fn());

      const handles = grid.querySelectorAll<HTMLElement>('[data-blok-table-resize]');

      [handles[0], handles[1]].forEach(handle => {
        expect(handle.style.borderTopRightRadius).toBe('');
        expect(handle.style.borderBottomRightRadius).toBe('');
      });
    });

    it('rounds the left corners in RTL, where the last column ends at the left edge', () => {
      grid = createGrid([200, 300, 200]);
      const resize = new TableResize(grid, [200, 300, 200], vi.fn());
      const last = grid.querySelectorAll<HTMLElement>('[data-blok-table-resize]')[2];

      grid.style.direction = 'rtl';
      resize.reposition();

      expect(last.style.borderTopLeftRadius).toBe('var(--blok-radius-table)');
      expect(last.style.borderBottomLeftRadius).toBe('var(--blok-radius-table)');
      expect(last.style.borderTopRightRadius).toBe('');
      expect(last.style.borderBottomRightRadius).toBe('');
    });
  });
});
