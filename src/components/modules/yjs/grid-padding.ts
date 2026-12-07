import * as Y from 'yjs';

import { GRID_ORDER_KEY, GRID_ROWS_KEY } from './serializer';

type DeleteSet = Y.UndoManager['undoStack'][number]['insertions'];

/**
 * Grid padding: the empty cells an editor adds to keep a keyed grid
 * rectangular (a peer's add-column pads every row, a peer's add-row gives
 * every column a cell). They carry no content, so they must not stop an undo
 * of the row or column they sit in.
 */

const isEmptyList = (value: unknown): boolean =>
  (Array.isArray(value) && value.length === 0) || (value instanceof Y.Array && value.length === 0);

/**
 * A cell with only identity fields and no blocks.
 * @param value - a value stored in a row's cell map
 */
export const isPaddingCell = (value: unknown): boolean =>
  value instanceof Y.Map
  && value.has('blocks')
  && Array.from(value.entries()).every(([key, field]) =>
    key === 'id' || key === 'rowId' || (key === 'blocks' && isEmptyList(field)));

/**
 * The keyed wrapper (grid or row) a `__rows` / `__rowKeys` type belongs to.
 */
const wrapperOf = (type: { _item: Y.Item | null }, key: string): Y.Map<unknown> | null => {
  const item = type._item;

  return item !== null && item.parentSub === key && item.parent instanceof Y.Map ? item.parent : null;
};

/** The keyed wrapper whose `__rows` map holds this map, if any. */
const containerOf = (map: Y.Map<unknown>): Y.Map<unknown> | null => {
  const rows = map._item?.parent;

  return rows instanceof Y.Map ? wrapperOf(rows, GRID_ROWS_KEY) : null;
};

/**
 * Whether this map is a row of a grid (an array of arrays, like a table's
 * cells). A list of id-bearing objects has the same wrapper but its entries
 * are not wrappers themselves.
 */
const isGridRow = (map: Y.Map<unknown> | null): boolean =>
  map !== null && map.get(GRID_ROWS_KEY) instanceof Y.Map && containerOf(map) !== null;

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
 * Whether this order-array item only names padding cells of its row, or
 * cells this editor holds. A key is only a pointer: a cell this editor holds
 * is judged on its own when its row's cell map is walked.
 * @param item - an item of a `__rowKeys` array
 */
export const namesOnlyPaddingCells = (item: Y.Item): boolean => {
  if (!(item.parent instanceof Y.Array)) {
    return false;
  }

  const wrapper = wrapperOf(item.parent, GRID_ORDER_KEY);
  const cells = wrapper?.get(GRID_ROWS_KEY);
  const local = item.parent.doc?.clientID;

  return cells instanceof Y.Map && item.content.getContent()
    .every((key) => typeof key === 'string'
      && (isPaddingCell(cells.get(key)) || cells._map.get(key)?.id.client === local));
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
 * When an undo deletes this editor's cell from a row that stays, the column
 * it belonged to is going away: delete the padding cells a peer added under
 * the same column key in the other rows. Runs inside the undo's transaction,
 * so the redo brings them back with the column.
 * @param item - the item the undo is about to delete
 * @param poppedInsertions - what the replayed stack item inserted
 */
export const dropPeerPaddingOfRemovedColumn = (item: Y.Item, poppedInsertions: DeleteSet | null): void => {
  const key = item.parentSub;
  const cells = item.parent;

  if (key === null || !(cells instanceof Y.Map) || cells._map.get(key) !== item) {
    return;
  }

  const row = wrapperOf(cells, GRID_ROWS_KEY);
  const rowItem = row?._item ?? null;
  const rows = rowItem?.parent;

  // The whole row goes with this undo: that is a row removal, not a column's.
  if (rowItem === null || !(rows instanceof Y.Map) || wrapperOf(rows, GRID_ROWS_KEY) === null
    || (poppedInsertions !== null && Y.isDeleted(poppedInsertions, rowItem.id))) {
    return;
  }

  const local = cells.doc?.clientID;

  rows.forEach((other: unknown) => {
    if (other === row || !(other instanceof Y.Map)) {
      return;
    }

    const otherRow = other as Y.Map<unknown>;
    const otherCells = otherRow.get(GRID_ROWS_KEY);
    const otherOrder = otherRow.get(GRID_ORDER_KEY);
    const padding = otherCells instanceof Y.Map ? otherCells._map.get(key) : undefined;

    if (!(otherCells instanceof Y.Map) || padding === undefined || padding.deleted
      || padding.id.client === local || !isPaddingCell(otherCells.get(key))) {
      return;
    }

    otherCells.delete(key);

    if (otherOrder instanceof Y.Array) {
      const index = otherOrder.toArray().indexOf(key);

      if (index !== -1) {
        otherOrder.delete(index, 1);
      }
    }
  });
};
