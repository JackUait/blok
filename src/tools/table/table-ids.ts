import { nanoid } from 'nanoid';
import { alignRowsToColumns, ensureTableIdsWith } from '../../shared/table/table-ids';
import type { CellContent, LegacyCellContent } from './types';
import { isCellWithBlocks } from './types';

const TABLE_ID_LENGTH = 10;

/**
 * Mint a row or column id. Random, never positional: peers mint without
 * coordinating.
 */
export const generateTableId = (): string => nanoid(TABLE_ID_LENGTH);

const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

/**
 * The row and column ids a cell carries, for code that rebuilds cells field by
 * field and would otherwise drop them.
 */
export const pickTableIds = (cell: CellContent): Pick<CellContent, 'id' | 'rowId'> => ({
  ...(isId(cell.id) ? { id: cell.id } : {}),
  ...(isId(cell.rowId) ? { rowId: cell.rowId } : {}),
});

/**
 * Whether some cell has no row or column id, or repeats one, so the model has
 * to make ids up: a legacy cell, a cell without `id`/`rowId`, a column id used
 * twice in a row, a row id split inside a row or used by two rows.
 */
export const lacksTableIds = (grid: LegacyCellContent[][]): boolean => {
  const rowIds = new Set<string>();

  return grid.some(row => {
    const first = row[0];
    const rowId = first !== undefined && isCellWithBlocks(first) ? first.rowId : undefined;
    const columnIds = new Set<string>();
    const intact = row.every(cell => {
      if (!isCellWithBlocks(cell) || !isId(cell.id) || cell.rowId !== rowId || columnIds.has(cell.id)) {
        return false;
      }

      columnIds.add(cell.id);

      return true;
    });

    if (row.length > 0 && (!intact || !isId(rowId) || rowIds.has(rowId))) {
      return true;
    }

    if (isId(rowId)) {
      rowIds.add(rowId);
    }

    return false;
  });
};

export { alignRowsToColumns };

export const ensureTableIds = (grid: CellContent[][]): CellContent[][] => ensureTableIdsWith(grid, generateTableId);

/**
 * Whether every stored cell carries its row and column ids. A grid that does
 * not gets ids minted on load, and those differ per editor.
 */
export const isKeyedGrid = (stored: unknown): boolean =>
  Array.isArray(stored) && stored.every((row: unknown) => Array.isArray(row) && row.every((cell: unknown) =>
    typeof cell === 'object' && cell !== null && isId((cell as CellContent).id) && isId((cell as CellContent).rowId)));

/** Key of a cell by its row and column ids, as `mergePaddedCells` returns them. */
export const cellKey = (rowId: string, columnId: string): string => `${rowId}:${columnId}`;

/** `rowId → column ids` of every row whose cells all carry ids and one row id. */
const columnsByRow = (grid: unknown): Map<string, Set<string>> => {
  const rows = new Map<string, Set<string>>();

  (Array.isArray(grid) ? grid : []).forEach((row: unknown) => {
    const cells: unknown[] = Array.isArray(row) ? row : [];
    const ids = cells.map(cell => (typeof cell === 'object' && cell !== null ? cell as CellContent : null));
    const rowId = ids[0]?.rowId;

    if (isId(rowId) && ids.every(cell => isId(cell?.id) && cell?.rowId === rowId)) {
      rows.set(rowId, new Set(ids.map(cell => String(cell?.id))));
    }
  });

  return rows;
};

/**
 * `rowId:columnId` of the empty cells `grid` has that the stored rows lack: a
 * concurrent add-row and add-column leave the corner in no peer's write, so no
 * author will fill it. A row whose stored cells do not all carry ids is skipped,
 * since its ids were just minted and nothing can be told apart.
 */
export const mergePaddedCells = (stored: unknown, grid: LegacyCellContent[][]): Set<string> => {
  const storedGrid: unknown[] = Array.isArray(stored) ? stored : [];

  // Every stored row empty: no peer's write holds the column normalize put back.
  if (storedGrid.length > 0 && storedGrid.every(row => Array.isArray(row) && row.length === 0)) {
    return new Set(grid.flat().filter(isCellWithBlocks).flatMap(cell =>
      isId(cell.rowId) && isId(cell.id) && cell.blocks.length === 0 ? [cellKey(cell.rowId, cell.id)] : []));
  }

  const storedRows = columnsByRow(storedGrid);

  return new Set(grid.flat().filter(isCellWithBlocks).flatMap(cell => {
    const known = isId(cell.rowId) ? storedRows.get(cell.rowId) : undefined;

    return known !== undefined && isId(cell.id) && !known.has(cell.id) && cell.mergedInto === undefined && cell.blocks.length === 0
      ? [cellKey(cell.rowId ?? '', cell.id)]
      : [];
  }));
};

/**
 * The merged grid without the cells of a column a peer deleted while a row
 * was added: the new row still holds a cell for it, and the widest-row
 * alignment would bring the column back. Merged JSON alone cannot tell this
 * from a column added while a row was added, so the grid shown before the
 * merge decides. A column is deleted when a row seen before lost it, or when
 * only rows not seen before carry it. A row also loses a cell in other
 * ways (a peer's undo can take one cell out of a row), so a column is only
 * dropped when every cell left in it is empty. Also returns the blocks of the
 * dropped cells.
 * @param previous - the grid shown before the merge
 * @param incoming - the merged grid
 * @param isEmptyBlock - whether a block holds nothing; false for a block not loaded
 */
export const dropRacedDeletedColumns = (
  previous: LegacyCellContent[][],
  incoming: LegacyCellContent[][],
  isEmptyBlock: (id: string) => boolean
): { content: LegacyCellContent[][]; droppedBlocks: string[] } => {
  const before = columnsByRow(previous);
  const after = columnsByRow(incoming);
  const survivors = [...after.keys()].filter(rowId => before.has(rowId));
  const seenBefore = new Set([...before.values()].flatMap(ids => [...ids]));
  const inSurvivors = new Set(survivors.flatMap(rowId => [...(after.get(rowId) ?? [])]));
  const lost = survivors.flatMap(rowId => [...(before.get(rowId) ?? [])].filter(id => after.get(rowId)?.has(id) !== true));
  const onlyInNewRows = survivors.length === 0
    ? []
    : [...after.values()].flatMap(ids => [...ids]).filter(id => !seenBefore.has(id) && !inSurvivors.has(id));
  const cells = incoming.flat().filter(isCellWithBlocks);
  const deleted = new Set([...lost, ...onlyInNewRows].filter(id =>
    cells.every(cell => cell.id !== id || cell.blocks.every(isEmptyBlock))));
  const isDeleted = (cell: LegacyCellContent): boolean => isCellWithBlocks(cell) && isId(cell.id) && deleted.has(cell.id);
  const droppedBlocks: string[] = [];

  if (deleted.size === 0) {
    return { content: incoming, droppedBlocks };
  }

  const content = incoming.map(row => {
    const kept = row.filter(cell => !isDeleted(cell));

    // A row with nothing else left is not this race: keep it whole.
    if (kept.length === 0 || kept.length === row.length) {
      return row;
    }

    row.filter(isDeleted).forEach(cell => {
      droppedBlocks.push(...(isCellWithBlocks(cell) ? cell.blocks : []));
    });

    return kept;
  });

  return { content, droppedBlocks };
};
