import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseData, PropertyValue } from '../../../../src/tools/database/types';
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
    { id: 'tags', name: 'Tags', type: 'multiSelect', position: 'a1', config: { options: ['A', 'B', 'C'].map((id, i) => ({ id, label: id, position: `a${i}` })) } },
  ],
  views: [{ id: 'v', name: 'Board', type: 'board', position: 'a0', sorts: [], filters: [], visibleProperties: ['tags'], groupBy: 'tags' }],
  activeViewId: 'v',
};

/** The row's tags after its card is dropped from one column into another. */
const dropped = (tags: string[], from: string, to: string): PropertyValue | undefined => {
  const doc = makeDoc([
    { id: 'db', name: 'database', parentId: null, data: {} },
    rowSeed('r1', 'db', { properties: { title: 'One', tags }, position: 'a0' }),
  ]);
  const { tool, el } = buildDatabase(doc, 'db', data);
  const drag = (tool as unknown as { cardDrag: { onDrop: (r: CardDragResult) => void } }).cardDrag;

  // The press records which copy of the card is dragged.
  el.querySelector(`[data-blok-database-column][data-option-id="${from}"] [data-blok-database-card]`)
    ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
  drag.onDrop({ rowId: 'r1', toOptionId: to, beforeRowId: null, afterRowId: null });
  const model = (tool as unknown as { model: { getRow: (id: string) => { properties: Record<string, PropertyValue> } | undefined } }).model;

  return model.getRow('r1')?.properties.tags;
};

// r19 db-board-card-multiselect-group, measured in Notion: the old tag goes, the new one comes last.
describe('the tags of a card dropped in another tag column', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    [['A', 'B'], 'A', 'C', ['B', 'C']],
    [['B', 'C'], 'B', 'A', ['C', 'A']],
    [['C', 'A'], 'A', 'B', ['C', 'B']],
  ])('%j from %s to %s gives %j', (tags, from, to, expected) => {
    expect(dropped(tags, from, to)).toEqual(expected);
  });
});
