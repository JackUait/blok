import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { IconTableGripDots20 } from '../../../../src/components/icons';
import { TableRowColControls } from '../../../../src/tools/table/table-row-col-controls';
import { menuWidthPx } from '../../../../src/components/utils/popover/menu-width';

const CELL_ATTR = 'data-blok-table-cell';
const ROW_ATTR = 'data-blok-table-row';
const CELL_COL_ATTR = 'data-blok-table-cell-col';
const CELL_ROW_ATTR = 'data-blok-table-cell-row';
const GRIP_COL_ATTR = 'data-blok-table-grip-col';
const GRIP_ROW_ATTR = 'data-blok-table-grip-row';
const GRIP_VISIBLE_ATTR = 'data-blok-table-grip-visible';
const HIDE_DELAY_MS = 150;

/**
 * Create a minimal grid element with rows and cells for testing.
 * Mocks offsetWidth/offsetHeight/offsetTop so grip positioning works.
 * Stamps CELL_COL_ATTR and CELL_ROW_ATTR so getCellPosition() reads logical indices.
 */
const createGrid = (rows: number, cols: number, cellWidth = 100): HTMLElement => {
  const grid = document.createElement('div');

  grid.style.position = 'relative';

  for (let r = 0; r < rows; r++) {
    const row = document.createElement('div');

    row.setAttribute(ROW_ATTR, '');
    Object.defineProperty(row, 'offsetTop', { value: r * 40, configurable: true });
    Object.defineProperty(row, 'offsetHeight', { value: 40, configurable: true });

    for (let c = 0; c < cols; c++) {
      const cell = document.createElement('div');

      cell.setAttribute(CELL_ATTR, '');
      cell.setAttribute(CELL_COL_ATTR, String(c));
      cell.setAttribute(CELL_ROW_ATTR, String(r));
      cell.style.width = `${cellWidth}px`;
      Object.defineProperty(cell, 'offsetWidth', { value: cellWidth, configurable: true });
      row.appendChild(cell);
    }

    grid.appendChild(row);
  }

  document.body.appendChild(grid);

  return grid;
};

const getCell = (grid: HTMLElement, row: number, col: number): HTMLElement => {
  const rows = grid.querySelectorAll(`[${ROW_ATTR}]`);
  const cells = rows[row].querySelectorAll(`[${CELL_ATTR}]`);

  return cells[col] as HTMLElement;
};

const isGripVisible = (grip: HTMLElement): boolean => {
  return grip.hasAttribute(GRIP_VISIBLE_ATTR);
};

const simulateMouseEnter = (element: HTMLElement): void => {
  const event = new MouseEvent('mouseenter', { bubbles: false });

  element.dispatchEvent(event);
};

const simulateMouseLeave = (element: HTMLElement): void => {
  const event = new MouseEvent('mouseleave', { bubbles: false });

  element.dispatchEvent(event);
};

const simulateMouseOver = (element: HTMLElement): void => {
  const event = new MouseEvent('mouseover', { bubbles: true });

  element.dispatchEvent(event);
};

describe('TableRowColControls', () => {
  let grid: HTMLElement;
  let controls: TableRowColControls;

  const mockI18n = {
    t: vi.fn((key: string) => key),
    has: vi.fn(() => false),
    getEnglishTranslation: vi.fn((key: string) => key),
    getLocale: vi.fn(() => 'en'),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    controls?.destroy();
    grid?.remove();
    vi.restoreAllMocks();
  });

  describe('hover-based grip visibility', () => {
    it('shows row and column grips when hovering over a cell', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const cell = getCell(grid, 0, 1);

      simulateMouseOver(cell);

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);

      // Column grip 1 should be visible
      expect(isGripVisible(colGrips[1])).toBe(true);
      // Row grip 0 should be visible
      expect(isGripVisible(rowGrips[0])).toBe(true);
    });

    it('only shows grips for the hovered cell, not others', () => {
      grid = createGrid(2, 3);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 3,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const cell = getCell(grid, 1, 2);

      simulateMouseOver(cell);

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);

      // Only col grip 2 visible, others hidden
      expect(isGripVisible(colGrips[0])).toBe(false);
      expect(isGripVisible(colGrips[1])).toBe(false);
      expect(isGripVisible(colGrips[2])).toBe(true);

      // Only row grip 1 visible, other hidden
      expect(isGripVisible(rowGrips[0])).toBe(false);
      expect(isGripVisible(rowGrips[1])).toBe(true);
    });

    it('hides grips when mouse leaves the grid', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const cell = getCell(grid, 0, 0);

      simulateMouseOver(cell);

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);

      expect(isGripVisible(colGrips[0])).toBe(true);
      expect(isGripVisible(rowGrips[0])).toBe(true);

      // Mouse leaves grid
      simulateMouseLeave(grid);
      vi.advanceTimersByTime(HIDE_DELAY_MS + 10);

      // Grips should be hidden
      expect(isGripVisible(colGrips[0])).toBe(false);
      expect(isGripVisible(rowGrips[0])).toBe(false);
    });

    it('switches grips when hovering a different cell', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      // Hover cell (0,0)
      simulateMouseOver(getCell(grid, 0, 0));

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);

      expect(isGripVisible(colGrips[0])).toBe(true);
      expect(isGripVisible(rowGrips[0])).toBe(true);

      // Hover cell (1,1) — different row AND column
      simulateMouseOver(getCell(grid, 1, 1));

      // Previous grips should be hidden
      expect(isGripVisible(colGrips[0])).toBe(false);
      expect(isGripVisible(rowGrips[0])).toBe(false);

      // New grips should be visible
      expect(isGripVisible(colGrips[1])).toBe(true);
      expect(isGripVisible(rowGrips[1])).toBe(true);
    });

    it('does not show grips on focus (old behavior removed)', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const cell = getCell(grid, 0, 0);

      cell.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);

      // All grips should remain hidden
      colGrips.forEach(grip => expect(isGripVisible(grip)).toBe(false));
      rowGrips.forEach(grip => expect(isGripVisible(grip)).toBe(false));
    });
  });

  describe('caret cell grips stay visible while hovering elsewhere', () => {
    const createControls = (): void => {
      grid = createGrid(3, 3);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 3,
        getRowCount: () => 3,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });
    };

    const colGrip = (i: number): HTMLElement => grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`)[i];
    const rowGrip = (i: number): HTMLElement => grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`)[i];

    it('shows the pinned cell grips with no hover at all', () => {
      createControls();

      controls.pinCell({ row: 1, col: 2 });

      expect(isGripVisible(rowGrip(1))).toBe(true);
      expect(isGripVisible(colGrip(2))).toBe(true);
      expect(isGripVisible(rowGrip(0))).toBe(false);
      expect(isGripVisible(colGrip(0))).toBe(false);
    });

    it('keeps the pinned grips and adds the hovered cell grips', () => {
      createControls();
      controls.pinCell({ row: 0, col: 0 });

      simulateMouseOver(getCell(grid, 2, 1));

      expect(isGripVisible(rowGrip(0))).toBe(true);
      expect(isGripVisible(colGrip(0))).toBe(true);
      expect(isGripVisible(rowGrip(2))).toBe(true);
      expect(isGripVisible(colGrip(1))).toBe(true);

      simulateMouseOver(getCell(grid, 1, 2));

      expect(isGripVisible(rowGrip(2))).toBe(false);
      expect(isGripVisible(colGrip(1))).toBe(false);
      expect(isGripVisible(rowGrip(0))).toBe(true);
      expect(isGripVisible(colGrip(0))).toBe(true);
    });

    it('keeps the pinned grips after hovering the pinned row and moving away', () => {
      createControls();
      controls.pinCell({ row: 0, col: 0 });

      simulateMouseOver(getCell(grid, 0, 0));
      simulateMouseOver(getCell(grid, 2, 2));

      expect(isGripVisible(rowGrip(0))).toBe(true);
      expect(isGripVisible(colGrip(0))).toBe(true);
    });

    it('keeps the pinned grips after the pointer leaves the table', () => {
      createControls();
      controls.pinCell({ row: 0, col: 0 });

      simulateMouseOver(getCell(grid, 2, 2));
      simulateMouseLeave(grid);
      vi.advanceTimersByTime(HIDE_DELAY_MS + 10);

      expect(isGripVisible(rowGrip(0))).toBe(true);
      expect(isGripVisible(colGrip(0))).toBe(true);
      expect(isGripVisible(rowGrip(2))).toBe(false);
      expect(isGripVisible(colGrip(2))).toBe(false);
    });

    it('moves the pinned grips to the new caret cell', () => {
      createControls();
      controls.pinCell({ row: 0, col: 0 });

      controls.pinCell({ row: 2, col: 1 });

      expect(isGripVisible(rowGrip(0))).toBe(false);
      expect(isGripVisible(colGrip(0))).toBe(false);
      expect(isGripVisible(rowGrip(2))).toBe(true);
      expect(isGripVisible(colGrip(1))).toBe(true);
    });

    it('unpinning hides the grips unless the pointer is over them', () => {
      createControls();
      controls.pinCell({ row: 0, col: 0 });
      simulateMouseOver(getCell(grid, 0, 2));

      controls.pinCell(null);

      expect(isGripVisible(rowGrip(0))).toBe(true);
      expect(isGripVisible(colGrip(0))).toBe(false);
      expect(isGripVisible(colGrip(2))).toBe(true);
    });

    it('keeps the pinned grips after refresh() rebuilds them', () => {
      createControls();
      controls.pinCell({ row: 1, col: 1 });

      controls.refresh();

      expect(isGripVisible(rowGrip(1))).toBe(true);
      expect(isGripVisible(colGrip(1))).toBe(true);
    });
  });

  describe('public positionGrips', () => {
    it('positionGrips can be called externally to reposition grips', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      // Should not throw when called externally
      expect(() => controls.positionGrips()).not.toThrow();
    });

    it('centers column grips on the top border line', () => {
      const cellWidth = 100;

      grid = createGrid(2, 2, cellWidth);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);

      // The 1px top line spans y=0..1, so its centre is y=0.5px.
      // translate(-50%, -50%) handles offset from the center point.
      expect(colGrips[0].style.top).toBe('0.5px');
    });

    it('centers row grips on the left border line', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);

      // The 1px start line spans x=0..1, so its centre is x=0.5px.
      // translate(-50%, -50%) handles offset from the center point.
      expect(rowGrips[0].style.left).toBe('0.5px');
    });
  });

  describe('setGripsDisplay', () => {
    it('hides all grips when called with false', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      controls.setGripsDisplay(false);

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);

      colGrips.forEach(grip => expect(grip.style.display).toBe('none'));
      rowGrips.forEach(grip => expect(grip.style.display).toBe('none'));
    });

    it('restores all grips when called with true', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      controls.setGripsDisplay(false);
      controls.setGripsDisplay(true);

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);

      colGrips.forEach(grip => expect(grip.style.display).toBe(''));
      rowGrips.forEach(grip => expect(grip.style.display).toBe(''));
    });
  });

  describe('undisplayShownGrips', () => {
    const mountTall = (): HTMLElement[] => {
      grid = createGrid(60, 3);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 3,
        getRowCount: () => 60,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      return Array.from(grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}], [${GRIP_ROW_ATTR}]`));
    };
    /** What a click on a cell does to the grips. */
    const clickCell = (row: number, col: number): void => {
      controls.pinCell(null);
      controls.undisplayShownGrips({ row, col });
      controls.pinCell({ row, col });
      controls.setGripsDisplay(true);
    };

    it('writes only to the grips of the two cells when the caret box moves', () => {
      const grips = mountTall();

      clickCell(3, 1);
      const written = new Set<Node>();
      const observer = new MutationObserver(() => undefined);

      grips.forEach(grip => observer.observe(grip, { attributes: true, subtree: true }));
      clickCell(40, 2);
      observer.takeRecords().forEach(({ target }) => {
        written.add(grips.find(grip => grip.contains(target)) ?? target);
      });
      observer.disconnect();

      expect(written.size).toBe(4);
      expect(grips.filter(isGripVisible)).toHaveLength(2);
      expect(grips.every(grip => grip.style.display === '')).toBe(true);
    });

    it('cuts the fade of a grip that was just let go', () => {
      const grips = mountTall();

      controls.pinCell({ row: 3, col: 1 });
      controls.pinCell(null);
      controls.undisplayShownGrips({ row: 5, col: 0 });

      const undisplayed = grips.filter(grip => grip.style.display === 'none');

      expect(undisplayed.map(grip => grip.getAttribute(GRIP_COL_ATTR) ?? `row ${grip.getAttribute(GRIP_ROW_ATTR)}`))
        .toEqual(['0', '1', 'row 3', 'row 5']);
    });
  });

  describe('grip dot pattern', () => {
    it('draws the 6 dots of a grip when it first shows, and none before', () => {
      grid = createGrid(2, 3);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 3,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);

      expect(grid.querySelector(`[${GRIP_COL_ATTR}] svg, [${GRIP_ROW_ATTR}] svg`)).toBeNull();

      colGrips.forEach(grip => {
        grip.dispatchEvent(new FocusEvent('focus'));
        const svg = grip.querySelector('svg');

        expect(svg).not.toBeNull();
        expect(svg?.querySelectorAll('circle')).toHaveLength(6);
      });

      rowGrips.forEach(grip => {
        grip.dispatchEvent(new FocusEvent('focus'));
        const svg = grip.querySelector('svg');

        expect(svg).not.toBeNull();
        expect(svg?.querySelectorAll('circle')).toHaveLength(6);
      });
    });

    it('grip SVG has pointer-events-none so clicks pass through to grip', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);

      controls.restoreVisibleGrips(0, -1);

      const svg = colGrips[0].querySelector('svg');

      expect(svg).not.toBeNull();
      expect(svg?.getAttribute('fill')).toBe('currentColor');
    });

    it('grip SVG circles have correct attributes', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);

      controls.restoreVisibleGrips(0, -1);

      const circles = colGrips[0].querySelectorAll('circle');

      const canonical = new DOMParser().parseFromString(IconTableGripDots20, 'image/svg+xml');
      const canonicalRadii = Array.from(canonical.querySelectorAll('circle'), circle => circle.getAttribute('r'));

      expect(circles).toHaveLength(6);
      expect(Array.from(circles, circle => circle.getAttribute('r'))).toStrictEqual(canonicalRadii);
    });
  });

  describe('dimension-based grip expand/collapse', () => {
    it('column grips are created at idle height with translate centering', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const grip = colGrips[0];

      // Idle: a 14×2 pill
      expect(grip.style.width).toBe('18px');
      expect(grip.style.height).toBe('6px');
      // Uses translate for centering, not scale transforms
      expect(grip.style.transform).toBe('translate(-50%, -50%)');
    });

    it('row grips are created at idle width with translate centering', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);
      const grip = rowGrips[0];

      // Idle: a 2×14 pill
      expect(grip.style.width).toBe('6px');
      expect(grip.style.height).toBe('18px');
      expect(grip.style.transform).toBe('translate(-50%, -50%)');
    });

    it('column grip expands height on mouseenter', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const grip = colGrips[0];

      simulateMouseEnter(grip);

      expect(grip.style.height).toBe('14px');
      // Width stays constant
      expect(grip.style.width).toBe('22px');
      // Transform stays as translate, no scale
      expect(grip.style.transform).toBe('translate(-50%, -50%)');
    });

    it('column grip collapses height back to idle on mouseleave', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const grip = colGrips[0];

      simulateMouseEnter(grip);
      simulateMouseLeave(grip);

      expect(grip.style.height).toBe('6px');
    });

    it('row grip expands width on mouseenter', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);
      const grip = rowGrips[0];

      simulateMouseEnter(grip);

      expect(grip.style.width).toBe('14px');
      expect(grip.style.height).toBe('22px');
      expect(grip.style.transform).toBe('translate(-50%, -50%)');
    });

    it('row grip collapses width back to idle on mouseleave', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);
      const grip = rowGrips[0];

      simulateMouseEnter(grip);
      simulateMouseLeave(grip);

      expect(grip.style.width).toBe('6px');
    });

    it('grip retains bg-gray-300 after expand then collapse so pill stays visible', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const grip = colGrips[0];

      // Make grip visible by hovering a cell
      const cell = getCell(grid, 0, 0);

      simulateMouseOver(cell);
      expect(isGripVisible(grip)).toBe(true);
      expect(grip.style.height).toBe('6px');

      simulateMouseEnter(grip);
      expect(grip.style.height).toBe('14px');

      simulateMouseLeave(grip);
      expect(grip.style.height).toBe('6px');
    });

    it('column grip grows to 22px long on hover and back to 18px on leave', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const grip = colGrips[0];

      expect(grip.style.width).toBe('18px');

      simulateMouseEnter(grip);
      expect(grip.style.width).toBe('22px');

      simulateMouseLeave(grip);
      expect(grip.style.width).toBe('18px');
    });

    it('row grip grows to 22px long on hover and back to 18px on leave', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);
      const grip = rowGrips[0];

      expect(grip.style.height).toBe('18px');

      simulateMouseEnter(grip);
      expect(grip.style.height).toBe('22px');

      simulateMouseLeave(grip);
      expect(grip.style.height).toBe('18px');
    });
  });

  describe('drag hides all grips', () => {
    it('hides both row and column grips when dragging a row', () => {
      grid = createGrid(2, 3);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 3,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);

      // Pointerdown on a row grip to start tracking
      const rowGrip = rowGrips[0];

      rowGrip.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true,
        clientX: 0,
        clientY: 0,
      }));

      // Move pointer beyond drag threshold (10px)
      document.dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true,
        clientX: 0,
        clientY: 20,
      }));

      // ALL grips should be hidden — both row and column
      colGrips.forEach(grip => expect(grip.style.display).toBe('none'));
      rowGrips.forEach(grip => expect(grip.style.display).toBe('none'));

      // Clean up drag state
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    });

    it('hides both row and column grips when dragging a column', () => {
      grid = createGrid(2, 3);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 3,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);

      // Pointerdown on a column grip to start tracking
      const colGrip = colGrips[1];

      colGrip.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true,
        clientX: 50,
        clientY: 0,
      }));

      // Move pointer beyond drag threshold (10px)
      document.dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true,
        clientX: 70,
        clientY: 0,
      }));

      // ALL grips should be hidden — both row and column
      colGrips.forEach(grip => expect(grip.style.display).toBe('none'));
      rowGrips.forEach(grip => expect(grip.style.display).toBe('none'));

      // Clean up drag state
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    });

    it('restores all grips when drag ends', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);

      // Start a drag on a row grip
      rowGrips[0].dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true,
        clientX: 0,
        clientY: 0,
      }));
      document.dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true,
        clientX: 0,
        clientY: 20,
      }));

      // End the drag
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));

      // All grips should be restored
      colGrips.forEach(grip => expect(grip.style.display).toBe(''));
      rowGrips.forEach(grip => expect(grip.style.display).toBe(''));
    });
  });

  describe('grip click popover ordering', () => {
    it('popover is in the DOM before onGripClick fires so grip hiding does not break positioning', async () => {
      grid = createGrid(2, 2);

      let popoverInDomAtCallbackTime = false;

      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
        onGripClick: () => {
          // In the real app, onGripClick triggers cell selection which hides
          // all grips (display:none). The popover must already be positioned
          // (i.e. show() must have already run) by this point, otherwise
          // getBoundingClientRect on the hidden grip returns {0,0,0,0}.
          popoverInDomAtCallbackTime = document.querySelector('[data-blok-popover-opened]') !== null;

          // Simulate what the real app does: hide all grips
          controls.setGripsDisplay(false);
        },
      });

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);

      // Simulate a click (pointerdown → pointerup with no drag).
      // beginTracking returns a Promise that resolves on pointerup.
      // The .then() callback (which calls openPopover) runs asynchronously.
      colGrips[0].dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true,
        clientX: 50,
        clientY: 0,
      }));
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));

      // Flush microtask queue so the .then() callback runs
      await vi.waitFor(() => {
        expect(popoverInDomAtCallbackTime).toBe(true);
      });
    });
  });

  describe('hideAllGrips', () => {
    it('immediately hides all visible grips without delay', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      // Show grips by hovering
      simulateMouseOver(getCell(grid, 0, 0));

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);

      expect(isGripVisible(colGrips[0])).toBe(true);
      expect(isGripVisible(rowGrips[0])).toBe(true);

      // Hide all immediately (no timer needed)
      controls.hideAllGrips();

      expect(isGripVisible(colGrips[0])).toBe(false);
      expect(isGripVisible(rowGrips[0])).toBe(false);
    });
  });

  describe('grip menu width', () => {
    it.each([['col', 'table-column-menu'], ['row', 'table-row-menu']] as const)('the %s menu opens at its table width, in the editor locale', async (type, id) => {
      mockI18n.getLocale.mockReturnValue(type === 'col' ? 'ta' : 'ka');
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const grip = grid.querySelectorAll<HTMLElement>(`[${type === 'col' ? GRIP_COL_ATTR : GRIP_ROW_ATTR}]`)[0];

      grip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 0, clientY: 0 }));
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));

      const popover = await vi.waitFor(() => {
        const found = document.querySelector<HTMLElement>('[data-blok-popover-opened]');

        if (found === null) throw new Error('no menu');

        return found;
      });

      const locale = type === 'col' ? 'ta' : 'ka';

      expect(popover.style.getPropertyValue('--width')).toBe(menuWidthPx(id, locale));
      expect(menuWidthPx(id, locale)).not.toBe('265px');
    });
  });

  describe('grip menu search', () => {
    it.each(['col', 'row'] as const)('the %s menu opens with a "Search actions" field', async (type) => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const grip = grid.querySelectorAll<HTMLElement>(`[${type === 'col' ? GRIP_COL_ATTR : GRIP_ROW_ATTR}]`)[0];

      grip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 0, clientY: 0 }));
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));

      await vi.waitFor(() => {
        expect(document.querySelector('[data-blok-popover-opened]')).not.toBeNull();
      });

      const input = document.querySelector<HTMLInputElement>('[data-blok-popover-opened] input');

      expect(input?.placeholder).toBe('tools.database.searchActions');
      expect(document.querySelector('[data-blok-popover-opened]')?.getAttribute('data-blok-popover-custom-class')).toBe('blok-table-menu');
    });
  });

  describe('grip menu shortcut', () => {
    it('Cmd/Ctrl+D in the open column menu duplicates the column', async () => {
      const onAction = vi.fn();

      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction,
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const grip = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`)[1];

      grip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 0, clientY: 0 }));
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));

      await vi.waitFor(() => {
        expect(document.querySelector('[data-blok-popover-opened]')).not.toBeNull();
      });

      const input = document.querySelector<HTMLInputElement>('[data-blok-popover-opened] input');
      const isMac = process.platform === 'darwin';

      input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', metaKey: isMac, ctrlKey: !isMac, bubbles: true, cancelable: true }));

      expect(onAction).toHaveBeenCalledWith({ type: 'duplicate-col', index: 1 });
    });
  });

  describe('grip stays expanded while popover is open', () => {
    it('column grip remains at expanded size (14px height) while popover is open', async () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const grip = colGrips[0];

      // Click the grip to open popover (pointerdown → pointerup)
      grip.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true,
        clientX: 50,
        clientY: 0,
      }));
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));

      // Wait for popover to open (async .then() callback)
      await vi.waitFor(() => {
        expect(document.querySelector('[data-blok-popover-opened]')).not.toBeNull();
      });

      // Grip should be expanded (14px height) while popover is open
      expect(grip.style.height).toBe('14px');
      expect(grip.style.width).toBe('22px');
    });

    it('clicking the open grip again keeps the same menu open instead of rebuilding it', async () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const grip = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`)[0];
      const click = (): void => {
        grip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 50, clientY: 0 }));
        document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      };

      click();

      await vi.waitFor(() => {
        expect(document.querySelector('[data-blok-popover-opened]')).not.toBeNull();
      });

      const firstMenu = document.querySelector('[data-blok-popover-opened]');

      click();
      await vi.advanceTimersByTimeAsync(0);

      expect(document.querySelector('[data-blok-popover-opened]')).toBe(firstMenu);
      expect(firstMenu?.isConnected).toBe(true);
    });

    it('row grip remains at expanded size (14px width) while popover is open', async () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);
      const grip = rowGrips[0];

      // Click the grip to open popover
      grip.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true,
        clientX: 0,
        clientY: 20,
      }));
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));

      // Wait for popover to open
      await vi.waitFor(() => {
        expect(document.querySelector('[data-blok-popover-opened]')).not.toBeNull();
      });

      // Grip should be expanded (14px width) while popover is open
      expect(grip.style.width).toBe('14px');
      expect(grip.style.height).toBe('22px');
    });

    it('grip with popover stays visible when setGripsDisplay(false) is called', async () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
        onGripClick: () => {
          // Simulate what the real app does: when a grip is clicked,
          // cell selection happens and calls setGripsDisplay(false)
          controls.setGripsDisplay(false);
        },
      });

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const activeGrip = colGrips[0];
      const otherGrip = colGrips[1];

      // Click the grip to open popover
      activeGrip.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true,
        clientX: 50,
        clientY: 0,
      }));
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));

      // Wait for popover to open
      await vi.waitFor(() => {
        expect(document.querySelector('[data-blok-popover-opened]')).not.toBeNull();
      });

      // The grip with the popover should still be visible (not display:none)
      expect(activeGrip.style.display).not.toBe('none');
      // Other grips should be hidden
      expect(otherGrip.style.display).toBe('none');
    });

    it('grip stays visible after refresh() is called while popover is open', async () => {
      grid = createGrid(2, 3);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 3,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const colGripsBefore = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const firstGrip = colGripsBefore[0];

      // Click the first column grip to open popover
      firstGrip.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true,
        clientX: 50,
        clientY: 0,
      }));
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));

      // Wait for popover to open
      await vi.waitFor(() => {
        expect(document.querySelector('[data-blok-popover-opened]')).not.toBeNull();
      });

      // Verify grip is active before refresh
      expect(isGripVisible(firstGrip)).toBe(true);

      // Simulate what handleRowColAction does: call refresh() while popover is open.
      // This is triggered by heading toggle click in the real app.
      controls.refresh();

      // After refresh(), new grips are created. The grip at index 0 should
      // still be visible with active classes since the popover is still open.
      const colGripsAfter = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const newFirstGrip = colGripsAfter[0];

      expect(newFirstGrip).not.toBe(firstGrip); // Must be a new DOM element
      expect(isGripVisible(newFirstGrip)).toBe(true);
      expect(newFirstGrip.className).toContain('bg-blue-500');
      expect(newFirstGrip.className).toContain('opacity-100');
    });

    it('grip stays visible when setGripsDisplay(false) then setGripsDisplay(true) is called during onGripClick', async () => {
      grid = createGrid(3, 3);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 3,
        getRowCount: () => 3,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
        onGripClick: () => {
          // Simulate the real index.ts flow:
          // onSelectionActiveChange(true) → setGripsDisplay(false)
          controls.setGripsDisplay(false);
          // onSelectionRangeChange → setGripsDisplay(true)
          controls.setGripsDisplay(true);
        },
      });

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const activeGrip = colGrips[1];

      // Click the grip to open popover
      activeGrip.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true,
        clientX: 150,
        clientY: 0,
      }));
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));

      // Wait for popover to open
      await vi.waitFor(() => {
        expect(document.querySelector('[data-blok-popover-opened]')).not.toBeNull();
      });

      // The grip must still be visible (active classes, not hidden)
      expect(activeGrip.style.display).not.toBe('none');
      expect(isGripVisible(activeGrip)).toBe(true);
      expect(activeGrip.className).toContain('opacity-100');
    });
  });

  describe('grip entry animation', () => {
    // Size is in the transition list, so a reveal that also changed the size
    // would play as a pale blob shrinking into the pill. Only opacity may fade.
    it('reveals grips at their idle size, after the pointer left and came back', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      simulateMouseOver(getCell(grid, 0, 0));
      simulateMouseLeave(grid);
      vi.advanceTimersByTime(HIDE_DELAY_MS + 10);

      const colGrip = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`)[0];
      const rowGrip = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`)[0];
      const idle = { height: colGrip.style.height, width: rowGrip.style.width };

      simulateMouseOver(getCell(grid, 0, 0));

      expect(isGripVisible(colGrip)).toBe(true);
      expect({ height: colGrip.style.height, width: rowGrip.style.width }).toEqual(idle);
    });

    it('skips opacity transition when switching grips while already inside table', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      // First hover: mouse enters table — grips appear (with transition)
      simulateMouseOver(getCell(grid, 0, 0));

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);

      // Set up spy: when the code reads offsetHeight for reflow,
      // capture the transition value at that moment
      let transitionDuringReflow = '';

      Object.defineProperty(colGrips[1], 'offsetHeight', {
        get: () => {
          transitionDuringReflow = colGrips[1].style.transition;

          return 0;
        },
        configurable: true,
      });

      // Second hover: move to different column (still inside table)
      simulateMouseOver(getCell(grid, 0, 1));

      // During the reflow, transition should have been 'none' (animation bypassed)
      expect(transitionDuringReflow).toBe('none');
      // After operation, transition should be restored
      expect(colGrips[1].style.transition).toBe('');
    });

    it('skips opacity transition on the old grip when switching cells', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      // First hover: mouse enters table
      simulateMouseOver(getCell(grid, 0, 0));

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);

      // Spy on old grip: capture transition value during reflow
      let transitionDuringReflow = '';

      Object.defineProperty(colGrips[0], 'offsetHeight', {
        get: () => {
          transitionDuringReflow = colGrips[0].style.transition;

          return 0;
        },
        configurable: true,
      });

      // Move to different column — old grip (col 0) should hide without animation
      simulateMouseOver(getCell(grid, 0, 1));

      expect(transitionDuringReflow).toBe('none');
      expect(colGrips[0].style.transition).toBe('');
    });

    it('restores transition after mouse leaves and re-enters the table', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      // Enter table
      simulateMouseOver(getCell(grid, 0, 0));

      // Leave table and wait for hide delay
      simulateMouseLeave(grid);
      vi.advanceTimersByTime(HIDE_DELAY_MS + 10);

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);

      // Set up spy: on re-entry, offsetHeight should NOT be read
      // (because we're entering fresh, transition should play normally)
      let offsetHeightRead = false;

      Object.defineProperty(colGrips[0], 'offsetHeight', {
        get: () => {
          offsetHeightRead = true;

          return 0;
        },
        configurable: true,
      });

      // Re-enter table — should animate (not bypass transition)
      simulateMouseOver(getCell(grid, 0, 0));

      expect(offsetHeightRead).toBe(false);
    });
  });

  describe('grip styling (original behavior)', () => {
    it('row grips do not have position: relative (no pseudo-element hit area expansion)', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);
      const grip = rowGrips[0];

      // Original behavior: no position: relative (pseudo-element approach removed)
      expect(grip.style.position).not.toBe('relative');
    });

    it('column grips do not have position: relative (no pseudo-element hit area expansion)', () => {
      grid = createGrid(2, 2);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 2,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);
      const grip = colGrips[0];

      // Original behavior: no position: relative (pseudo-element approach removed)
      expect(grip.style.position).not.toBe('relative');
    });
  });

  describe('getCellPosition with merged cells', () => {
    /**
     * Build a 3-column grid where row 1 has a colspan=2 origin cell at logical
     * col 0 (spanning cols 0–1) and a regular cell at logical col 2.
     *
     * DOM structure:
     *   Row 0: <td col=0> <td col=1> <td col=2>   (3 physical cells)
     *   Row 1: <td col=0 colspan=2> <td col=2>    (2 physical cells, logical cols 0 and 2)
     *
     * The bug: hovering the last cell in row 1 returns physical index 1,
     * which activates colGrip[1] instead of the correct colGrip[2].
     */
    const createMergedGrid = (): HTMLElement => {
      const grid = document.createElement('div');

      grid.style.position = 'relative';

      // Row 0 — 3 regular cells at logical cols 0, 1, 2
      const row0 = document.createElement('div');

      row0.setAttribute(ROW_ATTR, '');
      Object.defineProperty(row0, 'offsetTop', { value: 0, configurable: true });
      Object.defineProperty(row0, 'offsetHeight', { value: 40, configurable: true });

      for (let c = 0; c < 3; c++) {
        const cell = document.createElement('div');

        cell.setAttribute(CELL_ATTR, '');
        cell.setAttribute(CELL_COL_ATTR, String(c));
        cell.setAttribute(CELL_ROW_ATTR, '0');
        Object.defineProperty(cell, 'offsetWidth', { value: 100, configurable: true });
        row0.appendChild(cell);
      }

      // Row 1 — colspan=2 origin at logical col 0, then regular cell at logical col 2
      const row1 = document.createElement('div');

      row1.setAttribute(ROW_ATTR, '');
      Object.defineProperty(row1, 'offsetTop', { value: 40, configurable: true });
      Object.defineProperty(row1, 'offsetHeight', { value: 40, configurable: true });

      const mergedCell = document.createElement('div');

      mergedCell.setAttribute(CELL_ATTR, '');
      mergedCell.setAttribute(CELL_COL_ATTR, '0');
      mergedCell.setAttribute(CELL_ROW_ATTR, '1');
      Object.defineProperty(mergedCell, 'offsetWidth', { value: 200, configurable: true });
      row1.appendChild(mergedCell);

      const lastCell = document.createElement('div');

      lastCell.setAttribute(CELL_ATTR, '');
      lastCell.setAttribute(CELL_COL_ATTR, '2');
      lastCell.setAttribute(CELL_ROW_ATTR, '1');
      Object.defineProperty(lastCell, 'offsetWidth', { value: 100, configurable: true });
      row1.appendChild(lastCell);

      grid.appendChild(row0);
      grid.appendChild(row1);
      document.body.appendChild(grid);

      return grid;
    };

    it('shows the correct column grip (logical col 2) when hovering a cell after a colspan=2 cell', () => {
      grid = createMergedGrid();
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 3,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      // The last cell in row 1 is at physical index 1, but logical col 2.
      // Hovering it should activate colGrip[2], not colGrip[1].
      const row1 = grid.querySelectorAll(`[${ROW_ATTR}]`)[1];
      const cells = row1.querySelectorAll(`[${CELL_ATTR}]`);
      const lastCellInRow1 = cells[1] as HTMLElement; // physical index 1, logical col 2

      simulateMouseOver(lastCellInRow1);

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);

      // colGrip[2] must be visible — the logical column of lastCellInRow1
      expect(isGripVisible(colGrips[2])).toBe(true);
      // colGrip[1] must NOT be visible — the (wrong) physical index
      expect(isGripVisible(colGrips[1])).toBe(false);
    });

    it('shows the correct row grip (logical row 1) when hovering a cell in a merged row', () => {
      grid = createMergedGrid();
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 3,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      const row1 = grid.querySelectorAll(`[${ROW_ATTR}]`)[1];
      const cells = row1.querySelectorAll(`[${CELL_ATTR}]`);
      const lastCellInRow1 = cells[1] as HTMLElement;

      simulateMouseOver(lastCellInRow1);

      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);

      // rowGrip[1] should be visible — the logical row of row1
      expect(isGripVisible(rowGrips[1])).toBe(true);
      expect(isGripVisible(rowGrips[0])).toBe(false);
    });
  });

  describe('grips over a cell merged across rows and columns', () => {
    const ROW_HEIGHT = 40;
    const COL_WIDTH = 100;

    /**
     * 3x3 table, origin (0,0) with rowspan 3 and colspan 2.
     * Rows 1 and 2 only hold their col-2 cell; the origin <td> sits in row 0's <tr>.
     */
    const createSpanGrid = (): { table: HTMLTableElement; origin: HTMLTableCellElement } => {
      const table = document.createElement('table');
      const colgroup = document.createElement('colgroup');
      const tbody = document.createElement('tbody');

      for (let c = 0; c < 3; c++) {
        const col = document.createElement('col');

        Object.defineProperty(col, 'offsetWidth', { value: COL_WIDTH, configurable: true });
        colgroup.appendChild(col);
      }

      table.appendChild(colgroup);
      table.appendChild(tbody);
      table.getBoundingClientRect = vi.fn().mockReturnValue(new DOMRect(0, 0, 3 * COL_WIDTH, 3 * ROW_HEIGHT));

      const origin = document.createElement('td');

      origin.setAttribute(CELL_ATTR, '');
      origin.setAttribute(CELL_ROW_ATTR, '0');
      origin.setAttribute(CELL_COL_ATTR, '0');
      origin.rowSpan = 3;
      origin.colSpan = 2;
      origin.getBoundingClientRect = vi.fn().mockReturnValue(new DOMRect(0, 0, 2 * COL_WIDTH, 3 * ROW_HEIGHT));

      for (let r = 0; r < 3; r++) {
        const tr = document.createElement('tr');

        tr.setAttribute(ROW_ATTR, '');
        Object.defineProperty(tr, 'offsetTop', { value: r * ROW_HEIGHT, configurable: true });
        Object.defineProperty(tr, 'offsetHeight', { value: ROW_HEIGHT, configurable: true });
        tr.getBoundingClientRect = vi.fn().mockReturnValue(new DOMRect(0, r * ROW_HEIGHT, 3 * COL_WIDTH, ROW_HEIGHT));

        if (r === 0) {
          tr.appendChild(origin);
        }

        const cell = document.createElement('td');

        cell.setAttribute(CELL_ATTR, '');
        cell.setAttribute(CELL_ROW_ATTR, String(r));
        cell.setAttribute(CELL_COL_ATTR, '2');
        tr.appendChild(cell);
        tbody.appendChild(tr);
      }

      document.body.appendChild(table);

      return { table, origin };
    };

    const mountControls = (table: HTMLElement): TableRowColControls => new TableRowColControls({
      grid: table,
      getColumnCount: () => 3,
      getRowCount: () => 3,
      isHeadingRow: () => false,
      isHeadingColumn: () => false,
      onAction: vi.fn(),
      onClearContents: vi.fn(),
      onColorChange: vi.fn(),
      i18n: mockI18n,
    });

    const visibleRowGrips = (table: HTMLElement): string[] =>
      Array.from(table.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}][${GRIP_VISIBLE_ATTR}]`))
        .map(g => g.getAttribute(GRIP_ROW_ATTR) ?? '');

    const visibleColGrips = (table: HTMLElement): string[] =>
      Array.from(table.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}][${GRIP_VISIBLE_ATTR}]`))
        .map(g => g.getAttribute(GRIP_COL_ATTR) ?? '');

    it('places each row grip inside its own row, not on the merged cell centre', () => {
      const { table } = createSpanGrid();

      grid = table;
      controls = mountControls(table);

      const rowGrips = table.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);

      expect(rowGrips[0].style.top).toBe('20px');
      expect(rowGrips[1].style.top).toBe('60px');
      expect(rowGrips[2].style.top).toBe('100px');
    });

    const rowGripTop = (table: HTMLElement, i: number): string =>
      table.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`)[i].style.top;

    const colGripLeft = (table: HTMLElement, i: number): string =>
      table.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`)[i].style.left;

    it('shows one row grip and one column grip wherever the pointer is inside the merged cell', () => {
      const { table, origin } = createSpanGrid();

      grid = table;
      controls = mountControls(table);

      origin.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: 150, clientY: 100 }));
      expect(visibleRowGrips(table)).toEqual(['0']);
      expect(visibleColGrips(table)).toEqual(['0']);

      origin.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 20, clientY: 10 }));
      expect(visibleRowGrips(table)).toEqual(['0']);
      expect(visibleColGrips(table)).toEqual(['0']);
    });

    it('centres the hovered merged cell grips on the merged cell', () => {
      const { table, origin } = createSpanGrid();

      grid = table;
      controls = mountControls(table);

      origin.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: 150, clientY: 100 }));

      expect(rowGripTop(table, 0)).toBe('60px');
      expect(colGripLeft(table, 0)).toBe('100px');
    });

    it('puts the grip back on its own row once a plain cell of that row is hovered', () => {
      const { table, origin } = createSpanGrid();

      grid = table;
      controls = mountControls(table);

      origin.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: 50, clientY: 60 }));
      table.querySelectorAll<HTMLElement>(`[${CELL_ROW_ATTR}="0"][${CELL_COL_ATTR}="2"]`)[0]
        .dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: 250, clientY: 10 }));

      expect(visibleRowGrips(table)).toEqual(['0']);
      expect(rowGripTop(table, 0)).toBe('20px');
    });

    it('centres the pinned grips of a merged caret cell and shows no others', () => {
      const { table } = createSpanGrid();

      grid = table;
      controls = mountControls(table);
      controls.pinCell({ row: 0, col: 0, rowSpan: 3, colSpan: 2 });

      expect(visibleRowGrips(table)).toEqual(['0']);
      expect(visibleColGrips(table)).toEqual(['0']);
      expect(rowGripTop(table, 0)).toBe('60px');
      expect(colGripLeft(table, 0)).toBe('100px');
    });

    it('keeps the pinned column grip on one column when rows sit above the merged cell', () => {
      const { table } = createSpanGrid();

      grid = table;
      controls = mountControls(table);
      controls.pinCell({ row: 1, col: 0, rowSpan: 2, colSpan: 2 });

      expect(colGripLeft(table, 0)).toBe('50px');
    });

    it('keeps the hovered column grip on one column when rows sit above the merged cell', () => {
      const { table, origin } = createSpanGrid();

      grid = table;
      controls = mountControls(table);
      origin.setAttribute(CELL_ROW_ATTR, '1');

      origin.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: 150, clientY: 100 }));

      expect(colGripLeft(table, 0)).toBe('50px');
    });

    it('keeps a single pair when the pointer moves inside the pinned merged cell', () => {
      const { table, origin } = createSpanGrid();

      grid = table;
      controls = mountControls(table);
      controls.pinCell({ row: 0, col: 0, rowSpan: 3, colSpan: 2 });

      origin.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 150, clientY: 100 }));

      expect(visibleRowGrips(table)).toEqual(['0']);
      expect(visibleColGrips(table)).toEqual(['0']);
      expect(rowGripTop(table, 0)).toBe('60px');
    });

    it('hides the pinned merged grip while a row it covers is hovered elsewhere, so two grips never stack', () => {
      const { table } = createSpanGrid();

      grid = table;
      controls = mountControls(table);
      controls.pinCell({ row: 0, col: 0, rowSpan: 3, colSpan: 2 });

      table.querySelectorAll<HTMLElement>(`[${CELL_ROW_ATTR}="1"][${CELL_COL_ATTR}="2"]`)[0]
        .dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: 250, clientY: 60 }));

      expect(visibleRowGrips(table)).toEqual(['1']);
      expect(visibleColGrips(table)).toEqual(['0', '2']);
    });

    it('hides the pinned plain-cell grip while a merged cell covering its row is hovered', () => {
      const { table, origin } = createSpanGrid();

      grid = table;
      controls = mountControls(table);
      controls.pinCell({ row: 1, col: 2 });

      origin.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: 50, clientY: 10 }));

      expect(visibleRowGrips(table)).toEqual(['0']);
      expect(visibleColGrips(table)).toEqual(['0', '2']);
    });

    it('opens the merged grip menu for the whole span', async () => {
      const { table, origin } = createSpanGrid();
      const onAction = vi.fn();

      grid = table;
      controls = new TableRowColControls({
        grid: table,
        getColumnCount: () => 3,
        getRowCount: () => 4,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction,
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      origin.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: 150, clientY: 100 }));

      const rowGrip = table.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`)[0];

      rowGrip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 0, clientY: 60 }));
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 0, clientY: 60 }));
      await vi.runAllTimersAsync();

      const deleteItem = Array.from(document.querySelectorAll<HTMLElement>('[data-blok-popover-item]'))
        .find(item => item.textContent?.includes('tools.table.deleteRow'));

      deleteItem?.click();

      expect(onAction).toHaveBeenCalledWith({ type: 'delete-row', index: 0, count: 3 });
    });

    it('resolves the merged cell as a unit when a locked grip is released over it', () => {
      const { table, origin } = createSpanGrid();

      grid = table;
      controls = mountControls(table);
      controls.setActiveGrip('row', 2);

      origin.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 150, clientY: 60 }));

      expect(visibleRowGrips(table)).toEqual(['0']);
      expect(visibleColGrips(table)).toEqual(['0']);
      expect(rowGripTop(table, 0)).toBe('60px');
    });
  });

  describe('setActiveGrip', () => {
    it('cancels pending scheduleHideAll timer when locking a grip', () => {
      grid = createGrid(2, 3);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 3,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      // Hover a cell to show grips, then leave to start scheduleHideAll
      simulateMouseOver(getCell(grid, 0, 0));
      simulateMouseLeave(grid);

      // scheduleHideAll is now pending (150ms timer)
      // Lock a grip before the timer fires
      controls.setActiveGrip('col', 1);

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);

      expect(isGripVisible(colGrips[1])).toBe(true);

      // Advance past the scheduleHideAll delay — the timer should have been cancelled
      vi.advanceTimersByTime(HIDE_DELAY_MS + 50);

      // The locked grip must still be visible (timer was cancelled by setActiveGrip)
      expect(isGripVisible(colGrips[1])).toBe(true);
    });

    it('registers pointerdown unlock listener synchronously', () => {
      grid = createGrid(2, 3);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 3,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      controls.setActiveGrip('col', 1);

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);

      expect(isGripVisible(colGrips[1])).toBe(true);

      // Dispatch pointerdown on document WITHOUT advancing RAF timers.
      // If the listener is registered synchronously, it should fire immediately.
      document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));

      // The grip should now be unlocked and hidden
      expect(isGripVisible(colGrips[1])).toBe(false);
    });

    it('does not block hover after grip is unlocked by clicking outside', () => {
      grid = createGrid(2, 3);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 3,
        getRowCount: () => 2,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: vi.fn(),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });

      // Lock a grip
      controls.setActiveGrip('col', 1);

      // Unlock by clicking outside (pointerdown on document)
      document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));

      // Now hover a cell — grips should respond
      simulateMouseOver(getCell(grid, 0, 2));

      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);

      // Column grip 2 should be visible (not blocked by stale lock)
      expect(isGripVisible(colGrips[2])).toBe(true);
    });
  });

  describe('after a row or column drop, with the pointer still', () => {
    afterEach(() => {
      Reflect.deleteProperty(document, 'elementsFromPoint');
    });

    /** A grip drag from `from` to `to`; the move selects the landed row or column, as the table does. */
    const dragGrip = (grip: HTMLElement, from: [number, number], to: [number, number], under: HTMLElement, over: Element[] = []): void => {
      grip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: from[0], clientY: from[1] }));
      document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: to[0], clientY: to[1] }));
      // jsdom has no hit testing.
      Object.defineProperty(document, 'elementsFromPoint', { value: () => [...over, under], configurable: true });
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: to[0], clientY: to[1] }));
    };

    const mount = (onMove: (action: { type: string; toIndex?: number }) => void): void => {
      grid = createGrid(4, 3);
      controls = new TableRowColControls({
        grid,
        getColumnCount: () => 3,
        getRowCount: () => 4,
        isHeadingRow: () => false,
        isHeadingColumn: () => false,
        onAction: (action) => onMove(action),
        onClearContents: vi.fn(),
        onColorChange: vi.fn(),
        i18n: mockI18n,
      });
    };

    it('shows the column grip of the cell under the pointer next to the moved row', () => {
      mount((action) => {
        if (action.type === 'move-row' && action.toIndex !== undefined) {
          controls.setActiveGrip('row', action.toIndex);
        }
      });
      simulateMouseOver(getCell(grid, 1, 0));
      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);
      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);

      dragGrip(rowGrips[1], [0, 60], [30, 150], getCell(grid, 3, 0));

      expect(isGripVisible(colGrips[0])).toBe(true);
      expect(isGripVisible(colGrips[1])).toBe(false);
      expect(isGripVisible(rowGrips[3])).toBe(true);
      expect(isGripVisible(rowGrips[1])).toBe(false);
    });

    it('shows the row grip of the cell under the pointer next to the moved column', () => {
      mount((action) => {
        if (action.type === 'move-col' && action.toIndex !== undefined) {
          controls.setActiveGrip('col', action.toIndex);
        }
      });
      simulateMouseOver(getCell(grid, 0, 0));
      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);
      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);

      dragGrip(colGrips[0], [50, 0], [280, 15], getCell(grid, 0, 2));

      expect(isGripVisible(rowGrips[0])).toBe(true);
      expect(isGripVisible(colGrips[2])).toBe(true);
      expect(isGripVisible(rowGrips[1])).toBe(false);
    });

    it('finds the cell under a table control the pointer rests on, such as the hidden full screen button', () => {
      mount((action) => {
        if (action.type === 'move-col' && action.toIndex !== undefined) {
          controls.setActiveGrip('col', action.toIndex);
        }
      });
      simulateMouseOver(getCell(grid, 0, 0));
      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);
      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);

      dragGrip(colGrips[0], [50, 0], [280, 15], getCell(grid, 0, 2), [document.createElement('button')]);

      expect(isGripVisible(rowGrips[0])).toBe(true);
    });

    it('hides that grip when the pointer leaves the table, and keeps the moved row\'s grip', () => {
      mount((action) => {
        if (action.type === 'move-row' && action.toIndex !== undefined) {
          controls.setActiveGrip('row', action.toIndex);
        }
      });
      simulateMouseOver(getCell(grid, 1, 0));
      const rowGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_ROW_ATTR}]`);
      const colGrips = grid.querySelectorAll<HTMLElement>(`[${GRIP_COL_ATTR}]`);

      dragGrip(rowGrips[1], [0, 60], [30, 150], getCell(grid, 3, 0));
      simulateMouseLeave(grid);
      vi.advanceTimersByTime(HIDE_DELAY_MS + 10);

      expect(isGripVisible(colGrips[0])).toBe(false);
      expect(isGripVisible(rowGrips[3])).toBe(true);
    });
  });
});
