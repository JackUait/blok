import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { DatabaseData } from '../../../../src/tools/database/types';
import type { GalleryDropResult } from '../../../../src/tools/database/database-gallery-view';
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
  schema: [{ id: 'title', name: 'Name', type: 'title', position: 'a0' }],
  views: [{ id: 'v', name: 'Gallery', type: 'gallery', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
  activeViewId: 'v',
};

// r14 db-gallery-multi-card-drag: Notion moves both selected cards before Echo and keeps both selected.
describe('several gallery cards dropped together', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    destroyBuiltDatabases();
    vi.restoreAllMocks();
  });

  it('land in order in the slot and all stay selected', () => {
    const doc = makeDoc([
      { id: 'db', name: 'database', parentId: null, data: {} },
      rowSeed('r1', 'db', { properties: { title: 'One' }, position: 'a0' }),
      rowSeed('r2', 'db', { properties: { title: 'Two' }, position: 'a1' }),
      rowSeed('r3', 'db', { properties: { title: 'Three' }, position: 'a2' }),
      rowSeed('r4', 'db', { properties: { title: 'Four' }, position: 'a3' }),
    ]);
    const { tool, el } = buildDatabase(doc, 'db', data);
    const drop = (r: GalleryDropResult): void => (tool as unknown as { handleTableRowDrop: (r: GalleryDropResult) => void }).handleTableRowDrop(r);

    drop({ rowId: 'r1', rowIds: ['r1', 'r2'], afterRowId: 'r4', beforeRowId: null, groupKey: '', fromGroupKey: '' });

    const order = [...el.querySelectorAll('[data-blok-database-gallery-card]')].map((card) => card.getAttribute('data-row-id'));
    const selected = [...el.querySelectorAll('[data-blok-database-gallery-card][data-blok-database-row-selected]')]
      .map((card) => card.getAttribute('data-row-id'));

    expect(order).toEqual(['r3', 'r4', 'r1', 'r2']);
    expect(selected).toEqual(['r1', 'r2']);
  });
});
