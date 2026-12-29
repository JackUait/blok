import { afterEach, describe, expect, it, vi } from 'vitest';

import { Core } from '../../../../src/components/core';
import { Database, DatabaseRow, Paragraph } from '../../../../src/tools';
import { DatabaseModel } from '../../../../src/tools/database/database-model';
import type { DatabaseViewConfig, ViewType } from '../../../../src/tools/database/types';
import type { BlokModules } from '../../../../src/types-internal/blok-modules';
import type { OutputData } from '../../../../types';

const booted: Array<{ core: Core; holder: HTMLDivElement }> = [];

const LISTS = { sorts: [], filters: [], visibleProperties: [] };

const SCHEMA = [
  { id: 't', name: 'Title', type: 'title', position: 'a0' },
  { id: 's', name: 'State', type: 'select', position: 'a1', config: { options: [{ id: 'o', label: 'Open', position: 'a0' }] } },
  { id: 'w', name: 'When', type: 'date', position: 'a2' },
];

const doc = (view: Record<string, unknown>, rows = 2): OutputData => ({
  blocks: [
    {
      id: 'db', type: 'database', data: { schema: SCHEMA, views: [view], activeViewId: 'v' },
      ...(rows === 0 ? {} : { content: Array.from({ length: rows }, (_value, i) => `r${i}`) }),
    },
    ...Array.from({ length: rows }, (_value, i) => ({
      id: `r${i}`, type: 'database-row', parent: 'db', data: { position: `a${i}`, title: `Row ${i}`, properties: { t: `Row ${i}`, s: 'o', w: null } },
    })),
  ],
});

const viewOf = (type: ViewType, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'v', name: 'View', type, position: 'a0', ...(type === 'board' ? { groupBy: 's' } : {}), ...(type === 'dashboard' ? { dashboard: { rows: [] } } : {}), ...extra,
});

const without = (view: Record<string, unknown>, key: string): Record<string, unknown> =>
  Object.fromEntries(Object.entries(view).filter(([name]) => name !== key));

const boot = async (data: OutputData, readOnly = false): Promise<{ Blok: BlokModules; holder: HTMLElement }> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  const core = new Core({
    holder,
    readOnly,
    dataModel: 'hierarchical',
    tools: { paragraph: { class: Paragraph }, database: { class: Database }, 'database-row': { class: DatabaseRow } },
    data: structuredClone(data),
  });

  booted.push({ core, holder });
  await core.isReady;

  return { Blok: core.moduleInstances, holder };
};

const savedBlock = async (Blok: BlokModules, id: string): Promise<OutputData['blocks'][number] | undefined> =>
  (await Blok.Saver.save())?.blocks.find((block) => block.id === id);

const savedViews = async (Blok: BlokModules): Promise<unknown> => (await savedBlock(Blok, 'db'))?.data.views;

const isShown = (holder: HTMLElement): boolean => holder.querySelector('[data-blok-stub]') === null
  && holder.querySelector('[data-blok-tool="database"]') !== null;

const destroyQuietly = (module: unknown): void => {
  const destroy = typeof module === 'object' && module !== null && 'destroy' in module ? module.destroy : undefined;

  try {
    if (typeof destroy === 'function') destroy.call(module);
  } catch {
    // A module torn down before its neighbour may throw.
  }
};

afterEach(() => {
  for (const { core, holder } of booted.splice(0)) {
    Object.values(core.moduleInstances).forEach(destroyQuietly);
    holder.remove();
  }
  vi.restoreAllMocks();
});

const TYPES: ViewType[] = ['table', 'board', 'list', 'gallery', 'calendar', 'timeline', 'chart', 'feed', 'form', 'map', 'dashboard'];

const CASES: Array<[string, Record<string, unknown>]> = [
  ...TYPES.map((type): [string, Record<string, unknown>] => [`${type} without its lists`, viewOf(type)]),
  ...Object.keys(LISTS).map((key): [string, Record<string, unknown>] => [`table without ${key}`, without(viewOf('table', LISTS), key)]),
  ...Object.keys(LISTS).map((key): [string, Record<string, unknown>] => [`table with ${key} null`, viewOf('table', { ...LISTS, [key]: null })]),
  ['table without a name', without(viewOf('table', LISTS), 'name')],
  ['table without a position', without(viewOf('table', LISTS), 'position')],
];

describe('a saved view that lacks a field', () => {
  it.each(CASES)('shows the database and saves the view as it was: %s', async (_name, view) => {
    const { Blok, holder } = await boot(doc(view));

    expect(isShown(holder)).toBe(true);
    expect(await savedViews(Blok)).toStrictEqual([view]);
  }, 30_000);

  it('shows the database to a reader', async () => {
    const { holder } = await boot(doc(viewOf('table')), true);

    expect(isShown(holder)).toBe(true);
    expect(holder.querySelectorAll('[data-blok-database-table-row]')).toHaveLength(2);
  }, 30_000);

  it('keeps the lists out of the document through an edit of another view setting', async () => {
    const { Blok } = await boot(doc(viewOf('table')));
    const block = Blok.BlockManager.getBlockById('db');

    if (block === undefined) throw new Error('no database block');
    Reflect.apply(block.call, block, ['setSubItemsEnabled', true]);
    const [view] = await savedViews(Blok) as Array<Record<string, unknown>>;

    expect(view).not.toHaveProperty('sorts');
    expect(view).not.toHaveProperty('filters');
  }, 30_000);
});

describe('saving a database that has no rows', () => {
  const title = SCHEMA[0];
  const cases: Array<[string, unknown[], Record<string, unknown>]> = [
    ['a board without a grouping', SCHEMA, without(viewOf('board', LISTS), 'groupBy')],
    ['two title properties', [title, { ...title, id: 't2', position: 'a3' }], viewOf('table', LISTS)],
    ['no title property', [SCHEMA[1]], viewOf('table', LISTS)],
  ];

  it.each(cases)('keeps the database: %s', async (_name, schema, view) => {
    const data = doc(view, 0);

    data.blocks[0].data.schema = schema;
    const { Blok, holder } = await boot(data);

    expect(isShown(holder)).toBe(true);
    const saved = await savedBlock(Blok, 'db');

    expect(saved?.data.schema).toStrictEqual(schema);
    expect(saved?.data.views).toStrictEqual([view]);
  }, 30_000);
});

describe('DatabaseModel with a saved view that lacks its lists', () => {
  const bare = { id: 'v', name: 'View', type: 'table', position: 'a0' } as DatabaseViewConfig;

  it('gives every list to its readers and none to the saved data', () => {
    const model = new DatabaseModel({ schema: [], views: [bare], activeViewId: 'v' });

    expect(model.getView('v')).toMatchObject(LISTS);
    expect(model.snapshot().views).toStrictEqual([bare]);
    expect(bare).toStrictEqual({ id: 'v', name: 'View', type: 'table', position: 'a0' });
  });

  it('remembers what was missing when its own views are handed back', () => {
    const model = new DatabaseModel({ schema: [], views: [bare], activeViewId: 'v' });

    model.replaceDefinition({ schema: [], views: model.getViews() });
    expect(model.snapshot().views).toStrictEqual([bare]);
  });

  it('takes a bare view from a backend, and one from an undo or a peer', () => {
    const model = new DatabaseModel({ schema: [], views: [{ ...bare, ...LISTS }], activeViewId: 'v' });

    model.hydrate({ views: [bare] });
    expect(model.getView('v')).toMatchObject(LISTS);
    model.replaceDefinition({ schema: [], views: [bare] });
    expect(model.getView('v')).toMatchObject(LISTS);
    expect(model.snapshot().views).toStrictEqual([bare]);
  });

  it('saves a list that got entries, keeps an empty one that was saved, and survives a removed one', () => {
    const model = new DatabaseModel({ schema: [], views: [{ ...bare, sorts: [] }], activeViewId: 'v' });

    model.updateView('v', { filters: [{ id: 'f', propertyId: 't', operator: 'contains', value: 'x' }] });
    expect(model.snapshot().views).toStrictEqual([{ ...bare, sorts: [], filters: [{ id: 'f', propertyId: 't', operator: 'contains', value: 'x' }] }]);
    model.updateView('v', { filters: undefined });
    expect(model.getView('v')?.filters).toEqual([]);
  });
});
