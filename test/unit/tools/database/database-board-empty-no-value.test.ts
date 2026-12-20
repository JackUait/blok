import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { DatabaseData, DatabaseViewConfig, PropertyDefinition } from '../../../../src/tools/database/types';
import { buildDatabase, makeDoc, rowSeed } from './structure-harness';
import type { Doc } from './structure-harness';

vi.mock('../../../../src/blok', () => ({
  Blok: class MockBlok {
    readonly isReady = Promise.resolve();

    save(): Promise<{ blocks: never[] }> {
      return Promise.resolve({ blocks: [] });
    }

    destroy(): void {}
  },
}));

const NO_VALUE = '__blok-no-value-group__';

const select = (id: string, name: string, labels: string[]): PropertyDefinition => ({
  id, name, type: 'select', position: 'a1',
  config: { options: labels.map((label, i) => ({ id: `${id}-${i}`, label, position: `a${i}` })) },
});

const data = (view: Partial<DatabaseViewConfig>): DatabaseData => ({
  schema: [
    { id: 'title', name: 'Name', type: 'title', position: 'a0' },
    select('st', 'Status', ['Not started', 'Done']),
    select('ow', 'Owner', ['Ann', 'Bo']),
  ],
  views: [{ id: 'v', name: 'Board', type: 'board', position: 'a0', sorts: [], filters: [], visibleProperties: ['ow'], groupBy: 'st', ...view }],
  activeViewId: 'v',
});

const doc = (rows: Array<Record<string, string>>): Doc => makeDoc([
  { id: 'db', name: 'database', parentId: null, data: {} },
  ...rows.map((properties, i) => rowSeed(`r${i}`, 'db', { properties, position: `a${i}` })),
]);

const allSet = (): Doc => doc([{ title: 'One', st: 'st-0', ow: 'ow-0' }, { title: 'Two', st: 'st-1', ow: 'ow-1' }]);

const columns = (el: HTMLElement): string[] => [...el.querySelectorAll('[data-blok-database-column]')]
  .map((column) => column.getAttribute('data-option-id') ?? '');

const lanes = (el: HTMLElement): string[] => [...el.querySelectorAll('[data-blok-database-board-lane]')]
  .map((lane) => lane.getAttribute('data-sub-group') ?? '');

// Notion's select board (dnd lab db-fullpage-board-card-within-column, step 0) draws no "No Status"
// column while every row has a value, and its lanes (db-board-card-between-lanes) no "No Owner" lane.
describe('a select board leaves out an empty no-value group', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('draws no "No Status" column while every row has a value', () => {
    const { el } = buildDatabase(allSet(), 'db', data({}));

    expect(columns(el)).toEqual(['st-0', 'st-1']);
  });

  it('draws the "No Status" column once a row has no value', () => {
    const { el } = buildDatabase(doc([{ title: 'One', st: 'st-0' }, { title: 'Two' }]), 'db', data({}));

    expect(columns(el)).toEqual(['st-0', 'st-1', NO_VALUE]);
  });

  // notion-motion.md Round 30 §1: a board on a Select with no options shows one empty "No Select" column.
  it('keeps the empty "No Status" column when it is the only group', () => {
    const empty: DatabaseData = { ...data({}), schema: [{ id: 'title', name: 'Name', type: 'title', position: 'a0' }, select('st', 'Status', [])] };
    const { el } = buildDatabase(doc([]), 'db', empty);

    expect(columns(el)).toEqual([NO_VALUE]);
  });

  it('draws no "No Owner" lane while every row has an owner', () => {
    const { el } = buildDatabase(allSet(), 'db', data({ subGroupBy: 'ow' }));

    expect(lanes(el)).toEqual(['ow-0', 'ow-1']);
  });

  it('draws the "No Owner" lane once a row has no owner', () => {
    const { el } = buildDatabase(doc([{ title: 'One', st: 'st-0', ow: 'ow-0' }, { title: 'Two', st: 'st-1' }]), 'db', data({ subGroupBy: 'ow' }));

    expect(lanes(el)).toEqual(['ow-0', 'ow-1', NO_VALUE]);
  });
});
