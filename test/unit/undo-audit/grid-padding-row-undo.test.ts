import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';

import { blocksListedBy } from '../../../src/components/modules/yjs/grid-padding';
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
