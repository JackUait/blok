import { describe, it, expect } from 'vitest';
import { applyCellColors } from '../../../../src/tools/table/table-operations';

const ROW_ATTR = 'data-blok-table-row';
const CELL_ATTR = 'data-blok-table-cell';

const CELL_COL_ATTR = 'data-blok-table-cell-col';

const createTestGrid = (rows: number, cols: number): HTMLElement => {
  const grid = document.createElement('div');

  for (let r = 0; r < rows; r++) {
    const row = document.createElement('div');

    row.setAttribute(ROW_ATTR, '');

    for (let c = 0; c < cols; c++) {
      const cell = document.createElement('div');

      cell.setAttribute(CELL_ATTR, '');
      cell.setAttribute(CELL_COL_ATTR, String(c));
      row.appendChild(cell);
    }

    grid.appendChild(row);
  }

  return grid;
};

describe('applyCellColors', () => {
  it('applies background-color to cells with color in content', () => {
    const grid = createTestGrid(2, 2);
    const content = [
      [{ blocks: [], color: '#fbecdd' }, { blocks: [] }],
      [{ blocks: [] }, { blocks: [], color: '#e7f3f8' }],
    ];

    applyCellColors(grid, content);

    const rows = grid.querySelectorAll(`[${ROW_ATTR}]`);
    const cell00 = rows[0].querySelectorAll(`[${CELL_ATTR}]`)[0] as HTMLElement;
    const cell01 = rows[0].querySelectorAll(`[${CELL_ATTR}]`)[1] as HTMLElement;
    const cell10 = rows[1].querySelectorAll(`[${CELL_ATTR}]`)[0] as HTMLElement;
    const cell11 = rows[1].querySelectorAll(`[${CELL_ATTR}]`)[1] as HTMLElement;

    expect(cell00.style.backgroundColor).toBeTruthy();
    expect(cell01.style.backgroundColor).toBe('');
    expect(cell10.style.backgroundColor).toBe('');
    expect(cell11.style.backgroundColor).toBeTruthy();
  });

  it('clears background-color from cells without color', () => {
    const grid = createTestGrid(1, 1);
    const cell = grid.querySelector(`[${CELL_ATTR}]`) as HTMLElement;

    cell.style.backgroundColor = '#fbecdd';

    applyCellColors(grid, [[{ blocks: [] }]]);

    expect(cell.style.backgroundColor).toBe('');
  });

  it('applies text color to cells with textColor in content', () => {
    const grid = createTestGrid(2, 2);
    const content = [
      [{ blocks: [], textColor: '#787774' }, { blocks: [] }],
      [{ blocks: [] }, { blocks: [], textColor: '#d9730d' }],
    ];

    applyCellColors(grid, content);

    const rows = grid.querySelectorAll(`[${ROW_ATTR}]`);
    const cell00 = rows[0].querySelectorAll(`[${CELL_ATTR}]`)[0] as HTMLElement;
    const cell01 = rows[0].querySelectorAll(`[${CELL_ATTR}]`)[1] as HTMLElement;
    const cell10 = rows[1].querySelectorAll(`[${CELL_ATTR}]`)[0] as HTMLElement;
    const cell11 = rows[1].querySelectorAll(`[${CELL_ATTR}]`)[1] as HTMLElement;

    expect(cell00.style.color).toBeTruthy();
    expect(cell01.style.color).toBe('');
    expect(cell10.style.color).toBe('');
    expect(cell11.style.color).toBeTruthy();
  });

  it('clears text color from cells without textColor', () => {
    const grid = createTestGrid(1, 1);
    const cell = grid.querySelector(`[${CELL_ATTR}]`) as HTMLElement;

    cell.style.color = '#787774';

    applyCellColors(grid, [[{ blocks: [] }]]);

    expect(cell.style.color).toBe('');
  });

  it('applies both color and textColor together', () => {
    const grid = createTestGrid(1, 1);
    const content = [
      [{ blocks: [], color: '#fbecdd', textColor: '#d9730d' }],
    ];

    applyCellColors(grid, content);

    const cell = grid.querySelector(`[${CELL_ATTR}]`) as HTMLElement;

    expect(cell.style.backgroundColor).toBeTruthy();
    expect(cell.style.color).toBeTruthy();
  });
});

describe('applyCellColors — text on a cell color', () => {
  const paint = (cell: { color?: string; textColor?: string }): HTMLElement => {
    const grid = createTestGrid(1, 1);

    applyCellColors(grid, [[{ blocks: [], ...cell }]]);

    return grid.querySelector(`[${CELL_ATTR}]`) as HTMLElement;
  };

  // A saved cell color is a fixed hex from the theme it was picked in, so the
  // ink follows that theme, not the page's: light peach keeps a dark ink in dark mode.
  it('a preset text color on a light cell color uses the light deeper ink', () => {
    expect(paint({ color: '#fbecdd', textColor: '#c14c8a' }).style.color).toBe('rgb(133, 51, 94)');
  });

  it('a dark cell color uses the dark deeper ink, whichever theme the text was picked in', () => {
    expect(paint({ color: '#4d2f14', textColor: '#c14c8a' }).style.color).toBe('rgb(249, 157, 199)');
  });

  it('a light cell color with a dark-theme text color still uses the light ink', () => {
    expect(paint({ color: '#fbecdd', textColor: '#d45e99' }).style.color).toBe('rgb(133, 51, 94)');
  });

  it('a cell color that follows the theme gets the ink that follows the theme', () => {
    expect(paint({ color: 'var(--blok-color-orange-bg)', textColor: '#c14c8a' }).style.color).toBe('var(--blok-color-pink-text-on-fill)');
  });

  it('with no cell color the text keeps the saved color', () => {
    expect(paint({ textColor: '#c14c8a' }).style.color).toBe('rgb(193, 76, 138)');
  });

  it('a color that is not a preset is left as saved', () => {
    expect(paint({ color: '#fbecdd', textColor: '#123456' }).style.color).toBe('rgb(18, 52, 86)');
  });
});
