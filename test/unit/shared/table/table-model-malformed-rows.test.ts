// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TableModel } from '../../../../src/shared/table/table-model';
import type { TableData } from '../../../../src/shared/table/types';

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('TableModel with a row that is not an array', () => {
  it('loads the row as empty cells and keeps the other rows', () => {
    const data = { content: ['oops', [{ blocks: ['b'] }, { blocks: ['d'] }]] } as unknown as TableData;
    const model = new TableModel(data, { mintId: () => 'id' });

    expect(model.snapshot().content.map(row => row.map(cell => (typeof cell === 'string' ? cell : cell.blocks)))).toEqual([
      [[], []],
      [['b'], ['d']],
    ]);
  });
});
