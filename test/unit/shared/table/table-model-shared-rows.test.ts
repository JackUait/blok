// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TableModel } from '../../../../src/shared/table/table-model';

import type { CellContent, TableData } from '../../../../src/shared/table/types';

const ROWS = 9;
const COLS = 4;

const table = (rows = ROWS, cols = COLS): TableData => ({
  withHeadings: true,
  withHeadingColumn: false,
  colWidths: Array.from({ length: cols }, (_, col) => 100 + col),
  content: Array.from({ length: rows }, (_row, row) => Array.from({ length: cols }, (_col, col): CellContent => ({
    blocks: [`b${row}-${col}`], id: `c${col}`, rowId: `r${row}`,
    ...(row % 3 === 1 && { color: 'red' }), ...(col === 2 && { textColor: '#123456' }), ...(row === 4 && { placement: 'top-left' as const }),
  }))),
});

const deepFreeze = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }

  return value;
};

const minter = (): (() => string) => {
  const state = { next: 0 };

  return () => {
    state.next += 1;

    return `new${state.next}`;
  };
};

const random = (seed: number): ((below: number) => number) => {
  const state = { at: seed };

  return (below) => {
    state.at = (state.at * 48271) % 2147483647;

    return Math.floor((state.at / 2147483647) * below);
  };
};

type Step = (model: TableModel, pick: (below: number) => number) => unknown;

// Every public call that reads or writes the grid, so none can write into a shared row unseen.
const STEPS: Record<string, Step> = {
  moveRow: (model, pick) => model.moveRow(pick(model.rows), pick(model.rows)),
  moveColumn: (model, pick) => model.moveColumn(pick(model.cols), pick(model.cols)),
  addRow: (model, pick) => model.addRow(pick(model.rows + 1)),
  addColumn: (model, pick) => model.addColumn(pick(model.cols + 1), 80),
  deleteRow: (model, pick) => (model.rows > 2 ? model.deleteRow(pick(model.rows)) : undefined),
  deleteColumn: (model, pick) => (model.cols > 2 ? model.deleteColumn(pick(model.cols)) : undefined),
  addBlock: (model, pick) => model.addBlockToCell(pick(model.rows), pick(model.cols), `x${pick(50)}`, pick(2)),
  moveBlock: (model, pick) => model.addBlockToCell(pick(model.rows), pick(model.cols), `b${pick(ROWS)}-${pick(COLS)}`),
  removeBlock: (model, pick) => {
    const [row, col] = [pick(model.rows), pick(model.cols)];

    model.removeBlockFromCell(row, col, model.getCellBlocks(row, col)[0] ?? 'none');
  },
  setBlocks: (model, pick) => model.setCellBlocks(pick(model.rows), pick(model.cols), [`y${pick(50)}`, `b${pick(ROWS)}-${pick(COLS)}`]),
  setColor: (model, pick) => model.setCellColor(pick(model.rows), pick(model.cols), [undefined, 'blue', 'url(x)'][pick(3)]),
  setTextColor: (model, pick) => model.setCellTextColor(pick(model.rows), pick(model.cols), [undefined, 'green'][pick(2)]),
  setPlacement: (model, pick) => model.setCellPlacement(pick(model.rows), pick(model.cols), ([undefined, 'middle-center'] as const)[pick(2)]),
  merge: (model, pick) => {
    const [minRow, minCol] = [pick(model.rows), pick(model.cols)];
    const rect = { minRow, minCol, maxRow: Math.min(minRow + pick(3), model.rows - 1), maxCol: Math.min(minCol + pick(3), model.cols - 1) };

    return model.canMergeCells(rect) ? model.mergeCells(rect) : undefined;
  },
  split: (model, pick) => {
    const [row, col] = [pick(model.rows), pick(model.cols)];

    return model.isMergedCell(row, col) ? model.splitCell(row, col) : undefined;
  },
  reload: (model) => model.replaceAll(model.snapshot()),
  reads: (model, pick) => {
    const [row, col] = [pick(model.rows), pick(model.cols)];

    return [
      model.getCellBlocks(row, col), model.getCellIds(row, col), model.getCellColor(row, col), model.getCellTextColor(row, col),
      model.getCellPlacement(row, col), model.isSpannedCell(row, col), model.findCellForBlock(`b${pick(ROWS)}-${pick(COLS)}`),
      model.canMoveRow(row, pick(model.rows)), model.canMoveColumn(col, pick(model.cols)),
    ];
  },
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a table model that shares its rows', () => {
  it('does what a model with its own rows does, and never writes into the table it was given', () => {
    const names = Object.keys(STEPS);
    const reloads: boolean[] = [];

    Array.from({ length: 250 }, (_, index) => index + 1).forEach((seed) => {
      const pick = random(seed);
      const data = deepFreeze(table());
      const mint = { shared: minter(), own: minter() };
      const models = { shared: new TableModel(data, { mintId: mint.shared, shareRows: true }), own: new TableModel(data, { mintId: mint.own }) };
      const done: string[] = [];

      for (const _step of Array.from({ length: 12 })) {
        const name = names[pick(names.length)];
        const at = pick(1_000_000);

        // The next command loads what the last one saved.
        if (pick(3) === 0) {
          const saved = deepFreeze({ ...models.shared.snapshot(), content: models.shared.sharedContent() });

          models.shared = new TableModel(saved, { mintId: mint.shared, shareRows: true });
          models.own = new TableModel(models.own.snapshot(), { mintId: mint.own });
          reloads.push(models.shared.sharesRows);
          done.push('load');
        }
        const { shared, own } = models;

        done.push(name);
        const trail = `seed ${seed}: ${done.join(', ')}`;

        expect(STEPS[name](shared, random(at)), trail).toEqual(STEPS[name](own, random(at)));
        expect(JSON.stringify(shared.sharedContent()), trail).toBe(JSON.stringify(own.snapshot().content));
        expect(JSON.stringify(shared.snapshot()), trail).toBe(JSON.stringify(own.snapshot()));
      }
      expect(JSON.stringify(data)).toBe(JSON.stringify(table()));
    });
    // What a command saves needs no repair, whatever it did.
    expect(reloads.filter(shares => !shares)).toHaveLength(0);
  });

  it('gives back the very rows a command did not write to', () => {
    const data = table();
    const model = new TableModel(data, { mintId: minter(), shareRows: true });

    model.moveRow(0, 5);
    model.addRow(2);
    model.setCellColor(4, 1, 'blue');
    model.deleteRow(8);
    model.addBlockToCell(2, 0, 'fresh');
    const content = model.sharedContent();
    const kept = content.filter(row => data.content.includes(row));

    expect(content).toHaveLength(ROWS);
    expect(kept).toHaveLength(ROWS - 2);
  });

  it('gives out no row it may still write to', () => {
    const model = new TableModel(table(), { mintId: minter(), shareRows: true });

    model.setCellColor(4, 1, 'blue');
    const before = JSON.stringify(model.sharedContent());
    const content = model.sharedContent();

    model.setCellColor(4, 1, 'green');
    model.addBlockToCell(4, 1, 'late');

    expect(JSON.stringify(content)).toBe(before);
  });

  it('shares the rows of a table with whole merges too', () => {
    const first = new TableModel(table(), { mintId: minter() });

    first.mergeCells({ minRow: 1, maxRow: 2, minCol: 0, maxCol: 1 });
    first.mergeCells({ minRow: 5, maxRow: 5, minCol: 1, maxCol: 3 });
    const data = first.snapshot();
    const model = new TableModel(deepFreeze(data), { mintId: minter(), shareRows: true });

    model.moveRow(7, 6);

    expect(model.sharesRows).toBe(true);
    expect(model.sharedContent().filter(row => data.content.includes(row))).toHaveLength(ROWS);
  });

  it('gives back the very cells a command did not write to', () => {
    const data = table();
    const model = new TableModel(data, { mintId: minter(), shareRows: true });

    model.moveColumn(0, 2);
    model.setCellColor(3, 0, 'blue');
    const cells = model.sharedContent().flat();

    expect(cells.filter(cell => data.content.flat().includes(cell))).toHaveLength(ROWS * COLS - 1);
  });

  it('does not visit the cells of a table without merges, one by one', () => {
    const model = new TableModel(table(), { mintId: minter(), shareRows: true });
    const visits = vi.spyOn(Array.prototype, 'forEach');

    model.moveRow(1, 5);
    model.moveColumn(0, 2);
    model.addColumn(1);
    const visited = visits.mock.calls.length;

    visits.mockRestore();
    // A walk over the rows is one call, and one more for each row whose cells it visits.
    expect(visited).toBeLessThan(ROWS * 2);
  });

  const putCell = (data: TableData, row: number, col: number, cell: CellContent): void => {
    data.content[row].splice(col, 1, cell);
  };
  const broken: Array<[string, (data: TableData) => void]> = [
    ['a text cell', data => Object.assign(data.content[1], { 0: 'old text' })],
    ['a cell with legacy text', data => Object.assign(data.content[1][0], { text: 'old' })],
    ['a missing column id', data => Reflect.deleteProperty(data.content[1][0] as CellContent, 'id')],
    ['a missing row id', data => Reflect.deleteProperty(data.content[1][0] as CellContent, 'rowId')],
    ['two columns with one id', data => data.content.forEach(row => Object.assign(row[1] as CellContent, { id: 'c0' }))],
    ['two rows with one id', data => data.content[2].forEach(cell => Object.assign(cell as CellContent, { rowId: 'r1' }))],
    ['columns in another order', data => data.content[2].reverse()],
    ['a short row', data => data.content[2].pop()],
    ['a block in two cells', data => data.content[2].splice(0, 1, { ...(data.content[2][0] as CellContent), blocks: ['b2-0', 'b0-0'] })],
    ['a span over free cells', data => Object.assign(data.content[0][0], { colspan: 2 })],
    ['a span past the grid', data => { Object.assign(data.content[0][3], { colspan: 2, blocks: [] }); }],
    ['a huge span', data => Object.assign(data.content[0][0], { rowspan: 1e9 })],
    ['a covered cell with no origin', data => { putCell(data, 0, 1, { blocks: [], id: 'c1', rowId: 'r0', mergedInto: [0, 0] }); }],
    ['a covered cell outside its span', data => {
      Object.assign(data.content[0][0], { colspan: 2 });
      putCell(data, 0, 1, { blocks: [], id: 'c1', rowId: 'r0', mergedInto: [0, 0] });
      putCell(data, 2, 1, { blocks: [], id: 'c1', rowId: 'r2', mergedInto: [0, 0] });
    }],
    ['a covered cell with blocks', data => { Object.assign(data.content[0][0], { colspan: 2 }); Object.assign(data.content[0][1], { mergedInto: [0, 0] }); }],
    ['a covered cell with a color', data => {
      Object.assign(data.content[0][0], { colspan: 2 });
      putCell(data, 0, 1, { blocks: [], id: 'c1', rowId: 'r0', color: 'red', mergedInto: [0, 0] });
    }],
    ['an unsafe color', data => Object.assign(data.content[0][0], { color: 'url(https://example.com)' })],
    ['an unknown field', data => Object.assign(data.content[0][0], { extra: 1 })],
    ['fields in another order', data => { putCell(data, 0, 0, { id: 'c0', rowId: 'r0', blocks: ['b0-0'] }); }],
    ['a row that is no array', data => Object.assign(data.content, { 1: null })],
    ['no rows', data => data.content.splice(0)],
  ];

  it.each(broken)('repairs %s as a model with its own rows does', (_name, breaks) => {
    const data = table();

    breaks(data);
    deepFreeze(data);
    const shared = new TableModel(data, { mintId: minter(), shareRows: true });
    const own = new TableModel(data, { mintId: minter() });

    expect(JSON.stringify(shared.sharedContent())).toBe(JSON.stringify(own.snapshot().content));
    expect(shared.sharedContent().some(row => data.content.includes(row))).toBe(false);
  });
});
