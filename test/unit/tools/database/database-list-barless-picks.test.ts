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

const data = (sorted: boolean): DatabaseData => ({
  schema: [{ id: 'title', name: 'Name', type: 'title', position: 'a0' }],
  views: [{
    id: 'v', name: 'List', type: 'list', position: 'a0', filters: [], visibleProperties: [],
    sorts: sorted ? [{ propertyId: 'title', direction: 'asc' }] : [],
  }],
  activeViewId: 'v',
});

const picked = (el: HTMLElement): string[] =>
  [...el.querySelectorAll('[data-blok-database-list-row][data-blok-database-row-selected]')].map((row) => row.getAttribute('data-row-id') ?? '');

const bar = (el: HTMLElement): Element | null => el.querySelector('[data-blok-database-table-selection-bar]');

describe('list picks without a selection bar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    destroyBuiltDatabases();
    document.querySelectorAll('[data-blok-database-confirm]').forEach((dialog) => dialog.remove());
    vi.restoreAllMocks();
  });

  const build = (sorted = false): { drop: (r: ListRowDragResult) => void; doc: ReturnType<typeof makeDoc>; el: HTMLElement } => {
    const doc = makeDoc([
      { id: 'db', name: 'database', parentId: null, data: {} },
      rowSeed('r1', 'db', { properties: { title: 'Alpha' }, position: 'a0' }),
      rowSeed('r2', 'db', { properties: { title: 'Bravo' }, position: 'a1' }),
      rowSeed('r3', 'db', { properties: { title: 'Charlie' }, position: 'a2' }),
    ]);
    const { tool, el } = buildDatabase(doc, 'db', data(sorted));
    const drag = (tool as unknown as { listRowDrag: { onDrop: (r: ListRowDragResult) => void } | null }).listRowDrag;

    if (drag === null) throw new Error('a list view has a row drag');

    return { drop: (r) => drag.onDrop(r), doc, el };
  };

  // r19 db-list-box-select-gesture: Notion keeps the title and the toolbar while a lasso picks list rows.
  it('a lasso picks rows and keeps the title row', () => {
    const { el } = build();
    const list = el.querySelector('[data-blok-database-list]');

    el.querySelectorAll('[data-blok-database-list-row]').forEach((row, i) => {
      vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 0, y: i * 30, width: 600, height: 26 }));
    });
    list?.dispatchEvent(new CustomEvent('blok-lasso', { cancelable: true, detail: { rect: { left: 0, top: 0, right: 700, bottom: 50 } } }));

    expect(picked(el)).toEqual(['r1', 'r2']);
    expect(bar(el)).toBeNull();
    expect(el.querySelector('[data-blok-database-selecting]')).toBeNull();

    // With no bar the picked rows still have their actions.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', metaKey: true, bubbles: true, cancelable: true }));
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
  });

  it('a Shift+Arrow pick shows the bar, also over rows a lasso picked', () => {
    const { el } = build();
    const rows = [...el.querySelectorAll<HTMLElement>('[data-blok-database-list-row]')];

    rows.forEach((row, i) => {
      vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 0, y: i * 30, width: 600, height: 26 }));
    });
    el.querySelector('[data-blok-database-list]')?.dispatchEvent(new CustomEvent('blok-lasso', { cancelable: true, detail: { rect: { left: 0, top: 0, right: 700, bottom: 50 } } }));
    rows[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true, cancelable: true }));

    expect(picked(el)).toEqual(['r1', 'r2']);
    expect(bar(el)).not.toBeNull();
  });

  describe('a sorted list drop (r19 db-list-row-reorder-sorted)', () => {
    const dropSorted = (): ReturnType<typeof build> => {
      const built = build(true);

      built.drop({ rowId: 'r1', beforeRowId: 'r3', afterRowId: 'r2' });

      return built;
    };
    const dialog = (): HTMLElement => {
      const found = document.querySelector<HTMLElement>('[data-blok-database-confirm]');

      if (found === null) throw new Error('no dialog');

      return found;
    };

    it('selects the row while the sorting dialog is open, with no bar', () => {
      const { el } = dropSorted();

      expect(dialog()).not.toBeNull();
      expect(picked(el)).toEqual(['r1']);
      expect(bar(el)).toBeNull();
    });

    it('leaves the dialog its own keys: Backspace in it trashes no row, Escape closes it', async () => {
      const { doc, el } = dropSorted();
      const button = dialog().querySelector('button');

      button?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
      expect(doc.blocks.has('r1')).toBe(true);
      expect(doc.deleted).toEqual([]);
      button?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await vi.waitFor(() => expect(document.querySelector('[data-blok-database-confirm]')).toBeNull());

      expect(picked(el)).toEqual(['r1']);
    });
  });
});
