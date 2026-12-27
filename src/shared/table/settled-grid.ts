import { isSafeCssColor } from '../css-color';
import { isCellWithBlocks } from './types';

import type { CellContent } from './types';

// In the order TableModel.snapshot writes them. A cell with any other field, or another order, is copied on load.
const FIELDS = ['blocks', 'id', 'rowId', 'color', 'textColor', 'placement'];

const isId = (value: unknown): value is string => typeof value === 'string' && value !== '';

const isSettledCell = (cell: unknown, rowId: string): cell is CellContent => {
  if (typeof cell !== 'object' || cell === null) {
    return false;
  }
  const places = Object.keys(cell).map(key => FIELDS.indexOf(key));

  if (places.some((place, index) => place < 0 || (index > 0 && place <= places[index - 1]))) {
    return false;
  }
  const { blocks, rowId: ownRow, color, textColor, placement }: Record<string, unknown> = { ...cell };

  return Array.isArray(blocks) && ownRow === rowId &&
    (color === undefined ? !('color' in cell) : isSafeCssColor(color)) &&
    (textColor === undefined ? !('textColor' in cell) : isSafeCssColor(textColor)) &&
    (placement !== undefined || !('placement' in cell));
};

/**
 * Whether TableModel would load this content and save the same text again: every row is whole and
 * carries its ids, no block is in two cells, and nothing is merged or in the legacy form.
 */
export const isSettledGrid = (content: unknown): content is CellContent[][] => {
  if (!Array.isArray(content) || content.length === 0) {
    return false;
  }
  const rows: unknown[] = content;
  const [first] = rows;
  const columns = Array.isArray(first) ? first.map((cell: CellContent | null | undefined) => cell?.id) : [];
  const rowIds = new Set<string>();
  const blocks = new Set<string>();

  if (columns.length === 0 || !columns.every(isId) || new Set(columns).size !== columns.length) {
    return false;
  }

  return rows.every((row) => {
    if (!Array.isArray(row) || row.length !== columns.length) {
      return false;
    }
    const cells: unknown[] = row;
    const [start] = cells;
    const rowId: unknown = typeof start === 'object' && start !== null && 'rowId' in start ? start.rowId : undefined;

    if (!isId(rowId) || rowIds.has(rowId)) {
      return false;
    }
    rowIds.add(rowId);

    return cells.every((cell, col) => isSettledCell(cell, rowId) && isCellWithBlocks(cell) && cell.id === columns[col] && cell.blocks.every((id) => {
      const fresh = typeof id === 'string' && !blocks.has(id);

      blocks.add(id);

      return fresh;
    }));
  });
};
