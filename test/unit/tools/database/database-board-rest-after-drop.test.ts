import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { DatabaseData } from '../../../../src/tools/database/types';
import type { CardDragResult } from '../../../../src/tools/database/database-card-drag';
import { buildDatabase, makeDoc, rowSeed } from './structure-harness';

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
    { id: 'st', name: 'Status', type: 'select', position: 'a1', config: { options: [{ id: 'a', label: 'A', position: 'a0' }, { id: 'b', label: 'B', position: 'a1' }] } },
  ],
  views: [{ id: 'v', name: 'Board', type: 'board', position: 'a0', sorts: [], filters: [], visibleProperties: ['st'], groupBy: 'st' }],
  activeViewId: 'v',
};

// db-board-card-between-lanes: after a drop Notion shows only the hover fill on the card under the
// still pointer, with no ✎⋯ pill and no property fill, until the pointer moves.
describe('a board after a card drop', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rests until the pointer moves', () => {
    const doc = makeDoc([
      { id: 'db', name: 'database', parentId: null, data: {} },
      rowSeed('r1', 'db', { properties: { title: 'One', st: 'a' }, position: 'a0' }),
      rowSeed('r2', 'db', { properties: { title: 'Two', st: 'a' }, position: 'a1' }),
    ]);
    const { tool, el } = buildDatabase(doc, 'db', data);
    const drag = (tool as unknown as { cardDrag: { onDrop: (r: CardDragResult) => void } }).cardDrag;
    const container = (): Element | null => el.querySelector('[data-blok-database-board-container]');

    drag.onDrop({ rowId: 'r1', toOptionId: 'b', beforeRowId: null, afterRowId: null });

    expect(container()?.hasAttribute('data-resting')).toBe(true);
    document.dispatchEvent(new Event('pointermove'));
    expect(container()?.hasAttribute('data-resting')).toBe(false);
  });
});
