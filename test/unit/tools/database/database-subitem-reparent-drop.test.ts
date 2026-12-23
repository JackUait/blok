import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { DatabaseData, PropertyDefinition } from '../../../../src/tools/database/types';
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

const schema: PropertyDefinition[] = [
  { id: 'title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'parent', name: 'Parent item', type: 'relation', position: 'a1', relation: { targetDatabaseId: 'db', limit: 1, twoWay: true, syncedPropertyId: 'subs', role: 'parentItem' } },
  { id: 'subs', name: 'Sub-items', type: 'relation', position: 'a2', relation: { targetDatabaseId: 'db', twoWay: true, syncedPropertyId: 'parent', role: 'subItems' } },
];

const data: DatabaseData = {
  schema,
  views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
  activeViewId: 'v',
};

const ids = (value: unknown): string[] => (Array.isArray(value) ? value.map((v: { id: string }) => v.id) : []);

// r14 db-table-subitem-row-drag: Notion makes a row a sub-item when it is dropped at the top of an open
// parent's child area, and makes a sub-item top level when it is dropped on a top-level slot.
describe('a table row drop that changes its parent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    destroyBuiltDatabases();
    vi.restoreAllMocks();
  });

  const build = (): { doc: ReturnType<typeof makeDoc>; drop: (r: TableRowDropResult) => void } => {
    const doc = makeDoc([
      { id: 'db', name: 'database', parentId: null, data: {} },
      rowSeed('a', 'db', { properties: { title: 'Parent', subs: [{ id: 'b' }] }, position: 'a0' }),
      rowSeed('b', 'db', { properties: { title: 'Child', parent: [{ id: 'a' }], subs: [{ id: 'c' }] }, position: 'a1' }),
      rowSeed('c', 'db', { properties: { title: 'Grandchild', parent: [{ id: 'b' }] }, position: 'a2' }),
      rowSeed('d', 'db', { properties: { title: 'Alone' }, position: 'a3' }),
    ]);
    const { tool } = buildDatabase(doc, 'db', data);

    return { doc, drop: (r) => (tool as unknown as { handleTableRowDrop: (r: TableRowDropResult) => void }).handleTableRowDrop(r) };
  };

  it('makes a top-level row a sub-item of the parent, both sides in one step', () => {
    const { doc, drop } = build();

    // Steps open only at the outermost transact; a nested one joins it.
    let depth = 0;
    let steps = 0;

    doc.transact.mockImplementation((fn: () => void) => {
      if (depth === 0) steps += 1;
      depth += 1;
      fn();
      depth -= 1;
    });
    drop({ rowId: 'd', parentId: 'a', afterRowId: 'a', beforeRowId: 'b', groupKey: '', fromGroupKey: '' });

    expect(ids(doc.row('d').properties.parent)).toEqual(['a']);
    expect(ids(doc.row('a').properties.subs)).toEqual(expect.arrayContaining(['b', 'd']));
    expect(steps).toBe(1);
  });

  it('makes a sub-item top level and takes it off its old parent', () => {
    const { doc, drop } = build();

    drop({ rowId: 'b', parentId: null, afterRowId: 'd', beforeRowId: null, groupKey: '', fromGroupKey: '' });

    expect(ids(doc.row('b').properties.parent)).toEqual([]);
    expect(ids(doc.row('a').properties.subs)).toEqual([]);
  });

  it('never makes a row a sub-item of its own sub-item', () => {
    const { doc, drop } = build();

    drop({ rowId: 'a', parentId: 'c', afterRowId: 'c', beforeRowId: 'd', groupKey: '', fromGroupKey: '' });

    expect(ids(doc.row('a').properties.parent)).toEqual([]);
    expect(ids(doc.row('c').properties.subs)).toEqual([]);
  });

  it('writes no relation when the parent stays the same', () => {
    const { doc, drop } = build();
    const before = structuredClone(doc.row('b').properties);

    drop({ rowId: 'b', parentId: 'a', afterRowId: 'a', beforeRowId: 'c', groupKey: '', fromGroupKey: '' });

    expect(doc.row('b').properties).toEqual(before);
  });
});
