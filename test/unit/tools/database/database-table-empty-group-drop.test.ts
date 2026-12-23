import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { DatabaseData } from '../../../../src/tools/database/types';
import type { TableRowDropResult } from '../../../../src/tools/database/database-table-row-drag';
import { buildDatabase, destroyBuiltDatabases, makeDoc, rowSeed } from './structure-harness';

vi.mock('../../../../src/blok', () => ({
  Blok: class MockBlok {
    readonly isReady = Promise.resolve();

    save(): Promise<{ blocks: never[] }> {
      return Promise.resolve({ blocks: [] });
    }

    destroy(): void {}
  },
}));

const data: DatabaseData = {
  schema: [
    { id: 'title', name: 'Name', type: 'title', position: 'a0' },
    {
      id: 'stage', name: 'Stage', type: 'select', position: 'a1',
      config: { options: [{ id: 'o-todo', label: 'Todo', position: 'a0' }, { id: 'o-done', label: 'Done', position: 'a1' }] },
    },
  ],
  views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', groupBy: 'stage', sorts: [], filters: [], visibleProperties: [] }],
  activeViewId: 'v',
};

// r14 db-table-row-into-empty-or-collapsed-group: a drop into an empty group writes that group.
describe('a table row dropped into an empty group', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    destroyBuiltDatabases();
    vi.restoreAllMocks();
  });

  it('takes the group value and keeps its place in the shared order', () => {
    const doc = makeDoc([
      { id: 'db', name: 'database', parentId: null, data: {} },
      rowSeed('r1', 'db', { properties: { title: 'One', stage: 'o-todo' }, position: 'a0' }),
      rowSeed('r2', 'db', { properties: { title: 'Two', stage: 'o-todo' }, position: 'a1' }),
    ]);
    const { tool, el } = buildDatabase(doc, 'db', data);
    const drop = (r: TableRowDropResult): void => (tool as unknown as { handleTableRowDrop: (r: TableRowDropResult) => void }).handleTableRowDrop(r);

    drop({ rowId: 'r1', beforeRowId: null, afterRowId: null, groupKey: 'o-done', fromGroupKey: 'o-todo' });

    expect(doc.row('r1').properties.stage).toBe('o-done');
    expect(doc.row('r1').position).toBe('a0');
    expect([...el.querySelectorAll('[data-blok-database-table-group][data-group-key="o-done"] [data-blok-database-table-row]')]
      .map((row) => row.getAttribute('data-row-id'))).toEqual(['r1']);
  });
});
