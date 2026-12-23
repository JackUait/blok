import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { DatabaseData } from '../../../../src/tools/database/types';
import type { ListRowDragResult } from '../../../../src/tools/database/database-list-row-drag';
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

const data = (sorted = false): DatabaseData => ({
  schema: [
    { id: 'title', name: 'Name', type: 'title', position: 'a0' },
    {
      id: 'stage', name: 'Stage', type: 'select', position: 'a1',
      config: { options: [{ id: 'o-todo', label: 'Todo', position: 'a0' }, { id: 'o-doing', label: 'Doing', position: 'a1' }] },
    },
  ],
  views: [{
    id: 'v', name: 'List', type: 'list', position: 'a0', groupBy: 'stage',
    sorts: sorted ? [{ propertyId: 'title', direction: 'asc' }] : [], filters: [], visibleProperties: [],
  }],
  activeViewId: 'v',
});

// r14 db-list-row-between-groups: Notion moves a list row dropped in another group into that group
// and writes the group value (Golf, Idea, dropped above Hotel in Build: Stage became Build).
describe('a list row dropped in another group', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    destroyBuiltDatabases();
    vi.restoreAllMocks();
  });

  const build = (sorted = false): { drop: (r: ListRowDragResult) => void; doc: ReturnType<typeof makeDoc>; el: HTMLElement } => {
    const doc = makeDoc([
      { id: 'db', name: 'database', parentId: null, data: {} },
      rowSeed('r1', 'db', { properties: { title: 'One', stage: 'o-todo' }, position: 'a0' }),
      rowSeed('r2', 'db', { properties: { title: 'Two', stage: 'o-doing' }, position: 'a1' }),
      rowSeed('r3', 'db', { properties: { title: 'Three', stage: 'o-doing' }, position: 'a2' }),
    ]);
    const { tool, el } = buildDatabase(doc, 'db', data(sorted));
    const drag = (tool as unknown as { listRowDrag: { onDrop: (r: ListRowDragResult) => void } | null }).listRowDrag;

    if (drag === null) throw new Error('a list view has a row drag');

    return { drop: (r) => drag.onDrop(r), doc, el };
  };

  const shownIn = (el: HTMLElement, optionId: string): string[] =>
    [...el.querySelectorAll(`[data-blok-database-list-group][data-option-id="${optionId}"] [data-blok-database-list-row]`)]
      .map((row) => row.getAttribute('data-row-id') ?? '');

  it('writes the target group and shows the row there, between its new neighbours', () => {
    const { drop, doc, el } = build();

    drop({ rowId: 'r1', beforeRowId: 'r3', afterRowId: 'r2', groupKey: 'o-doing', fromGroupKey: 'o-todo' });

    expect(doc.row('r1').properties.stage).toBe('o-doing');
    expect(shownIn(el, 'o-doing')).toEqual(['r2', 'r1', 'r3']);
  });

  it('writes the value and the place in one step', () => {
    const { drop, doc } = build();

    doc.transact.mockClear();
    drop({ rowId: 'r1', beforeRowId: 'r3', afterRowId: 'r2', groupKey: 'o-doing', fromGroupKey: 'o-todo' });

    expect(doc.transact).toHaveBeenCalledTimes(1);
  });

  it('in a sorted list writes only the group, with no dialog, as a sorted table does', () => {
    const { drop, doc } = build(true);

    drop({ rowId: 'r1', beforeRowId: 'r3', afterRowId: 'r2', groupKey: 'o-doing', fromGroupKey: 'o-todo' });

    expect(doc.row('r1').properties.stage).toBe('o-doing');
    expect(doc.row('r1').position).toBe('a0');
    expect(document.querySelector('[data-blok-database-confirm]')).toBeNull();
  });
});
