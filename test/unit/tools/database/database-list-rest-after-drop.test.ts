import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { DatabaseData } from '../../../../src/tools/database/types';
import type { ListRowDragResult } from '../../../../src/tools/database/database-list-row-drag';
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
  schema: [{ id: 'title', name: 'Name', type: 'title', position: 'a0' }],
  views: [{ id: 'v', name: 'List', type: 'list', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
  activeViewId: 'v',
};

// r11-notion.md §3: after a list drop another row under the still pointer shows no Edit pencil
// until the pointer moves. The dropped row keeps its pencil.
describe('a list after a row drop', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const build = (): { drop: (r: ListRowDragResult) => void; el: HTMLElement } => {
    const doc = makeDoc([
      { id: 'db', name: 'database', parentId: null, data: {} },
      rowSeed('r1', 'db', { properties: { title: 'One' }, position: 'a0' }),
      rowSeed('r2', 'db', { properties: { title: 'Two' }, position: 'a1' }),
      rowSeed('r3', 'db', { properties: { title: 'Three' }, position: 'a2' }),
    ]);
    const { tool, el } = buildDatabase(doc, 'db', data);
    const drag = (tool as unknown as { listRowDrag: { onDrop: (r: ListRowDragResult) => void } | null }).listRowDrag;

    if (drag === null) throw new Error('a list view has a row drag');

    return { drop: (r) => drag.onDrop(r), el };
  };

  it('rests until the pointer moves', () => {
    const { drop, el } = build();
    const container = (): Element | null => el.querySelector('[data-blok-database-board-container]');

    drop({ rowId: 'r1', beforeRowId: 'r3', afterRowId: 'r2' });

    expect(container()?.hasAttribute('data-resting')).toBe(true);
    document.dispatchEvent(new Event('pointermove'));
    expect(container()?.hasAttribute('data-resting')).toBe(false);
  });

  it('marks the dropped row after the drop has settled', () => {
    const { drop, el } = build();

    drop({ rowId: 'r1', beforeRowId: 'r3', afterRowId: 'r2' });

    const marked = [...el.querySelectorAll('[data-blok-database-list-row][data-blok-database-row-selected]')]
      .map((row) => row.getAttribute('data-row-id'));

    expect(marked).toEqual(['r1']);
  });

  it('writes the mark once for two drops with no move between', () => {
    const { drop, el } = build();
    const container = el.querySelector('[data-blok-database-board-container]');

    if (container === null) throw new Error('the database has a view container');
    const set = vi.spyOn(container, 'setAttribute');
    const add = vi.spyOn(document, 'addEventListener');

    drop({ rowId: 'r1', beforeRowId: 'r3', afterRowId: 'r2' });
    drop({ rowId: 'r2', beforeRowId: null, afterRowId: 'r3' });

    expect(set.mock.calls.filter(([name]) => name === 'data-resting')).toHaveLength(1);
    expect(add.mock.calls.filter(([type]) => type === 'pointermove')).toHaveLength(1);
  });
});
