import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DatabaseTableView, createTableState } from '../../../../src/tools/database/database-table-view';
import type { TableHandlers, TableState, DatabaseTableViewOptions } from '../../../../src/tools/database/database-table-view';
import type { DatabaseRow, DatabaseViewConfig, PropertyDefinition } from '../../../../src/tools/database/types';

const schema: PropertyDefinition[] = [
  { id: 'p-title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'p-notes', name: 'Notes', type: 'text', position: 'a1' },
  { id: 'p-amount', name: 'Amount', type: 'number', position: 'a2' },
  { id: 'p-stage', name: 'Stage', type: 'select', position: 'a3', config: { options: [
    { id: 'o-idea', label: 'Idea', color: 'yellow', position: 'a0' },
    { id: 'o-build', label: 'Build', color: 'blue', position: 'a1' },
  ] } },
  { id: 'p-done', name: 'Done', type: 'checkbox', position: 'a4' },
];

const row = (id: string, title: string, extra: DatabaseRow['properties'] = {}): DatabaseRow =>
  ({ id, position: id, properties: { 'p-title': title, ...extra } });

const rows = (): DatabaseRow[] => [
  row('r1', 'Alpha', { 'p-notes': 'short', 'p-amount': 1200, 'p-stage': 'o-idea' }),
  row('r2', 'Bravo', { 'p-amount': 35.5, 'p-done': true }),
  row('r3', 'Charlie'),
];

const tableView = (overrides: Partial<DatabaseViewConfig> = {}): DatabaseViewConfig => ({
  id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [], ...overrides,
});

const makeHandlers = (): TableHandlers => ({
  commitCell: vi.fn(),
  editEnded: vi.fn(),
  addRow: vi.fn(() => null),
  deleteRows: vi.fn(),
  duplicateRow: vi.fn(),
  openRow: vi.fn(),
  copyRowLink: vi.fn(),
  editRowIcon: vi.fn(),
  updateView: vi.fn(),
  openPropertyMenu: vi.fn(),
  addProperty: vi.fn(),
  viewAction: vi.fn(),
  moveRow: vi.fn(),
  sortedRowDrop: vi.fn(),
  bulkEdit: vi.fn(),
  commitCells: vi.fn(),
  editFilters: vi.fn(),
  rerender: vi.fn(),
  optionsChange: vi.fn(),
});

interface Mounted {
  root: HTMLElement;
  handlers: TableHandlers;
  state: TableState;
  view: DatabaseTableView;
}

const mount = (overrides: Partial<DatabaseTableViewOptions> = {}): Mounted => {
  const handlers = overrides.handlers ?? makeHandlers();
  const state = overrides.state ?? createTableState();
  const view = new DatabaseTableView({
    readOnly: false,
    i18n: { t: (key: string, vars?: Record<string, string | number>) => (vars?.count !== undefined ? `${key}:${vars.count}` : key) } as DatabaseTableViewOptions['i18n'],
    view: tableView(),
    schema,
    rows: rows(),
    titlePropertyId: 'p-title',
    state,
    handlers,
    ...overrides,
  });
  const root = view.createView();

  document.body.appendChild(root);

  return { root, handlers, state, view };
};


const pointer = (type: string, target: EventTarget, x: number, y: number): void => {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
};

const header = (root: HTMLElement, id: string): HTMLElement => {
  const el = root.querySelector<HTMLElement>(`[data-blok-database-table-column-header][data-property-id="${id}"]`);

  if (el === null) throw new Error(`no header ${id}`);

  return el;
};

/**
 * r14 db-locked-database-drags: under Lock database Notion's header press-drag starts a block
 * lasso that selects the whole database, and the header has no resize strips. Row drags still work.
 */
describe('a locked table', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('has no resize strips on its headers', () => {
    const { root } = mount({ structureLocked: true });

    expect(root.querySelectorAll('[data-blok-database-table-resize]')).toHaveLength(0);
  });

  it('keeps its resize strips when unlocked', () => {
    const { root } = mount();

    expect(root.querySelectorAll('[data-blok-database-table-resize]').length).toBeGreaterThan(0);
  });

  it('starts no column drag from a header; the drag selects the database instead', () => {
    const lockedHeaderDrag = vi.fn();
    const { root, handlers } = mount({ structureLocked: true, lockedHeaderDrag });

    pointer('pointerdown', header(root, 'p-notes'), 100, 10);
    pointer('pointermove', document, 300, 10);
    pointer('pointermove', document, 310, 12);
    pointer('pointerup', document, 310, 12);

    expect(document.querySelector('[data-blok-database-table-column-ghost]')).toBeNull();
    expect(handlers.updateView).not.toHaveBeenCalled();
    expect(lockedHeaderDrag).toHaveBeenCalledTimes(1);
  });

  it('a press that does not move selects nothing', () => {
    const lockedHeaderDrag = vi.fn();
    const { root } = mount({ structureLocked: true, lockedHeaderDrag });

    pointer('pointerdown', header(root, 'p-notes'), 100, 10);
    pointer('pointermove', document, 103, 10);
    pointer('pointerup', document, 103, 10);

    expect(lockedHeaderDrag).not.toHaveBeenCalled();
  });

  it('still drags rows', () => {
    const { root } = mount({ structureLocked: true });

    expect(root.querySelectorAll('[data-blok-database-table-row-handle]').length).toBeGreaterThan(0);
  });
});
