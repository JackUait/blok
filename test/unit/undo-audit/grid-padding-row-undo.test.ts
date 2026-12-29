import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

import { blocksListedBy, dropPaddingOfRemovedColumn, type ColumnsLeft } from '../../../src/components/modules/yjs/grid-padding';
import { GRID_ORDER_KEY, GRID_ROWS_KEY } from '../../../src/components/modules/yjs/serializer';

const cell = (rowId: string, id: string, blocks: string[]): Y.Map<unknown> => {
  const map = new Y.Map<unknown>();

  map.set('id', id);
  map.set('rowId', rowId);
  map.set('blocks', Y.Array.from(blocks));

  return map;
};

/** A keyed grid with one keyed row `r0`; returns that row's cell map. */
const keyedRowCells = (): Y.Map<unknown> => {
  const doc = new Y.Doc();
  const grid = new Y.Map<unknown>();
  const rows = new Y.Map<unknown>();
  const row = new Y.Map<unknown>();
  const cells = new Y.Map<unknown>();

  doc.getMap('data').set('content', grid);
  grid.set(GRID_ROWS_KEY, rows);
  grid.set(GRID_ORDER_KEY, Y.Array.from(['r0']));
  rows.set('r0', row);
  row.set(GRID_ROWS_KEY, cells);
  row.set(GRID_ORDER_KEY, Y.Array.from(['k0', 'k1']));
  cells.set('k0', cell('r0', 'k0', ['own']));
  cells.set('k1', cell('r0', 'k1', ['pad']));

  return cells;
};

describe('grid padding: undo of a keyed row', () => {
  // Undo deletes a row's parts before the row, so the row reads empty by then.
  // Its cell map is the last point where a peer's padded cell is still listed.
  it('lists the blocks of a keyed row\'s cell map', () => {
    expect(blocksListedBy(keyedRowCells()).sort()).toEqual(['own', 'pad']);
  });
});

describe('grid padding: undo of a column', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** A keyed grid whose rows all hold the columns `k0` and `added`; returns the cell map of each row. */
  const gridOf = (rowCount: number): Y.Map<unknown>[] => {
    const grid = new Y.Map<unknown>();
    const rows = new Y.Map<unknown>();

    new Y.Doc().getMap('data').set('content', grid);
    grid.set(GRID_ROWS_KEY, rows);
    grid.set(GRID_ORDER_KEY, Y.Array.from(Array.from({ length: rowCount }, (_, at) => `r${at}`)));

    return Array.from({ length: rowCount }, (_, at) => {
      const row = new Y.Map<unknown>();
      const cells = new Y.Map<unknown>();

      rows.set(`r${at}`, row);
      row.set(GRID_ROWS_KEY, cells);
      row.set(GRID_ORDER_KEY, Y.Array.from(['k0', 'added']));
      cells.set('k0', cell(`r${at}`, 'k0', [`b${at}`]));
      cells.set('added', cell(`r${at}`, 'added', [`n${at}`]));

      return cells;
    });
  };
  const itemOf = (cells: Y.Map<unknown>): Y.Item => {
    const item = cells._map.get('added');

    if (item === undefined) {
      throw new Error('the row has no added cell');
    }

    return item;
  };

  /** How often a map is read while the undo takes the added column out of every row. */
  const readsFor = (rowCount: number): number => {
    const rows = gridOf(rowCount);
    const items = rows.map(itemOf);
    const left: ColumnsLeft = new Map();
    const reads = vi.spyOn(Y.Map.prototype, 'get');

    items.forEach((item) => dropPaddingOfRemovedColumn(item, null, (id) => id.startsWith('n'), left));
    const count = reads.mock.calls.length;

    reads.mockRestore();
    expect(rows.slice(1).some((cells) => cells.has('added'))).toBe(false);
    expect(rows.every((cells) => cells.has('k0'))).toBe(true);

    return count;
  };

  it('looks at the rows once for the column, not once for each of its cells', () => {
    expect(readsFor(80) / readsFor(20)).toBeLessThan(6);
  });

  it('drops a cell that turns into padding later in the same undo', () => {
    const rows = gridOf(3);
    const [first, second] = rows.map(itemOf);
    const left: ColumnsLeft = new Map();
    const fillers = new Set(['n1']);

    dropPaddingOfRemovedColumn(first, null, (id) => fillers.has(id), left);
    expect(rows.map((cells) => cells.has('added'))).toEqual([true, false, true]);

    fillers.add('n2');
    dropPaddingOfRemovedColumn(second, null, (id) => fillers.has(id), left);
    expect(rows[2].has('added')).toBe(false);
  });
});
