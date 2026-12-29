import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DatabaseBoardView } from '../../../../src/tools/database/database-board-view';
import { DatabaseCardDrag } from '../../../../src/tools/database/database-card-drag';
import { DatabaseGalleryView } from '../../../../src/tools/database/database-gallery-view';
import { DatabaseListRowDrag } from '../../../../src/tools/database/database-list-row-drag';
import { DatabaseListView } from '../../../../src/tools/database/database-list-view';
import { DatabaseTableView, createTableState } from '../../../../src/tools/database/database-table-view';
import type { TableHandlers } from '../../../../src/tools/database/database-table-view';
import { DatabaseTimelineView } from '../../../../src/tools/database/database-timeline-view';
import type { TimelineHandlers } from '../../../../src/tools/database/database-timeline-view';
import type { DatabaseRow, DatabaseViewConfig, PropertyDefinition } from '../../../../src/tools/database/types';
import type { I18n } from '../../../../types';

/**
 * A long view pays for every element at each change, so the pictures of the
 * controls that show on hover are drawn when their row or card first shows them.
 */
const schema: PropertyDefinition[] = [
  { id: 't', name: 'Name', type: 'title', position: 'a0' },
  { id: 'n', name: 'Notes', type: 'text', position: 'a1' },
  { id: 'd', name: 'Due', type: 'date', position: 'a2' },
  { id: 's', name: 'Stage', type: 'select', position: 'a3', config: { options: [{ id: 'o', label: 'Idea', position: 'a0' }] } },
];
const rows: DatabaseRow[] = ['r1', 'r2', 'r3'].map((id) => ({ id, position: id, properties: { t: `Title ${id}`, n: 'note', d: '2026-07-10', s: 'o' } }));
const i18n: I18n = { t: (key: string) => key, has: () => true, getEnglishTranslation: () => '', getLocale: () => 'en' };
const config = (type: DatabaseViewConfig['type'], extra: Partial<DatabaseViewConfig> = {}): DatabaseViewConfig => ({
  id: 'v', name: 'View', type, position: 'a0', sorts: [], filters: [], visibleProperties: ['n'], ...extra,
});
const groups = [{ key: '', label: '', rows, total: rows.length }];
const tableHandlers: TableHandlers = {
  commitCell: vi.fn(), editEnded: vi.fn(), addRow: vi.fn(() => null), deleteRows: vi.fn(), duplicateRow: vi.fn(), openRow: vi.fn(), copyRowLink: vi.fn(),
  editRowIcon: vi.fn(), updateView: vi.fn(), openPropertyMenu: vi.fn(), addProperty: vi.fn(), viewAction: vi.fn(), moveRow: vi.fn(), sortedRowDrop: vi.fn(),
  bulkEdit: vi.fn(), commitCells: vi.fn(), editFilters: vi.fn(), rerender: vi.fn(),
};
const timelineHandlers: TimelineHandlers = { openRow: vi.fn(), commitDates: vi.fn(), updateView: vi.fn() } as unknown as TimelineHandlers;

const tableOf = (state = createTableState()): DatabaseTableView => new DatabaseTableView({
  readOnly: false, i18n, view: config('table'), schema, rows, titlePropertyId: 't', state, handlers: tableHandlers, comment: vi.fn(),
  autofill: { filling: () => false, run: vi.fn() },
} as unknown as ConstructorParameters<typeof DatabaseTableView>[0]);

/** Each view: its rows or cards, how many hover controls one has, and how to build it. */
const views: Array<{ name: string; row: string; controls: number; build: () => HTMLElement }> = [
  // +, grip, OPEN, and per filled cell its comment and copy buttons.
  { name: 'table', row: '[data-blok-database-table-row]', controls: 3, build: () => tableOf().createView() },
  {
    name: 'list', row: '[data-blok-database-list-row]', controls: 3,
    build: () => new DatabaseListView({ readOnly: false, i18n, rows, titlePropertyId: 't', schema, visiblePropertyIds: ['n'] }).createView(),
  },
  {
    name: 'timeline', row: '[data-blok-database-timeline-table-row]', controls: 3,
    build: () => new DatabaseTimelineView({
      readOnly: false, i18n, view: config('timeline', { showTimelineTable: true }), schema, groups, grouped: false, titlePropertyId: 't',
      startPropertyId: 'd', endPropertyId: undefined, center: '2026-07-10', today: '2026-07-10', locale: 'en-US', handlers: timelineHandlers,
    }).createView(),
  },
  {
    name: 'board', row: '[data-blok-database-card]', controls: 2,
    build: () => new DatabaseBoardView({ readOnly: false, i18n, options: [{ id: 'o', label: 'Idea', position: 'a0' }], getRows: () => rows, titlePropertyId: 't' }).createView(),
  },
  {
    name: 'gallery', row: '[data-blok-database-gallery-card]', controls: 2,
    build: () => new DatabaseGalleryView({
      readOnly: false, i18n, view: config('gallery'), schema, groups, grouped: false, titlePropertyId: 't', bodyOf: () => [],
      handlers: { openRow: vi.fn(), addRow: vi.fn(), moveRow: vi.fn(), loadMore: vi.fn() },
    }).createView(),
  },
];

const HOVER_CONTROLS = [
  'data-blok-database-table-row-add', 'data-blok-database-table-row-handle', 'data-blok-database-table-open', 'data-blok-database-table-cell-action',
  'data-blok-database-list-row-add', 'data-blok-database-list-row-handle', 'data-blok-database-list-row-edit',
  'data-blok-database-timeline-table-row-add', 'data-blok-database-timeline-table-row-handle',
  'data-blok-database-edit-card', 'data-blok-database-card-menu',
].map((name) => `[${name}]`).join(', ');

const controls = (root: Element): Element[] => [...root.querySelectorAll(HOVER_CONTROLS)];
const drawn = (root: Element): number => controls(root).filter((control) => control.querySelectorAll('svg').length === 1).length;
const rowOf = (root: HTMLElement, row: string, index: number): HTMLElement => {
  const el = root.querySelectorAll<HTMLElement>(row)[index];

  if (el === undefined) throw new Error(`no ${row}`);

  return el;
};
const show = (root: HTMLElement): HTMLElement => {
  document.body.appendChild(root);

  return root;
};
const pointer = (type: string, target: EventTarget, y = 0, pointerType = 'mouse'): void => {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: 5, clientY: y, button: 0, pointerId: 1, pointerType }));
};

describe('the pictures of controls that show on hover', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe.each(views)('$name', ({ row, controls: atLeast, build }) => {
    it('has the controls, with their names, and no picture before anybody comes near', () => {
      const root = show(build());

      expect(controls(rowOf(root, row, 0)).length).toBeGreaterThanOrEqual(atLeast);
      expect(controls(root).every((control) => (control.getAttribute('aria-label') ?? control.textContent) !== '')).toBe(true);
      expect(drawn(root)).toBe(0);
    });

    it.each(['mouse', 'touch'])('draws them for the row under a %s, once, and for no other', (kind) => {
      const root = show(build());
      const first = rowOf(root, row, 0);

      pointer('pointerover', first.lastElementChild ?? first, 0, kind);
      pointer('pointerover', first, 0, kind);

      expect(drawn(first)).toBe(controls(first).length);
      expect(drawn(root)).toBe(controls(first).length);
    });

    it('draws them when focus comes in', () => {
      const root = show(build());
      const second = rowOf(root, row, 1);

      second.tabIndex = 0;
      second.focus();

      expect(drawn(second)).toBe(controls(second).length);
      expect(drawn(root)).toBe(controls(second).length);
    });
  });

  it('draws them for the row of the selected table cell, with no pointer or focus there', () => {
    const state = createTableState();

    state.selection = { kind: 'cell', anchor: { rowId: 'r2', propertyId: 't' }, focus: { rowId: 'r2', propertyId: 't' } };
    const root = show(tableOf(state).createView());
    const second = rowOf(root, '[data-blok-database-table-row]', 1);

    expect(second.querySelector('[data-blok-database-table-cell-anchor]')).not.toBeNull();
    expect(drawn(second)).toBe(controls(second).length);
    expect(drawn(root)).toBe(controls(second).length);
  });

  it('draws OPEN on every table row where nothing can hover, also when that starts later', () => {
    const listeners = new Set<() => void>();
    const query = {
      matches: true,
      addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    };

    vi.stubGlobal('matchMedia', () => query);
    const open = '[data-blok-database-table-open] svg';

    expect(show(tableOf().createView()).querySelectorAll(open)).toHaveLength(rows.length);

    query.matches = false;
    const view = tableOf();
    const root = show(view.createView());

    expect(root.querySelectorAll(open)).toHaveLength(0);
    query.matches = true;
    listeners.forEach((listener) => listener());
    expect(root.querySelectorAll(open)).toHaveLength(rows.length);
    const before = listeners.size;

    view.destroy();
    expect(listeners.size).toBe(before - 1);
  });

  describe('the copy a drag carries has them, also when the pointer was never seen over the row', () => {
    const drag = (press: Element): void => {
      pointer('pointerdown', press);
      pointer('pointermove', document, 40);
      pointer('pointermove', document, 80);
    };
    const copy = (selector: string): Element => {
      const el = document.querySelector(selector);

      if (el === null) throw new Error('no copy');

      return el;
    };
    const release = (): void => pointer('pointercancel', document, 80);

    it('table', () => {
      const root = show(views[0].build());

      drag(rowOf(root, '[data-blok-database-table-row-handle]', 0));
      const el = copy('[data-blok-database-table-row-ghost]');

      expect(drawn(el)).toBe(controls(el).length);
      release();
    });

    it('list', () => {
      const root = show(views[1].build());
      const rowDrag = new DatabaseListRowDrag({ wrapper: root, onDrop: vi.fn() });

      rowDrag.beginTracking('r1', 0, 0);
      drag(document.body);
      const el = copy('[data-blok-database-ghost]');

      expect(controls(el).length).toBeGreaterThan(0);
      expect(drawn(el)).toBe(controls(el).length);
      rowDrag.destroy();
    });

    it('timeline', () => {
      const root = show(views[2].build());

      drag(rowOf(root, '[data-blok-database-timeline-table-row-handle]', 0));
      expect(copy('[data-blok-database-timeline-table-row-copy] [data-blok-database-table-open]').querySelectorAll('svg')).toHaveLength(1);
      release();
    });

    it('board', () => {
      const root = show(views[3].build());
      const cardDrag = new DatabaseCardDrag({ wrapper: root, onDrop: vi.fn() });

      cardDrag.beginTracking('r1', 0, 0, rowOf(root, '[data-blok-database-card]', 0));
      drag(document.body);
      const el = copy('[data-blok-database-ghost]');

      expect(controls(el).length).toBeGreaterThan(0);
      expect(drawn(el)).toBe(controls(el).length);
      cardDrag.destroy();
    });

    it('gallery', () => {
      const root = show(views[4].build());

      drag(rowOf(root, '[data-blok-database-gallery-title]', 0));
      const el = copy('[data-blok-database-ghost]');

      expect(controls(el).length).toBeGreaterThan(0);
      expect(drawn(el)).toBe(controls(el).length);
      release();
    });
  });

  it('draws the controls of a cell filled again in a row that already shows them', () => {
    const view = tableOf();
    const root = show(view.createView());
    const first = rowOf(root, '[data-blok-database-table-row]', 0);

    pointer('pointerover', first);
    view.updateRowTitle(root, 'r1', 'New title');

    expect(drawn(first)).toBe(controls(first).length);
  });
});
