import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TableRowColControls } from '../../../../src/tools/table/table-row-col-controls';

const i18n = { t: (key: string) => key, has: () => false, getEnglishTranslation: (key: string) => key, getLocale: () => 'en' };

const createGrid = (): HTMLElement => {
  const grid = document.createElement('div');

  for (let r = 0; r < 2; r++) {
    const row = document.createElement('div');

    row.setAttribute('data-blok-table-row', '');
    for (let c = 0; c < 2; c++) {
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-row', String(r));
      cell.setAttribute('data-blok-table-cell-col', String(c));
      row.appendChild(cell);
    }
    grid.appendChild(row);
  }
  document.body.appendChild(grid);

  return grid;
};

/** Notion: with the pointer on one grip, the pill of the other axis goes. */
describe('the other axis pill while a grip is hovered', () => {
  let grid: HTMLElement;
  let controls: TableRowColControls;

  const grip = (type: 'row' | 'col', index: number): HTMLElement => {
    const el = grid.querySelector<HTMLElement>(`[data-blok-table-grip-${type}="${index}"]`);

    if (el === null) {
      throw new Error('no grip');
    }

    return el;
  };
  const shown = (type: 'row' | 'col', index: number): boolean => grip(type, index).hasAttribute('data-blok-table-grip-visible');
  const hoverCell = (row: number, col: number): void => {
    grid.querySelector(`[data-blok-table-cell-row="${row}"][data-blok-table-cell-col="${col}"]`)?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    grid = createGrid();
    controls = new TableRowColControls({
      grid,
      getColumnCount: () => 2,
      getRowCount: () => 2,
      isHeadingRow: () => false,
      isHeadingColumn: () => false,
      onAction: vi.fn(),
      onClearContents: vi.fn(),
      onColorChange: vi.fn(),
      i18n,
    });
  });

  afterEach(() => {
    controls.destroy();
    grid.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([['col', 'row'], ['row', 'col']] as const)('hides on the %s grip and comes back on a cell', (on, other) => {
    hoverCell(1, 1);
    expect(shown('row', 1)).toBe(true);
    expect(shown('col', 1)).toBe(true);

    grip(on, 1).dispatchEvent(new MouseEvent('mouseenter'));

    expect(shown(on, 1)).toBe(true);
    expect(shown(other, 1)).toBe(false);

    grip(on, 1).dispatchEvent(new MouseEvent('mouseleave'));
    hoverCell(1, 1);

    expect(shown(on, 1)).toBe(true);
    expect(shown(other, 1)).toBe(true);
  });

  it('keeps the pills of the cell that holds the caret', () => {
    controls.pinCell({ row: 1, col: 1 });
    hoverCell(1, 1);
    grip('col', 1).dispatchEvent(new MouseEvent('mouseenter'));

    expect(shown('row', 1)).toBe(true);
  });
});
