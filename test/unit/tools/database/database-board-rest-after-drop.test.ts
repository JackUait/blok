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

  // r19 db-board-card-between-lanes: Notion keeps the ⋯ and + of the lane and column the card landed in, until the pointer moves.
  // A finger that taps sends no pointermove first.
  it.each([
    ['the pointer moves', 'pointermove'],
    ['the next press', 'pointerdown'],
  ])('keeps the drop\'s lane header and column head marked until %s', (_label, type) => {
    const [view] = data.views;
    const laned: DatabaseData = {
      ...data,
      schema: [...data.schema, { id: 'ow', name: 'Owner', type: 'select', position: 'a2', config: { options: [{ id: 'x', label: 'X', position: 'a0' }, { id: 'y', label: 'Y', position: 'a1' }] } }],
      views: [{ ...view, subGroupBy: 'ow' }],
    };
    const doc = makeDoc([
      { id: 'db', name: 'database', parentId: null, data: {} },
      rowSeed('r1', 'db', { properties: { title: 'One', st: 'a', ow: 'x' }, position: 'a0' }),
      rowSeed('r2', 'db', { properties: { title: 'Two', st: 'b', ow: 'y' }, position: 'a1' }),
    ]);
    const { tool, el } = buildDatabase(doc, 'db', laned);
    const drag = (tool as unknown as { cardDrag: { onDrop: (r: CardDragResult) => void } }).cardDrag;
    const marked = (): Array<string | null | undefined> => [...el.querySelectorAll('[data-drop-target]')].map((node) =>
      node.parentElement?.getAttribute('data-option-id') ?? node.parentElement?.getAttribute('data-sub-group'));

    drag.onDrop({ rowId: 'r1', toOptionId: 'b', toSubGroup: 'y', beforeRowId: null, afterRowId: 'r2' });

    expect(marked()).toEqual(['b', 'y']);
    document.dispatchEvent(new Event(type));
    expect(marked()).toEqual([]);
  });

  // r19 db-fullpage-board-card-within-column: Notion lays the plate over the card's hover tint, until the next press.
  it.each([
    ['its own column', 'a', true],
    ['another column', 'b', false],
  ])('a card dropped in %s: tint held is %s', (_place, to, held) => {
    const doc = makeDoc([
      { id: 'db', name: 'database', parentId: null, data: {} },
      rowSeed('r1', 'db', { properties: { title: 'One', st: 'a' }, position: 'a0' }),
      rowSeed('r2', 'db', { properties: { title: 'Two', st: 'a' }, position: 'a1' }),
    ]);
    const { tool, el } = buildDatabase(doc, 'db', data);
    const drag = (tool as unknown as { cardDrag: { onDrop: (r: CardDragResult) => void } }).cardDrag;
    const isHeld = (): boolean | undefined => el.querySelector('[data-row-id="r1"]')?.hasAttribute('data-tint-held');

    drag.onDrop({ rowId: 'r1', toOptionId: to, beforeRowId: null, afterRowId: to === 'a' ? 'r2' : null });

    expect(isHeld()).toBe(held);
    document.dispatchEvent(new Event('pointermove'));
    expect(isHeld()).toBe(held);
    document.dispatchEvent(new Event('pointerdown'));
    expect(isHeld()).toBe(false);
  });
});
