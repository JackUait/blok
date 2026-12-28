import { afterEach, describe, expect, it, vi } from 'vitest';

import { DatabaseTableView, createTableState } from '../../../../src/tools/database/database-table-view';
import type { DatabaseTableViewOptions, TableGroup, TableHandlers, TableState } from '../../../../src/tools/database/database-table-view';
import { placeChildren } from '../../../../src/tools/database/place-children';
import type { DatabaseRow, DatabaseViewConfig, PropertyDefinition } from '../../../../src/tools/database/types';

const schema: PropertyDefinition[] = [
  { id: 't', name: 'Name', type: 'title', position: 'a0' },
  { id: 'n', name: 'Amount', type: 'number', position: 'a1' },
  { id: 'd', name: 'Done', type: 'checkbox', position: 'a2' },
];

const row = (id: string, title: string, extra: DatabaseRow['properties'] = {}): DatabaseRow => ({ id, position: id, properties: { t: title, ...extra } });

const ROWS = [row('r1', 'Alpha', { n: 1 }), row('r2', 'Bravo', { n: 2, d: true }), row('r3', 'Charlie'), row('r4', 'Delta', { n: 4 }), row('r5', 'Echo')];

const config = (overrides: Partial<DatabaseViewConfig> = {}): DatabaseViewConfig => ({
  id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [], ...overrides,
});

const handlers: TableHandlers = {
  commitCell: vi.fn(), editEnded: vi.fn(), addRow: vi.fn(() => null), deleteRows: vi.fn(), duplicateRow: vi.fn(), openRow: vi.fn(), copyRowLink: vi.fn(),
  editRowIcon: vi.fn(), updateView: vi.fn(), openPropertyMenu: vi.fn(), addProperty: vi.fn(), viewAction: vi.fn(), moveRow: vi.fn(), sortedRowDrop: vi.fn(),
  bulkEdit: vi.fn(), commitCells: vi.fn(), editFilters: vi.fn(), rerender: vi.fn(),
};

const optionsOf = (state: TableState, overrides: Partial<DatabaseTableViewOptions> = {}): DatabaseTableViewOptions => ({
  readOnly: false,
  i18n: { t: (key: string, vars?: Record<string, string | number>) => (vars?.count !== undefined ? `${key}:${vars.count}` : key) } as DatabaseTableViewOptions['i18n'],
  view: config(),
  schema,
  rows: ROWS,
  titlePropertyId: 't',
  state,
  handlers,
  ...overrides,
});

interface Mounted { view: DatabaseTableView; root: HTMLElement; state: TableState }

const mounted: Mounted[] = [];

const mount = (overrides: Partial<DatabaseTableViewOptions> = {}, state = createTableState()): Mounted => {
  const view = new DatabaseTableView(optionsOf(state, overrides));
  const root = view.createView();

  document.body.appendChild(root);
  mounted.push({ view, root, state });

  return { view, root, state };
};

/** The table's markup, without the number each table puts in its cell ids. */
const markup = (root: HTMLElement): string => root.outerHTML.replace(/blok-database-table-\d+-/g, 'table-');

const rowEls = (root: HTMLElement): Map<string, Element> =>
  new Map([...root.querySelectorAll('[data-blok-database-table-row]')].map((el) => [el.getAttribute('data-row-id') ?? '', el]));

const kept = (before: Map<string, Element>, root: HTMLElement): string[] =>
  [...rowEls(root)].filter(([id, el]) => before.get(id) === el).map(([id]) => id);

const groups = (first: DatabaseRow[], second: DatabaseRow[]): TableGroup[] => [
  { key: 'g1', label: 'One', rows: first },
  { key: 'g2', label: 'Two', rows: second },
];

const nesting = (open: boolean): NonNullable<DatabaseTableViewOptions['nesting']> => ({
  info: (rowId) => ({ depth: rowId === 'r2' ? 1 : 0, hasChildren: rowId === 'r1', expanded: rowId === 'r1' && open }),
  toggle: vi.fn(),
  addSubItem: vi.fn(),
});

/** From, to, and the rows whose elements must stay. */
const CHANGES: Record<string, [Partial<DatabaseTableViewOptions>, Partial<DatabaseTableViewOptions>, string[]]> = {
  'an edited cell': [{}, { rows: ROWS.map((r) => (r.id === 'r2' ? row('r2', 'Bravo', { n: 9 }) : r)) }, ['r1', 'r3', 'r4', 'r5']],
  'a new row': [{}, { rows: [...ROWS.slice(0, 2), row('new', 'New'), ...ROWS.slice(2)] }, ['r1', 'r2', 'r3', 'r4', 'r5']],
  'a row that is gone': [{}, { rows: ROWS.filter((r) => r.id !== 'r3') }, ['r1', 'r2', 'r4', 'r5']],
  'another order': [{}, { rows: [...ROWS].reverse(), view: config({ sorts: [{ propertyId: 't', direction: 'desc' }] }) }, ['r5', 'r4', 'r3', 'r2', 'r1']],
  'no rows left': [{}, { rows: [] }, []],
  'the first rows': [{ rows: [] }, {}, []],
  'a filter that matches nothing': [{}, { rows: [], view: config({ filters: [{ id: 'f', propertyId: 't', operator: 'contains', value: 'x' }] }) }, []],
  'more rows than the load limit': [{}, { view: config({ loadLimit: 10 }), rows: [...ROWS, ...Array.from({ length: 8 }, (_v, i) => row(`x${i}`, `X${i}`))] }, ['r1', 'r2', 'r3', 'r4', 'r5']],
  'a calculation': [{ view: config({ calculations: [{ id: 'n', fn: 'sum' }] }) }, { view: config({ calculations: [{ id: 'n', fn: 'sum' }] }), rows: ROWS.slice(1) }, ['r2', 'r3', 'r4', 'r5']],
  'a column width': [{}, { view: config({ properties: [{ id: 't', visible: true, width: 333 }, { id: 'n', visible: true }, { id: 'd', visible: true }] }) }, ['r1', 'r2', 'r3', 'r4', 'r5']],
  'a frozen column width': [
    { view: config({ frozenColumnCount: 2 }) },
    { view: config({ frozenColumnCount: 2, properties: [{ id: 't', visible: true, width: 333 }, { id: 'n', visible: true }, { id: 'd', visible: true }] }) },
    ['r1', 'r2', 'r3', 'r4', 'r5'],
  ],
  'a row that moved to another group': [
    { groups: groups(ROWS.slice(0, 3), ROWS.slice(3)), groupAggregate: () => 'a' },
    { groups: groups(ROWS.slice(0, 2), ROWS.slice(2)), groupAggregate: () => 'b' },
    ['r1', 'r2', 'r4', 'r5'],
  ],
  'a sub-item list that opens': [{ nesting: nesting(false) }, { nesting: nesting(true) }, ['r2', 'r3', 'r4', 'r5']],
  'a sub-item list that closes': [{ nesting: nesting(true) }, { nesting: nesting(false) }, ['r2', 'r3', 'r4', 'r5']],
};

describe('DatabaseTableView.update', () => {
  afterEach(() => {
    mounted.splice(0).forEach(({ view, root }) => {
      view.destroy();
      root.remove();
    });
    vi.clearAllMocks();
  });

  it.each(Object.entries(CHANGES))('draws %s as a new table would, and keeps the other rows', async (_name, [from, to, stay]) => {
    const { view, root, state } = mount(from);
    const before = rowEls(root);

    expect(view.update(optionsOf(state, to))).toBe(true);
    await Promise.resolve();
    expect(kept(before, root)).toEqual(stay);
    expect(markup(root)).toBe(markup(mount(to).root));
  });

  it.each([
    ['rows', { kind: 'rows' as const, rowIds: ['r2', 'r4'] }],
    ['one cell', { kind: 'cell' as const, anchor: { rowId: 'r1', propertyId: 't' }, focus: { rowId: 'r1', propertyId: 't' } }],
    ['a range', { kind: 'cell' as const, anchor: { rowId: 'r1', propertyId: 't' }, focus: { rowId: 'r4', propertyId: 'n' } }],
  ])('keeps a selection of %s as a new table would', async (_name, selection) => {
    const picked = (): TableState => ({ ...createTableState(), selection });
    const { view, root, state } = mount({}, picked());
    const next = { rows: ROWS.filter((r) => r.id !== 'r3').map((r) => (r.id === 'r2' ? row('r2', 'New') : r)) };

    expect(view.update(optionsOf(state, next))).toBe(true);
    await Promise.resolve();
    const again = mount(next, picked()).root;

    await Promise.resolve();
    expect(markup(root)).toBe(markup(again));
  });

  it('clears a selection back to the look of a table without one', () => {
    const { view, root, state } = mount({}, { ...createTableState(), selection: { kind: 'cell', anchor: { rowId: 'r1', propertyId: 't' }, focus: { rowId: 'r4', propertyId: 'n' } } });

    state.selection = null;
    expect(view.update(optionsOf(state))).toBe(true);
    const plain = mount().root;

    // The row that held the selected cell keeps the pictures of its buttons.
    plain.querySelector('[data-row-id="r1"]')?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    expect(markup(root)).toBe(markup(plain));
  });

  it('draws a row again when its title was painted in place', () => {
    const { view, root, state } = mount();

    view.updateRowTitle(root, 'r1', 'Typed');
    expect(view.update(optionsOf(state))).toBe(true);
    expect(markup(root)).toBe(markup(mount().root));
  });

  it.each<[string, Partial<DatabaseTableViewOptions>]>([
    ['the schema', { schema: schema.map((p) => (p.id === 'n' ? { ...p, name: 'Total' } : p)) }],
    ['a hidden column', { view: config({ properties: [{ id: 't', visible: true }, { id: 'n', visible: false }, { id: 'd', visible: true }] }) }],
    ['read-only', { readOnly: true }],
    ['another view', { view: config({ id: 'v2' }) }],
    ['vertical lines', { view: config({ showVerticalLines: false }) }],
    ['the groups', { groups: groups(ROWS, []) }],
  ])('leaves the page alone and says so when %s changed', (_name, next) => {
    const { view, root, state } = mount();
    const before = markup(root);

    expect(view.update(optionsOf(state, next))).toBe(false);
    expect(markup(root)).toBe(before);
  });

  it('does not write to a row whose selection stays', () => {
    const { view, state } = mount();
    const writes = vi.spyOn(Element.prototype, 'setAttribute');

    view.update(optionsOf(state));
    const touched = writes.mock.instances.filter((el) => el instanceof Element && el.isConnected && el.closest('[data-blok-database-table-row]') !== null);

    expect(touched).toHaveLength(0);
    writes.mockRestore();
  });
});

describe('placeChildren', () => {
  it('moves only the elements whose place changed', () => {
    const parent = document.createElement('div');
    const els = Array.from({ length: 6 }, () => document.createElement('span'));

    parent.append(...els.slice(0, 5));
    const insert = vi.spyOn(parent, 'insertBefore');
    const next = [els[4], els[0], els[1], els[5], els[3]];

    placeChildren(parent, next);
    expect([...parent.children]).toEqual(next);
    expect(insert).toHaveBeenCalledTimes(2);
  });
});
