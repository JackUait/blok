import * as Y from 'yjs';

import { GRID_ORDER_KEY, GRID_ROWS_KEY } from './serializer';

type DeleteSet = Y.UndoManager['undoStack'][number]['insertions'];

/**
 * Whether a block a cell lists may go with that cell: the undo deletes it
 * anyway, or it is a stand-in an editor put there (see {@link isEmptyParagraph}).
 */
export type IsFiller = (blockId: string) => boolean;

/**
 * Grid padding: the cells an editor adds to keep a keyed grid rectangular (a
 * peer's add-column pads every row, a peer's add-row gives every column a
 * cell). The table fills each with an empty paragraph. They carry no content,
 * so they must not stop an undo of the row or column they sit in.
 */

const listedIds = (value: unknown): unknown[] | null => {
  if (Array.isArray(value)) {
    return value as unknown[];
  }

  return value instanceof Y.Array ? (value as Y.Array<unknown>).toArray() : null;
};

const isEmptyType = (value: unknown): boolean =>
  value === undefined || (value instanceof Y.Map && value.size === 0) || (value instanceof Y.Array && value.length === 0);

/**
 * A block Y.Map holding nothing but an empty paragraph: the stand-in a table
 * puts in a cell it pads. Metadata keys (`createdAt`...) are not content.
 * @param block - a value of the blocks map
 */
export const isEmptyParagraph = (block: unknown): boolean => {
  if (!(block instanceof Y.Map) || block.get('type') !== 'paragraph') {
    return false;
  }

  const data: unknown = block.get('data');
  const plain = data instanceof Y.Map ? data.toJSON() as Record<string, unknown> : null;

  return plain !== null
    && Object.keys(plain).every((key) => key === 'text')
    && (plain.text ?? '') === ''
    && isEmptyType(block.get('tunes'))
    && isEmptyType(block.get('contentIds'));
};

/**
 * The keyed wrapper (grid or row) a `__rows` / `__rowKeys` type belongs to.
 */
const wrapperOf = (type: { _item: Y.Item | null }, key: string): Y.Map<unknown> | null => {
  const item = type._item;

  return item !== null && item.parentSub === key && item.parent instanceof Y.Map ? item.parent : null;
};

/** The keyed wrapper whose `__rows` map holds this type, if any. */
const containerOf = (type: { _item: Y.Item | null }): Y.Map<unknown> | null => {
  const rows = type._item?.parent;

  return rows instanceof Y.Map ? wrapperOf(rows, GRID_ROWS_KEY) : null;
};

/**
 * Whether this type is a row of a grid (an array of arrays, like a table's
 * cells): a row wrapper (keyed cells) or an array of cells (rows stored
 * before cells had ids). A list of id-bearing objects has the same wrapper
 * but its entries are not rows themselves.
 */
const isGridRow = (type: unknown): boolean =>
  (type instanceof Y.Array || (type instanceof Y.Map && type.get(GRID_ROWS_KEY) instanceof Y.Map))
  && containerOf(type) !== null;

/**
 * Whether this map is a row of a grid, or a cell of such a row.
 * @param type - any shared type
 */
export const isGridEntry = (type: unknown): type is Y.Map<unknown> =>
  type instanceof Y.Map && (isGridRow(type) || isGridRow(containerOf(type)));

/**
 * Whether this type is a table cell's `blocks` list: the ids of the child
 * blocks the cell shows. Like `contentIds`, it is the only link to them.
 * @param type - any shared type
 */
export const isCellBlockList = (type: unknown): type is Y.Array<unknown> => {
  const cell = type instanceof Y.Array && type._item?.parentSub === 'blocks' ? type._item.parent : null;

  return cell instanceof Y.Map && isGridRow(containerOf(cell));
};

/**
 * Whether this map is a cell of a grid row, keyed or not.
 * @param map - any Y.Map
 */
export const isGridCell = (map: Y.Map<unknown>): boolean => {
  const holder = map._item?.parent;

  // `_map`, not `has`: an undo deletes the cell's `blocks` before the cell.
  if (!map._map.has('blocks') || !(holder instanceof Y.AbstractType)) {
    return false;
  }

  return isGridRow(holder instanceof Y.Array ? holder : containerOf(map));
};

/**
 * A cell with only identity fields and filler blocks (or none).
 * @param value - a value stored in a row's cell map
 * @param isFiller - see {@link IsFiller}
 */
export const isPaddingCell = (value: unknown, isFiller: IsFiller): boolean =>
  value instanceof Y.Map
  && value.has('blocks')
  && Array.from(value.entries()).every(([key, field]) =>
    key === 'id' || key === 'rowId'
    || (key === 'blocks' && (listedIds(field)?.every((id) => typeof id === 'string' && isFiller(id)) ?? false)));

/**
 * Whether this order-array item only names padding cells of its row, or
 * cells this editor holds. A key is only a pointer: a cell this editor holds
 * is judged on its own when its row's cell map is walked.
 * @param item - an item of a `__rowKeys` array
 * @param isFiller - see {@link IsFiller}
 */
export const namesOnlyPaddingCells = (item: Y.Item, isFiller: IsFiller): boolean => {
  if (!(item.parent instanceof Y.Array)) {
    return false;
  }

  const wrapper = wrapperOf(item.parent, GRID_ORDER_KEY);
  const cells = wrapper?.get(GRID_ROWS_KEY);
  const local = item.parent.doc?.clientID;

  return cells instanceof Y.Map && item.content.getContent()
    .every((key) => typeof key === 'string'
      && (isPaddingCell(cells.get(key), isFiller) || cells._map.get(key)?.id.client === local));
};

/**
 * The item of the keyed wrapper this `__rows` / `__rowKeys` entry belongs to.
 * Undo must keep or drop a wrapper whole: one missing a part is read back as
 * a plain object, not a row.
 * @param item - an item undo is about to delete
 */
export const gridWrapperItemOf = (item: Y.Item): Y.Item | null => {
  const parent = item.parent;

  if ((item.parentSub !== GRID_ROWS_KEY && item.parentSub !== GRID_ORDER_KEY) || !(parent instanceof Y.Map)) {
    return null;
  }

  // `_map`, not `get`: the other part may already be deleted by this undo.
  return parent._map.has(GRID_ROWS_KEY) && parent._map.has(GRID_ORDER_KEY) ? parent._item : null;
};

/**
 * The cell maps of a grid row, keyed or not.
 * @param row - a grid row (see {@link isGridRow})
 */
const cellsOfRow = (row: unknown): Y.Map<unknown>[] => {
  const cells: unknown = row instanceof Y.Map ? row.get(GRID_ROWS_KEY) : row;
  const values = cells instanceof Y.Map ? Array.from(cells.values()) : listedIds(cells) ?? [];

  return values.filter((cell): cell is Y.Map<unknown> => cell instanceof Y.Map);
};

/**
 * The block ids the cells of `value` list, when `value` is a grid row or a
 * grid cell. An undo that removes it must remove its stand-ins too, or they
 * stay as children no cell names.
 * @param value - the value of an item the undo deletes
 */
export const blocksListedBy = (value: unknown): string[] => {
  if (!(value instanceof Y.AbstractType)) {
    return [];
  }

  // A keyed row's cell map too: undo deletes it before the row, and the row then reads empty.
  const row = value instanceof Y.Map ? wrapperOf(value, GRID_ROWS_KEY) : null;
  const rowCells = isGridRow(value) || (row !== null && isGridRow(row)) ? cellsOfRow(row ?? value) : [];
  const cells = value instanceof Y.Map && isGridCell(value) ? [value as Y.Map<unknown>] : rowCells;

  return cells.flatMap((cell) => (listedIds(cell.get('blocks')) ?? [])
    .filter((id): id is string => typeof id === 'string'));
};

/**
 * The column a removed cell belongs to: its key in a keyed row, its `id` in an
 * array row. Null when the item is not a whole cell of a grid row, or when the
 * row still holds a cell for that column (an undo that swaps a cell back).
 */
const removedColumn = (item: Y.Item): { key: string; row: Y.Map<unknown> | Y.Array<unknown> } | null => {
  const parent = item.parent;

  if (parent instanceof Y.Map) {
    const row = wrapperOf(parent, GRID_ROWS_KEY);
    const key = item.parentSub;

    return row !== null && key !== null && parent._map.get(key) === item && isGridRow(row) ? { key, row } : null;
  }

  const cell = (item.content as { type?: unknown }).type;
  // Read even when deleted: the undo deletes a cell's fields before the cell.
  const key: unknown = cell instanceof Y.Map ? cell._map.get('id')?.content.getContent().at(-1) : undefined;

  if (!(parent instanceof Y.Array) || !isGridRow(parent) || typeof key !== 'string') {
    return null;
  }

  const kept = cellsOfRow(parent).some((other) => other !== cell && other.get('id') === key);

  return kept ? null : { key, row: parent };
};

/**
 * Drop the cell of column `key` from one row when it is padding.
 * @returns the block ids the dropped cell listed
 */
const dropPaddingCell = (row: unknown, key: string, isFiller: IsFiller): string[] => {
  if (row instanceof Y.Map) {
    const cells: unknown = row.get(GRID_ROWS_KEY);
    const order: unknown = row.get(GRID_ORDER_KEY);
    const cell: unknown = cells instanceof Y.Map ? cells.get(key) : undefined;

    if (!(cells instanceof Y.Map) || !isPaddingCell(cell, isFiller)) {
      return [];
    }

    // Before the delete: a deleted cell lists nothing.
    const listed = blocksListedBy(cell);

    cells.delete(key);

    // Two editors that padded the same cell each name it once.
    if (order instanceof Y.Array) {
      order.toArray().flatMap((name, index) => (name === key ? [index] : [])).reverse()
        .forEach((index) => order.delete(index, 1));
    }

    return listed;
  }

  if (!(row instanceof Y.Array)) {
    return [];
  }

  const index = row.toArray().findIndex((cell) => cell instanceof Y.Map && cell.get('id') === key);
  const cell: unknown = index === -1 ? undefined : row.get(index);

  if (!isPaddingCell(cell, isFiller)) {
    return [];
  }

  const listed = blocksListedBy(cell);

  row.delete(index, 1);

  return listed;
};

/** Whether the row still names a cell of column `key`. */
const holdsColumn = (row: unknown, key: string): boolean => {
  if (row instanceof Y.Map) {
    const cells: unknown = row.get(GRID_ROWS_KEY);

    return cells instanceof Y.Map && cells.has(key);
  }

  return row instanceof Y.Array && row.toArray().some((cell) => cell instanceof Y.Map && cell.get('id') === key);
};

/** By grid and column, the rows whose cell was not padding when an earlier cell of the column went in the same undo. */
export type ColumnsLeft = Map<Y.Map<unknown>, Map<string, unknown[]>>;

/**
 * When an undo deletes a cell from a row that stays, the column it belonged
 * to is going away: delete the padding cells under the same column in the
 * other rows, whoever wrote them. Runs inside the undo's transaction, so the
 * redo brings them back with the column.
 * @param item - the item the undo is about to delete
 * @param poppedInsertions - what the replayed stack item inserted
 * @param isFiller - see {@link IsFiller}
 * @param left - one per undo: each cell of the column asks, and only the first looks at every row.
 *   An undo adds no cell, but one that stayed can turn into padding while it runs.
 * @returns the block ids the dropped cells listed
 */
export const dropPaddingOfRemovedColumn = (
  item: Y.Item,
  poppedInsertions: DeleteSet | null,
  isFiller: IsFiller,
  left: ColumnsLeft
): string[] => {
  const column = removedColumn(item);
  const rowItem = column?.row._item ?? null;
  const rows = rowItem?.parent;

  // The whole row goes with this undo: that is a row removal, not a column's.
  if (column === null || rowItem === null || !(rows instanceof Y.Map)
    || (poppedInsertions !== null && Y.isDeleted(poppedInsertions, rowItem.id))) {
    return [];
  }

  const ofGrid = left.get(rows) ?? new Map<string, unknown[]>();
  const others = ofGrid.get(column.key) ?? Array.from(rows.values());
  const dropped = others
    .filter((other) => other !== column.row)
    .flatMap((other) => dropPaddingCell(other, column.key, isFiller));

  left.set(rows, ofGrid.set(column.key, others.filter((other) => holdsColumn(other, column.key))));

  return dropped;
};
