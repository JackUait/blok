import type { CellCoord, SelectionRange } from './table-cell-selection';

/**
 * The simple table's Escape ladder (RULES C6, as Notion): Escape in a cell
 * selects the cell, again the row, again the table as a block.
 */
export type LadderLevel = 'cell' | 'row';

export interface Ladder {
  level: LadderLevel;
  /** Where Shift+arrows grow from. */
  anchor: CellCoord;
  /** The moving end. */
  extent: CellCoord;
}

/**
 * The cell one arrow press moves a selected cell to, stepping off the painted
 * range so a merged cell is left whole. Null at the table's edge.
 */
export const stepCell = (
  range: SelectionRange,
  direction: 'left' | 'right' | 'up' | 'down',
  rows: number,
  cols: number
): CellCoord | null => {
  const next = {
    up: { row: range.minRow - 1, col: range.minCol },
    down: { row: range.maxRow + 1, col: range.minCol },
    left: { row: range.minRow, col: range.minCol - 1 },
    right: { row: range.minRow, col: range.maxCol + 1 },
  }[direction];

  return next.row >= 0 && next.row < rows && next.col >= 0 && next.col < cols ? next : null;
};

/**
 * The cell Tab (or Shift+Tab) moves a selected cell to: along the row, then
 * on to the next row. Null at the first or last cell.
 */
export const tabCell = (range: SelectionRange, back: boolean, rows: number, cols: number): CellCoord | null => {
  if (back) {
    if (range.minCol > 0) {
      return { row: range.minRow, col: range.minCol - 1 };
    }

    return range.minRow > 0 ? { row: range.minRow - 1, col: cols - 1 } : null;
  }

  if (range.maxCol < cols - 1) {
    return { row: range.minRow, col: range.maxCol + 1 };
  }

  return range.minRow + 1 < rows ? { row: range.minRow + 1, col: 0 } : null;
};
