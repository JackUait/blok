import type { CellContent } from './types';

const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

/**
 * Pick one id per slot: the first valid id a slot already carries that no
 * earlier slot took, else a fresh one. First occurrence wins, so every peer
 * repairs a duplicated row or column the same way.
 */
const resolveIds = (candidates: (string | undefined)[][], mint: () => string): string[] => {
  const used = new Set<string>();

  return candidates.map(slot => {
    const id = slot.find(candidate => isId(candidate) && !used.has(candidate)) ?? mint();

    used.add(id);

    return id;
  });
};

const columnIdsOf = (row: CellContent[]): string[] | null => {
  const ids = row.map(cell => cell.id);

  return ids.every(isId) && new Set(ids).size === ids.length ? ids : null;
};

const ID_ALPHABET = 'useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict';
const REPAIR_ID_LENGTH = 10;

/** 32-bit FNV-1a of `text`, started from `seed`. */
const fnv1a = (text: string, seed: number): number =>
  Array.from({ length: text.length }, (_, i) => text.charCodeAt(i))
    .reduce((hash, code) => Math.imul(hash ^ code, 0x01000193) >>> 0, seed);

/**
 * A minter for the ids a stored grid lacks, seeded by the grid itself. Every
 * peer reads the same grid from the shared doc, so they all make up the same
 * ids and write the same values; random ones disagree and each peer's save
 * adds its own column. Only block ids and saved ids feed the seed: the key
 * order of a cell read from Yjs can differ between peers.
 */
export const repairMintFor = (grid: CellContent[][]): (() => string) => {
  // Hashed once, on the first mint: most grids lack no ids at all.
  const state = { count: 0, seed: '' };

  return () => {
    if (state.count === 0) {
      const text = grid
        .map(row => row.map(cell => `${cell.id ?? ''}/${cell.rowId ?? ''}/${cell.blocks.join(',')}`).join('|'))
        .join('\n');

      state.seed = `${fnv1a(text, 0x811c9dc5)}.${fnv1a(text, 0x9747b28c)}`;
    }

    state.count++;

    const high = fnv1a(`${state.seed}#${state.count}`, 0x811c9dc5);
    const low = fnv1a(`${state.count}#${state.seed}`, 0x9747b28c);

    return Array.from({ length: REPAIR_ID_LENGTH }, (_, i) => {
      const bits = i < 5 ? high >>> (i * 6) : low >>> ((i - 5) * 6);

      return ID_ALPHABET[bits & 63];
    }).join('');
  };
};

/**
 * The grid with every row laid out in the column order of its widest row.
 * A row that missed a concurrent column insert arrives one cell short; padding
 * it at the end would slide its cells one column to the right. Only rows whose
 * column ids are all known to the widest row are touched; the rest stay
 * positional.
 */
export const alignRowsToColumns = (grid: CellContent[][]): CellContent[][] => {
  const canonical = grid
    .map(columnIdsOf)
    .reduce<string[] | null>((widest, ids) => (ids !== null && ids.length > (widest?.length ?? 0) ? ids : widest), null);

  if (canonical === null) {
    return grid;
  }

  const known = new Set(canonical);

  return grid.map(row => {
    const ids = columnIdsOf(row);

    const aligned = ids !== null && ids.length === canonical.length && ids.every((id, index) => id === canonical[index]);

    if (ids === null || aligned || !ids.every(id => known.has(id))) {
      return row;
    }

    const byId = new Map(row.map(cell => [cell.id, cell]));
    const rowId = row[0]?.rowId;

    return canonical.map(id => byId.get(id) ?? { blocks: [], id, ...(rowId === undefined ? {} : { rowId }) });
  });
};

/**
 * The grid with a stable id on every row and column: each cell carries its
 * column's id as `id` and its row's id as `rowId`. Missing ids are minted; an
 * id an earlier row or column already uses is replaced.
 */
export const ensureTableIdsWith = (grid: CellContent[][], mint: () => string): CellContent[][] => {
  const cols = grid.reduce((max, row) => Math.max(max, row.length), 0);
  const columnIds = resolveIds(
    Array.from({ length: cols }, (_, col) => grid.map(row => row[col]?.id)),
    mint
  );
  const rowIds = resolveIds(grid.map(row => row.map(cell => cell.rowId)), mint);

  return grid.map((row, rowIndex) =>
    row.map((cell, col) => ({ ...cell, id: columnIds[col], rowId: rowIds[rowIndex] }))
  );
};
